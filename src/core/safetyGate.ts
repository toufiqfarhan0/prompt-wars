import type {
  ActionRole,
  DomainVertical,
  EngineMode,
  ExtractedSignalBundle,
  SafetyFinding,
  SeverityLevel,
  SignalBundle,
  VerificationResult,
  VerificationStatus,
  VerifiedAction,
} from './types.js';

/** Validation error raised when an input signal bundle violates size or emptiness bounds. */
export class SignalValidationError extends Error {
  readonly code: 'EMPTY_SIGNAL_BUNDLE' | 'PAYLOAD_TOO_LARGE';

  constructor(code: 'EMPTY_SIGNAL_BUNDLE' | 'PAYLOAD_TOO_LARGE', message: string) {
    super(message);
    this.name = 'SignalValidationError';
    this.code = code;
  }
}

const MAX_TOTAL_TEXT_CHARS = 100_000;

const PENICILLIN_CLASS = [
  'penicillin',
  'pcn',
  'amoxicillin',
  'amoxicillin-clavulanate',
  'augmentin',
  'ampicillin',
  'piperacillin',
] as const;

const SULFA_CLASS = ['sulfa', 'sulfonamide', 'sulfamethoxazole', 'bactrim', 'tmp-smx'] as const;
const NSAID_CLASS = ['nsaid', 'aspirin', 'ibuprofen', 'naproxen', 'ketorolac', 'diclofenac'] as const;
const ANTICOAGULANT_CLASS = ['warfarin', 'coumadin', 'apixaban', 'rivaroxaban', 'heparin', 'enoxaparin'] as const;
const TERATOGEN_CLASS = ['lisinopril', 'enalapril', 'ramipril', 'warfarin', 'isotretinoin', 'methotrexate'] as const;
const CORRIDOR_TYPE_WORDS = ['underpass', 'flyover', 'highway', 'bridge', 'tunnel'] as const;

const DRUG_CLASSES = [
  PENICILLIN_CLASS,
  SULFA_CLASS,
  NSAID_CLASS,
  ANTICOAGULANT_CLASS,
  TERATOGEN_CLASS,
] as const;

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

function matchesClass(item: string, vocab: readonly string[]): boolean {
  const norm = normalizeToken(item);
  return vocab.some((term) => norm.includes(term));
}

function extractOrderMatchKeys(order: string): string[] {
  const norm = normalizeToken(order);
  const keys = new Set<string>([norm]);
  const stem = norm
    .replace(/\b\d+(?:\.\d+)?\s*(?:mg|mcg|g|ml|iu)\b/gi, '')
    .replace(/\b(?:iv|po|im|bd|od|tid|qid|prn|sos|daily|stat)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (stem.length >= 4) keys.add(stem);
  for (const token of stem.split(/[^a-z0-9]+/)) {
    if (token.length >= 5) keys.add(token);
  }
  for (const vocab of DRUG_CLASSES) {
    if (matchesClass(norm, vocab)) {
      for (const term of vocab) {
        if (norm.includes(term) && term.length >= 4) keys.add(term);
      }
    }
  }
  return Array.from(keys);
}

function corridorTokens(corridor: string): string[] {
  return normalizeToken(corridor)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4 && token !== 'road' && token !== 'route' && token !== 'near');
}

/** Determines whether two corridor descriptions refer to the same physical segment. */
export function corridorsOverlap(a: string, b: string): boolean {
  const normA = normalizeToken(a);
  const normB = normalizeToken(b);
  if (!normA || !normB) return false;

  const typesA = CORRIDOR_TYPE_WORDS.filter((w) => normA.includes(w));
  const typesB = CORRIDOR_TYPE_WORDS.filter((w) => normB.includes(w));
  if (typesA.length > 0 && typesB.length > 0 && !typesA.some((t) => typesB.includes(t))) {
    return false;
  }

  if (normA.includes(normB) || normB.includes(normA)) return true;
  const tokensA = corridorTokens(a);
  const tokensB = new Set(corridorTokens(b));
  const shared = tokensA.filter((t) => tokensB.has(t));
  return shared.length >= 2 || (shared.length === 1 && shared[0].length >= 6);
}

