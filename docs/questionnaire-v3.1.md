# Pre-visit questionnaire — V3.1 short version (proposal)

> **Status: APPROVED and implemented in V3.1** (commit `2ade77d`). The answers to CQ-1 to CQ-7 and what the app does with each are in [`v3.1-changelog.md`](v3.1-changelog.md#item-1-short-questionnaire). In short: CQ-4 pain score **dropped**; CQ-3 weight gain asked as its own **yes/no**; CQ-6 Maya does **not** ask the video question during a video call. The text below is the original proposal, kept for the record.
>
> **Baseline:** V3 (`v3.0`), `lib/pathway/questionnaire.ts`. This is the report's Table 9, reproduced item for item: **27 items** (19 required, 7 optional, 1 conditional). The MyChart form, Agent 1's call and Maya all use it.

---

## 1. Key design idea: shorter screens, same data

The short version groups questions **on screen and in conversation**. Each answer is still stored as **its own data item, under the same item ID as today**. A 4-item "Which of these do you have?" checklist still records `wound_open`, `wound_fluid`, `wound_redness` and `sternum_click` as separate yes/no answers.

So the red-flag rules (`concernItems`), the suitability index, the four-setting suggestion, the APN brief and the Epic decision note keep their current inputs and code paths. The red-flag test suite runs unchanged.

How the checklists record answers:
- A checked box means **yes**.
- An unchecked box counts as **no** only after the patient makes an explicit choice on that screen: either they check something, or they tick **"None of these"**.
- If the patient skips the screen, the items stay **unanswered**. That makes the questionnaire incomplete, which the CDS already treats as *doubt* and routes to in-person first.

**❓CQ-1:** is this "unchecked counts as no, with an explicit 'None of these'" rule acceptable for screening items?

---

## 2. The proposed short questionnaire (6 questions + photo, under 3 minutes on a phone)

The emergency banner stays at the top: *"If you have chest pain, trouble breathing or you faint, call 911 now."*

| # | Screen (EN wording, draft) | Type | Records (item IDs, unchanged) | Shown when |
|---|---|---|---|---|
| **1** | **Have you noticed any of these at your incision?** ☐ An open area, or the edges pulling apart · ☐ Fluid leaking · ☐ Skin getting redder, warmer, more swollen or hard · ☐ Clicking, popping or movement in your breastbone · ☐ **None of these** | checklist | `wound_open`, `wound_fluid`, `wound_redness`, `sternum_click` | always |
| 1a | **What does the fluid look like?** ☐ Clear ☐ Bloody ☐ Cloudy, yellow or green ☐ Bad smell | multi-choice | `wound_fluid_type` | only if "Fluid leaking" is checked (existing skip logic) |
| **2** | **How bad is the pain at your incision today?** 0 (none) – 10 (worst) | 0–10 scale, one tap | `pain_score` | always (❓CQ-4) |
| **3** | **Since you got home, have you had any of these?** ☐ Fever, chills or night sweats · ☐ More short of breath, at rest or lying flat · ☐ Chest pain or pressure that feels different from your incision pain · ☐ Nausea or vomiting, or can't eat or drink · ☐ Incision pain getting worse instead of better · ☐ Pain that your prescribed medicine doesn't control · ☐ Missed or stopped some of your medicines · ☐ Gained more than 1 kg in a day or 2 kg in a week · ☐ **None of these** | checklist | `fever`, `breathless`, `chest_pain`, `nausea`, `pain_worse`, `pain_controlled` (checked = **no**), `meds_taken` (checked = **no**), `weight_gain` | always (❓CQ-2, ❓CQ-3) |
| **4** | **Could you join a video call from home, on your own or with help from family?** Yes / No | yes/no | `has_device`, `has_internet`, `can_video` (all **yes** when the answer is Yes) | always (❓CQ-6) |
| 4a | **What makes it hard?** ☐ No smartphone, tablet or computer with a camera · ☐ No reliable internet · ☐ Not comfortable with video or sending photos | checklist | the checked ones become **no**, the others **yes** | only if Q4 = No |
| **5** | **How would you like this follow-up?** Video · Phone · In person | single choice | `preference` | always |
| **6** | **📸 Photo of your incision** (guided upload, quality-checked) | photo | `photo_sent` (set by the upload itself, never asked as a question) | always; required step (item 5 of this round) |
| **7** | **Anything else you'd like your care team to know?** (optional) | free text | `other` | always, optional; it is also Maya's closing question |

**Count:** 5 required questions + the photo + 1 optional comment, plus at most 2 follow-ups that appear only when relevant. That's **6–8 screens**, inside the target of 8 or fewer.

**Estimated time on a phone:**

| Screen | Time |
|---|---|
| Two checklists | about 20 s each |
| Scale, yes/no and choice | about 5 s each |
| Photo | about 60 s |
| **Total** | **about 2 minutes** |

French wording follows the same structure. I'll draft it after approval, so it isn't translated twice.

---

## 3. Inventory of every V3 question

**Column meanings:**
- **Red-flag rule:** the item is in `concernItems` (`concernWhen` in `questionnaire.ts`), so the answer turns *Key question 2 (concern)* to **yes**. That suggests in-person ACTU or phone advice, and puts the patient first on the worklist (`lib/pathway/suitability.ts`).
- **CDS recommendation:** another input to `computeSuitability()` (score, setting order, video vs phone) or to the CDS agent's prompt (`lib/agents/assistant.ts`).
- **Everywhere:** every answer is also shown in the APN brief and filed in the Epic decision note (`lib/epic/decision-note.ts`). That isn't repeated per row.

| # | Item ID | V3 question (report Table 9) | Red-flag rule? | CDS recommendation input? | Could Epic supply it instead? | **V3.1 decision** | Reason |
|---|---|---|---|---|---|---|---|
| 1 | `wound_open` | Is any part of your incision open, or are the edges pulling apart? | **Yes** (yes = concern) | Concern → setting; score −30 | No (patient-reported now; the photo check complements it) | **Kept, merged** into checklist Q1 | Red-flag input, so it must stay. Merged with the other wound signs, which share a stem. |
| 2 | `wound_fluid` | Is any fluid leaking from your incision? | **Yes** | same | No | **Kept, merged** (Q1) | Red-flag input |
| 3 | `wound_fluid_type` | If yes, what does it look like? | No (detail of #2) | Grounds the CDS agent's reference lookup (topic `wound_fluid_type`) | No | **Kept**, skip logic (Q1a) | Only shown when fluid is reported (already the case) |
| 4 | `wound_redness` | Is the skin around your incision getting redder, warmer, more swollen or hard? | **Yes** | same | No | **Kept, merged** (Q1) | Red-flag input |
| 5 | `sternum_click` | Do you feel clicking, popping or movement in your breastbone…? | **Yes** | same | No | **Kept, merged** (Q1) | Red-flag input (possible sternal instability) |
| 6 | `photo_sent` | Were you able to take and send a clear photo of your incision? | No | Completeness (+3), concern = "uncertain" without a photo | Not Epic: **derived from the upload** | **No longer asked**; set by the photo step | The app already knows whether a usable photo arrived, so asking duplicates it |
| 7 | `pain_score` | How bad is the pain at your incision today? (0–10) | No (numbers never flag: the report gives no threshold) | Not used by rules; shown to the APN and the agent | No | **Kept** (Q2) — ❓CQ-4 | One tap, and useful context for the APN, but it isn't a rule input, so it is the first candidate to drop |
| 8 | `pain_worse` | Is your pain getting worse instead of better? | **Yes** | Concern | No | **Kept, merged** into checklist Q3 | Red-flag input |
| 9 | `pain_controlled` | Is your pain controlled by the medicine you were prescribed? | **Yes** (**no** = concern) | Concern | No (Epic has the prescription, not its effect) | **Kept, merged** (Q3), reworded as a symptom: "Pain that your prescribed medicine doesn't control" (checked → `no`) | Red-flag input. The reword lets it sit in a "which of these" list (❓CQ-2) |
| 10 | `fever` | Any fever, chills or night sweats? | **Yes** | Concern | No (Epic vitals are clinic or hospital readings, not this week at home) | **Kept, merged** (Q3) | Red-flag input |
| 11 | `breathless` | Are you more short of breath than before, at rest or when lying flat? | **Yes** | Concern | No | **Kept, merged** (Q3) | Red-flag input |
| 12 | `chest_pain` | Chest pain or pressure that feels different from your incision pain? | **Yes** | Concern | No | **Kept, merged** (Q3) | Red-flag input; also covered by the 911 banner |
| 13 | `nausea` | Nausea or vomiting, or unable to eat or drink? | **Yes** | Concern | No | **Kept, merged** (Q3) | Red-flag input |
| 14 | `meds_taken` | Are you taking all your medicines as prescribed? | **Yes** (**no** = concern) | Concern | **Partly:** Epic `MedicationRequest` shows what is *prescribed* (the CDS agent already reads it), not whether it is *taken* | **Kept, merged** (Q3), reworded: "Missed or stopped some of your medicines" (checked → `no`) | Red-flag input; adherence is only known from the patient (❓CQ-2) |
| 15 | `has_device` | Smartphone, tablet or computer with a camera? | No | **Yes:** digital readiness (video 10 / phone 5 points), video vs phone, access flag | No (MyChart activation hints at a device but doesn't prove a camera; not available via FHIR) | **Merged** into Q4 + Q4a | All three must be "yes" for video. One question covers the common case; the detail is asked only when there is a barrier |
| 16 | `has_internet` | Reliable internet at home? | No | **Yes** (same) | No | **Merged** (Q4 + Q4a) | same |
| 17 | `can_video` | Can you send photos and join a video call, alone or with help? | No | **Yes** (same) | No | **Merged** (Q4 + Q4a) | same |
| 18 | `preference` | How would you prefer to have this follow-up? | No | **Yes:** "in person" puts in-person first; "phone" gives a phone visit | No | **Kept** (Q5) | Changes the suggestion |
| 19 | `family_doctor` | Do you have a family doctor or nurse practitioner? | No | No (not in `computeSuitability`; the APN uses it when planning suture removal) | **Yes, probably:** `Patient.generalPractitioner` in Epic. The pathway also records it at discharge (spec S-02, surgical APN) | **Now pulled from Epic** (with the discharge record as backup); not asked (❓CQ-5) | Already known to the care team. Must be **verified** in the sandbox: if `generalPractitioner` is empty for our test patients, the brief shows "unknown — confirm at visit" |
| 20 | `temp_c` | Highest temperature (optional reading) | No | No (shown only; fever is captured by #10) | Not for "last 48 h at home"; the CDS agent already reads Epic vitals | **Dropped** (❓CQ-3) | Optional, unused by rules, and most patients don't have the devices |
| 21 | `bp_sys` | Blood pressure, top number (optional) | No | No | same | **Dropped** (❓CQ-3) | same |
| 22 | `bp_dia` | Blood pressure, bottom number (optional) | No | No | same | **Dropped** (❓CQ-3) | same |
| 23 | `heart_rate` | Heart rate (optional) | No | No | same | **Dropped** (❓CQ-3) | same |
| 24 | `oxygen` | Oxygen (optional) | No | No | same | **Dropped** (❓CQ-3) | same |
| 25 | `weight_kg` | Weight today (optional) | No | No | same | **Dropped** (❓CQ-3) | Weight *gain* (#26) is the item with a rule |
| 26 | `weight_gain` | Gained > 1 kg in a day or 2 kg in a week? (optional) | **Yes** (yes = concern) | Concern | No | **Kept, merged** (Q3) | It is a red-flag input, so it isn't dropped with the other readings (❓CQ-3 on wording when the patient doesn't weigh themselves) |
| 27 | `other` | Anything else you would like your care team to know? | No | Read by the CDS agent | No | **Kept** (Q7, optional) | Free text, often where the important detail is; doubles as Maya's closing question |

**Totals:**

| Decision | Items |
|---|---|
| Kept, with a merge | 15 |
| Kept as is | 4 |
| Now derived (`photo_sent`) | 1 |
| Now from Epic (`family_doctor`) | 1 |
| Dropped | 6 (all optional home readings) |
| **Total** | **27** |

---

## 4. Check: does the CDS agent still get every input it needs?

| CDS input | Code | V3 source | V3.1 source | Status |
|---|---|---|---|---|
| Concern items: the 12 `concernWhen` items | `concernItems()`, `CONCERN_ITEMS` in `suitability.ts` | 12 separate questions | Q1 (4), Q3 (8), same IDs | ✅ all 12 still collected |
| Questionnaire complete | `isComplete()` | 19 required | Required set becomes the items in Q1–Q5. The photo is handled by its own step | ✅ checklists answer all their items, or none if skipped, which stays incomplete → doubt |
| Wound photo + findings | `photo` in `computeSuitability` | Upload + `photo_sent` | Upload, now a required step | ✅ (stronger) |
| Digital readiness | `digitalReadiness()`: `has_device`, `has_internet`, `can_video` | 3 questions | Q4 (+ Q4a) | ✅ same 3 values |
| Preference | `answers.preference` | Q | Q5 | ✅ |
| Fluid type, free text, pain score (agent context) | CDS prompt (`assistant.ts`) | Questions | Q1a, Q7, Q2 | ✅ (pain score depends on ❓CQ-4) |
| Family doctor (APN context for suture removal) | Brief / decision note only | Question | Epic `Patient.generalPractitioner` | ⚠ to verify in the sandbox; shown as "unknown" if empty |
| Home readings (temp, BP, HR, O2, weight) | Brief / decision note only | Optional questions | Dropped. The CDS agent still reads Epic vitals (`get_recent_vitals`) | ✅ no rule used them |

**Result:** every red-flag rule input and every recommendation input is still collected under the same ID. The only inputs that change source are `photo_sent` (derived) and `family_doctor` (Epic); neither feeds a rule. The red-flag tests in `tests/pathway.test.ts` ("every Table 9 concern item counts as a concern", "concerns: a 'yes' to a symptom, or a 'no' to pain control / medicines") apply unchanged.

**Same source for Maya:** Maya will read this exact definition. The screen groups (Q1–Q7) become her conversation groups: one question per turn, with related items combined when natural, and items the patient already answered in passing skipped. There is no separate list for her (item 2 of this round).

---

## 5. Clinical questions for the reviewers (please answer by ID)

- **CQ-1 — Checklist answers.** When a patient ticks "None of these", or ticks some boxes, may the unticked items be recorded as **No**? (A skipped screen stays unanswered → in-person first.)
- **CQ-2 — Reversed wording.** `pain_controlled` and `meds_taken` are concerns when the answer is **No**. In the checklist they become symptoms ("pain your medicine doesn't control", "missed or stopped some of your medicines"). Is that wording acceptable, and does it mean the same clinically?
- **CQ-3 — Home readings.** May the optional readings (temperature, BP, heart rate, oxygen, weight) be dropped? No rule uses them, and fever is asked directly. And for **weight gain**, which *is* a concern item, is "unticked = no" acceptable for a patient who doesn't weigh themselves, or should the checklist add "I don't weigh myself"?
- **CQ-4 — Pain score.** Keep the 0–10 pain score (no rule uses it, but it gives the APN context), or drop it to save a screen?
- **CQ-5 — Family doctor.** May this come from Epic / the discharge record instead of the patient? If Epic has none, is "unknown — confirm at visit" acceptable, or should the patient be asked only in that case?
- **CQ-6 — Video readiness.** Is one question ("Could you join a video call from home, alone or with help?") plus a follow-up only when the answer is No acceptable in place of the three separate questions?
- **CQ-7 — Report fidelity.** The report's Table 9 lists these items individually. Is a regrouped (but item-complete) version acceptable for the pilot, or should the long form remain available, for example to the RN on a call?
