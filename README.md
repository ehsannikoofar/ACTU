# ACTU Virtual Follow-Up — AI-assisted pre-visit screening (proof of concept)

A demonstration for an MHA residency presentation, built on the clinical pathway in
*Virtual Follow-Up After Sternal Wire–Related Procedures* (UOHI, ACTU). Two AI agents support the
pre-visit step before the ~2-week follow-up:

| Agent | What it does |
|---|---|
| **1 · Outreach Agent** | **V−72 h** sends the MyChart-style questionnaire + wound-photo request · **V−48 h** reminder if no response · **V−24 h** calls the patient (video if they agree, otherwise voice) and collects the 10 answers and, over video, a photo. Gives no clinical advice; every call opens with the 911 safety sentence. |
| **2 · Clinical Decision Assistant** | Analyses the wound photo (Claude vision) and the questionnaire, researches the Epic chart through **MCP tools** (history, OR note, labs, vitals, meds), then calculates the **Virtual-care Suitability Index (0–100)** with reasons and flags. **The APN decides.** |

> **Synthetic data only.** Epic sandbox *test* patients, invented procedures/OR notes, and
> computer-generated wound images watermarked "SYNTHETIC". No real patient data. Not for clinical use.
> The Suitability Index is illustrative and **not validated**.

---

## 1. Quick start (your laptop)

Requirements: **Node.js 20.9+** (22 LTS recommended) and **Chrome or Edge** (voice recognition for the call screen).

```bash
npm install
```

```bash
cp .env.example .env
```

Edit `.env` (see §3), then:

```bash
npm run dev
```

Open <http://localhost:3000>. The home page shows a **Setup status** checklist.

Rehearse without Epic or Wi-Fi (sample data, agents still need the Claude key):

```bash
DATA_SOURCE=offline npm run dev
```

---

## 2. Register the Epic apps (fhir.epic.com, ~15 min, one time)

Sign in at <https://fhir.epic.com/> → **Build Apps** → **Create**. Create **two** apps. For both:
**R4**, **do not** tick "confidential client" (this app is a *public client with PKCE* — no secret to manage),
then **Save** and **Mark Ready for Sandbox**. Changes can take **up to 1 hour** to reach the sandbox.

**App 1 — "ACTU Follow-Up (Clinician)"**
- Application audience: *Clinicians or Administrative Users*
- Redirect URI: `http://localhost:3000/api/auth/callback/clinician`
- APIs (R4): Patient.Read, Patient.Search · Condition.Search (Problems) · Observation.Search (Labs) · Observation.Search (Vital Signs) · MedicationRequest.Search · Encounter.Search · DocumentReference.Search/Read (Clinical Notes) · **DocumentReference.Create (Clinical Notes)** · Binary.Read (Clinical Notes)

**App 2 — "ACTU Follow-Up (Patient)"**
- Application audience: *Patients*
- Redirect URI: `http://localhost:3000/api/auth/callback/patient`
- APIs (R4): Patient.Read (Demographics) — that is all the patient app needs. (Epic does not offer patient apps any way to save a custom questionnaire; see §7.)

Copy each app's **Non-Production Client ID** into `.env`. Then check that the sandbox accepts them:

```bash
npm run check:epic
```

✓ means the sandbox recognises the client ID; ✗ means it does not (not synced yet, or not the Non-Production ID). Epic checks the **redirect URI only after sign-in**, so ✓ does not prove the redirect URI matches — it must be registered exactly as printed.
slightly differently; pick the R4 versions closest to the list above.)

If you later host the app (e.g. a web address for the committee), add that address's
`/api/auth/callback/clinician` and `/api/auth/callback/patient` as extra redirect URIs and set `APP_BASE_URL`.

---

## 3. Environment variables (`.env`, gitignored)

