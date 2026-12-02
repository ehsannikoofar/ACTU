// Core knowledge cards (V3 · A1): the reviewed facts the agents rely on first, each tied to the
// project owner's reference books by page and a SHORT verbatim quote (checked automatically by
// `npm run refs:check`: every quote must appear on its cited page).
//
// • `apn` is our own clinical summary for the APN brief (Agent 2).
// • `patient` is our own plain-language wording that the assistant (Kory) may say. It is general
//   education only, always deferring personal advice to the care team. Cards without `patient`
//   are clinician-only.
// • GAPS lists pathway topics the three books do not cover: those answers must come from UOHI
//   protocols or the APN, never from the model.
//
// ⚠ Draft for the proof of concept. Needs review by the ACTU APN / surgeon before any real use.
// Self-contained (type-only import) so the command-line checks can load it.
import type { BookId } from "./books.ts";

export interface Citation {
  book: BookId;
  page: number;
  /** Verbatim words from that page (≤ ~25 words). Checked by `npm run refs:check`. */
  quote: string;
}

export interface KnowledgeCard {
  id: string;
  title: string;
  /** Pathway items this card supports (questionnaire item ids or pathway concepts). */
  topics: string[];
  apn: string;
  patient?: { en: string; fr: string };
  sources: Citation[];
  /** Caveat for the APN about how far the source applies to sternal wire–related procedures. */
  applicability?: string;
}

