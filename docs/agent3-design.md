# Agent 3: AI Medical Assistant Avatar (V2), Design

> **V3 (2026-12-02):** the assistant is renamed **Kory** (owner decision). V3 adds first-name greetings, varied wording, medical answers from reviewed knowledge cards only, and a guided wound photo at the end. See README §5c.

> **Branch:** `v2`. V1 is preserved at tag `v1.0` and is not modified.
> **Owner direction (2026-11-29):** V1 works; build and add the avatar.
> **Status (2026-11-29, update):** the **live video avatar is the primary mode** ("Talk with Alex"), with text as the backup. `npm run avatar` opens the tunnel, configures the PAL (face **A, `rc6fedbe63ea`**, chosen by the owner) and starts the app. Live checks done from the build environment: PAL updated and read back; a test-mode conversation was created through the app's own button; the 20 s watchdog fallback and single usage log were verified. Earlier status: implemented on `v2`. Text mode is tested end to end in the browser (without a Claude key here). The video mode is built, and the Tavus API was verified with your key in test mode (no minutes); a live video call needs the public tunnel and your Claude key.
> **Note:** the brief was cut off at *"Write a `QuestionnaireResponse` **identical in**…"*. The parts after that point are assumptions, listed in §9.

---

## 1. Verified facts (Tavus docs + live API, 2026-11-29)

| Question | Finding | Source |
|---|---|---|
| Naming | Tavus now calls a persona a **PAL** and a replica a **Face**. | docs.tavus.io |
| Custom LLM | `layers.llm` = `{model, base_url, api_key, headers?, extra_body?, speculative_inference}`. The endpoint must be **OpenAI-compatible `/chat/completions`, streamable (SSE)**. `base_url` must be **https and resolve to a public IP**. | `/sections/conversational-video-interface/pal/llm`, plus the API error text |
| **Custom LLM on the Free plan** | ✅ **Works.** The pricing page shows "Bring your own LLM" ticked for all developer plans including Free ("Basic"). Live: `POST /v2/pals` with a custom LLM returned **200** (PAL `p22c4fcc1475`, settings stored), and a test-mode conversation returned **200**. | tavus.io/pricing; live API |
| Free plan limits | 25 min conversational video per month · **1 concurrent stream** · 25 stock faces (16 returned for this account) · billed per conversation in 6-second increments, with a **30-second minimum**. | tavus.io/pricing |
| Languages | `languages: ["en","fr"]` on the PAL or conversation; the first entry is the opening language. French is supported; there is **no Canadian-French accent** (a custom voice would be needed). | `/language-support` |
| Conversation options used | `custom_greeting` (spoken verbatim), `conversational_context`, `properties.max_call_duration`, `participant_left_timeout`, `enable_closed_captions`, `languages`, `require_auth` → `meeting_token`, `test_mode` (no cost). | `/api-reference/conversations/create-conversation` |
| Embedding | Join `conversation_url` with **daily-js** (`call.join({url, token})`). The hosted `room_url` is for testing/sharing only. | `/room-url-vs-conversation-url` |

## 2. Entry point: the MyChart message

**Sending:** Epic exposes **no API for a third-party app to send a MyChart message** (V1 audit B8; the only `Communication.Create` is *Community Resource*, Clinicians/Backend). So V2 shows the message in the **existing simulated patient phone**, exactly as the patient would see it, with both links.

**Wording**, with the option to talk as the second, optional link:

| | EN | FR |
|---|---|---|
| **Proposed (owner)** | Prefer to talk instead of filling out the form? Chat with our virtual assistant. | Vous préférez en parler plutôt que de remplir le formulaire? Discutez avec notre assistant virtuel. |
| Alt 1 | Rather talk it through? Our virtual assistant can ask you the same questions, one at a time. | Vous aimeriez mieux en discuter? Notre assistant virtuel peut vous poser les mêmes questions, une à la fois. |
| Alt 2 | Not a fan of forms? Answer the same questions by talking with our virtual assistant. It only takes a few minutes. | Les formulaires, ce n'est pas pour vous? Répondez aux mêmes questions en parlant avec notre assistant virtuel. Cela ne prend que quelques minutes. |
| Alt 3 | You can also answer by talking with our virtual assistant (an AI, not a nurse) if that's easier for you. | Vous pouvez aussi répondre en parlant avec notre assistant virtuel (une IA, pas une infirmière), si c'est plus simple pour vous. |

