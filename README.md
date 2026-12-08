# Relay

Critical emergencies rarely arrive as clean JSON. Caregivers send frantic voice notes, clinicians hand over crumpled discharge slips, citizens forward conflicting traffic rumors, and weather sensors emit raw alerts. Between human intent and complex institutional systems (ER intake, 112/108 dispatch, emergency alerts), that translation gap costs lives.

**Relay** is a Gemini-powered multimodal triage and verification workbench built for **PromptWars x Hoollow 1.0**. Drop messy text, live voice dictation, photos, audio clips, or telemetry feeds into one interface and convert them into structured, verified, life-saving actions, an **HL7 FHIR R4 Bundle**, an **OASIS CAP v1.2 Emergency Alert**, and a source-grounded **Provenance Trace** — guarded by a deterministic safety gate that catches lethal contradictions before an action is ever marked safe.

Live Cloud Run deployment: [relay-triage-bridge-831176166570.asia-south1.run.app](https://relay-triage-bridge-831176166570.asia-south1.run.app) · Health check: [`/api/health`](https://relay-triage-bridge-831176166570.asia-south1.run.app/api/health)

## Table of contents

- [Chosen vertical](#chosen-vertical)
- [What it is](#what-it-is)
- [Visual overview](#visual-overview)
- [Approach and logic](#approach-and-logic)
  - [Two-stage neuro-symbolic architecture](#two-stage-neuro-symbolic-architecture)
  - [Why LLM extraction alone is unsafe](#why-llm-extraction-alone-is-unsafe)
  - [Deterministic safety gate rules](#deterministic-safety-gate-rules)
- [How the solution works](#how-the-solution-works)
  - [End-to-end pipeline](#end-to-end-pipeline)
  - [Pre-loaded societal scenarios](#pre-loaded-societal-scenarios)
  - [Complex system adapters](#complex-system-adapters)
- [Verification and proof](#verification-and-proof)
  - [Formal property verification](#formal-property-verification)
  - [Automated unit, API, and accessibility suite](#automated-unit-api-and-accessibility-suite)
  - [Cross-viewport layout matrix](#cross-viewport-layout-matrix)
- [Security and accessibility](#security-and-accessibility)
- [Built with](#built-with)
- [Prerequisites](#prerequisites)
- [Quick start](#quick-start)
- [HTTP API](#http-api)
- [Configuration](#configuration)
- [Google Cloud Run deployment](#google-cloud-run-deployment)
- [Assumptions and limitations](#assumptions-and-limitations)
- [Repository layout](#repository-layout)
- [License](#license)

## Chosen vertical

**Vertical:** `[Sample] Societal Benefit` — *Universal Bridge Between Human Intent and Complex Systems*.

Relay targets high-stakes societal bottlenecks where unstructured human inputs must interface with rigid institutional protocols under time pressure: emergency clinical intake (medical), monsoon flood and traffic routing (disaster response), rural maternal referral (community health), and contaminated product recalls (civic safety).

## What it is

Relay exposes a split-screen triage workbench with zero marketing fluff on the first viewport:

- **Unstructured Intake Bench (left):** Accepts messy free-form text, live microphone voice dictation (Web Speech API), weather/traffic/sensor feeds, and multimodal attachments (images, audio, text, PDF), plus four one-click real-world scenarios.
- **Verified Action Bridge (right):** Runs multimodal extraction (`gemini-3.5-flash-lite` or deterministic fallback), enforces deterministic safety invariants, surfaces `BLOCKER` and `WARNING` intercepts, builds an interactive role-tagged checklist (`CLINICIAN`, `EMS`, `DISPATCH`, `CITIZEN`), and compiles copyable/downloadable **HL7 FHIR R4**, **OASIS CAP v1.2**, **112/108 Responder Script**, and **Provenance Trace** tabs.
- **Dual Visual Worlds:** Switchable between **Field Daylight** (high-contrast clinical paper surface for bright environments) and **Night Dispatch** (low-glare dark instrument panel for ambulance/command desks).

## Visual overview

| Field Daylight (ER Cardiac & Allergy Stack) | Night Dispatch (Monsoon Flood & Pileup) |
| --- | --- |
| ![Relay Field Daylight ER Triage](docs/screenshots/relay-daylight-er.png) | ![Relay Night Dispatch Flood Triage](docs/screenshots/relay-night-flood.png) |

Mobile 390px layout (zero horizontal overflow, 44px minimum touch targets):

![Relay Mobile Responsive View](docs/screenshots/relay-mobile-er.png)

## Approach and logic

### Two-stage neuro-symbolic architecture

Relay separates **probabilistic multimodal parsing** from **deterministic safety verification**:

1. **Stage 1 — Multimodal Schema Extraction (`server/geminiExtractor.ts`):** When a `GEMINI_API_KEY` is configured (server environment or session BYOK header `x-gemini-api-key`), Relay invokes `@google/genai` (`gemini-3.5-flash-lite`) with `responseMimeType: "application/json"`, a strict `responseSchema`, multimodal `inlineData` parts for images/audio/PDFs, a 28-second `AbortController` timeout, and one transient 503/429 retry. Every response is validated with Zod (`extractedSignalBundleSchema`) before entering the safety gate. When no key is supplied or Gemini is unreachable, Relay runs `src/core/fallbackExtractor.ts` and labels the engine mode honestly as `deterministic-fallback`.
2. **Stage 2 — Deterministic Safety & Contradiction Gate (`src/core/safetyGate.ts`):** A pure, zero-I/O TypeScript verification engine evaluates extracted facts against clinical, physiological, and route-safety invariants. It partitions candidate directives into strictly disjoint `verifiedActions` and `blockedActions`, escalates priority to `P1_CRITICAL` whenever a blocker or critical vital breach exists, and injects mandatory remediation actions.
3. **Stage 3 — Complex System Compilers (`src/core/adapters.ts`):** Deterministically compiles the verified output into standards-compliant **HL7 FHIR R4** (`Bundle` with `Patient`, `AllergyIntolerance`, `MedicationStatement`, `Condition`, `Observation` including LOINC `8867-4` heart rate, `DetectedIssue`, stopped `MedicationRequest`, and `Task` entries), **OASIS CAP v1.2** XML/JSON (`Restricted` scope for medical PHI, `Public` scope for civic/disaster alerts), and a spoken responder script.

### Why LLM extraction alone is unsafe

General-purpose language models summarize messy notes fluidly but can overlook a buried allergy on page 3, miss drug-class cross-reactivity (e.g., Penicillin anaphylaxis vs. Amoxicillin-Clavulanate / Augmentin), recommend dosing a pediatric patient without recorded weight, or accept an unverified social-media rumor as confirmed fact. Relay never lets raw LLM output reach a responder checklist unverified: every extracted directive must survive `evaluateSafetyGate`.

### Deterministic safety gate rules

| Rule Code | Trigger Condition | Gate Effect |
| --- | --- | --- |
| `DRUG_ALLERGY_CONFLICT` | Penicillin/Sulfa/NSAID allergy matches proposed order (including stem & brand aliases, dosage-agnostic) | `BLOCKER`, moves order to `blockedActions`, escalates to `P1_CRITICAL` |
| `DRUG_INTERACTION_BLEED_RISK` | Bidirectional Anticoagulant + NSAID overlap (e.g., Warfarin + Ibuprofen, or active Aspirin + proposed Warfarin) | `BLOCKER` with active bleed or `WARNING`, blocks proposed conflicting order |
| `PREGNANCY_TERATOGEN_CONFLICT` | Gestation / pregnancy combined with ACE inhibitor, Warfarin, Isotretinoin, or Methotrexate | `BLOCKER`, blocks teratogenic order, escalates to `P1_CRITICAL` |
| `RENAL_METFORMIN_CONTRAINDICATION` | Renal impairment / CKD / contrast CT alongside Metformin | `WARNING`, recommends 48h Metformin hold and creatinine check |
| `PEDIATRIC_WEIGHT_MISSING` | Patient age under 12 years without `weightKg` when medication orders are proposed | `BLOCKER`, blocks unweighed pediatric dosing orders pending weight |
| `CRITICAL_VITAL_THRESHOLD` | `BP >= 160/110`, `SpO2 < 90%`, or `HR > 130` / `< 45 bpm` | `BLOCKER`, escalates to `P1_CRITICAL` emergency stabilization |
| `ROUTE_HAZARD_BLOCKED` | Proposed dispatch corridor intersects active hazard (distinguishing elevated flyovers from submerged underpasses) | `BLOCKER`, withholds unsafe route directive, issues bypass remediation |
| `UNCORROBORATED_RUMOR` | Single-source claim lacks sentence-level confirmation in telemetry/sensor feed | `WARNING`, adds item to `needsConfirmation` |
| `CONTAMINATED_LOT_RECALL` | Product batch/lot matches active contamination or regulatory recall bulletin | `BLOCKER`, issues quarantine and poison-control escalation |

## How the solution works

### End-to-end pipeline

```mermaid
flowchart LR
    A["Messy Inputs (Text, Voice, Photos, Telemetry)"] --> B["Zod + Size/MIME Validation"]
    B --> C{"GEMINI_API_KEY present?"}
    C -- Yes --> D["Gemini 3.5 Flash Lite (Schema + Multimodal)"]
    C -- No / Transient Error --> E["Deterministic Extractor Fallback"]
    D --> F["Zod Schema Guard"]
    F -- Valid --> G["Deterministic Safety Gate"]
    F -- Malformed --> E
    E --> G
    G --> H["Verified Checklist + Safety Intercepts"]
    G --> I["HL7 FHIR R4 Bundle"]
    G --> J["OASIS CAP v1.2 Alert"]
    G --> K["Responder Script + Provenance Trace"]
```

### Pre-loaded societal scenarios

1. **ER Cardiac & Allergy Stack (`medical`):** Caregiver voice note (`SpO2 88%`, `HR 136 bpm`) + clinic slip prescribing Augmentin (Amoxicillin-Clavulanate) and Ibuprofen against buried Penicillin anaphylaxis, active Warfarin, and Metformin with renal impairment. Relay blocks Amoxicillin-Clavulanate and Ibuprofen, flags Metformin renal hold, and outputs an HL7 FHIR R4 Bundle with `DetectedIssue` and stopped `MedicationRequest` records.
2. **Monsoon Flood & Pileup (`disaster`):** Multi-vehicle pileup + eyewitness voice memo (`Silk Board Underpass` chest-deep water) + IMD Red Alert telemetry + an unverified WhatsApp bridge-collapse rumor at `Electronic City Phase 2`. Relay blocks the flooded underpass route, keeps elevated `Silk Board Flyover` unblocked, flags only the uncorroborated Electronic City claim, and compiles a public OASIS CAP v1.2 alert.
3. **Rural Maternal Referral (`maternal`):** ASHA worker voice note with `BP 164/112 mmHg` at `34 weeks gestation`, `PHC` Magnesium Sulfate stockout, and an unsafe `Lisinopril 10mg` slip. Relay blocks Lisinopril as a pregnancy teratogen, triggers `P1_CRITICAL`, and generates a `108` ALS ambulance dispatch script.
4. **Contaminated Lot & Recall (`civic`):** Citizen label OCR (`Batch #CS-9042`) for a 6-year-old child without recorded weight, matched against a regulatory diethylene glycol recall bulletin. Relay triggers `CONTAMINATED_LOT_RECALL` and `PEDIATRIC_WEIGHT_MISSING`, blocking extra unweighed medication doses.

### Complex system adapters

- **Responder Script:** Spoken handoff formatted for 112 / 108 / ER triage with one-click copy and user-triggered Web Speech readback (muted by default).
- **HL7 FHIR R4:** Collection `Bundle` containing `Patient`, `AllergyIntolerance`, `MedicationStatement`, `Condition`, `Observation` (`BP`, `SpO2`, `Heart Rate`), `DetectedIssue`, stopped `MedicationRequest`, and `Task` entries using consistent `urn:uuid` references.
- **OASIS CAP v1.2:** Escaped, control-char-sanitized XML and JSON alerts using CAP v1.2 XSD `+00:00` timestamps and `Restricted` vs. `Public` scope separation.

## Verification and proof

### Formal property verification

`verify/check.mjs` runs an exhaustive explicit-state model checker directly against the real pure functions (`assertValidSignalBundle`, `evaluateSafetyGate`) in `src/core/safetyGate.ts`, tracked in `verify/ledger.tsv`:

| Property ID | Kind | Level | Checked Scope | Status |
| --- | --- | --- | --- | --- |
| `safety-disjoint` | Invariant | Exhaustive | `blockedActions` and `verifiedActions` share zero action IDs across all 23 reachable states | Holds |
| `safety-p1-floor` | Invariant | Exhaustive | `severity` never drops below `P1_CRITICAL` when `blockedCount > 0` | Holds |
| `safety-contradiction-post` | Postcondition | Exhaustive | Every conflict class triggers expected finding code, status, and block count | Holds |
| `safety-liveness` | Liveness | Exhaustive | Every valid ingested `SignalBundle` terminates in `verified` with at least 1 action | Holds |

Commands:

```bash
npm run verify:properties
100x verify status
100x verify mutate --all --max 100 --jobs 4
```

### Automated unit, API, and accessibility suite

32 automated tests across 7 test files verify core clinical safety invariants, adapters, fallback extraction, response caching, API security, and WCAG accessibility:

| Suite | Coverage | Command |
| --- | --- | --- |
| Core Safety (`src/core/safetyGate.test.ts`) | 9 tests: empty/oversized guards, allergy dosage bypass, bidirectional bleed risk, flyover vs underpass distinction, negation handling, end-to-end checks | `npm test` |
| System Adapters (`src/core/adapters.test.ts`) | 2 tests: FHIR R4 `Observation` (LOINC `8867-4`), `DetectedIssue`, stopped `MedicationRequest`, `Task`, XML entity escaping, CAP v1.2 `+00:00` & `Restricted`/`Public` scope | `npm test` |
| Fallback Extractor (`src/core/fallbackExtractor.test.ts`) | 3 tests: all 4 societal domains, vital/allergy negation boundary checks, duplicate directive suppression, sentence-level telemetry corroboration | `npm test` |
| Response Cache (`server/cache.test.ts`) | 4 tests: non-reversible API key fingerprinting, incremental SHA-256 bundle hashing, LRU eviction at capacity, TTL expiration | `npm test` |
| Gemini Extractor (`server/geminiExtractor.test.ts`) | 4 tests: no-key fallback, multimodal `inlineData` schema check, transient 503 retry, malformed JSON fallback | `npm test` |
| Express API & Security (`server/index.test.ts`) | 9 tests: Helmet CSP/referrer headers, scenario `Cache-Control`, CORS rejection (`403`), rate limiting (`429`), MIME/base64 guards (`400`), `X-Cache` HIT/MISS/bypass, key format check | `npm test` |
| UI & WCAG Accessibility (`src/App.test.tsx`) | Interactive tab keyboard navigation (`ArrowRight`), checkbox state, lazy modal `Escape` handling, and `axe-core` audit (0 violations) | `npm test` |
| Static Analysis & Types | Strict TypeScript (`noEmit`) and ESLint (`eslint-plugin-jsx-a11y`, complexity rules, `--max-warnings=0`) | `npm run typecheck && npm run lint` |

### Cross-viewport layout matrix

Verified via `100x shots --matrix all` across 15 viewports (from 280px narrow foldables and 390px mobile to 3440px ultrawide) and 5 interactive states (75 renders, 18,540 DOM elements checked): **0 broken elements, 0 weak elements, 0 info warnings**.

## Security and accessibility

- **Security:** Helmet CSP (`default-src 'self'`, `Referrer-Policy: no-referrer`, `x-powered-by` disabled), gzip/brotli compression (`compression`), strict `ALLOWED_ORIGINS` + same-host CORS enforcement (`403` on untrusted origins), `trust proxy` enabled for Cloud Run IP isolation, bounded sliding-window rate limiter (`429` above 60 req/min per IP), bounded LRU+TTL response caching with SHA-256 secret fingerprinting, Zod input validation, strict attachment MIME allowlist, decoded base64 byte-size verification (1.5 MB per file, 4 MB total), XML control-char stripping, and session-only BYOK key storage (`sessionStorage`, never persisted or committed).
- **Accessibility (WCAG 2.2 AA):** Skip-to-workbench link with safe-area support, semantic landmarks (`<header>`, `<main>`, `<footer>`), ARIA tablist with `ArrowLeft`/`ArrowRight`/`Home`/`End` focus movement, `tabIndex={0}` on scrollable code panels, lazy-loaded modal `Escape` and `Tab` focus trapping with focus restoration, `44x44px` minimum touch targets on all controls and checklist rows, `>= 3:1` non-text input/checkbox border contrast, `>= 4.5:1` text contrast across both themes, and `prefers-reduced-motion` support.

## Built with

| Component | Role in Relay |
| --- | --- |
| React 19 + TypeScript + Vite | Split-screen triage workbench with strict type checking |
| Tailwind CSS v4 + CSS Tokens | Dual visual worlds (`Field Daylight` and `Night Dispatch`) |
| Lucide React | Uniform-stroke SVG iconography (zero emoji UI chrome) |
| Node.js 22 + Express 5 | Unified API and compressed static asset server (`PORT=8080` Cloud Run ready, LRU response caching, immutable `/assets/` cache headers) |
| Google Gemini SDK (`@google/genai`) | Multimodal structured extraction (`gemini-3.5-flash-lite`) with Zod validation |
| Helmet + CORS + Zod | Security headers, origin allowlist, rate limiting, and payload validation |
| Vitest + Supertest + axe-core | Unit, API security, and automated WCAG accessibility testing |
| `verify/check.mjs` (`100x verify`) | Explicit-state formal model checker and mutation proof ledger |

## Prerequisites

- Node.js 22+
- npm 10+
- Optional: a Google Gemini API key (`GEMINI_API_KEY`) for live multimodal extraction (Relay works immediately without a key using its deterministic engine)

## Quick start

```bash
npm install
cp .env.example .env   # optional: add GEMINI_API_KEY
npm run dev
```

- Web workbench: `http://localhost:5173`
- API health check: `http://localhost:3001/api/health`

Run all verification checks:

```bash
npm run typecheck && npm run lint && npm test && npm run verify:properties && npm run build
```

## HTTP API

| Method | Path | Role |
| --- | --- | --- |
| `GET` | `/api/health` | Service health and whether server `GEMINI_API_KEY` is configured |
| `GET` | `/api/scenarios` | Returns the 4 pre-loaded societal benefit scenarios |
| `POST` | `/api/triage` | Validates `SignalBundle`, runs Gemini or deterministic fallback, enforces `evaluateSafetyGate`, and returns `{ result, payloads, fallbackReason }` |

Optional request header on `POST /api/triage`: `x-gemini-api-key` for per-session BYOK Gemini execution.

## Configuration

See [`.env.example`](.env.example). Never commit `.env`.

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3001` (`8080` in Docker/Cloud Run) | HTTP listen port |
| `GEMINI_API_KEY` | unset | Enables live `@google/genai` multimodal extraction |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Override Gemini model ID |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,...` | Explicit CORS origin allowlist |

## Google Cloud Run deployment

[`Dockerfile`](Dockerfile) provides a multi-stage `node:22-alpine` non-root container listening on `PORT=8080` with a `/api/health` healthcheck:

```bash
gcloud run deploy relay-triage-bridge \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_MODEL=gemini-3.5-flash-lite \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

## Assumptions and limitations

- **Decision-support boundary:** Relay is a triage and verification bridge, not an autonomous medical device or live 112/911 carrier dialer. Clinicians, dispatchers, or responders must confirm outputs before field execution.
- **Deterministic fallback scope:** When `GEMINI_API_KEY` is absent or unavailable, `src/core/fallbackExtractor.ts` parses structured/semi-structured text channels and attachment OCR hints deterministically; raw binary image pixels and raw audio streams require a live Gemini API key for multimodal perception.
- **Single-bundle safety model:** `verify/check.mjs` exhaustively proves invariants for single-bundle state transitions across the 9 modeled safety finding classes and does not model multi-user database persistence or live external EHR API transport.

## Repository layout

```text
src/core/             Pure types, safety gate, FHIR/CAP adapters, fallback extractor, scenarios, core tests
src/components/       IntakeBench, ActionBridge, SystemPayloadsPanel, CodePayloadViewer, SettingsDrawer (lazy)
src/App.tsx           Workbench state, AbortController race guard, memoized callbacks, dual-theme switcher
server/               Express API, LRU+TTL cache, Gemini multimodal extractor, compression, security middleware, API tests
verify/               Formal property checker (check.mjs), ledger.tsv, history.tsv, mutation proofs
docs/screenshots/     Desktop and mobile verification captures
.github/workflows/    CI pipeline (typecheck, lint, test, verify:properties, build)
Dockerfile            Multi-stage non-root Cloud Run container (PORT=8080)
```

## License

MIT License — see [`LICENSE`](LICENSE) for details.
