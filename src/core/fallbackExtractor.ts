import type {
  DomainVertical,
  ExtractedFact,
  ExtractedSignalBundle,
  ProposedRoute,
  SignalBundle,
  VitalReading,
} from './types.js';

const ALLERGY_PATTERNS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(?:penicillin|pcn)\b(?:\s*(?:allergy|anaphylaxis|rash|allergic))?/i, label: 'Penicillin (Anaphylaxis/Rash)' },
  { pattern: /\b(?:sulfa|sulfonamide|bactrim)\b/i, label: 'Sulfonamides' },
  { pattern: /\b(?:aspirin|nsaid|ibuprofen)\s*(?:allergy|intolerance|asthma)/i, label: 'NSAID / Aspirin' },
];

const ACTIVE_MED_MATCHERS = [
  'warfarin',
  'coumadin',
  'apixaban',
  'rivaroxaban',
  'aspirin',
  'metformin',
  'lisinopril',
  'enalapril',
  'insulin',
  'atorvastatin',
  'clopidogrel',
  'furosemide',
].map((name) => ({
  name,
  displayName: name.charAt(0).toUpperCase() + name.slice(1),
  regex: new RegExp(`\\b${name}\\b`, 'i'),
}));

const ORDER_DIRECTIVE_REGEX = /(?:start|give|order|prescribe|administer|rx|take)(?:\s*:\s*|\s+)([a-z0-9-]+(?:\s+[0-9]+\s*mg)?)/gi;
const KNOWN_DRUG_REGEX = /\b(amoxicillin(?:-clavulanate)?|augmentin|ampicillin|ibuprofen|ketorolac|aspirin|lisinopril|metformin|magnesium sulfate|paracetamol|acetaminophen)\b/gi;

const CONDITION_TERMS = [
  'chest pain',
  'gi bleed',
  'active bleed',
  'renal impairment',
  'contrast ct',
  'severe headache',
  'blurred vision',
  'pre-eclampsia',
  'preeclampsia',
  'swelling',
  'fever',
  'anaphylaxis',
  'pregnant',
  'multi-vehicle pileup',
  'trapped occupants',
] as const;

type SignalChannel = { channel: ExtractedFact['sourceChannel']; text: string };

function extractSnippet(fullText: string, index: number): string {
  const start = Math.max(0, index - 28);
  const end = Math.min(fullText.length, index + 64);
  return fullText.slice(start, end).replace(/\s+/g, ' ').trim();
}

function inferDomain(combined: string): DomainVertical {
  if (/pregnant|gestation|weeks|eclampsia|asha|maternal|fetal|obgyn/i.test(combined)) return 'maternal';
  if (/flood|underpass|culvert|pileup|landslide|imd|ndrf|highway|traffic|flyover|cyclone/i.test(combined)) {
    return 'disaster';
  }
  if (/recall|lot\s*#|batch|contaminat|poison|adulterat|fssai|grocery|blister/i.test(combined)) return 'civic';
  return 'medical';
}

function extractVitals(combined: string): VitalReading {
  const vitals: VitalReading = {};
  const bp = combined.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\s*(?:mmhg)?/i);
  if (bp) {
    vitals.systolicBp = Number(bp[1]);
    vitals.diastolicBp = Number(bp[2]);
  }
  const spo2 = combined.match(/(?:spo2|o2\s*sat|oxygen)\s*[:=]?\s*(\d{2,3})\s*%?/i);
  if (spo2) vitals.spo2Percent = Number(spo2[1]);
  const hr = combined.match(/(?:hr|heart\s*rate|pulse)\s*[:=]?\s*(\d{2,3})\s*(?:bpm)?/i);
  if (hr) vitals.heartRateBpm = Number(hr[1]);
  const gest = combined.match(/(\d{1,2})\s*(?:weeks|wks|w)\s*(?:gestation|pregnant|ga)?/i);
  if (gest) vitals.gestationWeeks = Number(gest[1]);
  const age = combined.match(/(\d{1,3})\s*(?:yo|y\/o|year-old|years\s*old|yr)/i);
  if (age) vitals.ageYears = Number(age[1]);
  const weight = combined.match(/(\d{1,3}(?:\.\d+)?)\s*kg\b/i);
  if (weight) vitals.weightKg = Number(weight[1]);
  return vitals;
}