Alt 3 discloses "AI" right in the message. It's recommended, but the choice is yours. The app uses the proposed wording by default.

**Link security:**
- **Token:** 32 random bytes (base64url) in the path `/a/<token>`. Only its **SHA-256 hash** is stored server-side, together with the enrollment, the questionnaire canonical, the expiry and the used-at time. The URL contains **no PHI or patient identifiers**.
- **Short-lived:** the token expires at the follow-up visit time or after 72 h, whichever comes first.
- **Single-use:** the first open consumes the token and binds a new avatar session to an httpOnly cookie, then redirects to `/assistant`, so the token isn't left in the address bar. Reopening the same link shows a friendly page.
- **Expired, used or unknown links** show the same friendly page with the **ACTU contact number** (`ACTU_CONTACT_PHONE`). Its value is a placeholder until the owner provides the real number.

## 3. The avatar experience

- **Vendor:** Tavus CVI, Free plan.
- **Face:** none of the Free-plan stock faces wears scrubs (custom faces require a paid plan). The candidates are in §8; the default is set in `TAVUS_FACE_ID`.
- **Name:** **"Alex, the ACTU virtual assistant"**, a generic name. Tavus's face names are never shown.
- **Claude as the brain:** the PAL uses a custom LLM pointing at **`{PUBLIC_BASE_URL}/api/avatar/llm`**. Tavus handles video, voice, STT and turn-taking; our endpoint (`/chat/completions`, SSE) wraps Claude plus the app logic.
  - Speculative inference is **off**, so each patient turn is processed once.
  - Tavus authenticates with `api_key` (our shared secret `TAVUS_LLM_SHARED_SECRET`, sent as a Bearer token).
  - The patient's avatar session is identified by an **opaque marker in `conversational_context`** (`ACTU-SESSION:<random id>`). It contains no PHI.
- **AI disclosure:**
  - The greeting (`custom_greeting` in video; first message in text) says *"I'm an AI assistant, not a nurse or a doctor"*, plus the 911 sentence.
  - An **"AI Assistant"** badge stays visible on screen at all times.
- **Captions:** a live transcript panel shows **both sides** from our server's record of the conversation. It's the same text Claude produced and Tavus spoke, so it works in both modes. Tavus closed captions are also enabled.
- **Text chat mode** is always available and uses the **same engine and the same session**. Video and text can be switched at any time.
- **Automatic fallback:** if the video fails to start (error, no minutes left, concurrency limit), drops, or ends at `max_call_duration`, the page switches to text with a friendly message. Progress is kept server-side.
- **EN/FR:** chosen at the start and switchable at any time. Text mode re-renders the UI. In video, the patient can just ask, and Claude replies in the new language; Tavus picks the matching voice because the conversation declares `["en","fr"]`.
- **Conserving minutes:**
  - Everything is built and tested in text mode first.
  - Video only starts on an explicit click.
  - `max_call_duration` defaults to **8 minutes** and `participant_left_timeout` to 20 s.
  - Every video session's start, end and duration is logged in `data/tavus-usage.jsonl`, with a monthly total on Demo controls.

## 4. What the avatar does

**a) Collects the questionnaire conversationally**
- One definition: a **FHIR R4 `Questionnaire`** (`lib/fhir/questionnaire.ts`, EN + FR translations), generated from the same 10 items the form uses.
- Claude asks in a natural order, can rephrase, and maps each clear answer to a `linkId`. **Deterministic code** validates and stores each answer; Claude never writes state directly.
- Before submitting, the **read-back summary is generated by code** (not the model), so it can't misstate an answer. The patient confirms or corrects.
- On confirmation, the app builds a **FHIR `QuestionnaireResponse`**. It's identical in structure and content for the form, Agent 1 and the avatar; only `authored` and a channel tag differ.
- **Write-back:** Epic does not accept a custom `QuestionnaireResponse` (V1 audit B3). The response is therefore stored in the app, the screening flows into the worklist and Agent 2, and its content is filed to Epic in the **APN decision note** (V1 Option A).

**b) Red-flag handling**
- Deterministic: a "yes" to any wound/symptom item triggers a single acknowledgement: *"Thank you. I've noted that for your care team, who review answers before your visit."* It gives no advice and doesn't route the patient anywhere.
- If the patient describes an emergency, the fixed sentence *"If this is an emergency, please hang up and call 911"* is added.