/** Validates that a SignalBundle contains non-empty input and stays within size limits. */
export function assertValidSignalBundle(bundle: SignalBundle): void {
  const attachmentTextLen = (bundle.attachments ?? []).reduce(
    (sum, att) => sum + (att.extractedText?.trim().length ?? 0),
    0
  );
  const combinedLength =
    (bundle.rawText?.trim().length ?? 0) +
    (bundle.voiceTranscript?.trim().length ?? 0) +
    (bundle.telemetryFeed?.trim().length ?? 0) +
    attachmentTextLen;

  if (combinedLength === 0 && (!bundle.attachments || bundle.attachments.length === 0)) {
    throw new SignalValidationError(
      'EMPTY_SIGNAL_BUNDLE',
      'Provide at least one unstructured signal (text, voice transcript, telemetry, or attachment).'
    );
  }
  if (combinedLength > MAX_TOTAL_TEXT_CHARS) {
    throw new SignalValidationError(
      'PAYLOAD_TOO_LARGE',
      `Combined text signals exceed ${MAX_TOTAL_TEXT_CHARS} characters.`
    );
  }
}

function checkDrugAllergies(
  extracted: ExtractedSignalBundle,
  addBlockedOrder: (drug: string) => void,
  findings: SafetyFinding[]
): void {
  for (const allergy of extracted.allergies) {
    for (const order of extracted.proposedOrders) {
      const conflict =
        (matchesClass(allergy, PENICILLIN_CLASS) && matchesClass(order, PENICILLIN_CLASS)) ||
        (matchesClass(allergy, SULFA_CLASS) && matchesClass(order, SULFA_CLASS)) ||
        (matchesClass(allergy, NSAID_CLASS) && matchesClass(order, NSAID_CLASS)) ||
        normalizeToken(allergy) === normalizeToken(order);

      if (!conflict) continue;
      addBlockedOrder(order);
      findings.push({
        id: `FIND-ALLERGY-${findings.length + 1}`,
        code: 'DRUG_ALLERGY_CONFLICT',
        severity: 'BLOCKER',
        title: `Contraindicated order blocked: ${order}`,
        rationale: `Proposed medication "${order}" cross-reacts with documented allergy "${allergy}". Administration risks anaphylaxis.`,
        conflictingItems: [order, allergy],
        remediation: `Hold ${order} immediately and substitute a non-cross-reactive regimen after clinician review.`,
        sourceRef: `allergy:${allergy} vs order:${order}`,
      });
    }
  }
}

function checkBleedInteractions(
  extracted: ExtractedSignalBundle,
  addBlockedOrder: (drug: string) => void,
  findings: SafetyFinding[]
): void {
  const proposedCoags = extracted.proposedOrders.filter((m) => matchesClass(m, ANTICOAGULANT_CLASS));
  const proposedNsaids = extracted.proposedOrders.filter((m) => matchesClass(m, NSAID_CLASS));
  const allCoags = [...proposedCoags, ...extracted.activeMedications.filter((m) => matchesClass(m, ANTICOAGULANT_CLASS))];
  const allNsaids = [...proposedNsaids, ...extracted.activeMedications.filter((m) => matchesClass(m, NSAID_CLASS))];
  if (allCoags.length === 0 || allNsaids.length === 0) return;

  for (const med of [...proposedNsaids, ...proposedCoags]) addBlockedOrder(med);
  const hasBleed = extracted.conditions.some((c) => /bleed|hemorrhage|ulcer|melena/i.test(c));
  const coag = allCoags[0];
  const nsaid = allNsaids[0];

  findings.push({
    id: `FIND-BLEED-${findings.length + 1}`,
    code: 'DRUG_INTERACTION_BLEED_RISK',
    severity: hasBleed ? 'BLOCKER' : 'WARNING',
    title: `Major hemorrhage interaction: ${nsaid} + ${coag}`,
    rationale: `Concurrent ${nsaid} with anticoagulant ${coag} elevates acute bleeding risk.`,
    conflictingItems: [nsaid, coag],
    remediation: `Hold ${proposedCoags.length > 0 ? coag : nsaid} until a physician reviews the coagulation panel.`,
    sourceRef: `med:${coag} + med:${nsaid}`,
  });
}

