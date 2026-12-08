import type {
  DomainVertical,
  ExtractedFact,
  ExtractedSignalBundle,
  ProposedRoute,
  SignalBundle,
  VitalReading,
} from './types.js';

const ALLERGY_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\b(?:penicillin|pcn)\b(?:\s*(?:allergy|anaphylaxis|rash|allergic))?/i, label: 'Penicillin (Anaphylaxis/Rash)' },
  { pattern: /\b(?:sulfa|sulfonamide|bactrim)\b/i, label: 'Sulfonamides' },
  { pattern: /\b(?:aspirin|nsaid|ibuprofen)\s*(?:allergy|intolerance|asthma)/i, label: 'NSAID / Aspirin' },
];

const ACTIVE_MED_VOCAB = [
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
];

const PROPOSED_ORDER_PATTERNS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /(?:start|give|order|prescribe|administer|rx|take)(?:\s*:\s*|\s+)([a-z0-9-]+(?:\s+[0-9]+\s*mg)?)/gi, label: 'order' },
  { pattern: /\b(amoxicillin(?:-clavulanate)?|augmentin|ampicillin|ibuprofen|ketorolac|aspirin|lisinopril|metformin|magnesium sulfate|paracetamol|acetaminophen)\b/gi, label: 'drug' },
];

function extractSnippet(fullText: string, index: number): string {
  const start = Math.max(0, index - 28);
  const end = Math.min(fullText.length, index + 64);
  return fullText.slice(start, end).replace(/\s+/g, ' ').trim();
}

function inferDomain(combined: string): DomainVertical {
  if (/pregnant|gestation|weeks|eclampsia|asha|maternal|fetal|obgyn/i.test(combined)) {
    return 'maternal';
  }
  if (/flood|underpass|culvert|pileup|landslide|imd|ndrf|highway|traffic|flyover|cyclone/i.test(combined)) {
    return 'disaster';
  }
  if (/recall|lot\s*#|batch|contaminat|poison|adulterat|fssai|grocery|blister/i.test(combined)) {
    return 'civic';
  }
  return 'medical';
}

function extractVitals(combined: string): VitalReading {
  const vitals: VitalReading = {};
  const bpMatch = combined.match(/\b(\d{2,3})\s*\/\s*(\d{2,3})\s*(?:mmhg)?/i);
  if (bpMatch) {
    vitals.systolicBp = Number(bpMatch[1]);
    vitals.diastolicBp = Number(bpMatch[2]);
  }
  const spo2Match = combined.match(/(?:spo2|o2\s*sat|oxygen)\s*[:=]?\s*(\d{2,3})\s*%?/i);
  if (spo2Match) {
    vitals.spo2Percent = Number(spo2Match[1]);
  }
  const hrMatch = combined.match(/(?:hr|heart\s*rate|pulse)\s*[:=]?\s*(\d{2,3})\s*(?:bpm)?/i);
  if (hrMatch) {
    vitals.heartRateBpm = Number(hrMatch[1]);
  }
  const gestMatch = combined.match(/(\d{1,2})\s*(?:weeks|wks|w)\s*(?:gestation|pregnant|ga)?/i);
  if (gestMatch) {
    vitals.gestationWeeks = Number(gestMatch[1]);
  }
  const ageMatch = combined.match(/(\d{1,3})\s*(?:yo|y\/o|year-old|years\s*old|yr)/i);
  if (ageMatch) {
    vitals.ageYears = Number(ageMatch[1]);
  }
  const weightMatch = combined.match(/(\d{1,3}(?:\.\d+)?)\s*kg\b/i);
  if (weightMatch) {
    vitals.weightKg = Number(weightMatch[1]);
  }
  return vitals;
}