function extractLocation(combined: string): string {
  const explicitLoc = combined.match(/\bLocation\s*[:-]\s*([^\n.;]+)/i);
  if (explicitLoc) return explicitLoc[1].trim();
  const locMatch = combined.match(
    /\b(?:near|at|sector|corridor|ward|district|phc|hospital|flyover)\s*[:-]?\s*([A-Za-z0-9 ,.-]{4,60})/i
  );
  return locMatch ? locMatch[1].split(/[.;,\n]/)[0].trim() : 'Unspecified Field Location';
}

function extractAllergies(channels: SignalChannel[], facts: ExtractedFact[]): string[] {
  const allergies: string[] = [];
  const addAllergy = (label: string, channel: ExtractedFact['sourceChannel'], excerpt: string, conf: number) => {
    if (allergies.includes(label)) return;
    allergies.push(label);
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'allergy',
      label: 'Documented Allergy',
      value: label,
      sourceChannel: channel,
      sourceExcerpt: excerpt,
      confidence: conf,
      corroborated: true,
    });
  };

  for (const ch of channels) {
    const contextHits = ch.text.match(/\b(?:allerg(?:y|ies|ic)\s*(?:to)?|nkda?)\s*[:-]?\s*([^\n.;]+)/gi);
    for (const hit of contextHits ?? []) {
      const prefix = ch.text.slice(Math.max(0, ch.text.indexOf(hit) - 16), ch.text.indexOf(hit));
      if (/\b(?:no|not|denies|negative|nkda|none)\b/i.test(`${prefix} ${hit}`)) continue;
      for (const rule of ALLERGY_PATTERNS) {
        if (rule.pattern.test(hit)) addAllergy(rule.label, ch.channel, hit.trim(), 0.96);
      }
    }

    for (const rule of ALLERGY_PATTERNS) {
      const m = ch.text.match(rule.pattern);
      const snippet = m ? extractSnippet(ch.text, m.index ?? 0) : '';
      const hasNegation =
        /\b(?:no|not|denies|negative|without)\s+(?:known\s+)?(?:allerg(?:y|ic)\s+to\s+)?(?:penicillin|pcn|sulfa|nsaid|aspirin|drug)/i.test(
          snippet
        );
      if (m && /anaphylaxis|allergy|rash|allergic/i.test(snippet) && !hasNegation) {
        addAllergy(rule.label, ch.channel, snippet, 0.94);
      }
    }
  }
  return allergies;
}

function isDuplicateOrder(token: string, existingOrders: string[]): boolean {
  const lower = token.toLowerCase();
  const isAmoxSynonym =
    (/augmentin/i.test(token) && existingOrders.some((o) => /amoxicillin/i.test(o))) ||
    (/amoxicillin/i.test(token) && existingOrders.some((o) => /augmentin/i.test(o)));
  return isAmoxSynonym || existingOrders.some((o) => o.toLowerCase().includes(lower));
}

