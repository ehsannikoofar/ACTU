// ACTU pre-visit screening questionnaire — V3.1 short version (docs/questionnaire-v3.1.md, approved
// 2026-12-07: CQ-1…CQ-7). Built on the report's Table 9: every red-flag and recommendation item is kept
// under its V3 id; patients see 5 short screens + the photo (GROUPS). Dropped: pain score and the optional
// home readings (no rule used them); family doctor now comes from Epic (Patient.generalPractitioner).
// One definition for every channel (MyChart form, nurse/agent call, Maya) and for the FHIR Questionnaire.
// Pure and self-contained (no imports): safe on client and server and in command-line scripts.
//
// English wording is the report's. French wording is a draft translation for the proof of concept and
// needs review. Which answers count as a "concern" is listed per item (concernWhen) and must be signed
// off by the ACTU team: the report lists the questions but does not define thresholds, so numeric
// answers (pain score, readings) are shown to the APN and never turned into automatic flags.

export type Section = "wound" | "feeling" | "visit" | "photo" | "other";
export type ItemType = "boolean" | "scale" | "choice" | "multichoice" | "decimal" | "integer" | "text";
export type Lang = "en" | "fr";
export type Text = { en: string; fr: string };

export type ItemId =
  | "wound_open"
  | "wound_fluid"
  | "wound_fluid_type"
  | "wound_redness"
  | "sternum_click"
  | "fever"
  | "breathless"
  | "chest_pain"
  | "nausea"
  | "pain_worse"
  | "pain_controlled"
  | "meds_taken"
  | "weight_gain"
  | "has_device"
  | "has_internet"
  | "can_video"
  | "preference"
  | "photo_sent"
  | "photo_missing_reason"
  | "other";

export interface Option {
  code: string;
  text: Text;
}

export interface Item {
  id: ItemId;
  section: Section;
  type: ItemType;
  text: Text;
  /** Short label for summaries and the APN brief. */
  short: Text;
  /** Label when the answer is the concerning one, for items where the concern is a "no". */
  concernShort?: Text;
  required: boolean;
  /** A boolean answer that indicates a possible clinical concern for the APN (a red-flag rule input). */
  concernWhen?: "yes" | "no";
  /** A boolean answer that indicates a digital-access barrier. */
  barrierWhen?: "no";
  /** Only asked when another item has this answer (e.g. fluid type only if fluid is leaking). */
  enableWhen?: { item: ItemId; equals: "yes" | "no" };
  options?: Option[];
  min?: number;
  max?: number;
  unit?: string;
  /** Knowledge-base topics (lib/knowledge/cards.ts) that explain this item. */
  topics: string[];
}

export const EMERGENCY_BANNER: Text = {
  en: "If you have chest pain, trouble breathing or you faint, call 911 now. Do not wait to complete this form.",
  fr: "Si vous avez une douleur à la poitrine, de la difficulté à respirer ou si vous vous évanouissez, composez le 911 maintenant. N'attendez pas de remplir ce formulaire.",
};

export const SECTION_TITLES: Record<Section, Text> = {
  wound: { en: "1. Your incision", fr: "1. Votre incision" },
  feeling: { en: "2. How you are feeling", fr: "2. Comment vous vous sentez" },
  visit: { en: "3. Your follow-up visit", fr: "3. Votre visite de suivi" },
  photo: { en: "4. Photo of your incision", fr: "4. Photo de votre incision" },
  other: { en: "Anything else", fr: "Autre chose" },
};

const yn = (id: ItemId, section: Section, en: string, fr: string, shortEn: string, shortFr: string, extra: Partial<Item> = {}): Item => ({
  id,
  section,
  type: "boolean",
  text: { en, fr },
  short: { en: shortEn, fr: shortFr },
  required: true,
  topics: [],
  ...extra,
});

