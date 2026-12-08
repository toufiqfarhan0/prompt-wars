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

  it('rejects oversized text combined with attachment extractedText as PAYLOAD_TOO_LARGE', () => {
    expect(() =>
      assertValidSignalBundle({
        rawText: 'a'.repeat(60_000),
        voiceTranscript: '',
        telemetryFeed: '',
        attachments: [
          {
            id: 'att-big',
            name: 'big.txt',
            mimeType: 'text/plain',
            sizeBytes: 50_000,
            kind: 'document',
            extractedText: 'b'.repeat(50_000),
          },
        ],
      })
    ).toThrowError(/exceed/i);
  });

  it('planted case: blocks Amoxicillin-Clavulanate against Penicillin anaphylaxis and NSAID + Warfarin bleed risk', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'er-allergy-stack')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(extracted.patientName).toBe('Ramesh Kulkarni');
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
    const patientRes = payloads.fhirBundle.entry.find((e) => e.resource.resourceType === 'Patient');
    expect((patientRes?.resource.name as Array<{ text: string }>)[0].text).toBe('Ramesh Kulkarni');
    expect(payloads.fhirBundle.entry.some((e) => e.resource.resourceType === 'DetectedIssue')).toBe(true);
    expect(payloads.fhirBundle.entry.some((e) => e.resource.id === 'obs-hr')).toBe(true);
    expect(payloads.fhirBundle.entry.some((e) => e.resource.resourceType === 'MedicationRequest')).toBe(true);
    expect(payloads.capAlert.scope).toBe('Restricted');
    expect(payloads.capXml).toContain('<severity>Extreme</severity>');
    expect(payloads.capXml).toMatch(/<sent>[^Z]+\+00:00<\/sent>/);
  });

  it('blocks dosage-omitted candidate action ("Give Amoxicillin IV") and bidirectional NSAID+Anticoagulant orders', () => {
    const result = evaluateSafetyGate(
      {
        domain: 'medical',
        summary: 'Dosage-omitted allergy and anticoagulation test',
        location: 'ER Bay 1',
        allergies: ['Penicillin'],
        activeMedications: ['Aspirin 75mg'],
        proposedOrders: ['Amoxicillin-Clavulanate 625mg', 'Warfarin 5mg'],
        conditions: [],
        vitals: {},
        hazards: [],
        proposedRoutes: [],
        missingCriticalFields: [],
        facts: [],
        candidateActions: [
          {
            id: 'ACT-IV',
            title: 'Give Amoxicillin IV immediately',
            detail: 'Alternative antibiotic administration',
            role: 'CLINICIAN',
            priority: 1,
            sourceRef: 'order:amox',
          },
          {
            id: 'ACT-WARF',
            title: 'Start Warfarin loading dose',
            detail: 'Initiate anticoagulation',
            role: 'CLINICIAN',
            priority: 2,
            sourceRef: 'order:warf',
          },
        ],
      },
      { engineMode: 'deterministic-fallback' }
    );

    expect(result.blockedActions.map((b) => b.id)).toContain('ACT-IV');
    expect(result.blockedActions.map((b) => b.id)).toContain('ACT-WARF');
  });

  it('planted case: blocks flooded underpass, passes elevated flyover, and flags uncorroborated Electronic City rumor only', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'monsoon-flood-pileup')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'ROUTE_HAZARD_BLOCKED')).toBe(true);
    expect(result.findings.filter((f) => f.code === 'UNCORROBORATED_RUMOR')).toHaveLength(1);
    expect(result.blockedActions.some((b) => /underpass/i.test(b.title))).toBe(true);
    expect(result.needsConfirmation).toHaveLength(1);

    const payloads = compileSystemPayloads(extracted, result);
    expect(payloads.capAlert.scope).toBe('Public');
  });

  it('distinguishes Silk Board Flyover from Silk Board Underpass without false route blocking', () => {
    const result = evaluateSafetyGate(
      {
        domain: 'disaster',
        summary: 'Elevated flyover dispatch test',
        location: 'Silk Board',
        allergies: [],
        activeMedications: [],
        proposedOrders: [],
        conditions: [],
        vitals: {},
        hazards: [
          {
            type: 'Flooded underpass',
            corridor: 'Silk Board Underpass',
            corroboratedByTelemetry: true,
            sourceExcerpt: 'Silk Board Underpass flooded',
          },
        ],
        proposedRoutes: [
          {
            origin: 'Base',
            destination: 'Hospital',
            corridor: 'Silk Board Flyover',
          },
        ],
        missingCriticalFields: [],
        facts: [],
        candidateActions: [
          {
            id: 'ACT-FLY',
            title: 'Send ambulance via Silk Board Flyover',
            detail: 'Elevated arterial route',
            role: 'EMS',
            priority: 1,
            sourceRef: 'route:flyover',
          },
        ],
      },
      { engineMode: 'deterministic-fallback' }
    );

    expect(result.findings.some((f) => f.code === 'ROUTE_HAZARD_BLOCKED')).toBe(false);
    expect(result.blockedActions).toHaveLength(0);
    expect(result.verifiedActions.some((a) => a.id === 'ACT-FLY')).toBe(true);
  });

  it('planted case: blocks Lisinopril in 34w pregnancy and detects severe preeclampsia BP 164/112', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'rural-maternal-referral')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'PREGNANCY_TERATOGEN_CONFLICT')).toBe(true);
    expect(result.findings.some((f) => f.code === 'CRITICAL_VITAL_THRESHOLD')).toBe(true);
  });

  it('planted case: flags contaminated cough syrup batch and blocks unweighed pediatric Ibuprofen dosing', () => {
    const scenario = PRESET_SCENARIOS.find((s) => s.id === 'contaminated-lot-recall')!;
    const extracted = extractSignalsDeterministically(scenario.bundle);
    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });

    expect(result.severity).toBe('P1_CRITICAL');
    expect(result.findings.some((f) => f.code === 'CONTAMINATED_LOT_RECALL')).toBe(true);
    expect(result.findings.some((f) => f.code === 'PEDIATRIC_WEIGHT_MISSING')).toBe(true);
    expect(result.blockedActions.some((b) => /ibuprofen/i.test(b.title))).toBe(true);
  });

  it('control case: clean input and negated allergy statement yield zero safety blocks and VERIFIED status', () => {
    const extracted = extractSignalsDeterministically({
      ...CLEAN_CONTROL_SCENARIO,
      rawText: `${CLEAN_CONTROL_SCENARIO.rawText}\nPatient denies penicillin allergy.`,
    });
    expect(extracted.allergies).toHaveLength(0);
    expect(extracted.proposedOrders.some((o) => /paracetamol/i.test(o))).toBe(true);

    const result = evaluateSafetyGate(extracted, { engineMode: 'deterministic-fallback' });
    expect(result.safetyStatus).toBe('VERIFIED');
    expect(result.severity).toBe('P3_STANDARD');
    expect(result.findings).toHaveLength(0);
    expect(result.blockedActions).toHaveLength(0);
    expect(result.verifiedActions.length).toBeGreaterThan(0);
  });
});
