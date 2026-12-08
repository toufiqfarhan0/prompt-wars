/**
 * Canonical domain types for Relay: Universal Human-to-System Triage & Action Engine.
 * All pure safety verification and adapter outputs conform to these strict schemas.
 */

export type DomainVertical = 'medical' | 'disaster' | 'maternal' | 'civic';

export type SeverityLevel = 'P1_CRITICAL' | 'P2_URGENT' | 'P3_STANDARD';

export type VerificationStatus =
  | 'VERIFIED'
  | 'CONTRADICTION_DETECTED'
  | 'NEEDS_HUMAN_CHECK';

export type EngineMode = 'gemini-2.5-flash' | 'deterministic-fallback';

export type ActionRole = 'CLINICIAN' | 'EMS' | 'DISPATCH' | 'CITIZEN';

export type FactCategory =
  | 'patient'
  | 'vital'
  | 'allergy'
  | 'medication'
  | 'proposed_order'
  | 'symptom'
  | 'location'
  | 'weather'
  | 'traffic'
  | 'hazard'
  | 'resource_gap';

export interface SignalAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: 'image' | 'audio' | 'document';
  /** Base64 data payload without data-URI prefix, optional when metadata-only. */
  base64Data?: string;
  /** Optional OCR or transcript hint extracted client-side or pre-supplied. */
  extractedText?: string;
}

export interface SignalBundle {
  rawText: string;
  voiceTranscript: string;
  telemetryFeed: string;
  attachments: SignalAttachment[];
  scenarioId?: string;
}

export interface ExtractedFact {
  id: string;
  category: FactCategory;
  label: string;
  value: string;
  sourceChannel: 'text' | 'voice' | 'telemetry' | 'attachment';
  sourceExcerpt: string;
  confidence: number;
  corroborated: boolean;
}

export interface VitalReading {
  systolicBp?: number;
  diastolicBp?: number;
  spo2Percent?: number;
  heartRateBpm?: number;
  gestationWeeks?: number;
  ageYears?: number;
  weightKg?: number;
}

export interface ProposedRoute {
  origin: string;
  destination: string;
  corridor: string;
}

export interface ExtractedSignalBundle {
  domain: DomainVertical;
  summary: string;
  location: string;
  patientName?: string;
  allergies: string[];
  activeMedications: string[];
  proposedOrders: string[];
  conditions: string[];
  vitals: VitalReading;
  hazards: Array<{
    type: string;
    corridor: string;
    corroboratedByTelemetry: boolean;
    sourceExcerpt: string;
  }>;
  proposedRoutes: ProposedRoute[];
  missingCriticalFields: string[];
  facts: ExtractedFact[];
  candidateActions: Array<{
    id: string;
    title: string;
    detail: string;
    role: ActionRole;
    priority: number;
    sourceRef: string;
  }>;
}

export interface SafetyFinding {
  id: string;
  code:
    | 'DRUG_ALLERGY_CONFLICT'
    | 'DRUG_INTERACTION_BLEED_RISK'
    | 'RENAL_METFORMIN_CONTRAINDICATION'
    | 'PREGNANCY_TERATOGEN_CONFLICT'
    | 'PEDIATRIC_WEIGHT_MISSING'
    | 'CRITICAL_VITAL_THRESHOLD'
    | 'ROUTE_HAZARD_BLOCKED'
    | 'UNCORROBORATED_RUMOR'
    | 'CONTAMINATED_LOT_RECALL';
  severity: 'BLOCKER' | 'WARNING';
  title: string;
  rationale: string;
  conflictingItems: [string, string];
  remediation: string;
  sourceRef: string;
}

export interface VerifiedAction {
  id: string;
  title: string;
  detail: string;
  role: ActionRole;
  priority: number;
  status: 'VERIFIED' | 'BLOCKED' | 'NEEDS_CONFIRMATION';
  completed: boolean;
  sourceRef: string;
  blockReason?: string;
}

export interface VerificationResult {
  packetId: string;
  generatedAt: string;
  engineMode: EngineMode;
  domain: DomainVertical;
  severity: SeverityLevel;
  safetyStatus: VerificationStatus;
  summary: string;
  location: string;
  findings: SafetyFinding[];
  verifiedActions: VerifiedAction[];
  blockedActions: VerifiedAction[];
  needsConfirmation: string[];
  facts: ExtractedFact[];
  responderScript: string;
  metrics: {
    verifiedCount: number;
    blockedCount: number;
    confirmationCount: number;
    latencyMs: number;
  };
}

export interface FhirR4Bundle {
  resourceType: 'Bundle';
  id: string;
  type: 'collection';
  timestamp: string;
  entry: Array<{
    fullUrl: string;
    resource: Record<string, unknown>;
  }>;
}

export interface OasisCapAlert {
  identifier: string;
  sender: string;
  sent: string;
  status: 'Actual' | 'Exercise';
  msgType: 'Alert' | 'Update';
  scope: 'Public' | 'Restricted';
  info: {
    category: 'Health' | 'Rescue' | 'Safety' | 'Transport' | 'Met';
    event: string;
    urgency: 'Immediate' | 'Expected' | 'Future';
    severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor';
    certainty: 'Observed' | 'Likely' | 'Possible';
    headline: string;
    description: string;
    instruction: string;
    area: {
      areaDesc: string;
    };
    parameter: Array<{
      valueName: string;
      value: string;
    }>;
  };
}

export interface CompiledSystemPayloads {
  fhirBundle: FhirR4Bundle;
  capAlert: OasisCapAlert;
  capXml: string;
}