| Variable | Purpose |
|---|---|
| `APP_BASE_URL` | Where the app runs; builds the OAuth redirect URIs. Default `http://localhost:3000`. |
| `EPIC_FHIR_BASE_URL` | Epic sandbox R4 base. Default `https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4`. |
| `EPIC_CLINICIAN_CLIENT_ID` | Non-production client ID of App 1. |
| `EPIC_PATIENT_CLIENT_ID` | Non-production client ID of App 2. |
| `DATA_SOURCE` | `epic` (live sandbox) or `offline` (bundled sample data, no Epic calls). |
| `EPIC_MCP_URL` | Leave empty. When Epic ships its MCP connectors, put the URL here and Agent 2 connects to it instead of the built-in bridge. |
| `ANTHROPIC_API_KEY` | Claude API key (both agents). From console.anthropic.com. |
| `CLAUDE_MODEL` | Default `claude-opus-5-5`. |

Never commit `.env`. Never paste keys or passwords into chat or code.

---

### Clinician sign-in: two ways

1. **Sign in with Epic** (header button), a standalone launch to Epic's clinician login page.
2. **Launch from Epic (EHR launch)**, using Epic's **LaunchPad**. Use this if Epic's clinician login page is blank (seen on 2026-11-26/27: Epic's page failed to load its own files). It is also closer to real life: the APN opens the tool from inside Epic.
   1. Make sure the app is running (`npm run dev`).
   2. On fhir.epic.com (signed in), open **Documentation → Developer Testing Guide**, scroll to **Launching & Authorizing Your App with Epic → LaunchPad**, and click **Try It** on the line *SMART on FHIR LaunchPad: SMART on FHIR (OAuth 2.0)*.
   3. Pick any test patient, enter the launch URL `http://localhost:3000/api/auth/launch`, and type any text for the AES secret (the app does not use it).
   4. Click **Launch**. The app opens on the worklist, signed in as the Epic test user.

   For safety, the app only accepts launches whose `iss` is the configured Epic sandbox (`EPIC_FHIR_BASE_URL`).

## 4. Sandbox test accounts

You type these **only on Epic's own login page**. Passwords are on Epic's public
[Sandbox Test Data page](https://fhir.epic.com/Documentation?docId=testpatients).

| Role in the demo | Epic sandbox account | Demo enrollment |
|---|---|---|
| APN / clinician | `FHIRTWO` (provider-facing user with a linked provider record) | — |
| Patient, completes MyChart check-in | MyChart `fhircamila` (Camila Lopez) | `enr-01` — absorbable closure |
| Patient, no response → agent video call | MyChart `fhirderrick` (Derrick Lin) | `enr-02` — retention sutures |
| Patient, reports drainage | MyChart `fhirdesiree` (Desiree Powell) | `enr-03` — red flag |
| Patient without MyChart → voice call | — (Warren McGinnis) | `enr-04` |

Procedures, dates, OR notes, distances and photos are **synthetic** (`lib/demo/cohort.ts`); names and
chart data are read **live** from the sandbox.

---

## 5. Demo script (~6 minutes)

The **Demo controls** page has the clock buttons and the same script.

1. **Sign in with Epic** (FHIRTWO). On *Demo controls*, click **File synthetic OR notes to Epic** (tests `DocumentReference.Create`).
2. **Jump to V−72 h** → *Patient phones*: three MyChart invitations appear.
3. Camila: **Open check-in** → **Sign in with MyChart** (`fhircamila`) → answer, pick *Healing well* → send. Desiree: same, answer **Yes** to *drainage* and pick *Redness and drainage*. (Each MyChart login replaces the previous patient login in this browser.)
4. **Jump to V−48 h** → Derrick gets a reminder.
5. **Jump to V−24 h** → Derrick's phone rings → **Answer** → speak (or click Yes/No) → agree to **video** → the synthetic camera feed shows his incision (retention sutures) → photo captured. Warren gets a voice call.
6. *Worklist* → Camila → **Run assistant**: watch the live MCP tool calls, then the index, its breakdown and flags.
7. Choose the follow-up → **Record decision** (filed to Epic as a note if permitted) → audit trail updates. Contrast Desiree (red flag for APN attention) and Derrick (both suture options shown, with distance).

Reset with **Reset demo** (the audit log on disk is kept).

---

## 5b. V2: Agent 3, the AI virtual assistant (avatar)

Patients who don't want to fill out the form can **talk** to "Maya", an AI assistant, instead. Maya asks the same 10 questions (one **FHIR Questionnaire** shared by every channel), reads the answers back for confirmation and submits them. The result is the same FHIR `QuestionnaireResponse` as the form, and it goes to the worklist, Agent 2 and the APN decision note. Maya says it is an AI, not a nurse or doctor, and an **"AI Assistant"** badge is always on screen. Design and verified Tavus facts: `docs/agent3-design.md`.

**Try it in text mode (needs only `ANTHROPIC_API_KEY`):**
1. Demo controls → **Reset demo** → **Jump to V−72 h**.
2. **Patient phones** → a MyChart patient → the message now has two links. Click **"Prefer to talk instead of filling out the form? Chat with our virtual assistant."**
3. Choose English/Français → **Start** → answer by typing or with Yes/No. Add a photo with the photo button. Confirm the read-back.
4. The worklist shows the patient as screened, *via the AI virtual assistant*. Run Agent 2 as usual.

Each assistant link works **once** and expires at the visit (max 72 h). Reopening it shows a friendly page with the contact number (`ACTU_CONTACT_PHONE`).

**Live video avatar: Maya speaks to the patient (Tavus CVI, Free plan: 25 min/month, 1 call at a time).** This is the main experience; text chat is the backup.
1. In `.env`, set `ANTHROPIC_API_KEY` and `TAVUS_API_KEY` (Tavus developer portal → API keys).
2. Start everything with one command, instead of `npm run dev`:
   ```bash
   npm run avatar
   ```
   This opens a free Cloudflare tunnel (Tavus must reach our Claude endpoint from its cloud). It then points the avatar (face `rc6fedbe63ea`, chosen 2026-11-29) at that tunnel with a fresh secret, starts the app, and checks the connection end to end. Wait for **"✓ Live avatar ready"**. Keep the window open; Ctrl+C stops everything.
3. Demo controls → Reset → Jump to V−72 h → Patient phones → assistant link → **🎥 Talk with Maya (video and voice)**. Allow the camera and microphone.
4. If the call can't connect within 20 s, drops, or runs out of minutes, the page switches to text automatically and keeps the answers. Minutes used are shown on Demo controls.

To rehearse without using minutes, set `AVATAR_TAVUS_TEST_MODE=true` in `.env`. Tavus creates the call but the avatar doesn't join, so you can practise the clicks and see the fallback. Set it back to `false` for real calls.

Using your own tunnel (e.g. ngrok) instead: set `PUBLIC_BASE_URL` and `TAVUS_LLM_SHARED_SECRET` in `.env`, then run `npm run tavus:setup` and `npm run dev`.

## 5c. V3: leadership demo version (branch `v3`)

**What changed from V2** (V2 stays untouched on branch `v2`):

| Area | V3 |
|---|---|
| Questionnaire | The report's **Table 9**, item for item (FHIR Questionnaire 2.0.0), shared by MyChart, Agent 1's call and Maya. One-tap answers; the fluid-type question only after a "yes"; optional readings folded away. |
| Decision logic | The report's pathway: **2 key questions** (sutures to remove? new or ongoing concern?) → **4 settings** (virtual visit with the surgeon, suture removal closer to home, in-person ACTU, phone advice). Any doubt stays in person. The Suitability Index (same weights) is supporting evidence. |
| APN brief | One glance: recommendation, the two key questions, flags, key observations with source chips and book citations, photo, context, missing data. Textbook notes, latest evidence and the index breakdown are folded. |
| Medical knowledge | Your three books (Harrison's Part 6, Braunwald's, Toronto Notes) are searched locally; 11 reviewed knowledge cards with page citations, checked word for word (`npm run refs:check`). The books never go to GitHub. |
| Latest evidence | Arca Life Sciences MCP (free, no key): PubMed, Cochrane, guidelines. Only generic topic searches are sent; results are cached for the demo. |
| Maya (was Maya, then Alex) | First name, warmer and varied wording, medical answers only from reviewed cards, and a guided wound photo at the end (quality check, up to 3 coached retakes). |
| Presenter | `/present`: patient phone and APN screen side by side, one-click scenes, rehearsal backup, shadow mode. `/governance`: data flows, guardrails, readiness checklist. |

**One-time setup on your Mac:**
```bash
cd ~/ACTU && git fetch origin && git checkout v3 && git pull && npm install
```
```bash
npm run refs:check     # quality + citation check of the books (they stay in references/, gitignored)
```
```bash
npm run check:arca     # confirms Arca works and caches the evidence for the demo
```
Then start as before with `npm run avatar` (the avatar is renamed to Maya automatically).

**3-minute demo script (after your slides):** open `/present` (sign in to Epic first in the same browser).
1. **↺ Reset · V−72 h**. The narration explains the MyChart invitation.
2. **🎥 Camila mid-interview with Maya**. Click *Talk with Maya*, answer the last few questions, then take the photo: use the demo picker's *Blurry* image first to show the coached retake, then *Healing well*. Confirm the read-back.
3. The APN pane refreshes: **Run assistant** → one-glance brief → choose the setting → note filed in Epic.
4. One click each: **🧵 Derrick** (sutures → closer to home) and **🔴 Desiree** (red flags → in person), Run assistant.
5. Optional: **Governance** button (right pane) for the "how is this safe?" question.

**Backups for the day:** after a good rehearsal, click **💾 Save as backup**; on the day, **⏪ Restore backup** brings back that exact state. Record a rehearsal of the Maya call and save it as `public/demo/kory-backup.mp4` to get a **▶ Play backup video** button.

## 5d. V3.1: product feedback round 4 (branch `v3.1`)

What changed and why, with root causes: [`docs/v3.1-changelog.md`](docs/v3.1-changelog.md).

| Area | V3.1 |
|---|---|
| Questionnaire | Short version: 6 screens with checklists, every item still stored separately (FHIR Questionnaire 3.1.0). Pain score and home readings removed; family doctor comes from Epic. |
| Maya | Same short questionnaire, about 3 minutes, 1–2 short sentences per turn. A fixed closing sequence (almost done → summary → anything else → goodbye) before the call ends, started early when time runs short. A photo is required, or the reason is recorded and the patient flagged. |
| Data path | Answers saved after every turn and read back; works for any patient; overlapping Tavus turns no longer lose answers. |
| Presenter | Claude token counter (used / budget / left, by agent) and Tavus minutes on `/present`. |

**New in `.env`:** `CLAUDE_TOKEN_BUDGET=2000000` (any number; it's this app's budget for the counter, not a billing limit).

**Acceptance check with a real Claude key** (app running on port 3000):
```bash
npm run acceptance:maya
```
It runs Warren and two other sandbox patients through Maya in text mode, then checks each one's worklist record and CDS result. In Epic mode, pass a signed-in clinician cookie in `ACTU_CLINICIAN_COOKIE`.

## 6. What is real vs simulated

| Capability | Status |
|---|---|
| Clinician and patient sign-in | **Real** SMART on FHIR standalone launch (public client + PKCE S256), verified against the sandbox's `/.well-known/smart-configuration` |
| Chart reads (Patient, Condition, Observation, MedicationRequest, Encounter, DocumentReference) | **Real** FHIR R4 reads |
| Agent 2 → chart | **Real MCP** protocol to a built-in read-only **Epic FHIR MCP bridge** (`lib/mcp/`). The open.epic MCP server only serves *documentation* (no PHI); Epic's patient-data MCP connectors are announced for **Q1 2027**. Set `EPIC_MCP_URL` to switch. |
| Saving to Epic | **One clinical note per patient** (`DocumentReference.Create (Clinical Notes)`, clinician app) when the APN records the decision: the 10 answers, the assistant findings, the index and the decision. Synthetic OR notes the same way. On refusal the data stays in the app and the UI shows *why* (never silent). |
| MyChart notifications (V−72/V−48) | **Simulated** phone screens — Epic has no API for outbound MyChart notifications |
| The V−24 h call | **In-browser** voice/video; real telephony is out of scope |
| Clock | **Demo clock** you fast-forward |
| Wound photos | **Synthetic** images (`npm run images` regenerates them) |

---

## 7. Known limitations

- **Questionnaire answers are not saved as a FHIR QuestionnaireResponse.** Epic's `QuestionnaireResponse.Create (Patient-Entered Questionnaires)` is offered only to backend and clinician apps, and only accepts answers to questionnaires **built in Epic and assigned to an appointment or questionnaire series** (Epic API spec 10023). Confirmed live: the patient app was granted only `patient/Patient.read`, and the attempt returned HTTP 403. The answers are therefore filed inside the APN decision note. In a real rollout, building the questionnaire in Epic (MyChart questionnaire / flowsheet, report Table 13) would make a structured save possible.
- **Sandbox write gaps** (live CapabilityStatement): `Appointment` and `Media` are read-only — visit-type changes and photos stay local. `DocumentReference.Create (Clinical Notes)` files to an encounter; the app uses the patient's most recent encounter.
- **Epic's clinician login page** failed to load its own scripts (HTTP 404 from Epic) in a live test on 2026-11-26, while MyChart login worked end to end. If you see a blank page after *Sign in with Epic*, it is on Epic's side — retry later or rehearse in offline mode.
- **Not yet run end-to-end with live Epic or Claude** in this build environment (no client IDs or API key available here). Pathway logic, UI and APIs are tested; first live run may surface Epic/Claude behaviour to adjust.
- **Clinical thresholds need sign-off**: Suitability Index weights (30/30/20/10/10, owner-approved for the demo), photo-finding threshold 0.5, glycemia flag (HbA1c > 7.0 %, glucose > 10.0 mmol/L in 14 d, coded hyperglycemia, no HbA1c in 6 months) — see `lib/pathway/clinical-config.ts`.
- **Speech recognition** uses the browser's Web Speech API; in Chrome, audio is processed by Google's speech service. Use synthetic speech only. Typed input and Yes/No buttons always work.
- **Agent 3:** the knowledge base (`lib/avatar/kb.ts`) and fixed safety texts (`lib/avatar/messages.ts`) need sign-off. The Tavus Free-plan faces don't include scrubs (custom faces need a paid plan). French uses Tavus's standard French voice (no Canadian accent). The video avatar needs a public tunnel to your laptop. Tavus processes the conversation audio, which is fine for synthetic data only.
- Single-process file store (`data/`), in-memory sessions (restart = sign in again). Fine for a laptop demo, not for production.
- The AI never applies a decision; it can still be wrong. AI wound assessment in the literature misses findings (report §8.3).

---

## 8. Development

```bash
npm test
```

```bash
npm run typecheck
```

```bash
npm run build
```

- UI strings: edit `scripts/gen_i18n.py`, then run `python3 scripts/gen_i18n.py` (regenerates `lib/i18n/en.json` and `fr.json`; tests fail if a key is missing).
- Synthetic images: `npm run images`.

```
app/                 Next.js pages (worklist, patient review, patient phones, call, demo) + API routes
lib/pathway/         Pure pathway logic: questionnaire, suitability index, glycemia flag, outreach timeline
lib/agents/          Agent 1 (outreach-call.ts) and Agent 2 (assistant.ts) on the Claude API
lib/mcp/             Read-only Epic FHIR MCP bridge (server) + MCP client
lib/epic/            SMART auth, FHIR client, write-back with local fallback, offline sample data
lib/demo/cohort.ts   Sandbox test patients + synthetic procedures / OR notes
docs/                pathway-spec.md · poc-plan.md · traceability.md
tests/               Vitest: every pathway rule, i18n completeness
```

**Security:** tokens are kept server-side only (httpOnly opaque session cookie; no localStorage); the
audit log (`data/audit.jsonl`) records who/what/when with IDs only — no tokens, names or clinical text;
state-changing routes check same-origin; `.env` and `data/` are gitignored.
