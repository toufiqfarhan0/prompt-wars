import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PRESET_SCENARIOS } from '../src/core/scenarios.js';
import { createApp } from './index.js';

describe('Relay Express API & Security Layer', () => {
  const app = createApp();
  let originalGeminiKey: string | undefined;

  beforeAll(() => {
    originalGeminiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
  });

  afterAll(() => {
    if (originalGeminiKey !== undefined) {
      process.env.GEMINI_API_KEY = originalGeminiKey;
    }
  });

  it('returns security headers and health status on GET /api/health', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('returns 4 preset societal scenarios on GET /api/scenarios with public cache header', async () => {
    const res = await request(app).get('/api/scenarios');
    expect(res.status).toBe(200);
    expect(res.body.scenarios).toHaveLength(4);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
  });

  it('rejects untrusted cross-origin requests with 403 CORS_FORBIDDEN', async () => {
    const res = await request(app).get('/api/health').set('Origin', 'https://evil-attacker.example');
    expect(res.status).toBe(403);
    expect(res.body.error).toBe('CORS_FORBIDDEN');
  });

  it('enforces per-IP rate limiting with 429 RATE_LIMIT_EXCEEDED', async () => {
    const tightApp = createApp({ rateLimitMax: 2 });
    const payload = { rawText: 'Patient clean test', voiceTranscript: '', telemetryFeed: '', attachments: [] };
    const r1 = await request(tightApp).post('/api/triage').send(payload);
    const r2 = await request(tightApp).post('/api/triage').send(payload);
    const r3 = await request(tightApp).post('/api/triage').send(payload);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);
    expect(r3.body.error).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('rejects empty signal payload with 400 EMPTY_SIGNAL_BUNDLE', async () => {
    const res = await request(app).post('/api/triage').send({
      rawText: '',
      voiceTranscript: '',
      telemetryFeed: '',
      attachments: [],
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('EMPTY_SIGNAL_BUNDLE');
  });

  it('rejects unsupported attachment MIME types and invalid base64 with 400 INVALID_REQUEST', async () => {
    const badMime = await request(app).post('/api/triage').send({
      rawText: 'Test signal',
      attachments: [
        {
          id: 'bad-1',
          name: 'malware.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 100,
          kind: 'document',
        },
      ],
    });
    expect(badMime.status).toBe(400);
    expect(badMime.body.error).toBe('INVALID_REQUEST');

    const badB64 = await request(app).post('/api/triage').send({
      rawText: 'Test signal',
      attachments: [
        {
          id: 'bad-2',
          name: 'photo.png',
          mimeType: 'image/png',
          sizeBytes: 10,
          kind: 'image',
          base64Data: 'not-valid-base64!!!',
        },
      ],
    });
    expect(badB64.status).toBe(400);
    expect(badB64.body.error).toBe('INVALID_REQUEST');
  });

  it('processes ER Cardiac & Allergy Stack end-to-end and returns P1 safety block + FHIR + CAP', async () => {
    const orig = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const scenario = PRESET_SCENARIOS[0];
      const res = await request(app).post('/api/triage').send(scenario.bundle);
      expect(res.status).toBe(200);
      expect(res.body.result.severity).toBe('P1_CRITICAL');
      expect(res.body.result.safetyStatus).toBe('CONTRADICTION_DETECTED');
      expect(res.body.result.metrics.blockedCount).toBeGreaterThan(0);
      expect(res.body.payloads.fhirBundle.resourceType).toBe('Bundle');
      expect(res.body.payloads.capXml).toContain('oasis:names:tc:emergency:cap:1.2');
    } finally {
      if (orig !== undefined) process.env.GEMINI_API_KEY = orig;
    }
  });

  it('caches repeated identical triage requests (X-Cache: MISS -> HIT) and supports Cache-Control: no-cache bypass', async () => {
    const cacheApp = createApp({ cacheMaxEntries: 10, cacheTtlMs: 60_000 });
    const scenario = PRESET_SCENARIOS[1];

    const first = await request(cacheApp).post('/api/triage').send(scenario.bundle);
    expect(first.status).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');

    const second = await request(cacheApp).post('/api/triage').send(scenario.bundle);
    expect(second.status).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body.result.packetId).toBe(first.body.result.packetId);

    const bypassed = await request(cacheApp)
      .post('/api/triage')
      .set('Cache-Control', 'no-cache')
      .send(scenario.bundle);
    expect(bypassed.status).toBe(200);
    expect(bypassed.headers['x-cache']).toBe('MISS');
  });

  it('rejects malformed custom API key headers with 400 INVALID_API_KEY_FORMAT', async () => {
    const res = await request(app)
      .post('/api/triage')
      .set('x-gemini-api-key', 'bad')
      .send({ rawText: 'Patient clean test', voiceTranscript: '', telemetryFeed: '', attachments: [] });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('INVALID_API_KEY_FORMAT');
  });
});