// Every item keeps its V3 id, so the red-flag rules, the suitability index, the APN brief and the
// decision note read exactly the same inputs. The wording here is the item's full question (FHIR text,
// APN view); patients see the shorter grouped screens in GROUPS below.
export const ITEMS: readonly Item[] = [
  // 1. Your incision
  yn("wound_open", "wound", "Is any part of your incision open, or are the edges pulling apart?", "Une partie de votre incision est-elle ouverte, ou les bords s'écartent-ils?", "incision open / edges pulling apart", "incision ouverte / bords qui s'écartent", { concernWhen: "yes", topics: ["wound_open"] }),
  yn("wound_fluid", "wound", "Is any fluid leaking from your incision?", "Du liquide s'écoule-t-il de votre incision?", "fluid leaking", "écoulement de liquide", { concernWhen: "yes", topics: ["wound_fluid"] }),
  {
    id: "wound_fluid_type",
    section: "wound",
    type: "multichoice",
    text: { en: "What does the fluid look like?", fr: "À quoi ressemble le liquide?" },
    short: { en: "fluid type", fr: "type de liquide" },
    required: true,
    enableWhen: { item: "wound_fluid", equals: "yes" },
    options: [
      { code: "clear", text: { en: "Clear", fr: "Clair" } },
      { code: "bloody", text: { en: "Bloody", fr: "Avec du sang" } },
      { code: "cloudy", text: { en: "Cloudy, yellow or green", fr: "Trouble, jaune ou vert" } },
      { code: "smell", text: { en: "Bad smell", fr: "Mauvaise odeur" } },
    ],
    topics: ["wound_fluid_type"],
  },
  yn("wound_redness", "wound", "Is the skin around your incision getting redder, warmer, more swollen or hard?", "La peau autour de votre incision devient-elle plus rouge, plus chaude, plus enflée ou dure?", "redder, warmer, swollen or hard", "plus rouge, chaude, enflée ou dure", { concernWhen: "yes", topics: ["wound_redness"] }),
  yn("sternum_click", "wound", "Do you feel clicking, popping or movement in your breastbone when you cough or move?", "Sentez-vous des clics, des craquements ou un mouvement dans votre sternum quand vous toussez ou bougez?", "clicking / movement in breastbone", "clics / mouvement du sternum", { concernWhen: "yes", topics: ["sternum_click"] }),

  // 2. How you are feeling
  yn("fever", "feeling", "Any fever, chills or night sweats?", "Avez-vous de la fièvre, des frissons ou des sueurs nocturnes?", "fever, chills or night sweats", "fièvre, frissons ou sueurs nocturnes", { concernWhen: "yes", topics: ["fever"] }),
  yn("breathless", "feeling", "Are you more short of breath than before, at rest or when lying flat?", "Êtes-vous plus essoufflé qu'avant, au repos ou en position couchée?", "more short of breath", "plus essoufflé", { concernWhen: "yes", topics: ["breathless"] }),
  yn("chest_pain", "feeling", "Do you have chest pain or pressure that feels different from your incision pain?", "Avez-vous une douleur ou une pression à la poitrine différente de la douleur de votre incision?", "chest pain different from incision", "douleur thoracique différente de l'incision", { concernWhen: "yes", topics: ["chest_pain"] }),
  yn("nausea", "feeling", "Do you have nausea or vomiting, or are you unable to eat or drink?", "Avez-vous des nausées ou des vomissements, ou êtes-vous incapable de manger ou de boire?", "nausea, vomiting or unable to eat/drink", "nausées, vomissements ou incapable de manger/boire", { concernWhen: "yes", topics: ["nausea"] }),
  yn("pain_worse", "feeling", "Is your incision pain getting worse instead of better?", "La douleur de votre incision s'aggrave-t-elle au lieu de s'améliorer?", "pain getting worse", "douleur qui s'aggrave", { concernWhen: "yes", topics: ["pain"] }),
  yn("pain_controlled", "feeling", "Is your pain controlled by the medicine you were prescribed?", "Votre douleur est-elle soulagée par les médicaments prescrits?", "pain controlled by medicine", "douleur soulagée par les médicaments", { concernWhen: "no", concernShort: { en: "pain not controlled by medicine", fr: "douleur non soulagée par les médicaments" }, topics: ["pain"] }),
  yn("meds_taken", "feeling", "Are you taking all your medicines as prescribed?", "Prenez-vous tous vos médicaments comme prescrit?", "taking medicines as prescribed", "prend ses médicaments comme prescrit", { concernWhen: "no", concernShort: { en: "missed or stopped some medicines", fr: "a manqué ou arrêté des médicaments" }, topics: ["medications"] }),
  yn("weight_gain", "feeling", "Have you gained more than 1 kg in a day or 2 kg in a week?", "Avez-vous pris plus de 1 kg en une journée ou 2 kg en une semaine?", "gained >1 kg/day or >2 kg/week", "pris >1 kg/jour ou >2 kg/semaine", { concernWhen: "yes", topics: ["weight_gain"] }),

  // 3. Your follow-up visit
  yn("has_device", "visit", "Do you have a smartphone, tablet or computer with a camera?", "Avez-vous un téléphone intelligent, une tablette ou un ordinateur avec une caméra?", "device with camera", "appareil avec caméra", { barrierWhen: "no", topics: [] }),
  yn("has_internet", "visit", "Do you have reliable internet at home?", "Avez-vous un accès Internet fiable à la maison?", "reliable internet", "Internet fiable", { barrierWhen: "no", topics: [] }),
  yn("can_video", "visit", "Can you send photos and join a video call, alone or with help from family?", "Pouvez-vous envoyer des photos et participer à un appel vidéo, seul ou avec l'aide de votre famille?", "can send photos / join video", "peut envoyer des photos / faire une vidéo", { barrierWhen: "no", topics: [] }),
  {
    id: "preference",
    section: "visit",
    type: "choice",
    text: { en: "How would you like to have this follow-up?", fr: "Comment aimeriez-vous faire ce suivi?" },
    short: { en: "preferred follow-up", fr: "suivi préféré" },
    required: true,
    options: [
      { code: "video", text: { en: "Video", fr: "Vidéo" } },
      { code: "phone", text: { en: "Phone", fr: "Téléphone" } },
      { code: "in_person", text: { en: "In person", fr: "En personne" } },
    ],
    topics: [],
  },

  // 4. Photo — answered by the photo step itself, never asked as a question (V3.1).
  yn("photo_sent", "photo", "Was a clear photo of the incision received?", "Une photo claire de l'incision a-t-elle été reçue?", "clear photo received", "photo claire reçue", { topics: ["photo"] }),
  {
    id: "photo_missing_reason",
    section: "photo",
    type: "text",
    text: { en: "Why couldn't a photo be taken?", fr: "Pourquoi la photo n'a-t-elle pas pu être prise?" },
    short: { en: "reason no photo", fr: "raison sans photo" },
    required: true,
    enableWhen: { item: "photo_sent", equals: "no" },
    topics: [],
  },

  // Free text (optional; also Maya's closing question)
  { id: "other", section: "other", type: "text", text: { en: "Anything else you would like your care team to know?", fr: "Autre chose que vous aimeriez dire à votre équipe de soins?" }, short: { en: "patient comment", fr: "commentaire du patient" }, required: false, topics: [] },
];

