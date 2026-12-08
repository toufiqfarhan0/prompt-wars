import type {
  CompiledSystemPayloads,
  ExtractedSignalBundle,
  FhirR4Bundle,
  OasisCapAlert,
  VerificationResult,
} from './types.js';

function escapeXml(value: string): string {
  // Strip XML 1.0 illegal ASCII control characters before escaping entities
  // eslint-disable-next-line no-control-regex
  const clean = value.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function toCapDateTime(isoTimestamp: string): string {
  // OASIS CAP v1.2 XSD dateTime requires explicit numeric timezone offset (+00:00, not Z)
  const parsed = new Date(isoTimestamp);
  const safeIso = Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
  return safeIso.replace(/\.\d{3}Z$/, '+00:00').replace(/Z$/, '+00:00');
}

export function compileFhirR4Bundle(
  extracted: ExtractedSignalBundle,
  result: VerificationResult
): FhirR4Bundle {
  const entries: FhirR4Bundle['entry'] = [];
  const patientId = `patient-${result.packetId.toLowerCase()}`;
  const patientFullUrl = `urn:uuid:${patientId}`;

  entries.push({
    fullUrl: patientFullUrl,
    resource: {
      resourceType: 'Patient',
      id: patientId,
      name: [{ text: extracted.patientName || 'Unidentified Subject / Civic Incident' }],
      address: extracted.location ? [{ text: extracted.location }] : [],
    },
  });

  extracted.allergies.forEach((allergy, idx) => {
    entries.push({
      fullUrl: `urn:uuid:allergy-${idx + 1}`,
      resource: {
        resourceType: 'AllergyIntolerance',
        id: `allergy-${idx + 1}`,
        clinicalStatus: {
          coding: [
            {
              system: 'http://terminology.hl7.org/CodeSystem/allergyintolerance-clinical',
              code: 'active',
            },
          ],
        },
        criticality: 'high',
        code: { text: allergy },
        patient: { reference: patientFullUrl },
      },
    });
  });

  extracted.activeMedications.forEach((med, idx) => {
    entries.push({
      fullUrl: `urn:uuid:med-active-${idx + 1}`,
      resource: {
        resourceType: 'MedicationStatement',
        id: `med-active-${idx + 1}`,
        status: 'active',
        medicationCodeableConcept: { text: med },
        subject: { reference: patientFullUrl },
      },
    });
  });

  extracted.conditions.forEach((cond, idx) => {
    entries.push({
      fullUrl: `urn:uuid:condition-${idx + 1}`,
      resource: {
        resourceType: 'Condition',
        id: `condition-${idx + 1}`,
        clinicalStatus: {
          coding: [
            {
              system: 'http://terminology.hl7.org/CodeSystem/condition-clinical',
              code: 'active',
            },
          ],
        },
        code: { text: cond },
        subject: { reference: patientFullUrl },
      },
    });
  });

  if (extracted.vitals.systolicBp !== undefined && extracted.vitals.diastolicBp !== undefined) {
    entries.push({
      fullUrl: 'urn:uuid:obs-bp',
      resource: {
        resourceType: 'Observation',
        id: 'obs-bp',
        status: 'final',
        code: { text: 'Blood Pressure' },
        subject: { reference: patientFullUrl },
        component: [
          {
            code: { text: 'Systolic' },
            valueQuantity: { value: extracted.vitals.systolicBp, unit: 'mmHg' },
          },
          {
            code: { text: 'Diastolic' },
            valueQuantity: { value: extracted.vitals.diastolicBp, unit: 'mmHg' },
          },
        ],
      },
    });
  }

  if (extracted.vitals.spo2Percent !== undefined) {
    entries.push({
      fullUrl: 'urn:uuid:obs-spo2',
      resource: {
        resourceType: 'Observation',
        id: 'obs-spo2',
        status: 'final',
        code: { text: 'Oxygen Saturation (SpO2)' },
        subject: { reference: patientFullUrl },
        valueQuantity: { value: extracted.vitals.spo2Percent, unit: '%' },
      },
    });
  }

  if (extracted.vitals.heartRateBpm !== undefined) {
    entries.push({
      fullUrl: 'urn:uuid:obs-hr',
      resource: {
        resourceType: 'Observation',
        id: 'obs-hr',
        status: 'final',
        code: {
          coding: [{ system: 'http://loinc.org', code: '8867-4', display: 'Heart rate' }],
          text: 'Heart Rate',
        },
        subject: { reference: patientFullUrl },
        valueQuantity: { value: extracted.vitals.heartRateBpm, unit: 'beats/min' },
      },
    });
  }

  result.findings.forEach((finding, idx) => {
    entries.push({
      fullUrl: `urn:uuid:detected-issue-${idx + 1}`,
      resource: {
        resourceType: 'DetectedIssue',
        id: `detected-issue-${idx + 1}`,
        status: 'final',
        severity: finding.severity === 'BLOCKER' ? 'high' : 'moderate',
        code: { text: finding.code },
        detail: finding.rationale,
        mitigation: [{ action: { text: finding.remediation } }],
        patient: { reference: patientFullUrl },
      },
    });
  });

  result.blockedActions.forEach((blocked, idx) => {
    entries.push({
      fullUrl: `urn:uuid:blocked-request-${idx + 1}`,
      resource: {
        resourceType: 'MedicationRequest',
        id: `blocked-request-${idx + 1}`,
        status: 'stopped',
        intent: 'proposal',
        medicationCodeableConcept: { text: blocked.title },
        subject: { reference: patientFullUrl },
        statusReason: { text: blocked.blockReason || 'Blocked by Relay safety gate' },
      },
    });
  });

  result.verifiedActions.forEach((action, idx) => {
    entries.push({
      fullUrl: `urn:uuid:verified-task-${idx + 1}`,
      resource: {
        resourceType: 'Task',
        id: `verified-task-${idx + 1}`,
        status: 'requested',
        intent: 'order',
        priority: result.severity === 'P1_CRITICAL' ? 'stat' : 'urgent',
        description: `[${action.role}] ${action.title}: ${action.detail}`,
        for: { reference: patientFullUrl },
      },
    });
  });

  return {
    resourceType: 'Bundle',
    id: `bundle-${result.packetId.toLowerCase()}`,
    type: 'collection',
    timestamp: result.generatedAt,
    entry: entries,
  };
}

export function compileOasisCapAlert(
  extracted: ExtractedSignalBundle,
  result: VerificationResult
): { capAlert: OasisCapAlert; capXml: string } {
  const categoryMap: Record<ExtractedSignalBundle['domain'], OasisCapAlert['info']['category']> = {
    medical: 'Health',
    maternal: 'Health',
    disaster: 'Rescue',
    civic: 'Safety',
  };

  const severityMap: Record<VerificationResult['severity'], OasisCapAlert['info']['severity']> = {
    P1_CRITICAL: 'Extreme',
    P2_URGENT: 'Severe',
    P3_STANDARD: 'Moderate',
  };

  const urgencyMap: Record<VerificationResult['severity'], OasisCapAlert['info']['urgency']> = {
    P1_CRITICAL: 'Immediate',
    P2_URGENT: 'Immediate',
    P3_STANDARD: 'Expected',
  };

  const certainty: OasisCapAlert['info']['certainty'] =
    result.safetyStatus === 'NEEDS_HUMAN_CHECK' ? 'Possible' : 'Observed';

  const scope: OasisCapAlert['scope'] =
    extracted.domain === 'medical' || extracted.domain === 'maternal' ? 'Restricted' : 'Public';

  const instructionLines = result.verifiedActions
    .slice(0, 4)
    .map((a, i) => `${i + 1}. [${a.role}] ${a.title}: ${a.detail}`);

  const sentFormatted = toCapDateTime(result.generatedAt);

  const capAlert: OasisCapAlert = {
    identifier: result.packetId,
    sender: 'relay-triage-bridge@local.dispatch',
    sent: sentFormatted,
    status: 'Actual',
    msgType: 'Alert',
    scope,
    info: {
      category: categoryMap[extracted.domain],
      event: `${extracted.domain.toUpperCase()} ${result.severity}`,
      urgency: urgencyMap[result.severity],
      severity: severityMap[result.severity],
      certainty,
      headline: `${result.severity} | ${result.summary}`,
      description: `${result.responderScript}${
        result.blockedActions.length > 0
          ? ` Blocked unsafe actions: ${result.blockedActions.map((b) => b.title).join('; ')}.`
          : ''
      }`,
      instruction: instructionLines.join('\n'),
      area: {
        areaDesc: extracted.location || 'Unspecified Incident Perimeter',
      },
      parameter: [
        { valueName: 'SafetyGateStatus', value: result.safetyStatus },
        { valueName: 'EngineMode', value: result.engineMode },
        { valueName: 'BlockedCount', value: String(result.metrics.blockedCount) },
        { valueName: 'VerifiedCount', value: String(result.metrics.verifiedCount) },
      ],
    },
  };

  const capXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">',
    `  <identifier>${escapeXml(capAlert.identifier)}</identifier>`,
    `  <sender>${escapeXml(capAlert.sender)}</sender>`,
    `  <sent>${escapeXml(capAlert.sent)}</sent>`,
    `  <status>${capAlert.status}</status>`,
    `  <msgType>${capAlert.msgType}</msgType>`,
    `  <scope>${capAlert.scope}</scope>`,
    '  <info>',
    `    <category>${capAlert.info.category}</category>`,
    `    <event>${escapeXml(capAlert.info.event)}</event>`,
    `    <urgency>${capAlert.info.urgency}</urgency>`,
    `    <severity>${capAlert.info.severity}</severity>`,
    `    <certainty>${capAlert.info.certainty}</certainty>`,
    `    <headline>${escapeXml(capAlert.info.headline)}</headline>`,
    `    <description>${escapeXml(capAlert.info.description)}</description>`,
    `    <instruction>${escapeXml(capAlert.info.instruction)}</instruction>`,
    ...capAlert.info.parameter.map(
      (p) =>
        `    <parameter><valueName>${escapeXml(p.valueName)}</valueName><value>${escapeXml(p.value)}</value></parameter>`
    ),
    '    <area>',
    `      <areaDesc>${escapeXml(capAlert.info.area.areaDesc)}</areaDesc>`,
    '    </area>',
    '  </info>',
    '</alert>',
  ].join('\n');

  return { capAlert, capXml };
}

export function compileSystemPayloads(
  extracted: ExtractedSignalBundle,
  result: VerificationResult
): CompiledSystemPayloads {
  const fhirBundle = compileFhirR4Bundle(extracted, result);
  const { capAlert, capXml } = compileOasisCapAlert(extracted, result);
  return { fhirBundle, capAlert, capXml };
}
