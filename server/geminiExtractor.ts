import { GoogleGenAI, Type } from '@google/genai';
import { z } from 'zod';
import { extractSignalsDeterministically } from '../src/core/fallbackExtractor.js';
import type { ExtractedSignalBundle, SignalBundle } from '../src/core/types.js';

const EXTRACTION_SYSTEM_PROMPT = [
  'You are Relay, a clinical and civic emergency triage extraction engine.',
  'Extract all structured facts, vitals, allergies, active medications, proposed orders, conditions, hazards, proposed routes, missing critical fields, and candidate actions from the provided unstructured multimodal inputs.',
  'Never invent facts not present in the input. Preserve exact drug names, allergy mentions, corridors, and batch/lot numbers.',
  'Mark hazards corroboratedByTelemetry=true ONLY when telemetry/weather/official feed confirms the eyewitness/voice claim.',
  'Return strictly valid JSON matching the schema.',
].join(' ');

const EXTRACTION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    domain: { type: Type.STRING, enum: ['medical', 'disaster', 'maternal', 'civic'] },
    summary: { type: Type.STRING },
    location: { type: Type.STRING },
    patientName: { type: Type.STRING },
    allergies: { type: Type.ARRAY, items: { type: Type.STRING } },
    activeMedications: { type: Type.ARRAY, items: { type: Type.STRING } },
    proposedOrders: { type: Type.ARRAY, items: { type: Type.STRING } },
    conditions: { type: Type.ARRAY, items: { type: Type.STRING } },
    vitals: {
      type: Type.OBJECT,
      properties: {
        systolicBp: { type: Type.NUMBER },
        diastolicBp: { type: Type.NUMBER },
        spo2Percent: { type: Type.NUMBER },
        heartRateBpm: { type: Type.NUMBER },
        gestationWeeks: { type: Type.NUMBER },
        ageYears: { type: Type.NUMBER },
        weightKg: { type: Type.NUMBER },
      },
    },
    hazards: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          type: { type: Type.STRING },
          corridor: { type: Type.STRING },
          corroboratedByTelemetry: { type: Type.BOOLEAN },
          sourceExcerpt: { type: Type.STRING },
        },
        required: ['type', 'corridor', 'corroboratedByTelemetry', 'sourceExcerpt'],
      },
    },
    proposedRoutes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          origin: { type: Type.STRING },
          destination: { type: Type.STRING },
          corridor: { type: Type.STRING },
        },
        required: ['origin', 'destination', 'corridor'],
      },
    },
    missingCriticalFields: { type: Type.ARRAY, items: { type: Type.STRING } },
    facts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          category: {
            type: Type.STRING,
            enum: [
              'patient',
              'vital',
              'allergy',
              'medication',
              'proposed_order',
              'symptom',
              'location',
              'weather',
              'traffic',
              'hazard',
              'resource_gap',
            ],
          },
          label: { type: Type.STRING },
          value: { type: Type.STRING },
          sourceChannel: { type: Type.STRING, enum: ['text', 'voice', 'telemetry', 'attachment'] },
          sourceExcerpt: { type: Type.STRING },
          confidence: { type: Type.NUMBER },
          corroborated: { type: Type.BOOLEAN },
        },
        required: [
          'id',
          'category',
          'label',
          'value',
          'sourceChannel',
          'sourceExcerpt',
          'confidence',
          'corroborated',
        ],
      },
    },
    candidateActions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          detail: { type: Type.STRING },
          role: { type: Type.STRING, enum: ['CLINICIAN', 'EMS', 'DISPATCH', 'CITIZEN'] },
          priority: { type: Type.NUMBER },
          sourceRef: { type: Type.STRING },
        },
        required: ['id', 'title', 'detail', 'role', 'priority', 'sourceRef'],
      },
    },
  },
  required: [
    'domain',
    'summary',
    'location',
    'allergies',
    'activeMedications',
    'proposedOrders',
    'conditions',
    'vitals',
    'hazards',
    'proposedRoutes',
    'missingCriticalFields',
    'facts',
    'candidateActions',
  ],
};

export const extractedSignalBundleSchema = z.object({
  domain: z.enum(['medical', 'disaster', 'maternal', 'civic']),
  summary: z.string().min(1),
  location: z.string().default('Unspecified Field Location'),
  patientName: z.string().optional(),
  allergies: z.array(z.string()).default([]),
  activeMedications: z.array(z.string()).default([]),
  proposedOrders: z.array(z.string()).default([]),
  conditions: z.array(z.string()).default([]),
  vitals: z
    .object({
      systolicBp: z.number().optional(),
      diastolicBp: z.number().optional(),
      spo2Percent: z.number().optional(),
      heartRateBpm: z.number().optional(),
      gestationWeeks: z.number().optional(),
      ageYears: z.number().optional(),
      weightKg: z.number().optional(),
    })
    .default({}),
  hazards: z
    .array(
      z.object({
        type: z.string(),
        corridor: z.string(),
        corroboratedByTelemetry: z.boolean(),
        sourceExcerpt: z.string(),
      })
    )
    .default([]),
  proposedRoutes: z
    .array(
      z.object({
        origin: z.string(),
        destination: z.string(),
        corridor: z.string(),
      })
    )
    .default([]),
  missingCriticalFields: z.array(z.string()).default([]),
  facts: z
    .array(
      z.object({
        id: z.string(),
        category: z.enum([
          'patient',
          'vital',
          'allergy',
          'medication',
          'proposed_order',
          'symptom',
          'location',
          'weather',
          'traffic',
          'hazard',
          'resource_gap',
        ]),
        label: z.string(),
        value: z.string(),
        sourceChannel: z.enum(['text', 'voice', 'telemetry', 'attachment']),
        sourceExcerpt: z.string(),
        confidence: z.number(),
        corroborated: z.boolean(),
      })
    )
    .default([]),
  candidateActions: z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        detail: z.string(),
        role: z.enum(['CLINICIAN', 'EMS', 'DISPATCH', 'CITIZEN']),
        priority: z.number(),
        sourceRef: z.string(),
      })
    )
    .default([]),
});