// ---------- V3.1 screens: shorter to answer, same data (docs/questionnaire-v3.1.md, approved) ----------

export type GroupId = "wound" | "symptoms" | "weight" | "video" | "preference" | "photo" | "other";

/** A checklist box. Ticked → `ticked`; left unticked (after an explicit choice on the screen) → the opposite (CQ-1). */
export interface CheckOption {
  item: ItemId;
  label: Text;
  ticked: "yes" | "no";
}

export interface Group {
  id: GroupId;
  kind: "checklist" | "boolean" | "choice" | "video" | "photo" | "text";
  text: Text;
  /** Data items this screen records. */
  items: ItemId[];
  options?: CheckOption[];
  /** Follow-up items shown on the same screen when their condition is met (skip logic). */
  followUps?: ItemId[];
  /** "Video" screen: the question asked only when the answer is No (CQ-6). */
  followText?: Text;
  optional?: boolean;
}

export const NONE_OF_THESE: Text = { en: "None of these", fr: "Aucun de ces éléments" };

export const GROUPS: readonly Group[] = [
  {
    id: "wound",
    kind: "checklist",
    text: { en: "Have you noticed any of these at your incision?", fr: "Avez-vous remarqué l'un de ces signes à votre incision?" },
    items: ["wound_open", "wound_fluid", "wound_redness", "sternum_click", "wound_fluid_type"],
    options: [
      { item: "wound_open", ticked: "yes", label: { en: "An open area, or the edges pulling apart", fr: "Une partie ouverte, ou les bords qui s'écartent" } },
      { item: "wound_fluid", ticked: "yes", label: { en: "Fluid leaking", fr: "Du liquide qui s'écoule" } },
      { item: "wound_redness", ticked: "yes", label: { en: "Skin getting redder, warmer, more swollen or hard", fr: "La peau devient plus rouge, plus chaude, plus enflée ou dure" } },
      { item: "sternum_click", ticked: "yes", label: { en: "Clicking, popping or movement in your breastbone", fr: "Des clics, des craquements ou un mouvement dans le sternum" } },
    ],
    followUps: ["wound_fluid_type"],
  },
  {
    id: "symptoms",
    kind: "checklist",
    text: { en: "Since you got home, have you had any of these?", fr: "Depuis votre retour à la maison, avez-vous eu l'un de ces symptômes?" },
    items: ["fever", "breathless", "chest_pain", "nausea", "pain_worse", "pain_controlled", "meds_taken"],
    options: [
      { item: "fever", ticked: "yes", label: { en: "Fever, chills or night sweats", fr: "Fièvre, frissons ou sueurs nocturnes" } },
      { item: "breathless", ticked: "yes", label: { en: "More short of breath, at rest or lying flat", fr: "Plus essoufflé, au repos ou couché" } },
      { item: "chest_pain", ticked: "yes", label: { en: "Chest pain or pressure that feels different from your incision pain", fr: "Douleur ou pression à la poitrine différente de la douleur de l'incision" } },
      { item: "nausea", ticked: "yes", label: { en: "Nausea or vomiting, or can't eat or drink", fr: "Nausées ou vomissements, ou incapable de manger ou de boire" } },
      { item: "pain_worse", ticked: "yes", label: { en: "Incision pain getting worse instead of better", fr: "Douleur de l'incision qui s'aggrave au lieu de s'améliorer" } },
      { item: "pain_controlled", ticked: "no", label: { en: "Pain that your prescribed medicine doesn't control", fr: "Douleur que vos médicaments prescrits ne soulagent pas" } },
      { item: "meds_taken", ticked: "no", label: { en: "Missed or stopped some of your medicines", fr: "Vous avez manqué ou arrêté certains médicaments" } },
    ],
  },
  { id: "weight", kind: "boolean", text: { en: "Have you gained more than 1 kg in a day or 2 kg in a week?", fr: "Avez-vous pris plus de 1 kg en une journée ou 2 kg en une semaine?" }, items: ["weight_gain"] },
  {
    id: "video",
    kind: "video",
    text: { en: "Could you join a video call from home, on your own or with help from family?", fr: "Pourriez-vous participer à un appel vidéo de chez vous, seul ou avec l'aide de votre famille?" },
    followText: { en: "What makes it hard?", fr: "Qu'est-ce qui rend cela difficile?" },
    items: ["has_device", "has_internet", "can_video"],
    options: [
      { item: "has_device", ticked: "no", label: { en: "No smartphone, tablet or computer with a camera", fr: "Pas de téléphone intelligent, de tablette ou d'ordinateur avec caméra" } },
      { item: "has_internet", ticked: "no", label: { en: "No reliable internet", fr: "Pas d'Internet fiable" } },
      { item: "can_video", ticked: "no", label: { en: "Not comfortable with video calls or sending photos", fr: "Pas à l'aise avec les appels vidéo ou l'envoi de photos" } },
    ],
  },
  { id: "preference", kind: "choice", text: { en: "How would you like to have this follow-up?", fr: "Comment aimeriez-vous faire ce suivi?" }, items: ["preference"] },
  { id: "photo", kind: "photo", text: { en: "Photo of your incision", fr: "Photo de votre incision" }, items: ["photo_sent", "photo_missing_reason"] },
  { id: "other", kind: "text", text: { en: "Anything else you'd like your care team to know?", fr: "Autre chose que vous aimeriez dire à votre équipe de soins?" }, items: ["other"], optional: true },
];

