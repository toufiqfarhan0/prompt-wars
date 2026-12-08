import { GoogleGenAI, Type } from '@google/genai';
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

export interface GeminiExtractionOutput {
  extracted: ExtractedSignalBundle;
  engineMode: 'gemini-2.5-flash' | 'deterministic-fallback';
  fallbackReason?: string;
}

export async function extractWithGeminiOrFallback(
  bundle: SignalBundle,
  options: { apiKey?: string; model?: string }
): Promise<GeminiExtractionOutput> {
  const apiKey = options.apiKey?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      extracted: extractSignalsDeterministically(bundle),
      engineMode: 'deterministic-fallback',
    };
  }

  try {
    const model = options.model?.trim() || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const ai = new GoogleGenAI({ apiKey });

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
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
      if (att.base64Data && (att.kind === 'image' || att.kind === 'audio' || att.mimeType === 'application/pdf')) {
        parts.push({
          inlineData: {
            mimeType: att.mimeType,
            data: att.base64Data,
          },
        });
      }
    }

    const response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts }],
      config: {
        systemInstruction: EXTRACTION_SYSTEM_PROMPT,
        responseMimeType: 'application/json',
        responseSchema: EXTRACTION_RESPONSE_SCHEMA,
        temperature: 0.1,
      },
    });

    const text = response.text;
    if (!text) {
      throw new Error('Empty Gemini response payload');
    }

    const parsed = JSON.parse(text) as ExtractedSignalBundle;
    return {
      extracted: parsed,
      engineMode: 'gemini-2.5-flash',
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Gemini request failed';
    return {
      extracted: extractSignalsDeterministically(bundle),
      engineMode: 'deterministic-fallback',
      fallbackReason: `Gemini unavailable (${reason.slice(0, 120)}); executed deterministic safety fallback.`,
    };
  }
}
