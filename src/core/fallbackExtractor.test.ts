import { describe, expect, it } from 'vitest';
import { extractSignalsDeterministically } from './fallbackExtractor.js';
import { PRESET_SCENARIOS } from './scenarios.js';

describe('Deterministic Fallback Extractor', () => {
  it('extracts structured facts across all 4 preset societal scenarios', () => {
    const medical = extractSignalsDeterministically(PRESET_SCENARIOS[0].bundle);
    expect(medical.domain).toBe('medical');
    expect(medical.allergies.some((a) => /penicillin/i.test(a))).toBe(true);
    expect(medical.activeMedications.some((m) => /warfarin/i.test(m))).toBe(true);
    expect(medical.vitals.systolicBp).toBeDefined();
    expect(medical.vitals.spo2Percent).toBeDefined();

    const disaster = extractSignalsDeterministically(PRESET_SCENARIOS[1].bundle);
    expect(disaster.domain).toBe('disaster');
    expect(disaster.hazards.some((h) => h.corroboratedByTelemetry)).toBe(true);
    expect(disaster.proposedRoutes.length).toBeGreaterThan(0);

    const maternal = extractSignalsDeterministically(PRESET_SCENARIOS[2].bundle);
    expect(maternal.domain).toBe('maternal');
    expect(maternal.vitals.systolicBp).toBeGreaterThanOrEqual(160);
    expect(maternal.vitals.gestationWeeks).toBe(34);

    const civic = extractSignalsDeterministically(PRESET_SCENARIOS[3].bundle);
    expect(civic.domain).toBe('civic');
    expect(civic.allergies.length + civic.proposedOrders.length + civic.conditions.length).toBeGreaterThan(0);
  });

  it('ignores negated allergies and captures vitals cleanly without duplicate directives', () => {
    const extracted = extractSignalsDeterministically({
      rawText: 'Patient 45yo female, 64kg. Not allergic to penicillin. Give paracetamol and give acetaminophen. BP 122/78, SpO2 99%, HR 74 bpm.',
      voiceTranscript: '',
      telemetryFeed: '',
      attachments: [],
    });

    expect(extracted.allergies).toEqual([]);
    expect(extracted.vitals.ageYears).toBe(45);
    expect(extracted.vitals.weightKg).toBe(64);
    expect(extracted.vitals.systolicBp).toBe(122);
    expect(extracted.vitals.diastolicBp).toBe(78);
    expect(extracted.vitals.spo2Percent).toBe(99);
    expect(extracted.vitals.heartRateBpm).toBe(74);
  });

  it('requires telemetry feed corroboration before marking hazards verified', () => {
    const uncorroborated = extractSignalsDeterministically({
      rawText: 'Location: Silk Board Underpass. Eyewitness reports flooded near Silk Board Underpass.',
      voiceTranscript: 'Avoid Silk Board Underpass.',
      telemetryFeed: '',
      attachments: [],
    });

    expect(uncorroborated.domain).toBe('disaster');
    expect(uncorroborated.hazards.length).toBeGreaterThan(0);
    expect(uncorroborated.hazards.every((h) => !h.corroboratedByTelemetry)).toBe(true);

    const corroborated = extractSignalsDeterministically({
      rawText: 'Location: Silk Board Underpass. Eyewitness reports flooded near Silk Board Underpass.',
      voiceTranscript: '',
      telemetryFeed: 'Traffic authority sensor alert: Silk Board Underpass flooded with 1.2m standing water.',
      attachments: [],
    });

    expect(corroborated.hazards.some((h) => h.corroboratedByTelemetry)).toBe(true);
  });
});