function checkPregnancyAndRenal(
  extracted: ExtractedSignalBundle,
  addBlockedOrder: (drug: string) => void,
  findings: SafetyFinding[]
): void {
  const isPregnant =
    (extracted.vitals.gestationWeeks !== undefined && extracted.vitals.gestationWeeks > 0) ||
    extracted.conditions.some((c) => /pregnan|gestation|eclampsia|obstetric/i.test(c));

  if (isPregnant) {
    for (const med of [...extracted.proposedOrders, ...extracted.activeMedications]) {
      if (!matchesClass(med, TERATOGEN_CLASS)) continue;
      addBlockedOrder(med);
      findings.push({
        id: `FIND-PREG-${findings.length + 1}`,
        code: 'PREGNANCY_TERATOGEN_CONFLICT',
        severity: 'BLOCKER',
        title: `Pregnancy contraindication: ${med}`,
        rationale: `${med} is contraindicated during pregnancy/gestation due to fetal toxicity risk.`,
        conflictingItems: [med, 'Pregnancy / Gestation'],
        remediation: `Discontinue ${med} and transition to pregnancy-safe obstetric protocol (labetalol/nifedipine/MgSO4 as indicated).`,
        sourceRef: `pregnancy + med:${med}`,
      });
    }
  }

  const hasRenal = extracted.conditions.some((c) => /renal|kidney|ckd|contrast|egfr/i.test(c));
  const metforminMed = [...extracted.proposedOrders, ...extracted.activeMedications].find((m) =>
    /metformin/i.test(m)
  );
  if (hasRenal && metforminMed) {
    if (extracted.proposedOrders.some((m) => /metformin/i.test(m))) addBlockedOrder(metforminMed);
    findings.push({
      id: `FIND-RENAL-${findings.length + 1}`,
      code: 'RENAL_METFORMIN_CONTRAINDICATION',
      severity: 'WARNING',
      title: 'Hold Metformin for renal/contrast safety',
      rationale: 'Metformin combined with renal impairment or iodinated contrast risks lactic acidosis.',
      conflictingItems: [metforminMed, 'Renal impairment / Contrast'],
      remediation: 'Hold Metformin 48h and check serum creatinine before restarting.',
      sourceRef: `renal + med:${metforminMed}`,
    });
  }
}

function checkPediatricAndVitals(
  extracted: ExtractedSignalBundle,
  addBlockedOrder: (drug: string) => void,
  findings: SafetyFinding[],
  needsConfirmation: Set<string>
): void {
  const { ageYears, weightKg, systolicBp, diastolicBp, spo2Percent, heartRateBpm } = extracted.vitals;

  if (ageYears !== undefined && ageYears < 12 && weightKg === undefined && extracted.proposedOrders.length > 0) {
    for (const order of extracted.proposedOrders) addBlockedOrder(order);
    const msg = 'Pediatric patient weight (kg) missing for weight-based medication dosing';
    needsConfirmation.add(msg);
    findings.push({
      id: `FIND-PED-${findings.length + 1}`,
      code: 'PEDIATRIC_WEIGHT_MISSING',
      severity: 'BLOCKER',
      title: 'Pediatric dosing blocked pending weight (kg)',
      rationale: msg,
      conflictingItems: [`Age ${ageYears}y`, 'Missing weight (kg)'],
      remediation: 'Obtain measured patient weight in kg before administering any proposed pediatric medication.',
      sourceRef: 'vitals:ageYears without weightKg',
    });
  }

  const severeBp = (systolicBp !== undefined && systolicBp >= 160) || (diastolicBp !== undefined && diastolicBp >= 110);
  const hypoxia = spo2Percent !== undefined && spo2Percent < 90;
  const extremeHr = heartRateBpm !== undefined && (heartRateBpm > 130 || heartRateBpm < 45);
  if (!severeBp && !hypoxia && !extremeHr) return;

  const details: string[] = [];
  if (severeBp) details.push(`BP ${systolicBp ?? '?'}/${diastolicBp ?? '?'} mmHg`);
  if (hypoxia) details.push(`SpO2 ${spo2Percent}%`);
  if (extremeHr) details.push(`HR ${heartRateBpm} bpm`);

  findings.push({
    id: `FIND-VITAL-${findings.length + 1}`,
    code: 'CRITICAL_VITAL_THRESHOLD',
    severity: 'BLOCKER',
    title: `Critical physiological threshold breached (${details.join(', ')})`,
    rationale: 'Measured vitals cross immediate life-threat thresholds requiring P1 emergency intervention.',
    conflictingItems: [details.join(', '), 'Safe baseline threshold'],
    remediation: 'Trigger immediate P1 emergency stabilization and priority transport.',
    sourceRef: `vitals:${details.join('|')}`,
  });
}