export const groupById = (id: GroupId): Group => GROUPS.find((g) => g.id === id) as Group;

/**
 * Answers for a checklist screen (CQ-1): every box gets a value. Ticked boxes take their `ticked` value,
 * unticked boxes the opposite. Call only once the patient made an explicit choice (ticked something,
 * or ticked "None of these"). Follow-up items are not touched.
 */
export function applyChecklist(groupId: GroupId, ticked: readonly ItemId[]): Answers {
  const g = groupById(groupId);
  const out: Answers = {};
  for (const o of g.options ?? []) out[o.item] = ticked.includes(o.item) ? o.ticked : o.ticked === "yes" ? "no" : "yes";
  return out;
}

/** Answers for the video screen (CQ-6): Yes → all three yes; No → the named barriers no, the rest yes. */
export function applyVideo(canJoin: boolean, barriers: readonly ItemId[] = []): Answers {
  const out: Answers = {};
  for (const id of groupById("video").items) out[id] = canJoin || !barriers.includes(id) ? "yes" : "no";
  return out;
}

/** The "nothing to report" value of an item on a checklist screen (used when the patient says "none of those"). */
export function noConcernValue(id: ItemId): "yes" | "no" | null {
  for (const g of GROUPS) {
    const o = g.options?.find((x) => x.item === id);
    if (o) return g.kind === "video" ? "yes" : o.ticked === "yes" ? "no" : "yes";
  }
  // A single yes/no question (e.g. weight gain): the opposite of the concern / barrier answer.
  const i = ITEMS.find((x) => x.id === id);
  const flag = i?.type === "boolean" ? (i.concernWhen ?? i.barrierWhen) : undefined;
  return flag === "yes" ? "no" : flag === "no" ? "yes" : null;
}

