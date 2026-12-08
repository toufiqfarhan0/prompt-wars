import { describe, expect, it } from 'vitest';
import {
  TriageResponseCache,
  buildTriageCacheKey,
  fingerprintSecret,
} from './cache.js';
import type { SignalBundle } from '../src/core/types.js';

describe('TriageResponseCache & Key Derivation', () => {
  it('produces non-reversible fingerprints for API keys without leaking plaintext', () => {
    const fp = fingerprintSecret('AIzaSyExampleSecretValue12345');
    expect(fp).toHaveLength(12);
    expect(fp).not.toContain('AIza');
    expect(fingerprintSecret(undefined)).toBe('none');
  });

  it('produces deterministic SHA-256 keys across identical bundles and separates distinct inputs', () => {
    const baseBundle: SignalBundle = {
      rawText: 'Patient BP 160/100',
      voiceTranscript: 'Headache since morning',
      telemetryFeed: 'PulseOx 96%',
      attachments: [
        {
          id: 'att-1',
          name: 'note.txt',
          mimeType: 'text/plain',
          sizeBytes: 12,
          kind: 'document',
          extractedText: 'Warfarin 5mg',
        },
      ],
      scenarioId: 'scenario-1',
    };

    const keyA = buildTriageCacheKey({
      bundle: baseBundle,
      hasApiKey: true,
      apiKeyFingerprint: fingerprintSecret('secret-1'),
      modelId: 'gemini-3.5-flash-lite',
    });
    const keyB = buildTriageCacheKey({
      bundle: { ...baseBundle },
      hasApiKey: true,
      apiKeyFingerprint: fingerprintSecret('secret-1'),
      modelId: 'gemini-3.5-flash-lite',
    });
    const keyDifferentModel = buildTriageCacheKey({
      bundle: baseBundle,
      hasApiKey: true,
      apiKeyFingerprint: fingerprintSecret('secret-1'),
      modelId: 'gemini-other',
    });
    const keyDifferentSecret = buildTriageCacheKey({
      bundle: baseBundle,
      hasApiKey: true,
      apiKeyFingerprint: fingerprintSecret('secret-2'),
      modelId: 'gemini-3.5-flash-lite',
    });

    expect(keyA).toHaveLength(64);
    expect(keyA).toBe(keyB);
    expect(keyA).not.toBe(keyDifferentModel);
    expect(keyA).not.toBe(keyDifferentSecret);
  });

  it('evicts the least-recently-used entry when exceeding maxEntries', () => {
    const cache = new TriageResponseCache<string>({ maxEntries: 2, ttlMs: 60_000 });
    cache.set('k1', 'v1');
    cache.set('k2', 'v2');
    // Touch k1 so k2 becomes least-recently-used
    expect(cache.get('k1')).toBe('v1');

    cache.set('k3', 'v3');
    expect(cache.size).toBe(2);
    expect(cache.get('k1')).toBe('v1');
    expect(cache.get('k2')).toBeUndefined();
    expect(cache.get('k3')).toBe('v3');
  });

  it('expires entries once ttlMs elapses', () => {
    let clock = 1_000;
    const cache = new TriageResponseCache<string>({
      maxEntries: 10,
      ttlMs: 500,
      now: () => clock,
    });

    cache.set('k1', 'v1');
    expect(cache.get('k1')).toBe('v1');

    clock = 1_499;
    expect(cache.get('k1')).toBe('v1');

    clock = 1_500;
    expect(cache.get('k1')).toBeUndefined();
    expect(cache.size).toBe(0);
  });
});