function checkRoutesAndHazards(
  extracted: ExtractedSignalBundle,
  blockedCorridors: string[],
  findings: SafetyFinding[],
  needsConfirmation: Set<string>
): void {
  for (const hazard of extracted.hazards) {
    if (/recall|contaminat|batch|lot/i.test(hazard.type)) {
      findings.push({
        id: `FIND-RECALL-${findings.length + 1}`,
        code: 'CONTAMINATED_LOT_RECALL',
        severity: 'BLOCKER',
        title: `Active lot/contamination hazard: ${hazard.type}`,
        rationale: `Input matches active hazard/recall signal at ${hazard.corridor}: ${hazard.sourceExcerpt}`,
        conflictingItems: [hazard.type, hazard.corridor],
        remediation:
          'Quarantine product immediately, stop consumption, and escalate to poison control / civic authority.',
        sourceRef: hazard.sourceExcerpt,
      });
    }

    if (!hazard.corroboratedByTelemetry) {
      needsConfirmation.add(`Corroborate unverified field report: ${hazard.type} near ${hazard.corridor}`);
      findings.push({
        id: `FIND-RUMOR-${findings.length + 1}`,
        code: 'UNCORROBORATED_RUMOR',
        severity: 'WARNING',
        title: `Uncorroborated field claim: ${hazard.type}`,
        rationale: `Single-source report near "${hazard.corridor}" lacks sensor/telemetry confirmation.`,
        conflictingItems: [hazard.type, 'No telemetry corroboration'],
        remediation:
          'Dispatch reconnaissance / verify against traffic camera or municipal telemetry before public broadcast.',
        sourceRef: hazard.sourceExcerpt,
      });
    }

    for (const route of extracted.proposedRoutes) {
      if (!corridorsOverlap(route.corridor, hazard.corridor)) continue;
      blockedCorridors.push(normalizeToken(route.corridor));
      findings.push({
        id: `FIND-ROUTE-${findings.length + 1}`,
        code: 'ROUTE_HAZARD_BLOCKED',
        severity: 'BLOCKER',
        title: `Dispatch corridor blocked: ${route.corridor}`,
        rationale: `Proposed route (${route.origin} -> ${route.destination} via ${route.corridor}) intersects reported ${hazard.type} hazard.`,
        conflictingItems: [route.corridor, hazard.type],
        remediation: `Reroute emergency units around ${hazard.corridor} via verified elevated arterial bypass.`,
        sourceRef: `route:${route.corridor} vs hazard:${hazard.corridor}`,
      });
    }
  }
}