/** Which screen an item belongs to. */
export function groupOf(id: ItemId): Group | undefined {
  return GROUPS.find((g) => g.items.includes(id));
}

export const SECTIONS: Section[] = ["wound", "feeling", "visit", "photo", "other"];
export const ITEM_IDS: ItemId[] = ITEMS.map((i) => i.id);
export const itemById = (id: ItemId): Item => ITEMS.find((i) => i.id === id) as Item;

/** Answer values: "yes"/"no" for boolean items, a number for scale/decimal/integer, option code(s) for choices, text. */
export type AnswerValue = "yes" | "no" | number | string | string[];
export type Answers = Partial<Record<ItemId, AnswerValue>>;

export function isEnabled(item: Item, a: Answers): boolean {
  return !item.enableWhen || a[item.enableWhen.item] === item.enableWhen.equals;
}

function hasValue(item: Item, v: AnswerValue | undefined): boolean {
  if (v === undefined || v === "") return false;
  switch (item.type) {
    case "boolean":
      return v === "yes" || v === "no";
    case "multichoice":
      return Array.isArray(v) && v.length > 0;
    case "scale":
    case "decimal":
    case "integer":
      return typeof v === "number" && Number.isFinite(v);
    default:
      return typeof v === "string";
  }
}

/** Validate one answer against its item; returns the normalized value or null when invalid. */
export function normalizeAnswer(item: Item, v: unknown): AnswerValue | null {
  switch (item.type) {
    case "boolean":
      return v === "yes" || v === "no" ? v : v === true ? "yes" : v === false ? "no" : null;
    case "scale":
    case "decimal":
    case "integer": {
      const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : NaN;
      if (!Number.isFinite(n)) return null;
      const r = item.type === "decimal" ? Math.round(n * 10) / 10 : Math.round(n);
      if ((item.min !== undefined && r < item.min) || (item.max !== undefined && r > item.max)) return null;
      return r;
    }
    case "choice":
      return typeof v === "string" && item.options?.some((o) => o.code === v) ? v : null;
    case "multichoice": {
      const arr = Array.isArray(v) ? v : typeof v === "string" ? [v] : [];
      const ok = arr.filter((c): c is string => typeof c === "string" && Boolean(item.options?.some((o) => o.code === c)));
      return ok.length ? [...new Set(ok)] : null;
    }
    case "text":
      return typeof v === "string" ? v.trim().slice(0, 1000) : null;
  }
}

/** Required, currently-enabled items that still have no valid answer. */
export function missingItems(a: Answers): ItemId[] {
  return ITEMS.filter((i) => i.required && isEnabled(i, a) && !hasValue(i, a[i.id])).map((i) => i.id);
}

export function isComplete(a: Answers): boolean {
  return missingItems(a).length === 0;
}

/** Boolean items whose answer indicates a possible clinical concern. */
export function concernItems(a: Answers): ItemId[] {
  return ITEMS.filter((i) => i.concernWhen && a[i.id] === i.concernWhen).map((i) => i.id);
}

/** How a concerning answer reads in summaries and flags ("pain not controlled by medicine"). */
export function concernLabel(id: ItemId, lang: Lang): string {
  const i = itemById(id);
  return (i.concernShort ?? i.short)[lang];
}