function extractMedicationsAndOrders(
  channels: SignalChannel[],
  facts: ExtractedFact[]
): { activeMedications: string[]; proposedOrders: string[] } {
  const activeMedications: string[] = [];
  const proposedOrders: string[] = [];

  const recordOrder = (token: string, channel: ExtractedFact['sourceChannel'], excerpt: string) => {
    if (isDuplicateOrder(token, proposedOrders)) return;
    proposedOrders.push(token);
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'proposed_order',
      label: 'Proposed Medication Order',
      value: token,
      sourceChannel: channel,
      sourceExcerpt: excerpt,
      confidence: 0.92,
      corroborated: true,
    });
  };

  for (const ch of channels) {
    for (const med of ACTIVE_MED_MATCHERS) {
      const match = ch.text.match(med.regex);
      if (!match) continue;
      const snip = extractSnippet(ch.text, match.index ?? 0);
      if (/(?:start|give|order|prescribe|administer|rx|new order|proposed)/i.test(snip)) {
        recordOrder(med.displayName, ch.channel, snip);
      } else if (!activeMedications.some((a) => a.toLowerCase().includes(med.name))) {
        activeMedications.push(med.displayName);
        facts.push({
          id: `FACT-${facts.length + 1}`,
          category: 'medication',
          label: 'Active Medication',
          value: med.displayName,
          sourceChannel: ch.channel,
          sourceExcerpt: snip,
          confidence: 0.91,
          corroborated: true,
        });
      }
    }

    ORDER_DIRECTIVE_REGEX.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = ORDER_DIRECTIVE_REGEX.exec(ch.text)) !== null) {
      const token = match[1].trim();
      if (
        !/allergy|warfarin|aspirin|metformin/i.test(token) &&
        /(?:amoxicillin|augmentin|ampicillin|ibuprofen|ketorolac|aspirin|lisinopril|magnesium|penicillin|paracetamol|acetaminophen|azithromycin|ceftriaxone)/i.test(
          token
        )
      ) {
        recordOrder(token, ch.channel, extractSnippet(ch.text, match.index));
      }
    }

    KNOWN_DRUG_REGEX.lastIndex = 0;
    while ((match = KNOWN_DRUG_REGEX.exec(ch.text)) !== null) {
      const token = match[1].trim();
      const snip = extractSnippet(ch.text, match.index);
      if (/(?:order|rx|prescribe|start|give|administer|dispatch|dispense|proposed)/i.test(snip)) {
        recordOrder(token, ch.channel, snip);
      }
    }
  }
  return { activeMedications, proposedOrders };
}