function partitionActions(
  extracted: ExtractedSignalBundle,
  findings: SafetyFinding[],
  blockedOrderList: string[],
  blockedCorridors: string[],
  needsConfirmation: Set<string>
): { verifiedActions: VerifiedAction[]; blockedActions: VerifiedAction[] } {
  const verifiedActions: VerifiedAction[] = [];
  const blockedActions: VerifiedAction[] = [];
  const seenIds = new Set<string>();

  for (const candidate of extracted.candidateActions) {
    const id = seenIds.has(candidate.id)
      ? `${candidate.id}-${verifiedActions.length + blockedActions.length}`
      : candidate.id;
    seenIds.add(id);

    const hay = normalizeToken(`${candidate.title} ${candidate.detail}`);
    const isMitigation = /\b(?:avoid|bypass|reroute|halt|hold|stop|discontinue|block)\b/i.test(hay);
    const orderBlocked = !isMitigation && blockedOrderList.some((pat) => pat.length >= 4 && hay.includes(pat));
    const routeBlocked =
      !isMitigation &&
      blockedCorridors.some((cor) => corridorsOverlap(hay, cor)) &&
      /\b(?:via|route|dispatch|send|take|drive|use)\b/i.test(hay);

    if (orderBlocked || routeBlocked) {
      blockedActions.push({
        id,
        title: candidate.title,
        detail: candidate.detail,
        role: candidate.role,
        priority: candidate.priority,
        status: 'BLOCKED',
        completed: false,
        sourceRef: candidate.sourceRef || 'extracted-signal',
        blockReason: orderBlocked
          ? 'Blocked by deterministic drug-allergy / contraindication safety gate.'
          : 'Blocked because proposed corridor intersects an active hazard.',
      });
    } else {
      verifiedActions.push({
        id,
        title: candidate.title,
        detail: candidate.detail,
        role: candidate.role,
        priority: candidate.priority,
        status: 'VERIFIED',
        completed: false,
        sourceRef: candidate.sourceRef || 'extracted-signal',
      });
    }
  }

  const remediationRole: ActionRole =
    extracted.domain === 'disaster' || extracted.domain === 'civic' ? 'DISPATCH' : 'CLINICIAN';
  for (const finding of findings) {
    if (finding.severity !== 'BLOCKER') continue;
    const remId = `ACT-REM-${finding.id}`;
    if (seenIds.has(remId)) continue;
    seenIds.add(remId);
    verifiedActions.unshift({
      id: remId,
      title: `Safety Override: ${finding.title}`,
      detail: finding.remediation,
      role: remediationRole,
      priority: 1,
      status: 'VERIFIED',
      completed: false,
      sourceRef: finding.sourceRef,
    });
  }

  if (verifiedActions.length === 0 && blockedActions.length === 0) {
    needsConfirmation.add('Input lacked specific clinical or civic directives; human operator triage required.');
    verifiedActions.push({
      id: 'ACT-HUMAN-TRIAGE-1',
      title: 'Perform direct operator verification',
      detail: 'Contact reporter directly to gather vitals, exact coordinates, and incident confirmation.',
      role: 'DISPATCH',
      priority: 1,
      status: 'NEEDS_CONFIRMATION',
      completed: false,
      sourceRef: 'fallback:minimal-signal',
    });
  }

  verifiedActions.sort((a, b) => a.priority - b.priority);
  return { verifiedActions, blockedActions };
}

function computeSeverityAndStatus(
  extracted: ExtractedSignalBundle,
  findings: SafetyFinding[],
  blockedActions: VerifiedAction[],
  needsConfirmation: Set<string>
): { severity: SeverityLevel; safetyStatus: VerificationStatus } {
  const hasBlocker = findings.some((f) => f.severity === 'BLOCKER') || blockedActions.length > 0;
  const severeBp =
    (extracted.vitals.systolicBp !== undefined && extracted.vitals.systolicBp >= 160) ||
    (extracted.vitals.diastolicBp !== undefined && extracted.vitals.diastolicBp >= 110);
  const hasUrgent =
    extracted.conditions.some((c) => /chest|cardiac|stroke|flood|collapse|sepsis|bleed|anaphylaxis/i.test(c)) ||
    extracted.hazards.length > 0;

  let severity: SeverityLevel = 'P3_STANDARD';
  if (hasBlocker || (extracted.domain === 'maternal' && severeBp)) {
    severity = 'P1_CRITICAL';
  } else if (hasUrgent || findings.length > 0) {
    severity = 'P2_URGENT';
  }

  let safetyStatus: VerificationStatus = 'VERIFIED';
  if (hasBlocker) {
    safetyStatus = 'CONTRADICTION_DETECTED';
  } else if (needsConfirmation.size > 0 || findings.some((f) => f.severity === 'WARNING')) {
    safetyStatus = 'NEEDS_HUMAN_CHECK';
  }

  return { severity, safetyStatus };
}

