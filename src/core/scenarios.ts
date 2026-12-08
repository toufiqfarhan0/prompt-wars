import type { DomainVertical, SignalBundle } from './types.js';

export interface PresetScenario {
  id: string;
  label: string;
  domain: DomainVertical;
  tagline: string;
  bundle: SignalBundle;
}

export const PRESET_SCENARIOS: PresetScenario[] = [
  {
    id: 'er-allergy-stack',
    label: 'ER Cardiac & Allergy Stack',
    domain: 'medical',
    tagline: 'Hidden penicillin anaphylaxis + warfarin bleed risk inside messy caregiver notes',
    bundle: {
      scenarioId: 'er-allergy-stack',
      rawText: [
        'Patient: Ramesh Kulkarni, 64 yo male, Location: Koramangala Ward 15 ER Intake.',
        'Messy discharge paper from clinic: hx atrial fibrillation on Warfarin 5mg daily, Metformin 500mg, mild renal impairment.',
        'Buried note on page 3: severe Penicillin anaphylaxis / generalized rash in 2021.',
        'Urgent clinic slip says: start Amoxicillin-Clavulanate 625mg and give Ibuprofen 400mg for chest pain & fever.',
      ].join('\n'),
      voiceTranscript:
        'Caregiver voice note: Dad is sweating, having chest pain and SpO2 88% on home pulse ox, HR 136 bpm, coughing since morning.',
      telemetryFeed: 'Home pulse oximeter log: SpO2 88% (critical drop from 95% 2h ago), BP 148/92 mmHg.',
      attachments: [
        {
          id: 'att-med-1',
          name: 'crumpled-prescription-slip.txt',
          mimeType: 'text/plain',
          sizeBytes: 412,
          kind: 'document',
          extractedText: 'Rx: Augmentin (Amoxicillin-Clavulanate) 625mg BD x 5d; Ibuprofen 400mg SOS. Allergies: Penicillin (anaphylaxis).',
        },
      ],
    },
  },
  {
    id: 'monsoon-flood-pileup',
    label: 'Monsoon Flood & Pileup',
    domain: 'disaster',
    tagline: 'Conflicting WhatsApp voice alerts vs IMD telemetry & flooded ambulance corridor',
    bundle: {
      scenarioId: 'monsoon-flood-pileup',
      rawText: [
        'Multi-vehicle pileup with trapped occupants near Silk Board Flyover outer ring road.',
        'Proposed dispatch plan: send ambulance via Silk Board Underpass for fastest arrival.',
        'Unverified WhatsApp forward claims bridge pillar collapsed at Electronic City Phase 2.',
      ].join('\n'),
      voiceTranscript:
        'Eyewitness voice memo: Water chest deep near Silk Board Underpass, two cars submerged, people on roof, ambulance cannot pass.',
      telemetryFeed:
        'IMD Red Alert: 112mm rainfall in 3h. Bengaluru Traffic Sensor #SB-04: Silk Board Underpass inundated (1.4m water level, road closed). No structural alerts at Electronic City Phase 2.',
      attachments: [],
    },
  },
  {
    id: 'rural-maternal-referral',
    label: 'Rural Maternal Referral',
    domain: 'maternal',
    tagline: 'ASHA worker voice note with BP 164/112, 34w gestation, and PHC stockout',
    bundle: {
      scenarioId: 'rural-maternal-referral',
      rawText: [
        'Patient: Anita Devi, 26 yo female, 34 weeks gestation, Location: PHC Rampur Sector 4.',
        'Vitals: BP 164/112 mmHg, HR 118 bpm, severe headache, blurred vision, pedal swelling.',
        'Local clinic slip proposes starting Lisinopril 10mg orally while waiting for transport; PHC stockout of Magnesium Sulfate.',
      ].join('\n'),
      voiceTranscript:
        'ASHA worker note: Patient dizzy since 4am, BP 164/112 twice, nearest District Hospital is 28km away, need 108 ambulance with MgSO4.',
      telemetryFeed: 'PHC Inventory API: Magnesium Sulfate vials = 0; District Hospital OBGYN Bed #2 = Available.',
      attachments: [],
    },
  },
  {
    id: 'contaminated-lot-recall',
    label: 'Contaminated Lot & Recall',
    domain: 'civic',
    tagline: 'Citizen photo/receipt matched against active municipal toxin & drug recall',
    bundle: {
      scenarioId: 'contaminated-lot-recall',
      rawText: [
        'Location: Indiranagar 100ft Road Household.',
        'Family member nauseous after taking pediatric cough syrup Batch #CS-9042 bought yesterday.',
        'Child is 6 yo, weight not yet measured, caregiver asks whether to give extra fever dose.',
      ].join('\n'),
      voiceTranscript:
        'Parent audio: Bottle label says Batch #CS-9042, child 6 years old vomiting twice after one spoon.',
      telemetryFeed:
        'CDSCO / State Drug Control Urgent Bulletin: Batch #CS-9042 contaminated with diethylene glycol — immediate recall issued.',
      attachments: [
        {
          id: 'att-lot-1',
          name: 'syrup-bottle-label.txt',
          mimeType: 'text/plain',
          sizeBytes: 256,
          kind: 'document',
          extractedText: 'Label OCR: CoughRelief Syrup Lot #CS-9042 Mfg 09/2026. Proposed repeat dose Ibuprofen.',
        },
      ],
    },
  },
];

export const CLEAN_CONTROL_SCENARIO: SignalBundle = {
  scenarioId: 'clean-control',
  rawText: [
    'Patient: Vikram Rao, 42 yo male, Location: Jayanagar Clinic.',
    'Allergies: NKDA (No known drug allergies).',
    'Vitals: BP 122/78 mmHg, SpO2 98%, HR 74 bpm.',
    'Proposed order: Paracetamol 500mg PRN for mild tension headache.',
  ].join('\n'),
  voiceTranscript: '',
  telemetryFeed: 'Clinic vitals verified normal.',
  attachments: [],
};