function extractHazardsAndRoutes(
  combined: string,
  telemetryLower: string,
  location: string,
  facts: ExtractedFact[]
): {
  hazards: ExtractedSignalBundle['hazards'];
  proposedRoutes: ProposedRoute[];
  routeActions: ExtractedSignalBundle['candidateActions'];
} {
  const hazards: ExtractedSignalBundle['hazards'] = [];
  const proposedRoutes: ProposedRoute[] = [];
  const routeActions: ExtractedSignalBundle['candidateActions'] = [];
  const telemetrySentences = telemetryLower.split(/[.;\n]+/).map((s) => s.trim()).filter(Boolean);

  const hazardHits = combined.match(
    /(?:unverified\s+[^\n.;]*collapsed[^\n.;]*|bridge\s+(?:pillar\s+)?collapsed[^\n.;]*|flood(?:ed|ing)?[^\n.;]*|collapsed\s+(?:culvert|bridge)[^\n.;]*|water\s+chest\s+deep[^\n.;]*|submerged[^\n.;]*|contaminated[^\n.;]*|recalled\s+batch[^\n.;]*|lot\s*#[a-z0-9-]+[^\n.;]*|downed\s+power\s+line[^\n.;]*)/gi
  );

  for (const h of hazardHits ?? []) {
    const corridorMatch = h.match(/(?:near|at|on|via|batch|lot)\s+([A-Za-z0-9 #-]{4,45})/i);
    const corridor = corridorMatch ? corridorMatch[1].split(/[.;,\n]/)[0].trim() : location;
    const words = corridor.toLowerCase().split(/\s+/).filter((w) => w.length >= 4 && w !== 'phase');
    const matchingSentence = telemetrySentences.find((s) => words.length > 0 && words.every((w) => s.includes(w)));
    const denied = Boolean(matchingSentence && /\bno\s+(?:structural\s+)?alerts?\b/i.test(matchingSentence));
    const markedUnverified = /\b(?:unverified|rumor|whatsapp\s+forward)\b/i.test(h);

    const corroboratedByTelemetry =
      !markedUnverified &&
      !denied &&
      telemetryLower.length > 0 &&
      (Boolean(matchingSentence) ||
        (/recall|contaminat|batch\s*#/i.test(h) && /recall|contaminat|cdsco|fssai/i.test(telemetryLower)));

    hazards.push({ type: h.trim(), corridor, corroboratedByTelemetry, sourceExcerpt: h.trim() });
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'hazard',
      label: corroboratedByTelemetry ? 'Corroborated Hazard' : 'Uncorroborated Hazard',
      value: h.trim(),
      sourceChannel: corroboratedByTelemetry ? 'telemetry' : 'voice',
      sourceExcerpt: h.trim(),
      confidence: corroboratedByTelemetry ? 0.94 : 0.62,
      corroborated: corroboratedByTelemetry,
    });
  }

  const routeHits = combined.match(
    /(?:route|dispatch|send ambulance|take|via)\s+([A-Za-z0-9 -]{4,50}(?:underpass|flyover|highway|bridge|road|tunnel))/gi
  );
  for (const r of routeHits ?? []) {
    const corridor = r.replace(/^(?:route|dispatch|send ambulance|take|via)\s+/i, '').replace(/^via\s+/i, '').trim();
    proposedRoutes.push({ origin: 'Nearest Dispatch Unit', destination: location, corridor });
    routeActions.push({
      id: `ACT-ROUTE-${routeActions.length + 1}`,
      title: `Dispatch emergency transport via ${corridor}`,
      detail: `Route responder unit to ${location} using ${corridor}.`,
      role: 'EMS',
      priority: 2,
      sourceRef: r.trim(),
    });
  }

  return { hazards, proposedRoutes, routeActions };
}

function buildDomainActions(
  domain: DomainVertical,
  location: string,
  allergies: string[],
  proposedOrders: string[],
  routeActions: ExtractedSignalBundle['candidateActions']
): ExtractedSignalBundle['candidateActions'] {
  const actions: ExtractedSignalBundle['candidateActions'] = [...routeActions];
  for (const order of proposedOrders) {
    actions.push({
      id: `ACT-ORDER-${actions.length + 1}`,
      title: `Administer proposed order: ${order}`,
      detail: `Execute extracted medication order (${order}) upon clinical confirmation.`,
      role: 'CLINICIAN',
      priority: 2,
      sourceRef: `order:${order}`,
    });
  }

  if (domain === 'maternal') {
    actions.push(
      {
        id: 'ACT-MAT-1',
        title: 'Dispatch 108 ALS ambulance with obstetric magnesium sulfate kit',
        detail: `Pre-notify District Hospital labor room for severe pre-eclampsia triage at ${location}.`,
        role: 'EMS',
        priority: 1,
        sourceRef: 'maternal-protocol:mgso4-referral',
      },
      {
        id: 'ACT-MAT-2',
        title: 'Monitor blood pressure every 15 minutes and position left lateral',
        detail: 'Maintain airway precautions and avoid unmonitored antihypertensive drops.',
        role: 'CLINICIAN',
        priority: 2,
        sourceRef: 'maternal-protocol:stabilize',
      }
    );
  } else if (domain === 'disaster') {
    actions.push(
      {
        id: 'ACT-DIS-1',
        title: 'Deploy swift-water rescue and trauma team via elevated arterial bypass',
        detail: `Stage units upstream of ${location} and avoid submerged underpasses.`,
        role: 'DISPATCH',
        priority: 1,
        sourceRef: 'disaster-protocol:elevated-bypass',
      },
      {
        id: 'ACT-DIS-2',
        title: 'Broadcast geo-fenced OASIS CAP v1.2 traffic diversion alert',
        detail: 'Close flooded corridor approaches and direct civilian vehicles to safe shelters.',
        role: 'DISPATCH',
        priority: 2,
        sourceRef: 'disaster-protocol:cap-diversion',
      }
    );
  } else if (domain === 'civic') {
    actions.push(
      {
        id: 'ACT-CIV-1',
        title: 'Issue immediate household quarantine and lot verification notice',
        detail: 'Preserve product packaging/batch label for lab testing and stop further distribution.',
        role: 'CITIZEN',
        priority: 1,
        sourceRef: 'civic-protocol:quarantine',
      },
      {
        id: 'ACT-CIV-2',
        title: 'File structured contamination incident with Poison Control and FSSAI/Civic Portal',
        detail: 'Attach photo/batch provenance and symptom log for rapid recall enforcement.',
        role: 'DISPATCH',
        priority: 2,
        sourceRef: 'civic-protocol:regulator-filing',
      }
    );
  } else {
    actions.push({
      id: 'ACT-MED-1',
      title: 'Transmit structured HL7 FHIR R4 triage packet to receiving ER desk',
      detail: `Confirm active allergies (${allergies.join(', ') || 'none documented'}) and anticoagulation status before treatment.`,
      role: 'CLINICIAN',
      priority: 1,
      sourceRef: 'medical-protocol:fhir-handoff',
    });
  }

  return actions;
}

/**
 * Deterministically parses unstructured multimodal text channels into an ExtractedSignalBundle.
 * Serves as an offline/resilient fallback when GEMINI_API_KEY is absent or upstream Gemini is unavailable.
 */
export function extractSignalsDeterministically(bundle: SignalBundle): ExtractedSignalBundle {
  const attachmentText = bundle.attachments
    .map((a) => `[Attachment ${a.name} (${a.mimeType})] ${a.extractedText ?? ''}`)
    .join('\n');

  const channels: SignalChannel[] = (
    [
      { channel: 'text', text: bundle.rawText.trim() },
      { channel: 'voice', text: bundle.voiceTranscript.trim() },
      { channel: 'telemetry', text: bundle.telemetryFeed.trim() },
      { channel: 'attachment', text: attachmentText.trim() },
    ] as SignalChannel[]
  ).filter((c) => c.text.length > 0);

  const combined = channels.map((c) => c.text).join('\n');
  const combinedLower = combined.toLowerCase();
  const domain = inferDomain(combined);
  const vitals = extractVitals(combined);
  const location = extractLocation(combined);
  const patientMatch = combined.match(/\b(?:patient|name)\s*[:-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);

  const facts: ExtractedFact[] = [];
  const allergies = extractAllergies(channels, facts);
  const { activeMedications, proposedOrders } = extractMedicationsAndOrders(channels, facts);

  const conditions: string[] = [];
  for (const term of CONDITION_TERMS) {
    const idx = combinedLower.indexOf(term);
    if (idx < 0) continue;
    conditions.push(term);
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'symptom',
      label: 'Clinical / Incident Finding',
      value: term,
      sourceChannel: 'text',
      sourceExcerpt: extractSnippet(combined, idx),
      confidence: 0.9,
      corroborated: true,
    });
  }

  if (vitals.systolicBp !== undefined && vitals.diastolicBp !== undefined) {
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'vital',
      label: 'Blood Pressure',
      value: `${vitals.systolicBp}/${vitals.diastolicBp} mmHg`,
      sourceChannel: 'text',
      sourceExcerpt: `BP ${vitals.systolicBp}/${vitals.diastolicBp}`,
      confidence: 0.95,
      corroborated: true,
    });
  }
  if (vitals.spo2Percent !== undefined) {
    facts.push({
      id: `FACT-${facts.length + 1}`,
      category: 'vital',
      label: 'SpO2',
      value: `${vitals.spo2Percent}%`,
      sourceChannel: 'text',
      sourceExcerpt: `SpO2 ${vitals.spo2Percent}%`,
      confidence: 0.95,
      corroborated: true,
    });
  }

  const { hazards, proposedRoutes, routeActions } = extractHazardsAndRoutes(
    combined,
    bundle.telemetryFeed.toLowerCase(),
    location,
    facts
  );
  const candidateActions = buildDomainActions(domain, location, allergies, proposedOrders, routeActions);

  const missingCriticalFields: string[] = [];
  if (domain === 'medical' && allergies.length === 0 && !/nkda|no known drug/i.test(combined)) {
    missingCriticalFields.push('Allergy status not explicitly confirmed (neither allergy nor NKDA documented)');
  }

  const summaryByDomain: Record<DomainVertical, string> = {
    medical: `Acute clinical triage intake (${conditions.slice(0, 2).join(', ') || 'multi-signal clinical stack'})`,
    maternal: `High-risk obstetric referral (${vitals.systolicBp ? `BP ${vitals.systolicBp}/${vitals.diastolicBp}` : 'hypertensive warning'})`,
    disaster: `Multi-hazard emergency incident near ${location}`,
    civic: `Civic product safety & contamination alert (${location})`,
  };

  return {
    domain,
    summary: summaryByDomain[domain],
    location,
    patientName: patientMatch ? patientMatch[1].trim() : undefined,
    allergies,
    activeMedications,
    proposedOrders,
    conditions,
    vitals,
    hazards,
    proposedRoutes,
    missingCriticalFields,
    facts,
    candidateActions,
  };
}