export const CARDS: KnowledgeCard[] = [
  {
    id: "ssi-signs",
    title: "Signs of surgical site infection",
    topics: ["wound_redness", "wound_fluid", "fever", "wound"],
    apn: "Localized pain, erythema, induration, warmth and purulent discharge suggest surgical site infection; fever typically appears around POD 5–8. Infection warrants in-person assessment (inspection, culture, possible reopening and drainage).",
    patient: {
      en: "Redness, warmth, swelling or hardness around the incision, cloudy or bad-smelling fluid, or a fever can be signs of an infection. If you notice any of these, your care team will want to see the wound.",
      fr: "Une rougeur, de la chaleur, de l'enflure ou un durcissement autour de l'incision, un liquide trouble ou malodorant, ou de la fièvre peuvent être des signes d'infection. Si vous remarquez l'un de ces signes, votre équipe de soins voudra voir la plaie.",
    },
    sources: [
      { book: "toronto", page: 496, quote: "induration, purulent discharge, and warmth" },
      { book: "toronto", page: 496, quote: "typically fever POD #5-8" },
      { book: "toronto", page: 1311, quote: "signs of infection: redness, swelling, pain, clinically unwell" },
    ],
    applicability: "General surgical principles (Toronto Notes, General Surgery and Plastic Surgery); not specific to sternal wounds.",
  },
  {
    id: "drainage-types",
    title: "What wound drainage looks like",
    topics: ["wound_fluid", "wound_fluid_type"],
    apn: "Purulent drainage (thick, opaque, white/yellow/green) indicates infection. Serosanguinous (salmon-coloured) drainage is the most common presenting sign of wound dehiscence.",
    patient: {
      en: "A little clear or slightly pink fluid can happen while a wound heals. Thick, cloudy, yellow or green fluid, or fluid that smells bad, is something your care team needs to know about.",
      fr: "Un peu de liquide clair ou légèrement rosé peut apparaître pendant la guérison. Un liquide épais, trouble, jaune ou vert, ou qui sent mauvais, doit être signalé à votre équipe de soins.",
    },
    sources: [
      { book: "toronto", page: 1311, quote: "Purulent drainage (infection): thick and opaque; white, yellow, or pale green" },
      { book: "toronto", page: 496, quote: "most common presentation sign is serosanguinous (salmon -coloured) drainage from wound" },
    ],
    applicability: "General wound care; the dehiscence description refers to primarily closed (mainly abdominal) wounds.",
  },
  {
    id: "dehiscence",
    title: "Wound dehiscence (incision opening)",
    topics: ["wound_open"],
    apn: "Dehiscence is disruption of a primarily closed wound (loss of skin or fascial barrier). Risk factors include infection, hematoma, tension, smoking, malnutrition, steroids and obesity; diabetes alone is not listed as a risk factor. An opening incision needs in-person assessment.",
    patient: {
      en: "If any part of your incision opens or the edges seem to pull apart, your care team needs to see it in person.",
      fr: "Si une partie de votre incision s'ouvre ou si les bords semblent s'écarter, votre équipe de soins doit la voir en personne.",
    },
    sources: [
      { book: "toronto", page: 496, quote: "disruption of a wound that was primarily closed, causing loss of barrier of skin or fascia" },
      { book: "toronto", page: 496, quote: "DM alone is not a risk factor" },
    ],
    applicability: "Toronto Notes describes abdominal wall dehiscence; sternal dehiscence is not covered by the three books (see gaps).",
  },
  {
    id: "dswi-risk",
    title: "Deep sternal wound infection: who is at higher risk",
    topics: ["context_diabetes", "context_obesity", "wound"],
    apn: "Deep sternal wound infection is uncommon (<3% after CABG with bilateral IMA grafts) but more frequent in obese or diabetic patients and after prolonged ventilation. Context for the APN only: the 2026 ACTU chart review found no chart factor that predicted a clinical concern, so these factors flag but never exclude.",
    sources: [
      {
        book: "braunwald",
        page: 960,
        quote: "remains modest in frequency (<3%), except in patients who are obese or have diabetes or those who require prolonged ventilatory support",
      },
    ],
    applicability: "Refers to index CABG surgery; ACTU patients are having a later sternal wire–related procedure.",
  },
  {
    id: "postop-fever",
    title: "Postoperative fever",
    topics: ["fever", "reading_temperature"],
    apn: "Postoperative fever: >38 °C on two consecutive days or >39 °C on any day. Fever does not necessarily mean infection; timing helps (POD 3–7 often infectious, e.g., surgical site infection; POD 8+ includes abscess, DVT/PE, drug fever).",
    patient: {
      en: "A temperature above 38 °C can be a sign that something needs attention, especially with chills or night sweats. Your care team will look at it together with your other answers.",
      fr: "Une température au-dessus de 38 °C peut indiquer que quelque chose doit être vérifié, surtout avec des frissons ou des sueurs nocturnes. Votre équipe de soins l'examinera avec vos autres réponses.",
    },
    sources: [
      { book: "toronto", page: 494, quote: "higher than 38C on two consecutive postoperative days or higher than 39 C on any postoperative day" },
      { book: "toronto", page: 494, quote: "fever does not necessarily imply infection" },
    ],
    applicability: "General surgery definition.",
  },
  {
    id: "wound-care-sutures",
    title: "Routine wound care and suture removal timing",
    topics: ["sutures", "wound_care"],
    apn: "General surgical timing: showering usually from POD 2–3 once epithelialized; most dressings off by POD 2 if dry; skin sutures/staples out POD 7–10, or POD 14 when closed under tension or with patient factors (elderly, steroids, immunosuppression), earlier if infected. Retention/stay sutures after sternal procedures are not covered: follow the surgeon's OR note.",
    patient: {
      en: "Most people can shower a few days after surgery once the skin has sealed, and stitches are usually removed one to two weeks after surgery. Your surgeon decides the exact timing for you, so please follow the instructions you were given.",
      fr: "La plupart des gens peuvent prendre une douche quelques jours après l'opération, une fois la peau refermée, et les points de suture sont généralement retirés une à deux semaines après l'opération. Votre chirurgien décide du moment exact pour vous; veuillez suivre les instructions reçues.",
    },
    sources: [
      { book: "toronto", page: 494, quote: "can shower POD #2-3 after epithelialization of wound" },
      { book: "toronto", page: 494, quote: "skin sutures and staples can be removed POD # 7-10" },
      { book: "toronto", page: 494, quote: "removed POD #14 or earlier if there are signs of infection" },
    ],
    applicability: "General surgery; retention sutures and UOHI's own wound-care instructions take precedence.",
  },
  {
    id: "healing-timeline",
    title: "How an incision heals over time",
    topics: ["wound_care", "healing"],
    apn: "Healing phases: inflammatory (days 1–6), proliferative (day 4–week 3, tensile strength rising from day 4–5), remodeling (week 3–1 year, peak strength ~80% of pre-injury at about 60 days). The sternum is a common site for hypertrophic scars.",
    patient: {
      en: "Healing happens in stages. The skin closes in the first days, the wound keeps getting stronger over the next weeks, and the scar continues to settle for months. A raised or itchy scar on the chest is common.",
      fr: "La guérison se fait par étapes. La peau se referme dans les premiers jours, la plaie se renforce au cours des semaines suivantes et la cicatrice continue de s'atténuer pendant des mois. Une cicatrice surélevée ou qui démange sur la poitrine est fréquente.",
    },
    sources: [
      { book: "toronto", page: 1310, quote: "Tensile strength begins to increase at 4-5 d" },
      { book: "toronto", page: 1310, quote: "Peak tensile strength at 60 d-80% of pre-injury strength" },
      { book: "toronto", page: 1310, quote: "common sites: back, shoulder, sternum" },
    ],
  },
  {
    id: "postpericardiotomy",
    title: "Postpericardiotomy syndrome",
    topics: ["chest_pain", "fever", "breathless"],
    apn: "After cardiac surgery, pericarditis-type pain typically 1–4 weeks later, with fever, pleuritis or pneumonitis; recurrences are possible. Pericardial pain is often pleuritic and may worsen lying supine. Consider when chest pain differs from incision pain.",
    sources: [
      { book: "harrison", page: 242, quote: "The principal symptom is the pain of acute pericarditis, which usually develops 1–4 weeks after the cardiac injury" },
      { book: "harrison", page: 242, quote: "Fever, pleuritis, and pneumonitis are accompanying features" },
      { book: "harrison", page: 239, quote: "pericardial pain may be intensified by lying supine" },
    ],
    applicability: "Described after cardiac operations that open the pericardium; may be less relevant after superficial sternal wire procedures.",
  },
  {
    id: "ischemic-chest-pain",
    title: "Chest pain that may be cardiac",
    topics: ["chest_pain"],
    apn: "Ischemic discomfort: diffuse substernal pressure, gradual onset, radiating to jaw or arms, worse with exertion, relieved by rest or nitroglycerin. New chest pressure different from incision pain needs urgent assessment per the report's 911 instruction.",
    patient: {
      en: "Chest pressure that feels different from your incision pain, especially if it spreads to your arm or jaw or comes with shortness of breath, should never wait. If you have chest pain, trouble breathing or you faint, call 911 now.",
      fr: "Une pression dans la poitrine différente de la douleur de l'incision, surtout si elle s'étend au bras ou à la mâchoire ou s'accompagne d'essoufflement, ne doit jamais attendre. Si vous avez une douleur à la poitrine, de la difficulté à respirer ou si vous vous évanouissez, composez le 911 maintenant.",
    },
    sources: [
      { book: "braunwald", page: 741, quote: "ACS discomfort typically causes a diffuse substernal chest pressure that starts gradually, radiates to the jaw or arms, worsens with exertion" },
      { book: "harrison", page: 252, quote: "usually described as heaviness, pressure, squeezing, smothering, or choking" },
    ],
  },
  {
    id: "orthopnea",
    title: "Breathlessness lying flat",
    topics: ["breathless"],
    apn: "Orthopnea (dyspnea when recumbent, within 1–2 min of lying down, relieved by pillows) reflects pulmonary congestion and suggests heart failure; PND is a related symptom. New orthopnea after surgery warrants assessment (also consider pleural or pericardial effusion).",
    patient: {
      en: "Feeling more short of breath than before, especially at rest or when lying flat, is something your care team needs to know about.",
      fr: "Être plus essoufflé qu'avant, surtout au repos ou en position couchée, est quelque chose que votre équipe de soins doit savoir.",
    },
    sources: [
      { book: "harrison", page: 142, quote: "Orthopnea refers to dyspnea that occurs in the recumbent position" },
      { book: "harrison", page: 142, quote: "Orthopnea typically occurs in the awake patient within 1–2 min of lying down" },
    ],
  },
  {
    id: "postop-af",
    title: "Atrial fibrillation after cardiac surgery",
    topics: ["reading_heart_rate"],
    apn: "Postoperative AF is associated with a 2–3× higher postoperative stroke risk; risk is higher with older age, hypertension, prior AF and heart failure. An irregular or fast home heart-rate reading is worth noting.",
    sources: [
      {
        book: "braunwald",
        page: 963,
        quote: "Older age, hypertension, previous atrial fibrillation, and heart failure are associated with a higher risk for the development of atrial fibrillation after cardiac surgery",
      },
    ],
    applicability: "Refers to the index cardiac surgery period.",
  },
];