/** Boolean items whose answer indicates a digital-access barrier. */
export function barrierItems(a: Answers): ItemId[] {
  return ITEMS.filter((i) => i.barrierWhen && a[i.id] === i.barrierWhen).map((i) => i.id);
}

/** The next unanswered, enabled required item in questionnaire order (photo step excluded). */
export function nextMissing(a: Answers): Item | undefined {
  return ITEMS.find((i) => i.required && isEnabled(i, a) && !hasValue(i, a[i.id]) && !PHOTO_ITEMS.includes(i.id));
}

/** Human-readable answer in one language (for read-backs, summaries and the decision note). */
export function formatAnswer(item: Item, v: AnswerValue | undefined, lang: Lang): string {
  if (v === undefined || v === "") return lang === "fr" ? "—" : "—";
  if (item.type === "boolean") return v === "yes" ? (lang === "fr" ? "Oui" : "Yes") : lang === "fr" ? "Non" : "No";
  if (item.type === "choice" || item.type === "multichoice") {
    const codes = Array.isArray(v) ? v : [String(v)];
    return codes.map((c) => item.options?.find((o) => o.code === c)?.text[lang] ?? c).join(", ");
  }
  if (typeof v === "number") return `${v}${item.unit ? (item.unit.startsWith("/") || item.unit === "%" ? item.unit : ` ${item.unit}`) : ""}`;
  return String(v);
}

/**
 * Convert a value reported by a conversational agent (always a string in its structured output)
 * into a validated answer: "yes"/"no", numbers ("7", "37.8"), option codes, or "cloudy,smell" for
 * multiple choices. Returns null when the value does not fit the item.
 */
export function answerFromAgent(item: Item, raw: string): AnswerValue | null {
  const v = raw.trim();
  if (item.type === "multichoice") return normalizeAnswer(item, v.split(/[,;]\s*/).filter(Boolean));
  if (item.type === "boolean") return normalizeAnswer(item, v.toLowerCase());
  return normalizeAnswer(item, v);
}

/** Keep only answers to items in this version (older stored answers, e.g. the V3 pain score, are dropped). */
export function sanitizeAnswers(a: Record<string, unknown> | null | undefined): Answers {
  const out: Answers = {};
  for (const item of ITEMS) {
    const v = a?.[item.id];
    if (v === undefined) continue;
    const n = normalizeAnswer(item, v);
    if (n !== null) out[item.id] = n;
  }
  return out;
}

/** Items answered by the photo step, never asked as questions in conversation. */
export const PHOTO_ITEMS: readonly ItemId[] = ["photo_sent", "photo_missing_reason"];

/** Required items still missing, outside the photo step (what a conversational channel still has to ask). */
export function missingQuestions(a: Answers): ItemId[] {
  return missingItems(a).filter((id) => !PHOTO_ITEMS.includes(id));
}

/** One line per screen for agent prompts: the screen's question, the items it records and their values. */
export function itemGuide(lang: Lang, opts: { skip?: GroupId[] } = {}): string {
  const values = (i: Item) =>
    i.type === "boolean"
      ? "yes|no"
      : i.options
        ? i.options.map((o) => o.code).join("|") + (i.type === "multichoice" ? " (one or more, comma-separated)" : "")
        : "free text";
  return GROUPS.filter((g) => g.kind !== "photo" && !opts.skip?.includes(g.id))
    .map((g) => {
      const lines = [`* Screen "${g.id}"${g.optional ? " (optional)" : ""}: "${g.text[lang]}"`];
      if (g.kind === "checklist" || g.kind === "video") {
        if (g.kind === "video") lines.push(`  If the patient says no, ask: "${g.followText![lang]}"`);
        for (const o of g.options ?? []) {
          const i = itemById(o.item);
          lines.push(`  - ${o.item} [yes|no]: "${o.label[lang]}" → record ${o.item}=${o.ticked} if this applies, ${o.ticked === "yes" ? "no" : "yes"} if not (full question: "${i.text[lang]}")`);
        }
      }
      for (const id of g.items.filter((x) => !g.options?.some((o) => o.item === x))) {
        const i = itemById(id);
        const when = i.enableWhen ? ` — only if ${i.enableWhen.item}=${i.enableWhen.equals}` : "";
        lines.push(`  - ${id} [${values(i)}]${i.required ? "" : " (optional)"}${when}: "${i.text[lang]}"`);
      }
      return lines.join("\n");
    })
    .join("\n");
}
