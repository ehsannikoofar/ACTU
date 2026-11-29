# V1 Audit — ACTU Virtual Follow-Up (two-agent proof of concept)

> **Scope:** the code at tag **`v1.0`** (commit `1185bf2`, 2026-11-29), on branch `claude/beautiful-cannon-2idmb5`. V2 work happens on branch `v2`; nothing at `v1.0` is modified.
> **Evidence:** this document draws on code reading, automated tests, and live tests against the Epic sandbox on 2026-11-26/27/28/29, plus the project owner's own test reports. Each finding is labelled **Verified**, **Reported** (by the owner) or **Not verified**.
> **Related docs:**
> - `docs/pathway-spec.md`: clinical pathway, rules R-01…R-17.
> - `docs/poc-plan.md`: PoC scope, Epic findings, FHIR mapping (§9), owner decisions (§12, §2.3b).
> - `docs/traceability.md`.
> - There is **no `docs/fhir-mapping.md`**. The mapping lives in `poc-plan.md` §9.

---

## 1. Architecture overview

**Stack:**
- Next.js 16 (App Router) + TypeScript, on one Node process (`npm run dev` on the presenter's laptop).
- `@anthropic-ai/sdk` for Claude; `@modelcontextprotocol/sdk` for MCP.
- A file store under `data/` (gitignored).
- 35 Vitest tests.
- EN/FR dictionaries, generated from `scripts/gen_i18n.py`.

```mermaid
flowchart LR
  subgraph Browser
    CL[Clinician pages<br/>/worklist · /patients/:id · /demo · /signin]
    PT[Patient pages simulated phone<br/>/patient · /patient/:id · /patient/:id/call]
  end
  subgraph "Next.js server (one process)"
    AUTH[SMART auth<br/>lib/epic/smart.ts · api/auth/*]
    SES[(Sessions — in memory<br/>lib/session.ts)]
    ST[(data/state.json<br/>lib/store.ts)]
    AUD[(data/audit.jsonl<br/>lib/audit.ts)]
    SVC[lib/service.ts<br/>outreach sync · worklist · screening]
    PW[lib/pathway/*<br/>questionnaire · suitability · glycemia · outreach]
    A1[Agent 1 — outreach call<br/>lib/agents/outreach-call.ts]
    A2[Agent 2 — decision assistant<br/>lib/agents/assistant.ts]
    MCP[MCP client → in-process<br/>Epic FHIR MCP bridge<br/>lib/mcp/*]
    W[EpicWriter<br/>lib/epic/writer.ts]
  end
  EPIC[(Epic FHIR sandbox)]
  CLAUDE[(Claude API)]
  CL --> AUTH --> EPIC
  AUTH --> SES
  PT --> SVC
  CL --> SVC --> PW
  PT --> A1 --> CLAUDE
  CL --> A2 --> CLAUDE
  A2 --> MCP --> EPIC
  A2 --> PW
  SVC --> ST
  W --> EPIC
  SVC --> AUD
```

### 1.1 Modules
| Module | Responsibility |
|---|---|
| `lib/config.ts` | Environment config (`.env`): Epic base URL, client IDs, data source (epic/offline), Claude model, optional `EPIC_MCP_URL` |
| `lib/session.ts` | Opaque httpOnly cookie → **in-memory** session holding the clinician and patient Epic tokens |
| `lib/epic/smart.ts` | SMART discovery, PKCE (S256) public-client authorize URL, token exchange; standalone **and** EHR launch |
| `lib/epic/fhir.ts` | FHIR R4 client (read/search/create/Binary) + an **offline** source with hand-written sample data |
| `lib/epic/writer.ts` | `writeToEpic()`: attempts the Epic write, records `created`/`failed`/`local_only` on screen and in the audit log |
| `lib/epic/resources.ts`, `decision-note.ts` | `DocumentReference` (clinical note) builder; text of the single APN decision note |
| `lib/mcp/epic-fhir-server.ts` | **Read-only MCP server** (7 tools) scoped to ONE patient, backed by Epic FHIR |
| `lib/mcp/client.ts` | Connects Agent 2 to the bridge over an in-memory transport, or to `EPIC_MCP_URL` over Streamable HTTP |
| `lib/pathway/*` | Pure, tested logic: 10-item questionnaire, Suitability Index (30/30/20/10/10), glycemia flag, 72/48/24 h outreach state machine |
| `lib/service.ts` | Outreach sync (applies due invites/reminders), worklist assembly, recording screenings, OR-note seeding, encounter lookup |
| `lib/store.ts`, `lib/clock.ts`, `lib/audit.ts` | App state file, demo clock (offset), append-only audit log (IDs only) |
| `lib/demo/cohort.ts` | 4 Epic sandbox test patients with **synthetic** procedures, OR notes and distances |

### 1.2 Routes
| Route | Who | Purpose |
|---|---|---|
| `GET /api/auth/login/[role]` | clinician / patient | Standalone SMART launch (PKCE) |
| `GET /api/auth/launch` | Epic (LaunchPad / Hyperspace) | SMART **EHR launch**; accepts only `iss` = configured Epic FHIR base |
| `GET /api/auth/callback/[role]` | Epic redirect | Code → token exchange; tokens stored server-side; granted scopes audited |
| `POST /api/auth/logout`, `POST /api/lang` | any | Sign out; EN/FR cookie |
| `POST /api/demo` | presenter (`check-mcp`, `seed-or-notes` need the clinician) | Clock jump · reset · file synthetic OR notes · MCP data check |
| `POST /api/patients/[id]/questionnaire` | signed-in MyChart patient (must match enrollment) | Submit the 10 answers + synthetic photo |
| `GET /api/patients/[id]/photo` | clinician or the matching patient | Serve the stored photo |
| `POST /api/patients/[id]/assistant` | clinician | Run Agent 2 (Server-Sent Events progress) |
| `POST /api/patients/[id]/decision` | clinician | Record the APN decision; file ONE clinical note to Epic |
| `POST /api/call/[id]` | clinician session (agent acts for ACTU) | Agent 1 call: start / say / photo / unreached |
| Pages | — | `/`, `/signin`, `/worklist`, `/patients/[id]`, `/patient`, `/patient/[id]`, `/patient/[id]/call`, `/demo` |

### 1.3 Data flow (happy path)
1. **Sign-in:** the clinician signs in through an EHR launch from Epic LaunchPad. The token is held in server memory.
2. **Outreach:** the demo clock passes V−72 h, and `syncOutreach()` records "invite sent" (a simulated MyChart message). At V−48 h it records "reminder sent". At V−24 h the call becomes due.
3. **Patient screening:**
   - **MyChart path:** the patient signs in to MyChart (real SMART patient login), answers 10 items and picks a synthetic photo. Answers are stored in `data/state.json`.
   - **Call path:** Agent 1 runs the call and stores the answers and the photo.
4. **Agent 2:**
   - Claude vision analyses the photo.
   - Claude researches the chart through 7 MCP tools (Epic FHIR reads).
   - Deterministic code computes the glycemia flag and the Suitability Index.
   - The result is stored.
5. **APN decision:** the APN chooses the route, and the app files ONE `DocumentReference` note (answers + AI findings + index + decision) to the patient's latest encounter. Every step is recorded in the audit log.

### 1.4 Epic / MCP integration points
| Integration | Implementation | Status |
|---|---|---|
| SMART discovery | `/.well-known/smart-configuration` | ✅ Verified |
| Clinician **standalone** sign-in | public client + PKCE | ❌ Epic-side failure (B1) |
| Clinician **EHR launch** (LaunchPad) | `/api/auth/launch` | ✅ Reported working by owner on 2026-11-28 (worklist showed live Epic names) |
| Patient MyChart sign-in | public client + PKCE, `launch/patient` | ✅ Verified end to end on 2026-11-26/27 (`fhircamila`) |
| FHIR reads: Patient | worklist, review page | ✅ Reported (live names) |
| FHIR reads: Condition, Observation, MedicationRequest, DocumentReference, Encounter | MCP bridge tools | ⚠ Reported: Agent 2 "ran properly" (2026-11-28). The per-tool results (Demo → *Check Epic data via MCP*) were **not reported** |
| `QuestionnaireResponse.Create` | removed in Option A | ❌ Not available (B3) |
| `DocumentReference.Create` (OR note, decision note) | `writeToEpic` | ⚠ **Not verified live** (B5) |
| Patient messaging (MyChart) | simulated phone screens | ❌ No API for third-party apps (B8) |
| open.epic MCP (`mcp.open.epic.com`) | not used at runtime | Documentation-only server (no PHI). Epic's patient-data MCP connectors are announced for Q1 2027 |

---

## 2. The two existing agents

### Agent 1: Outreach Agent
| | |
|---|---|
| **Does** | Runs the pre-visit outreach timeline, and at V−24 h runs an in-browser voice/video call that collects the 10 screening answers and, with consent, a still photo of the incision. It gives no clinical advice, and every call opens with a fixed 911 safety sentence. |
| **Triggered by** | **Timeline:** `syncOutreach()` on every page load / API call (lazy; there is no background scheduler). **Call:** the presenter clicks *Answer* on the patient's simulated phone once the stage is `call_due`. |
| **Reads** | Demo clock, enrollment events (`data/state.json`), visit time. During the call: the transcript so far and the draft answers. |
| **Writes** | Outreach events (`invite_sent`, `reminder_sent`, `call_started`, `call_completed`, `call_unreached`), answers, photo (`data/photos/`), audit entries. **Nothing to Epic** (Option A). |
| **Model use** | `nextTurn()`: Claude (`claude-opus-5-5`, effort `low`) returns structured JSON per turn: `{say, updates[], video_consent, request_photo_capture, patient_unavailable, done}`. The opening line is fixed text. |
| **Browser** | Web Speech API (STT/TTS: Chrome/Edge), Yes/No buttons, typed fallback, synthetic or real camera feed. |
| **Status** | Timeline: ✅ verified (tests + browser walkthrough). **Conversation: ⚠ not verified live.** No Claude key was available in the build environment, and the owner has not reported a call test. |

### Agent 2: Clinical Decision Assistant
| | |
|---|---|
| **Does** | Analyses the wound photo, researches the Epic chart through MCP tools, computes the glycemia flag and the Virtual-care Suitability Index, and lays out options for the APN. **The APN decides.** |
| **Triggered by** | The clinician clicks **Run assistant** on `/patients/[id]` once the screening is complete. Progress streams as SSE. |
| **Reads** | Photo file. Answers. Epic via MCP bridge tools: `get_patient_summary`, `list_conditions`, `list_medications`, `get_glycemic_labs`, `get_recent_vitals`, `find_operative_note`, `get_screening_questionnaire`. Plus direct FHIR reads of Conditions and labs for the deterministic glycemia rule. |
| **Writes** | `AssistantResult` to the state file; audit entries. The Epic write happens only when the APN records the decision (`DocumentReference`). |
| **Model use** | (1) Photo: Claude vision with structured output (4 findings + confidence). (2) Chart: Claude tool loop over the MCP tools, structured `ChartFindings` (closure method quoted from the OR note, summary). Server-side refusal fallbacks are enabled. |
| **Status** | ✅ **Reported working** by the owner (2026-11-28). The quality of its findings has not been reviewed yet. |

---

## 3. What's broken

| # | Failure (what the user sees) | Evidence | Root cause | V1 handling |
|---|---|---|---|---|
| **B1** | "Sign in with Epic" (clinician) lands on a blank Epic page, or `fhir.epic.com/HSWeb_uscdi/?ticket=…` never shows a form | **Verified** 2026-11-26, -27 and today (2026-11-29): the page's own scripts/CSS return **HTTP 404 from Epic** (10 failures today), e.g. `/HSWeb_uscdi/HSWeb_uscdi_1210-1/Assets/Core/Scripts/Shell.cjs`. The MyChart login page loads fine. | **Epic-side defect** in the sandbox clinician login page. Not our code or registration. | `/signin` page leads with the **EHR launch** via LaunchPad, which avoids this page. |
| **B2** | Signed out after about an hour, or after restarting the app; must re-launch | **Reported** 2026-11-29 | (a) Sessions are **in memory** (`lib/session.ts`), so a restart clears them. (b) A public client gets **no refresh token**, and the Epic access token lasts ~1 h. | Documented. Re-launch from LaunchPad. |
| **B3** | Check-in "saved locally, Epic refused (HTTP 403)" (before Option A) | **Verified** 2026-11-26/27: the granted scope was only `patient/Patient.read`. Epic API catalog **id 10023**: `QuestionnaireResponse.Create (Patient-Entered Questionnaires)`: usage scopes *Backend Systems, Clinicians* (no Patients). It *"only supports answering patient-entered questionnaires assigned to an appointment or a questionnaire series."* | **Epic platform restriction.** A custom questionnaire can't be filed as a QuestionnaireResponse, by either app. | **Option A:** answers are filed inside the APN decision note (`DocumentReference`). |
| **B4** | OAuth2 Error "Something went wrong trying to authorize the client" | **Verified/Reported** 2026-11-26…28 | **Configuration**, now resolved: (a) **production** client IDs were used instead of **non-production**; (b) `.env` still held the old production clinician ID during the LaunchPad test; (c) `npm run check:epic` originally overstated its result. Epic validates the redirect URI only *after* sign-in, so the check proves only that the client ID is known. | Fixed. Diagnostics added: `npm run check:epic`, the `[EHR launch]` console line, scopes in the audit log. |
| **B5** | Unknown whether OR notes and the decision note reach Epic | **Not verified.** `DocumentReference.Create (Clinical Notes)` is listed for Clinicians (catalog id 1046) and needs an encounter. Live attempts need the clinician session; results not yet reported. | Untested. Possible causes if it fails: API not on the clinician app, missing encounter, sandbox rule. | Failures are shown on screen ("Epic refused — kept locally") and audited. |
| **B6** | — (design gap) | Code: the questionnaire lives in `lib/pathway/questionnaire.ts` (TypeScript), **not** as a FHIR `Questionnaire` resource. Epic's sandbox `Questionnaire` is read-only, and only Epic-built questionnaires exist there. | Missing artifact | None. Relevant to V2 ("same FHIR Questionnaire as the form"). |
| **B7** | Patient pages require each patient to sign in to MyChart; a new MyChart login replaces the previous one in the same browser | Code (`lib/guards.ts#requirePatient`) | By design for V1 (real Epic patient auth). There is **no link-based patient context** (no signed tokens). | None. Relevant to V2 entry links. |
| **B8** | "MyChart" notifications are simulated | Catalog: the only `Communication.Create` is *(Community Resource Communication)*, Clinicians/Backend only; no API to send a MyChart message to a patient was found | **Epic platform limitation** for third-party apps | Simulated phone screens, labelled. |
| **B9** | Agent 1 call not validated end to end | Not verified (no key in build environment; no owner report) | Untested | — |
| **B10** | Not hostable as-is on serverless (e.g. Vercel) | Code: file store + in-memory sessions + local photos | Laptop-first design | Fine on a laptop. |
| **B11** | Build warning "Dynamic filesystem access causes tracing of the whole project" | `next build` | Turbopack file tracing for `fs` writes | Harmless locally. |

> The owner reports that "V1 does not currently work". From the evidence, the core flows work through LaunchPad (B1 workaround). The remaining failures are B1 (Epic-side), B2 (session lifetime) and the unverified items B5/B9. **The owner's current symptom needs to be confirmed** before V2 fixes are finalised.

---

## 4. Recommendation for V2

Agent 3 (avatar) needs four things from the foundation:
1. **Patient context without a MyChart login:** the patient arrives from a link.
2. **One questionnaire definition**, shared by the form, Agent 1 and the avatar.
3. **Write-back** that works with **no clinician browser session**: Tavus's servers call our LLM endpoint, not the clinician's browser.
4. An endpoint **reachable by Tavus over public HTTPS**. A laptop's `localhost` is not reachable from Tavus's cloud.

### Must fix in V2 (foundation for Agent 3)
| ID | Fix | Why |
|---|---|---|
| **F1** | **Shared questionnaire as a FHIR R4 `Questionnaire`** (local canonical, EN/FR), generated from the same item list. Form, Agent 1 call and avatar all produce the same **FHIR `QuestionnaireResponse`** object. | B6. Gives one definition and identical output from every channel. |
| **F2** | **Signed, short-lived, single-use patient links** (server-side token store, no PHI in the URL) giving patient context for the questionnaire and the avatar | B7. This is the avatar's entry point. |
| **F3** | **Server-side Epic access that doesn't depend on the clinician's browser**: an Epic **Backend Systems** app (SMART Backend Services, `client_credentials` + signed JWT). It needs a third app registration with an uploaded public key; I generate the key pair. | B2 + avatar write-back from a server-to-server call. It also matches Epic's announced MCP connectors ("backend context"). |
| **F4** | **Persist sessions** to disk, so a restart doesn't sign the presenter out | B2a. Small change. |
| **F5** | **Verify write-back live** (`DocumentReference.Create`) and settle what the avatar writes | B5 + B3. The `QuestionnaireResponse` can't be filed in Epic (B3). V2 can store it locally and file it inside a note (as V1 does), unless you choose otherwise. |
| **F6** | **Public HTTPS URL for the Tavus custom-LLM endpoint**: a tunnel from the laptop (e.g. Cloudflare Tunnel or ngrok) or simple hosting | Tavus calls the endpoint from its cloud. To confirm in Phase 1 against the Tavus docs. |
| **F7** | **Refactor Agent 1's conversation engine** into a shared "conversational questionnaire" module used by Agent 1, avatar text mode and the Tavus endpoint | Avoids three diverging copies of the same logic. Done on `v2` only; `v1.0` is untouched. |

### Can wait
| Item | Reason |
|---|---|
| B1 standalone login | Epic-side. The LaunchPad workaround works. |
| B8 real MyChart messages | Not possible for third-party apps. V2 uses a message preview/simulator as requested. |
| B10/B11 hosting hardening | Only needed if a permanent web address is required (F6 can use a tunnel). |
| Recorded offline fixtures, background scheduler, pilot KPIs | Not needed for the avatar or the demo. |
| B9 Agent 1 live validation | Worth doing, but it no longer blocks V2 once F7 shares the engine; the avatar's text mode exercises the same code. |

### Decisions needed
1. **Your current symptom:** what fails today when you run V1?
2. **QuestionnaireResponse write-back:** Epic won't accept a custom questionnaire response (B3). For the avatar, should V2:
   - (a) store the FHIR `QuestionnaireResponse` locally and file its content in a clinical note, as V1 does (recommended); or
   - (b) something else?
3. **F3 Backend Systems app:** OK to add a third Epic app registration?
4. **F6:** a tunnel from your laptop (no hosting cost), or a hosted web address?