/** Pathway topics the three books do not cover. Answers must come from UOHI protocol or the APN. */
export const GAPS: Array<{ topics: string[]; topic: string; why: string }> = [
  { topics: ["sternum_click"], topic: "Sternal clicking, popping or instability (questionnaire item)", why: "Not described in Harrison's Part 6, Braunwald's or Toronto Notes. Needs surgeon guidance." },
  { topics: ["pain"], topic: "Expected incision pain after a sternal wire–related procedure", why: "Not covered. The report's literature (Elmistekawy 2020, Madjarov 2023) applies; APN judgment." },
  { topics: ["activity"], topic: "Sternal precautions: lifting, driving, return to activity after sternotomy", why: "Not covered. Use UOHI's discharge teaching." },
  { topics: ["sutures"], topic: "Retention / stay suture removal timing", why: "Only general skin-suture timing is covered (see card wound-care-sutures). Follow the OR note." },
  { topics: ["photo"], topic: "Wound photo standards and remote wound assessment", why: "Not covered. Evidence is in the literature cited in the report (Rochon 2024, 2026)." },
  { topics: ["virtual"], topic: "Selecting patients for virtual follow-up", why: "Not covered. The pathway's own evidence base (report §3, §6) applies." },
  { topics: ["weight_gain"], topic: "Weight-gain threshold (more than 1 kg in a day or 2 kg in a week)", why: "Threshold comes from the report's questionnaire (Table 9), not from the books." },
  { topics: ["nausea"], topic: "Nausea, vomiting, or unable to eat or drink after the procedure", why: "No post-procedure guidance relevant to this pathway in the books." },
  { topics: ["medications"], topic: "Medication adherence after the procedure", why: "Not covered for this population. Pharmacist or APN guidance." },
];

export function cardById(id: string): KnowledgeCard | undefined {
  return CARDS.find((c) => c.id === id);
}
