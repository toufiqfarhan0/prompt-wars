import { describe, expect, it, vi } from 'vitest';
import { PRESET_SCENARIOS } from '../src/core/scenarios.js';
import { extractWithGeminiOrFallback } from './geminiExtractor.js';

describe('Gemini Multimodal Extractor & Resilience', () => {
  it('falls back deterministically when no API key is configured', async () => {
    const orig = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      const out = await extractWithGeminiOrFallback(PRESET_SCENARIOS[0].bundle, {});
      expect(out.engineMode).toBe('deterministic-fallback');
      expect(out.fallbackReason).toBeUndefined();
      expect(out.extracted.allergies.length).toBeGreaterThan(0);
    } finally {
      if (orig !== undefined) process.env.GEMINI_API_KEY = orig;
    }
  });

  it('validates structured Gemini JSON and passes multimodal inlineData attachments', async () => {
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({
        domain: 'medical',
        summary: 'Gemini extracted ER stack',
        location: 'Ward 15',
        patientName: 'Ramesh Kulkarni',
        allergies: ['Penicillin'],
        activeMedications: ['Warfarin'],
        proposedOrders: ['Amoxicillin-Clavulanate 625mg'],
        conditions: ['chest pain'],
        vitals: { spo2Percent: 88, heartRateBpm: 136 },
        hazards: [],
        proposedRoutes: [],
        missingCriticalFields: [],
        facts: [],
        candidateActions: [
          {
            id: 'ACT-G1',
            title: 'Administer Amoxicillin-Clavulanate',
            detail: 'Start oral antibiotic',
            role: 'CLINICIAN',
            priority: 1,
            sourceRef: 'voice:0:12',
          },
        ],
      }),
    }));

    const out = await extractWithGeminiOrFallback(
      {
        rawText: 'Patient note',
        voiceTranscript: '',
        telemetryFeed: '',
        attachments: [
          {
            id: 'img-1',
            name: 'rx.png',
            mimeType: 'image/png',
            sizeBytes: 12,
            kind: 'image',
            base64Data: 'AAAA',
          },
        ],
      },
      {
        apiKey: 'AIzaTestFakeKey12345',
        clientFactory: () => ({ models: { generateContent } }),
      }
    );

    expect(out.engineMode).toBe('gemini-3.5-flash-lite');
    expect(out.extracted.patientName).toBe('Ramesh Kulkarni');
    expect(generateContent).toHaveBeenCalledTimes(1);
    const callArg = generateContent.mock.calls[0][0] as {
      contents: Array<{ parts: Array<{ inlineData?: { mimeType: string } }> }>;
    };
    expect(callArg.contents[0].parts.some((p) => p.inlineData?.mimeType === 'image/png')).toBe(true);
  });

  it('retries once on transient 503 and succeeds', async () => {
    let attempts = 0;
    const generateContent = vi.fn(async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error('503 UNAVAILABLE');
      }
      return {
        text: JSON.stringify({
          domain: 'civic',
          summary: 'Recovered after 503',
          location: 'Indiranagar',
          allergies: [],
          activeMedications: [],
          proposedOrders: [],
          conditions: [],
          vitals: {},
          hazards: [],
          proposedRoutes: [],
          missingCriticalFields: [],
          facts: [],
          candidateActions: [],
        }),
      };
    });

    const out = await extractWithGeminiOrFallback(PRESET_SCENARIOS[3].bundle, {
      apiKey: 'AIzaTestFakeKey12345',
      clientFactory: () => ({ models: { generateContent } }),
    });

    expect(attempts).toBe(2);
    expect(out.engineMode).toBe('gemini-3.5-flash-lite');
  });

  it('falls back safely when Gemini returns schema-invalid JSON', async () => {
    const generateContent = vi.fn(async () => ({
      text: JSON.stringify({ domain: 'invalid_domain', summary: 123 }),
    }));

    const out = await extractWithGeminiOrFallback(PRESET_SCENARIOS[0].bundle, {
      apiKey: 'AIzaTestFakeKey12345',
      clientFactory: () => ({ models: { generateContent } }),
    });

    expect(out.engineMode).toBe('deterministic-fallback');
    expect(out.fallbackReason).toContain('malformed structured JSON');
  });
});
