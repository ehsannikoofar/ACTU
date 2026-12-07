# Traceability — pathway → screen → code → test

Rule and step IDs come from [`pathway-spec.md`](pathway-spec.md). PoC scope is in [`poc-plan.md`](poc-plan.md).

| Pathway element (report source) | Screen | Code | Test |
|---|---|---|---|
| S-01 Closure method documented (Table 11, Rec. 2) — synthetic OR note | Demo controls → *File synthetic OR notes* | `lib/demo/cohort.ts`, `lib/service.ts#seedOrNote`, `lib/epic/resources.ts#clinicalNote` | manual (needs Epic) |
| S-02 / R-01 Q1: sutures to remove? (Fig. 7) — read from OR note | Patient review → Assistant → *Closure* | `lib/agents/assistant.ts` (ChartSchema `closure_method`), MCP tool `find_operative_note` | `tests/pathway.test.ts` (retention / unknown closure scoring) |
| S-04 Screening due V−72 h; MyChart invite (slide 11) | Patient phones | `lib/pathway/outreach.ts`, `lib/service.ts#syncOutreach` | `outreach timeline` tests (invite at V−72) |
| Reminder at V−48 h (slide 11) | Patient phones | same | `sends a reminder at V−48h` |
| Agent call within 24 h; video if consented else voice | Patient phones → *Answer* → Call | `lib/agents/outreach-call.ts`, `app/api/call/[id]/route.ts`, `app/patient/[id]/call/call-screen.tsx` | `makes the call due at V−24h`; call conversation: manual (needs Claude) |
| Call opens with 911 safety sentence (owner decision) | Call | `openingLine()` (fixed text) | manual |
| S-05 Questionnaire, 10 items (Table 10) | Check-in form; Patient review | `lib/pathway/questionnaire.ts`, `app/patient/[id]/checkin-form.tsx` | `questionnaire (Table 10)` |
| R-04 Screening for every patient incl. sutures | Worklist | cohort + outreach (no bypass) | outreach tests |
| Unreached call → RN follow-up | Worklist (Overdue/unreached tile) | `outreach.ts` stage `unreached` | `an unreached call is surfaced…` |
| R-05 Red flag = any Yes in Wound/Symptoms → **APN attention, no auto-route** (owner decision) | Worklist red rows; Assistant flags | `lib/pathway/suitability.ts` | `a questionnaire red flag…`, `each symptom item is a red flag` |
| Photo finding red flag (slide 11 "incision intact on photo") | Assistant → photo review | `assistant.ts#analysePhoto`, `photoRedFlags()` | `a photo finding at/above the 0.5…`, `low-confidence…` |
| R-10 Any No in Patient section → phone visit or local support | Decision options | `digitalReadiness()`, options | `digital readiness…` |
| D-1 Sutures + well → **both** local removal + APN check **and** in-person; APN picks (owner decision) | Decision form (with distance) | `computeSuitability` options | `retention/stay sutures…BOTH suture options` |
| R-11 Patient characteristics never exclude; glycemia only flags (owner decision) | Assistant flags | `lib/pathway/glycemia.ts` | `glycemia attention flag` suite; `never changes the score` |
| Suitability Index 0–100, weights 30/30/20/10/10 (owner-approved) | Assistant → index + breakdown | `lib/pathway/suitability.ts`, `clinical-config.ts` | `scores 100…`, `components always sum…` |
| R-16 AI recommends, APN decides | Decision form (only place a route is set) | `app/api/patients/[id]/decision/route.ts` | API smoke test (manual) |
| Decision documented (Table 11) — ONE note with answers, AI findings, index and decision (Option A) | Patient review → Epic write-back | `lib/epic/decision-note.ts`, `clinicalNote` via `writeToEpic`, `latestEncounterId` | `tests/decision-note.test.ts`; Epic filing: manual (needs clinician login) |
| Audit: who/what/when, no PHI | Patient review & Demo → audit | `lib/audit.ts` | manual check: no tokens/names in `data/audit.jsonl` |
| Bilingual EN/FR | Header toggle | `lib/i18n/*`, `scripts/gen_i18n.py` | `tests/i18n.test.ts` |
| Pilot KPIs (Table 17) | — (not in PoC scope) | — | — |

## V2: Agent 3 (AI virtual assistant)