export interface GeminiExtractionOutput {
  extracted: ExtractedSignalBundle;
  engineMode: string;
  fallbackReason?: string;
}

export interface GeminiClientLike {
  models: {
    generateContent: (params: Record<string, unknown>) => Promise<{ text?: string }>;
  };
}

type GeminiPart = { text: string } | { inlineData: { mimeType: string; data: string } };

function buildGeminiParts(bundle: SignalBundle): GeminiPart[] {
  const parts: GeminiPart[] = [
    {
      text: [
        `RAW TEXT INPUT:\n${bundle.rawText || '(none)'}`,
        `VOICE TRANSCRIPT:\n${bundle.voiceTranscript || '(none)'}`,
        `TELEMETRY / WEATHER / TRAFFIC / BULLETIN FEED:\n${bundle.telemetryFeed || '(none)'}`,
        bundle.attachments.length > 0
          ? `ATTACHMENTS METADATA & OCR:\n${bundle.attachments
              .map((a) => `- ${a.name} (${a.mimeType}): ${a.extractedText ?? 'binary attachment'}`)
              .join('\n')}`
          : 'ATTACHMENTS: (none)',
      ].join('\n\n'),
    },
  ];

  for (const att of bundle.attachments) {
    const isSupportedInline =
      att.kind === 'image' || att.kind === 'audio' || att.mimeType === 'application/pdf';
    if (att.base64Data && isSupportedInline) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.base64Data,
        },
      });
    }
  }

  return parts;
}

function summarizeGeminiFailure(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : 'Gemini request failed';
  if (/503|UNAVAILABLE/i.test(rawMsg)) {
    return 'Gemini temporarily at high demand (HTTP 503)';
  }
  if (/429|RESOURCE_EXHAUSTED/i.test(rawMsg)) {
    return 'Gemini rate limit reached (HTTP 429)';
  }
  if (/timeout|abort/i.test(rawMsg)) {
    return 'Gemini response timed out (28s)';
  }
  if (err instanceof z.ZodError || err instanceof SyntaxError) {
    return 'Gemini returned malformed structured JSON';
  }
  return 'Gemini API unavailable';
}

async function generateWithRetry(
  ai: GeminiClientLike,
  model: string,
  parts: GeminiPart[]
): Promise<{ text?: string }> {
  const invokeOnce = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error('Gemini extraction timeout (28s)')), 28_000);
    try {
      return await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        config: {
          systemInstruction: EXTRACTION_SYSTEM_PROMPT,
          responseMimeType: 'application/json',
          responseSchema: EXTRACTION_RESPONSE_SCHEMA,
          temperature: 0.1,
          abortSignal: controller.signal,
        },
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await invokeOnce();
  } catch (firstErr) {
    const msg = firstErr instanceof Error ? firstErr.message : '';
    if (!/503|429|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(msg)) {
      throw firstErr;
    }
    await new Promise((r) => setTimeout(r, 600));
    return invokeOnce();
  }
}

/**
 * Extracts structured clinical/disaster entities via Gemini structured output
 * and falls back cleanly to the deterministic local extractor on outage or missing key.
 */
export async function extractWithGeminiOrFallback(
  bundle: SignalBundle,
  options: {
    apiKey?: string;
    model?: string;
    clientFactory?: (apiKey: string) => GeminiClientLike;
  } = {}
): Promise<GeminiExtractionOutput> {
  const apiKey = options.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      extracted: extractSignalsDeterministically(bundle),
      engineMode: 'deterministic-fallback',
    };
  }

  try {
    const model = options.model?.trim() || process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
    const ai: GeminiClientLike = options.clientFactory
      ? options.clientFactory(apiKey)
      : (new GoogleGenAI({ apiKey }) as unknown as GeminiClientLike);

    const parts = buildGeminiParts(bundle);
    const response = await generateWithRetry(ai, model, parts);

    const text = response.text;
    if (!text) {
      throw new Error('Empty Gemini response payload');
    }

    const parsedJson: unknown = JSON.parse(text);
    const validated = extractedSignalBundleSchema.parse(parsedJson);
    return {
      extracted: validated,
      engineMode: model,
    };
  } catch (err) {
    const cleanSummary = summarizeGeminiFailure(err);
    return {
      extracted: extractSignalsDeterministically(bundle),
      engineMode: 'deterministic-fallback',
      fallbackReason: `${cleanSummary}; executed deterministic safety fallback.`,
    };
  }
}
