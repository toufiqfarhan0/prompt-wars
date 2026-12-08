import { describe, expect, it } from 'vitest';
import {
  compileFhirR4Bundle,
  compileOasisCapAlert,
  compileSystemPayloads,
} from './adapters.js';
import { extractSignalsDeterministically } from './fallbackExtractor.js';
import { evaluateSafetyGate } from './safetyGate.js';
import { PRESET_SCENARIOS } from './scenarios.js';
import type { ExtractedSignalBundle, VerificationResult } from './types.js';

describe('HL7 FHIR R4 & OASIS CAP v1.2 Adapters', () => {
  it('compiles FHIR R4 Observation, DetectedIssue, stopped MedicationRequest, and Task resources', () => {
    const extracted = extractSignalsDeterministically(PRESET_SCENARIOS[0].bundle);
    const result = evaluateSafetyGate(extracted, {
      engineMode: 'deterministic-fallback',
      latencyMs: 3,
      packetId: 'PKT-FHIR-01',
      generatedAt: '2026-12-08T10:15:30.500Z',
    });

    const bundle = compileFhirR4Bundle(extracted, result);
    expect(bundle.resourceType).toBe('Bundle');
    expect(bundle.type).toBe('collection');

    const resourceTypes = bundle.entry.map((entry) => entry.resource.resourceType);
    expect(resourceTypes).toContain('Patient');
    expect(resourceTypes).toContain('Observation');
    expect(resourceTypes).toContain('DetectedIssue');
    expect(resourceTypes).toContain('MedicationRequest');
    expect(resourceTypes).toContain('Task');

    const hrObs = bundle.entry.find((e) => e.fullUrl === 'urn:uuid:obs-hr');
    expect(hrObs?.resource).toMatchObject({
      resourceType: 'Observation',
      code: { coding: [{ system: 'http://loinc.org', code: '8867-4', display: 'Heart rate' }] },
      subject: { reference: 'urn:uuid:patient-pkt-fhir-01' },
    });

    const stoppedMed = bundle.entry.find((e) => e.resource.resourceType === 'MedicationRequest');
    expect(stoppedMed?.resource).toMatchObject({
      status: 'stopped',
      intent: 'proposal',
    });
  });

  it('escapes XML entities, strips illegal control characters, and formats CAP +00:00 timestamps', () => {
    const extracted: ExtractedSignalBundle = {
      domain: 'disaster',
      summary: 'Flood <bridge> & "highway" Alert \u0007',
      location: 'Sector 4 & <North> Bridge',
      allergies: [],
      activeMedications: [],
      proposedOrders: [],
      conditions: [],
      vitals: {},
      hazards: [
        {
          type: 'flood',
          corridor: 'NH-48',
          corroboratedByTelemetry: true,
          sourceExcerpt: 'IMD red alert',
        },
      ],
      proposedRoutes: [],
      missingCriticalFields: [],
      facts: [],
      candidateActions: [
        {
          id: 'act-1',
          role: 'DISPATCH',
          title: 'Deploy & <Coordinate> Boat',
          detail: 'Dispatch rescue <unit> & "team"',
          priority: 1,
          sourceRef: 'IMD red alert',
        },
      ],
    };

    const result: VerificationResult = {
      packetId: 'PKT-<CAP>&01',
      domain: 'disaster',
      severity: 'P1_CRITICAL',
      safetyStatus: 'VERIFIED',
      summary: extracted.summary,
      location: extracted.location,
      engineMode: 'deterministic-fallback',
      generatedAt: '2026-12-08T10:15:30.500Z',
      responderScript: 'Dispatch rescue <team> & "support" immediately.',
      verifiedActions: [
        {
          ...extracted.candidateActions[0],
          status: 'VERIFIED',
          completed: false,
        },
      ],
      blockedActions: [],
      needsConfirmation: [],
      findings: [],
      facts: [],
      metrics: {
        verifiedCount: 1,
        blockedCount: 0,
        confirmationCount: 0,
        latencyMs: 2,
      },
    };

    const { capAlert, capXml } = compileOasisCapAlert(extracted, result);
    expect(capAlert.scope).toBe('Public');
    expect(capAlert.sent).toBe('2026-12-08T10:15:30+00:00');
    expect(capXml).toContain('<scope>Public</scope>');
    expect(capXml).toContain('<sent>2026-12-08T10:15:30+00:00</sent>');
    expect(capXml).toContain('&lt;bridge&gt; &amp; &quot;highway&quot; Alert');
    expect(capXml).not.toContain('\u0007');

    const medicalCombined = compileSystemPayloads(
      { ...extracted, domain: 'medical' },
      { ...result, domain: 'medical' }
    );
    expect(medicalCombined.capAlert.scope).toBe('Restricted');
    expect(medicalCombined.capXml).toContain('<scope>Restricted</scope>');
  });
});
