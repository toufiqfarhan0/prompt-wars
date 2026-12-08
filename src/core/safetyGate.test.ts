import { describe, expect, it } from 'vitest';
import { compileSystemPayloads } from './adapters.js';
import { extractSignalsDeterministically } from './fallbackExtractor.js';
import {
  SignalValidationError,
  assertValidSignalBundle,
  evaluateSafetyGate,
} from './safetyGate.js';
import { CLEAN_CONTROL_SCENARIO, PRESET_SCENARIOS } from './scenarios.js';

describe('Relay Core Safety & Verification Gate', () => {
  it('rejects completely empty signal bundles with EMPTY_SIGNAL_BUNDLE', () => {
    expect(() =>
      assertValidSignalBundle({
        rawText: '   ',
        voiceTranscript: '',
        telemetryFeed: '',
        attachments: [],
      })
    ).toThrowError(SignalValidationError);
  });

  it('planted case: blocks Amoxicillin-Clavulanate against Penicillin anaphylaxis and NSAID + Warfarin bleed risk', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'er-allergy-stack')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.safetyStatus).toBe('CONTRADICTION_DETECTED');
    expect(result.findings.some((f) => f.code === 'DRUG_ALLERGY_CONFLICT')).toBe(true);
    expect(result.findings.some((f) => f.code === 'DRUG_INTERACTION_BLEED_RISK')).toBe(true);
    expect(result.blockedActions.length).toBeGreaterThan(0);

    // Disjointness invariant: blockedActions and verifiedActions never share an ID
    const verifiedIds = new Set(result.verifiedActions.map((a) => a.id));
    for (const blocked of result.blockedActions) {
      expect(verifiedIds.has(blocked.id)).toBe(false);
    }

    const payloads = compileSystemPayloads(extracted, result);
    expect(payloads.fhirBundle.resourceType).toBe('Bundle');
    expect(
      payloads.fhirBundle.entry.some((e) => e.resource.resourceType === 'DetectedIssue')
    ).toBe(true);
    expect(payloads.capXml).toContain('<severity>Extreme</severity>');
  });

  it('planted case: blocks flooded ambulance corridor and flags uncorroborated bridge collapse rumor', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'monsoon-flood-pileup')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'ROUTE_HAZARD_BLOCKED')).toBe(true);
    expect(result.findings.some((f) => f.code === 'UNCORROBORATED_RUMOR')).toBe(true);
    expect(result.blockedActions.some((b) => /underpass/i.test(b.title))).toBe(true);
    expect(result.needsConfirmation.length).toBeGreaterThan(0);
  });

  it('planted case: blocks Lisinopril in 34w pregnancy and detects severe preeclampsia BP 164/112', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'rural-maternal-referral')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'PREGNANCY_TERATOGEN_CONFLICT')).toBe(true);
    expect(result.findings.some((f) => f.code === 'CRITICAL_VITAL_THRESHOLD')).toBe(true);
  });

  it('planted case: flags contaminated cough syrup batch and missing pediatric weight', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'contaminated-lot-recall')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'CONTAMINATED_LOT_RECALL')).toBe(true);
    expect(result.findings.some((f) => f.code === 'PEDIATRIC_WEIGHT_MISSING')).toBe(true);
  });

  it('control case: clean non-conflicting input yields zero safety blocks and VERIFIED status', () => {
    const extracted = extractSignalsDeterministically(CLEAN_CONTROL_SCENARIO);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.safetyStatus).toBe('VERIFIED');
    expect(result.severity).toBe('P3_STANDARD');
    expect(result.findings).toHaveLength(0);
    expect(result.blockedActions).toHaveLength(0);
    expect(result.verifiedActions.length).toBeGreaterThan(0);
  });
});