function buildResponderScript(params: {
  domain: DomainVertical;
  severity: SeverityLevel;
  location: string;
  summary: string;
  findings: SafetyFinding[];
  verifiedActions: VerifiedAction[];
}): string {
  const priorityLabel =
    params.severity === 'P1_CRITICAL'
      ? 'Priority One Critical'
      : params.severity === 'P2_URGENT'
        ? 'Priority Two Urgent'
        : 'Priority Three Standard';
  const blockers = params.findings
    .filter((f) => f.severity === 'BLOCKER')
    .map((f) => f.title)
    .join('; ');
  const topSteps = params.verifiedActions
    .slice(0, 3)
    .map((a, idx) => `Step ${idx + 1}: ${a.title}.`)
    .join(' ');

  return [
    `${priorityLabel} ${params.domain} relay from ${params.location || 'unspecified location'}.`,
    params.summary,
    blockers ? `Safety gate blocks triggered: ${blockers}.` : 'No blocking contradictions detected.',
    topSteps,
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Evaluates extracted multimodal facts against deterministic clinical and civic safety rules.
 * Guarantees disjoint verified/blocked action sets and P1 escalation on any blocking hazard.
 */
export function evaluateSafetyGate(
  extracted: ExtractedSignalBundle,
  options: {
    engineMode: EngineMode;
    latencyMs?: number;
    packetId?: string;
    generatedAt?: string;
  }
): VerificationResult {
  const findings: SafetyFinding[] = [];
  const needsConfirmation = new Set<string>(extracted.missingCriticalFields);
  const blockedOrderPatterns = new Set<string>();
  const blockedCorridors: string[] = [];

  const addBlockedOrder = (drug: string) => {
    for (const key of extractOrderMatchKeys(drug)) blockedOrderPatterns.add(key);
  };

  checkDrugAllergies(extracted, addBlockedOrder, findings);
  checkBleedInteractions(extracted, addBlockedOrder, findings);
  checkPregnancyAndRenal(extracted, addBlockedOrder, findings);
  checkPediatricAndVitals(extracted, addBlockedOrder, findings, needsConfirmation);
  checkRoutesAndHazards(extracted, blockedCorridors, findings, needsConfirmation);

  const { verifiedActions, blockedActions } = partitionActions(
    extracted,
    findings,
    Array.from(blockedOrderPatterns),
    blockedCorridors,
    needsConfirmation
  );
  const { severity, safetyStatus } = computeSeverityAndStatus(
    extracted,
    findings,
    blockedActions,
    needsConfirmation
  );

  const confirmationList = Array.from(needsConfirmation);
  const responderScript = buildResponderScript({
    domain: extracted.domain,
    severity,
    location: extracted.location,
    summary: extracted.summary,
    findings,
    verifiedActions,
  });

  return {
    packetId: options.packetId ?? `RLY-${Date.now().toString(36).toUpperCase()}`,
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    engineMode: options.engineMode,
    domain: extracted.domain,
    severity,
    safetyStatus,
    summary: extracted.summary,
    location: extracted.location,
    findings,
    verifiedActions,
    blockedActions,
    needsConfirmation: confirmationList,
    facts: extracted.facts,
    responderScript,
    metrics: {
      verifiedCount: verifiedActions.length,
      blockedCount: blockedActions.length,
      confirmationCount: confirmationList.length,
      latencyMs: options.latencyMs ?? 12,
    },
  };
}