| Requirement | Screen | Code | Test |
|---|---|---|---|
| MyChart message with questionnaire link + optional assistant link (simulated; no Epic outbound API) | Patient phones | `app/patient/phone.tsx#MessageLinks`, `lib/avatar/store.ts#recordSimulatedMessage` | browser walkthrough |
| Single-use, short-lived link; no PHI in URL; friendly expired/used page with contact number | `/a/<token>` → `/assistant`, `/assistant/link` | `lib/avatar/link-core.ts`, `app/a/[token]/route.ts` | `tests/agent3-foundation.test.ts` |
| Same FHIR Questionnaire; identical QuestionnaireResponse across channels | — | `lib/fhir/questionnaire.ts`, `recordScreening` | `tests/agent3-foundation.test.ts` |
| Conversational collection, rephrasing, mapping to linkIds | Assistant page | `lib/avatar/engine.ts`, `lib/avatar/claude-turn.ts` | `tests/agent3-engine.test.ts` (rules); conversation quality: manual (needs Claude key) |
| Code-generated read-back + explicit confirmation before submit | Assistant page | `lib/avatar/messages.ts#summary`, engine | engine tests |
| AI disclosure in greeting + always-visible "AI Assistant" badge | Assistant page | `messages.ts#greeting`, `assistant-client.tsx` | browser walkthrough |
| Red-flag acknowledgement, 911 sentence, KB-only answers, medical-question deferral | — | engine + `kb.ts` | engine tests |
| Live captions, text mode, EN/FR switch at any time | Assistant page | `assistant-client.tsx`, `/api/avatar/*` | browser walkthrough |
| Tavus custom LLM (Claude) via OpenAI-compatible SSE endpoint | — | `app/api/avatar/llm/chat/completions/route.ts`, `lib/avatar/openai-compat.ts` | `tests/agent3-llm-endpoint.test.ts`; live: needs tunnel |
| Automatic fallback to text; minute logging | Assistant page; Demo controls | `assistant-client.tsx#fallback`, `lib/tavus/client.ts#logUsage` | manual (needs Tavus video) |

## V3.1 (product feedback round 4)

Details and root causes: [`v3.1-changelog.md`](v3.1-changelog.md).

| Requirement | Screen | Code | Test |
|---|---|---|---|
| 1 · Short questionnaire, every item still stored under its own ID (CQ-1…7) | MyChart form | `lib/pathway/questionnaire.ts` (`GROUPS`, `applyChecklist`, `applyVideo`, `sanitizeAnswers`), `app/patient/[id]/checkin-form.tsx` | `tests/pathway.test.ts` |
| 1 · Family doctor from Epic, not asked (CQ-5) | APN brief | `lib/service.ts#familyDoctor` | manual (needs Epic) |
| 2 · Maya asks the same groups as the form; nothing re-asked | Maya | `lib/avatar/script.ts`, `lib/avatar/engine.ts#runTurn` | `agent3-engine`: script coverage, "no re-asking" |
| 2 · About 3 minutes | Maya | same | `agent3-engine`: full conversations ≤ 180 s / 210 s (estimate) |
| 3 · Closing: almost done → summary → anything else → goodbye → end | Maya | `engine.ts` (closing phase), `messages.ts#closingStart/summary/anythingElse/submitted` | `agent3-engine`: closing order in every full conversation |
| 3 · Wrap-up with ≥ 60 s left (75 s) | Maya video | `app/api/avatar/video/wrapup/route.ts`, `service.ts#avatarWrapUp`, `lib/tavus/client.ts#sendEcho`, `assistant-client.tsx` | `agent3-engine`: early wrap-up; live: ⏳ |
| 3 · End only after the goodbye is spoken | Maya video | `assistant-client.tsx#finishVideo` (`stopped_speaking`, 15 s fallback) | live: ⏳ |
| 3 · LLM endpoint pre-flight before a call | Maya video | `app/api/avatar/video/start/route.ts`, `app/api/avatar/llm/health/route.ts` | manual |
| 4 · 1–2 short sentences, capped in code (EN/FR) | Maya | `engine.ts#capSentence`, TONE block in `claude-turn.ts` | `agent3-engine`: caps, ≤ 2 sentences per turn |
| 5 · Photo required, or a reason recorded and flagged; 3 attempts, best kept | Maya; Worklist badges | `engine.ts#applyPhotoCheck`, `service.ts#avatarPhoto/flagNoPhoto` | `agent3-engine`: declined photo, three unclear photos |
| 5 · Red flags first, in every phase | Maya | `engine.ts` (emergency) | `agent3-engine`: emergency in every phase |
| 6 · Link → patient → session → saved every turn → QR (avatar) → photo → worklist → CDS, any patient | Maya; Worklist; APN brief | `lib/avatar/store.ts`, `lib/avatar/service.ts`, `lib/service.ts#recordScreening/worklist`, `lib/agents/assistant.ts` | `tests/agent3-data-path.test.ts` (3 patients); `npm run acceptance:maya` (real Claude): 3/3 passed |
| 6 · Overlapping turns never lose answers | — | `service.ts#withSessionLock` | `agent3-data-path`: session-lock race |
| 6 · A save never fails silently | — | `lib/service.ts#saveAndVerify`, `lib/store.ts#savedEnrollment` | `agent3-data-path`: failed save audited and raised |
| 6 · No hard-coded patients | Presenter | `lib/demo/scenes.ts` (`storyCast`, `sceneMayaFor`), `app/api/demo/route.ts` (`maya-link`) | grep check; browser walkthrough |
| 7 · Claude tokens per agent, budget, amber 80 % / red 95 %, reset; Tavus minutes | Presenter hub | `lib/usage/claude-usage.ts`, `lib/usage/budget.ts`, `app/api/usage/route.ts`, `app/present/usage-meter.tsx` | `tests/usage-counter.test.ts` |
