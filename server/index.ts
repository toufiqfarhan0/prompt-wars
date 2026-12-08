import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { compileSystemPayloads } from '../src/core/adapters.js';
import { SignalValidationError, assertValidSignalBundle, evaluateSafetyGate } from '../src/core/safetyGate.js';
import { PRESET_SCENARIOS } from '../src/core/scenarios.js';
import { extractWithGeminiOrFallback } from './geminiExtractor.js';

// Load local .env automatically on Node 22+ outside Vitest without failing when absent
if (process.env.NODE_ENV !== 'test' && !process.env.VITEST && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile();
  } catch {
    // .env is optional
  }
}

const ALLOWED_ATTACHMENT_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/wav',
  'text/plain',
  'application/json',
  'application/pdf',
]);

const MAX_ATTACHMENT_DECODED_BYTES = 1_500_000;
const MAX_TOTAL_ATTACHMENT_DECODED_BYTES = 4_000_000;

function decodedBase64ByteLength(b64: string): number {
  const clean = b64.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(clean) || clean.length % 4 !== 0) {
    return -1;
  }
  return Buffer.from(clean, 'base64').byteLength;
}

const attachmentSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(160),
  mimeType: z.string().refine((m) => ALLOWED_ATTACHMENT_MIMES.has(m), {
    message: 'Unsupported attachment MIME type.',
  }),
  sizeBytes: z.number().int().min(0).max(MAX_ATTACHMENT_DECODED_BYTES),
  kind: z.enum(['image', 'audio', 'document']),
  base64Data: z
    .string()
    .max(2_200_000)
    .refine(
      (b64) => {
        const len = decodedBase64ByteLength(b64);
        return len >= 0 && len <= MAX_ATTACHMENT_DECODED_BYTES;
      },
      { message: 'Invalid base64 encoding or attachment exceeds 1.5 MB decoded limit.' }
    )
    .optional(),
  extractedText: z.string().max(25_000).optional(),
});

const signalBundleSchema = z
  .object({
    rawText: z.string().max(50_000).default(''),
    voiceTranscript: z.string().max(25_000).default(''),
    telemetryFeed: z.string().max(25_000).default(''),
    attachments: z.array(attachmentSchema).max(5).default([]),
    scenarioId: z.string().max(80).optional(),
  })
  .refine(
    (bundle) => {
      const totalDecoded = bundle.attachments.reduce(
        (sum, a) => sum + (a.base64Data ? decodedBase64ByteLength(a.base64Data) : 0),
        0
      );
      return totalDecoded <= MAX_TOTAL_ATTACHMENT_DECODED_BYTES;
    },
    { message: 'Combined attachments exceed 4 MB decoded limit.' }
  );

interface RateBucket {
  count: number;
  resetAt: number;
}

export function createRateLimiter(maxRequests = 60, windowMs = 60_000) {
  const buckets = new Map<string, RateBucket>();
  const MAX_BUCKETS = 10_000;

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    if (buckets.size >= MAX_BUCKETS) {
      for (const [k, b] of buckets.entries()) {
        if (now > b.resetAt) buckets.delete(k);
      }
      if (buckets.size >= MAX_BUCKETS) buckets.clear();
    }

    const key = req.ip || 'local';
    const existing = buckets.get(key);
    if (!existing || now > existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      res.status(429).json({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many triage requests. Wait a moment and retry.',
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

export function createApp(options: { rateLimitMax?: number } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
        },
      },
    })
  );

  const allowedOrigins = (
    process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173,http://localhost:3001,http://127.0.0.1:3001'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestHost = req.header('host');
    const sameOriginCandidates = requestHost
      ? [`http://${requestHost}`, `https://${requestHost}`]
      : [];
    const effectiveAllowlist = new Set([...allowedOrigins, ...sameOriginCandidates]);

    cors({
      origin: (origin, cb) => {
        if (!origin || effectiveAllowlist.has(origin)) {
          cb(null, true);
          return;
        }
        cb(null, false);
      },
      methods: ['GET', 'POST'],
    })(req, res, (err) => {
      if (err) {
        res.status(403).json({ error: 'CORS_FORBIDDEN', message: 'Origin not permitted.' });
        return;
      }
      const origin = req.header('origin');
      if (origin && !effectiveAllowlist.has(origin)) {
        res.status(403).json({ error: 'CORS_FORBIDDEN', message: 'Origin not permitted.' });
        return;
      }
      next();
    });
  });

  app.use(express.json({ limit: '8mb' }));

  const triageRateLimiter = createRateLimiter(options.rateLimitMax ?? 60, 60_000);

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'relay-triage-bridge',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/scenarios', (_req: Request, res: Response) => {
    res.json({ scenarios: PRESET_SCENARIOS });
  });

  app.post('/api/triage', triageRateLimiter, async (req: Request, res: Response) => {
    const startMs = Date.now();
    const parsed = signalBundleSchema.safeParse(req.body);

    if (!parsed.success) {
      res.status(400).json({
        error: 'INVALID_REQUEST',
        message: 'Signal payload failed schema validation.',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }

    try {
      assertValidSignalBundle(parsed.data);

      const headerKey = req.header('x-gemini-api-key');
      const apiKey = typeof headerKey === 'string' && headerKey.trim().length > 10 ? headerKey.trim() : undefined;

      const extraction = await extractWithGeminiOrFallback(parsed.data, { apiKey });
      const latencyMs = Math.max(1, Date.now() - startMs);
      const result = evaluateSafetyGate(extraction.extracted, {
        engineMode: extraction.engineMode,
        latencyMs,
      });
      const payloads = compileSystemPayloads(extraction.extracted, result);

      res.json({
        result,
        payloads,
        fallbackReason: extraction.fallbackReason,
      });
    } catch (err) {
      if (err instanceof SignalValidationError) {
        res.status(400).json({
          error: err.code,
          message: err.message,
        });
        return;
      }
      res.status(500).json({
        error: 'TRIAGE_PIPELINE_ERROR',
        message: 'Unable to process signal bundle safely.',
      });
    }
  });

  // Serve built client assets when running in production / Cloud Run
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distDir = path.resolve(__dirname, '../../dist');
  const altDistDir = path.resolve(process.cwd(), 'dist');
  const staticRoot = fs.existsSync(distDir) ? distDir : fs.existsSync(altDistDir) ? altDistDir : null;

  if (staticRoot) {
    app.use(express.static(staticRoot));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      res.sendFile(path.join(staticRoot, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, '0.0.0.0', () => {
    console.log(`Relay API listening on http://0.0.0.0:${port}`);
  });
}