function extractLocation(combined: string): string {
  const explicitLoc = combined.match(/\bLocation\s*[:-]\s*([^\n.;]+)/i);
  if (explicitLoc) {
    return explicitLoc[1].trim();
  }
  const locMatch = combined.match(
    /\b(?:near|at|sector|corridor|ward|district|phc|hospital|flyover)\s*[:-]?\s*([A-Za-z0-9 ,.-]{4,60})/i
  );
  return locMatch ? locMatch[1].split(/[.;,\n]/)[0].trim() : 'Unspecified Field Location';
}

export function extractSignalsDeterministically(bundle: SignalBundle): ExtractedSignalBundle {
  const attachmentText = bundle.attachments
    .map((a) => `[Attachment ${a.name} (${a.mimeType})] ${a.extractedText ?? ''}`)
    .join('\n');

  const channels: Array<{ channel: ExtractedFact['sourceChannel']; text: string }> = (
    [
      { channel: 'text', text: bundle.rawText.trim() },
      { channel: 'voice', text: bundle.voiceTranscript.trim() },
      { channel: 'telemetry', text: bundle.telemetryFeed.trim() },
      { channel: 'attachment', text: attachmentText.trim() },
    ] as Array<{ channel: ExtractedFact['sourceChannel']; text: string }>
  ).filter((c) => c.text.length > 0);

  const combined = channels.map((c) => c.text).join('\n');
  const domain = inferDomain(combined);
  const vitals = extractVitals(combined);
  const location = extractLocation(combined);

  const facts: ExtractedFact[] = [];
  const allergies: string[] = [];
  const activeMedications: string[] = [];
  const proposedOrders: string[] = [];
  const conditions: string[] = [];
  const hazards: ExtractedSignalBundle['hazards'] = [];
  const proposedRoutes: ProposedRoute[] = [];
  const missingCriticalFields: string[] = [];
  const candidateActions: ExtractedSignalBundle['candidateActions'] = [];

  const patientMatch = combined.match(/\b(?:patient|name)\s*[:-]\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/i);
  const patientName = patientMatch ? patientMatch[1].trim() : undefined;

  // Allergies (skip explicit negations like "no penicillin allergy" or "denies pcn")
  for (const ch of channels) {
    const allergyContext = ch.text.match(/\b(?:allerg(?:y|ies|ic)\s*(?:to)?|nkda?)\s*[:-]?\s*([^\n.;]+)/gi);
    if (allergyContext) {
      for (const hit of allergyContext) {
        const hitIdx = ch.text.indexOf(hit);
        const prefix = ch.text.slice(Math.max(0, hitIdx - 16), hitIdx);
        if (!/\b(?:no|not|denies|negative|nkda|none)\b/i.test(`${prefix} ${hit}`)) {
          for (const rule of ALLERGY_PATTERNS) {
            if (rule.pattern.test(hit) && !allergies.includes(rule.label)) {
              allergies.push(rule.label);
              facts.push({
                id: `FACT-${facts.length + 1}`,
                category: 'allergy',
                label: 'Documented Allergy',
                value: rule.label,
                sourceChannel: ch.channel,
                sourceExcerpt: hit.trim(),
                confidence: 0.96,
                corroborated: true,
              });
            }
          }
        }
      }
    }
    for (const rule of ALLERGY_PATTERNS) {
      const m = ch.text.match(rule.pattern);
      const snippet = m ? extractSnippet(ch.text, m.index ?? 0) : '';
      if (
        m &&
        /anaphylaxis|allergy|rash|allergic/i.test(snippet) &&
        !/\b(?:no|not|denies|negative|without)\s+(?:known\s+)?(?:penicillin|pcn|sulfa|nsaid|aspirin|drug)/i.test(
          snippet
        )
      ) {
        if (!allergies.includes(rule.label)) {
          allergies.push(rule.label);
          facts.push({
            id: `FACT-${facts.length + 1}`,
            category: 'allergy',
            label: 'Allergy Signal',
            value: rule.label,
            sourceChannel: ch.channel,
            sourceExcerpt: snippet,
            confidence: 0.94,
            corroborated: true,
          });
        }
      }
    }
  }

  // Active medications & proposed orders
  for (const ch of channels) {
    for (const med of ACTIVE_MED_VOCAB) {
      const rx = new RegExp(`\\b${med}\\b`, 'i');
      const m = ch.text.match(rx);
      if (m) {
        const snip = extractSnippet(ch.text, m.index ?? 0);
        const isProposed = /(?:start|give|order|prescribe|administer|rx|new order|proposed)/i.test(snip);
        if (isProposed) {
          if (!proposedOrders.some((o) => o.toLowerCase().includes(med))) {
            proposedOrders.push(med.charAt(0).toUpperCase() + med.slice(1));
          }
        } else if (!activeMedications.some((a) => a.toLowerCase().includes(med))) {
          activeMedications.push(med.charAt(0).toUpperCase() + med.slice(1));
          facts.push({
            id: `FACT-${facts.length + 1}`,
            category: 'medication',
            label: 'Active Medication',
            value: med.charAt(0).toUpperCase() + med.slice(1),
            sourceChannel: ch.channel,
            sourceExcerpt: snip,
            confidence: 0.91,
            corroborated: true,
          });
        }
      }
    }

    for (const pat of PROPOSED_ORDER_PATTERNS) {
      pat.pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pat.pattern.exec(ch.text)) !== null) {
        const token = match[1].trim();
        const snip = extractSnippet(ch.text, match.index);
        if (
          pat.label === 'order' &&
          !/allergy|warfarin|aspirin|metformin/i.test(token) &&
          /(?:amoxicillin|augmentin|ampicillin|ibuprofen|ketorolac|aspirin|lisinopril|magnesium|penicillin|paracetamol|acetaminophen|azithromycin|ceftriaxone)/i.test(
            token
          )
        ) {
          const isDuplicateSyn =
            (/augmentin/i.test(token) && proposedOrders.some((o) => /amoxicillin/i.test(o))) ||
            (/amoxicillin/i.test(token) && proposedOrders.some((o) => /augmentin/i.test(o)));
          if (!isDuplicateSyn && !proposedOrders.some((o) => o.toLowerCase() === token.toLowerCase())) {
            proposedOrders.push(token);
            facts.push({
              id: `FACT-${facts.length + 1}`,
              category: 'proposed_order',
              label: 'Proposed Medication Order',
              value: token,
              sourceChannel: ch.channel,
              sourceExcerpt: snip,
              confidence: 0.92,
              corroborated: true,
            });
          }
        } else if (
          pat.label === 'drug' &&
          /(?:order|rx|prescribe|start|give|administer|dispatch|dispense|proposed)/i.test(snip)
        ) {
          const isDuplicateSyn =
            (/augmentin/i.test(token) && proposedOrders.some((o) => /amoxicillin/i.test(o))) ||
            (/amoxicillin/i.test(token) && proposedOrders.some((o) => /augmentin/i.test(o)));
          if (!isDuplicateSyn && !proposedOrders.some((o) => o.toLowerCase().includes(token.toLowerCase()))) {
            proposedOrders.push(token);
            facts.push({
              id: `FACT-${facts.length + 1}`,
              category: 'proposed_order',
              label: 'Proposed Medication Order',
              value: token,
              sourceChannel: ch.channel,
              sourceExcerpt: snip,
              confidence: 0.92,
              corroborated: true,
            });
          }
        }
      }
    }
  }

  // Conditions
  const conditionTerms = [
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
  ];
  for (const term of conditionTerms) {
    const idx = combined.toLowerCase().indexOf(term);
    if (idx >= 0) {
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
  }

  // Vitals facts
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

  // Hazards & Routes (disaster & civic)
  const telemetryLower = bundle.telemetryFeed.toLowerCase();
  const hazardMatch = combined.match(
    /(?:unverified\s+[^\n.;]*collapsed[^\n.;]*|bridge\s+(?:pillar\s+)?collapsed[^\n.;]*|flood(?:ed|ing)?[^\n.;]*|collapsed\s+(?:culvert|bridge)[^\n.;]*|water\s+chest\s+deep[^\n.;]*|submerged[^\n.;]*|contaminated[^\n.;]*|recalled\s+batch[^\n.;]*|lot\s*#[a-z0-9-]+[^\n.;]*|downed\s+power\s+line[^\n.;]*)/gi
  );
  if (hazardMatch) {
    for (const h of hazardMatch) {
      const corridorMatch = h.match(/(?:near|at|on|via|batch|lot)\s+([A-Za-z0-9 #-]{4,45})/i);
      const corridor = corridorMatch ? corridorMatch[1].split(/[.;,\n]/)[0].trim() : location;
      const corridorWords = corridor
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length >= 4 && w !== 'phase');
      const telemetrySentences = telemetryLower.split(/[.;\n]+/).map((s) => s.trim()).filter(Boolean);
      const matchingSentence = telemetrySentences.find(
        (sent) => corridorWords.length > 0 && corridorWords.every((w) => sent.includes(w))
      );
      const mentionsCorridorInTelemetry = Boolean(matchingSentence);
      const explicitlyDeniedInTelemetry = Boolean(
        matchingSentence && /\bno\s+(?:structural\s+)?alerts?\b/i.test(matchingSentence)
      );
      const markedUnverified = /\b(?:unverified|rumor|whatsapp\s+forward)\b/i.test(h);

      const corroboratedByTelemetry =
        !markedUnverified &&
        !explicitlyDeniedInTelemetry &&
        telemetryLower.length > 0 &&
        (mentionsCorridorInTelemetry ||
          (/recall|contaminat|batch\s*#/i.test(h) && /recall|contaminat|cdsco|fssai/i.test(telemetryLower)));

      hazards.push({
        type: h.trim(),
        corridor,
        corroboratedByTelemetry,
        sourceExcerpt: h.trim(),
      });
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
  }

  const routeMatch = combined.match(/(?:route|dispatch|send ambulance|take|via)\s+([A-Za-z0-9 -]{4,50}(?:underpass|flyover|highway|bridge|road|tunnel))/gi);
  if (routeMatch) {
    for (const r of routeMatch) {
      const corridor = r
        .replace(/^(?:route|dispatch|send ambulance|take|via)\s+/i, '')
        .replace(/^via\s+/i, '')
        .trim();
      proposedRoutes.push({
        origin: 'Nearest Dispatch Unit',
        destination: location,
        corridor,
      });
      candidateActions.push({
        id: `ACT-ROUTE-${candidateActions.length + 1}`,
        title: `Dispatch emergency transport via ${corridor}`,
        detail: `Route responder unit to ${location} using ${corridor}.`,
        role: 'EMS',
        priority: 2,
        sourceRef: r.trim(),
      });
    }
  }

  // Generate candidate clinical/civic actions from proposed orders and domain context
  for (const order of proposedOrders) {
    candidateActions.push({
      id: `ACT-ORDER-${candidateActions.length + 1}`,
      title: `Administer proposed order: ${order}`,
      detail: `Execute extracted medication order (${order}) upon clinical confirmation.`,
      role: 'CLINICIAN',
      priority: 2,
      sourceRef: `order:${order}`,
    });
  }

  if (domain === 'maternal') {
    candidateActions.push(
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
    candidateActions.push(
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
    candidateActions.push(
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
    candidateActions.push({
      id: 'ACT-MED-1',
      title: 'Transmit structured HL7 FHIR R4 triage packet to receiving ER desk',
      detail: `Confirm active allergies (${allergies.join(', ') || 'none documented'}) and anticoagulation status before treatment.`,
      role: 'CLINICIAN',
      priority: 1,
      sourceRef: 'medical-protocol:fhir-handoff',
    });
  }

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
    patientName,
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