**c) Knowledge base (approved answers only)**
- A small KB of non-clinical facts from the report/pathway (`lib/avatar/kb.ts`): why we're asking, what happens next, who reviews the answers, visit types, how to reach ACTU, privacy of the conversation.
- Anything outside the KB gets: *"I can't answer that, but your care team can"* plus the contact number.
- ⚠ **Needs clinical sign-off.**

## 5. Architecture

```mermaid
flowchart LR
  P[Patient browser<br/>/a/token → /assistant] -- text turns --> TXT[/api/avatar/text/]
  P -- start/end video --> VID[/api/avatar/video/*/]
  VID --> TAV[(Tavus API)]
  P <-. WebRTC video .-> DAILY[(Tavus / Daily room)]
  DAILY --> TAVUS[Tavus CVI<br/>STT · turn-taking · TTS · face]
  TAVUS -- OpenAI-compatible SSE --> LLM[/api/avatar/llm/chat/completions<br/>public via PUBLIC_BASE_URL/]
  TXT --> ENG[Avatar engine<br/>lib/avatar/engine.ts]
  LLM --> ENG
  ENG --> CLAUDE[(Claude API)]
  ENG --> ST[(avatar session · QuestionnaireResponse<br/>data/state.json)]
  ENG --> SVC[recordScreening → worklist · Agent 2 · decision note]
```

**Public URL:** Tavus calls `/api/avatar/llm` from its cloud, so the laptop needs a public **https** address:
- a **Cloudflare quick tunnel** (`cloudflared tunnel --url http://localhost:3000`, free, no account), set as `PUBLIC_BASE_URL`;
- then run `npm run tavus:setup` to point the PAL at it.

Text mode needs none of this.

## 6. Security and privacy
- The patient's avatar session is bound to an httpOnly cookie, and **tokens are hashed at rest**.
- The LLM endpoint requires the shared secret. It only acts on a valid session marker, and only for a session that hasn't been submitted, expired or ended.
- The audit log records IDs and action codes only: `avatar.link_opened`, `avatar.turn`, `avatar.video_started/ended` (seconds), `avatar.submitted`.
- Tavus sees the conversation audio and transcript (vendor processing). This is acceptable for **synthetic demo data only**; real use would need a PHIPA privacy review (report §8.4).

## 7. Files (v2)
- `lib/fhir/questionnaire.ts`: FHIR Questionnaire + QuestionnaireResponse.
- `lib/avatar/{links,session,engine,kb,claude-turn}.ts`.
- `lib/tavus/client.ts`: create/end conversation, usage log.
- Routes: `app/a/[token]/route.ts`, `app/assistant/*`, `app/api/avatar/{text,state,video/start,video/end,photo}`, `app/api/avatar/llm/chat/completions/route.ts`.
- `scripts/tavus-setup.mjs`: create or patch the PAL.

## 8. Face options (Free plan, live list 2026-11-29)

| Option | Face ID | Look (Tavus description) | Note |
|---|---|---|---|
| **A** | `rc6fedbe63ea` | Brown hair, **white lab coat, stethoscope**, clinical office | Closest healthcare look, but it may read as a *doctor*, against "AI, not a nurse or doctor". The on-screen label and greeting mitigate this. |
| **B** | `r8fbdfb197a8` | Curly dark hair, mauve shirt, industrial office | Warm, neutral and professional. No medical cues. |
| **C** | `r042bf0ddb46` | Mature woman, navy blazer, office | Warm, mature; may suit older cardiac patients. |

Thumbnails: open the `thumbnail_image_url` for each face from `GET /v2/faces?face_type=system` (A: `cdn.replica.tavus.io/59923/thumbnail.jpg`; B: `…/73739/2a5fce5d-….jpg`; C: `…/59931/thumbnail.jpg`). A scrubs look needs a paid plan (custom face). These are Tavus stock actors, so we can't verify they don't resemble UOHI staff; the generic name and AI label make the role clear.

## 9. Assumptions (the brief was cut off) and open items
1. The `QuestionnaireResponse` is "identical in structure and content across channels". It's stored locally and filed via the decision note (Epic restriction).
2. Photo: the avatar page offers the same **synthetic photo picker** as the form, so Agent 2 gets a photo.
3. The KB is limited to non-clinical process facts, **pending sign-off**.
4. Still needed from the owner: **face choice** (A/B/C), the **ACTU contact number**, **the rest of the Phase 1 brief**, and whether to use Alt 3 wording.
