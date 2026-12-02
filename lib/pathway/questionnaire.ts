// ACTU pre-visit screening questionnaire — Table 9 of the final report ("Before your follow-up visit"),
// reproduced item for item and in the report's order. V3 replaces the V1/V2 10-item version.
// One definition for every channel (MyChart form, nurse/agent call, Kory) and for the FHIR Questionnaire.
// Pure and self-contained (no imports): safe on client and server and in command-line scripts.
//
// English wording is the report's. French wording is a draft translation for the proof of concept and
// needs review. Which answers count as a "concern" is listed per item (concernWhen) and must be signed
// off by the ACTU team: the report lists the questions but does not define thresholds, so numeric
// answers (pain score, readings) are shown to the APN and never turned into automatic flags.

export type Section = "wound" | "pain" | "feeling" | "visit" | "readings" | "other";
export type ItemType = "boolean" | "scale" | "choice" | "multichoice" | "decimal" | "integer" | "text";
export type Lang = "en" | "fr";
export type Text = { en: string; fr: string };

export type ItemId =
  | "wound_open"
  | "wound_fluid"
  | "wound_fluid_type"
  | "wound_redness"
  | "sternum_click"
  | "photo_sent"
  | "pain_score"
  | "pain_worse"
  | "pain_controlled"
  | "fever"
  | "breathless"
  | "chest_pain"
  | "nausea"
  | "meds_taken"
  | "has_device"
  | "has_internet"
  | "can_video"
  | "preference"
  | "family_doctor"
  | "temp_c"
  | "bp_sys"
  | "bp_dia"
  | "heart_rate"
  | "oxygen"
  | "weight_kg"
  | "weight_gain"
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
  /** A boolean answer that indicates a possible clinical concern for the APN. */
  concernWhen?: "yes" | "no";
  /** A boolean answer that indicates a digital-access barrier. */
  barrierWhen?: "no";
  /** Only asked when another item has this answer (e.g. fluid type only if fluid is leaking). */
  enableWhen?: { item: ItemId; equals: "yes" };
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
  wound: { en: "1. Your wound", fr: "1. Votre plaie" },
  pain: { en: "2. Your pain", fr: "2. Votre douleur" },
  feeling: { en: "3. How you are feeling", fr: "3. Comment vous vous sentez" },
  visit: { en: "4. Your visit and technology", fr: "4. Votre visite et la technologie" },
  readings: { en: "5. Your readings (last 48 hours, if you have the devices)", fr: "5. Vos mesures (48 dernières heures, si vous avez les appareils)" },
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

export const ITEMS: readonly Item[] = [
  // 1. Your wound
  yn("wound_open", "wound", "Is any part of your incision open, or are the edges pulling apart?", "Une partie de votre incision est-elle ouverte, ou les bords s'écartent-ils?", "incision open / edges pulling apart", "incision ouverte / bords qui s'écartent", { concernWhen: "yes", topics: ["wound_open"] }),
  yn("wound_fluid", "wound", "Is any fluid leaking from your incision?", "Du liquide s'écoule-t-il de votre incision?", "fluid leaking", "écoulement de liquide", { concernWhen: "yes", topics: ["wound_fluid"] }),
  {
    id: "wound_fluid_type",
    section: "wound",
    type: "multichoice",
    text: { en: "If yes, what does it look like?", fr: "Si oui, à quoi ressemble-t-il?" },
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
  yn("photo_sent", "wound", "Were you able to take and send a clear photo of your incision?", "Avez-vous pu prendre et envoyer une photo claire de votre incision?", "clear photo sent", "photo claire envoyée", { topics: ["photo"] }),

  // 2. Your pain
  {
    id: "pain_score",
    section: "pain",
    type: "scale",
    text: { en: "How bad is the pain at your incision today? (0 = none, 10 = worst)", fr: "À quel point la douleur à votre incision est-elle forte aujourd'hui? (0 = aucune, 10 = la pire)" },
    short: { en: "incision pain today", fr: "douleur à l'incision aujourd'hui" },
    required: true,
    min: 0,
    max: 10,
    unit: "/10",
    topics: ["pain"],
  },
  yn("pain_worse", "pain", "Is your pain getting worse instead of better?", "Votre douleur s'aggrave-t-elle au lieu de s'améliorer?", "pain getting worse", "douleur qui s'aggrave", { concernWhen: "yes", topics: ["pain"] }),
  yn("pain_controlled", "pain", "Is your pain controlled by the medicine you were prescribed?", "Votre douleur est-elle soulagée par les médicaments prescrits?", "pain controlled by medicine", "douleur soulagée par les médicaments", { concernWhen: "no", concernShort: { en: "pain not controlled by medicine", fr: "douleur non soulagée par les médicaments" }, topics: ["pain"] }),

  // 3. How you are feeling
  yn("fever", "feeling", "Any fever, chills or night sweats?", "Avez-vous de la fièvre, des frissons ou des sueurs nocturnes?", "fever, chills or night sweats", "fièvre, frissons ou sueurs nocturnes", { concernWhen: "yes", topics: ["fever"] }),
  yn("breathless", "feeling", "Are you more short of breath than before, at rest or when lying flat?", "Êtes-vous plus essoufflé qu'avant, au repos ou en position couchée?", "more short of breath", "plus essoufflé", { concernWhen: "yes", topics: ["breathless"] }),
  yn("chest_pain", "feeling", "Do you have chest pain or pressure that feels different from your incision pain?", "Avez-vous une douleur ou une pression à la poitrine différente de la douleur de votre incision?", "chest pain different from incision", "douleur thoracique différente de l'incision", { concernWhen: "yes", topics: ["chest_pain"] }),
  yn("nausea", "feeling", "Do you have nausea or vomiting, or are you unable to eat or drink?", "Avez-vous des nausées ou des vomissements, ou êtes-vous incapable de manger ou de boire?", "nausea, vomiting or unable to eat/drink", "nausées, vomissements ou incapable de manger/boire", { concernWhen: "yes", topics: ["nausea"] }),
  yn("meds_taken", "feeling", "Are you taking all your medicines as prescribed?", "Prenez-vous tous vos médicaments comme prescrit?", "taking medicines as prescribed", "prend ses médicaments comme prescrit", { concernWhen: "no", concernShort: { en: "not taking all medicines as prescribed", fr: "ne prend pas tous ses médicaments comme prescrit" }, topics: ["medications"] }),

  // 4. Your visit and technology
  yn("has_device", "visit", "Do you have a smartphone, tablet or computer with a camera?", "Avez-vous un téléphone intelligent, une tablette ou un ordinateur avec une caméra?", "device with camera", "appareil avec caméra", { barrierWhen: "no", topics: [] }),
  yn("has_internet", "visit", "Do you have reliable internet at home?", "Avez-vous un accès Internet fiable à la maison?", "reliable internet", "Internet fiable", { barrierWhen: "no", topics: [] }),
  yn("can_video", "visit", "Can you send photos and join a video call, alone or with help from family?", "Pouvez-vous envoyer des photos et participer à un appel vidéo, seul ou avec l'aide de votre famille?", "can send photos / join video", "peut envoyer des photos / faire une vidéo", { barrierWhen: "no", topics: [] }),
  {
    id: "preference",
    section: "visit",
    type: "choice",
    text: { en: "How would you prefer to have this follow-up?", fr: "Comment préférez-vous faire ce suivi?" },
    short: { en: "preferred follow-up", fr: "suivi préféré" },
    required: true,
    options: [
      { code: "video", text: { en: "Video", fr: "Vidéo" } },
      { code: "phone", text: { en: "Phone", fr: "Téléphone" } },
      { code: "in_person", text: { en: "In person", fr: "En personne" } },
    ],
    topics: [],
  },
  yn("family_doctor", "visit", "Do you have a family doctor or nurse practitioner?", "Avez-vous un médecin de famille ou une infirmière praticienne?", "has family doctor / NP", "a un médecin de famille / IP", { topics: ["sutures"] }),

  // 5. Your readings (optional)
  { id: "temp_c", section: "readings", type: "decimal", text: { en: "Highest temperature", fr: "Température la plus élevée" }, short: { en: "highest temperature", fr: "température maximale" }, required: false, unit: "°C", min: 30, max: 45, topics: ["reading_temperature"] },
  { id: "bp_sys", section: "readings", type: "integer", text: { en: "Blood pressure (top number)", fr: "Pression artérielle (chiffre du haut)" }, short: { en: "BP systolic", fr: "PA systolique" }, required: false, unit: "mmHg", min: 50, max: 260, topics: [] },
  { id: "bp_dia", section: "readings", type: "integer", text: { en: "Blood pressure (bottom number)", fr: "Pression artérielle (chiffre du bas)" }, short: { en: "BP diastolic", fr: "PA diastolique" }, required: false, unit: "mmHg", min: 30, max: 160, topics: [] },
  { id: "heart_rate", section: "readings", type: "integer", text: { en: "Heart rate", fr: "Fréquence cardiaque" }, short: { en: "heart rate", fr: "fréquence cardiaque" }, required: false, unit: "bpm", min: 20, max: 250, topics: ["reading_heart_rate"] },
  { id: "oxygen", section: "readings", type: "integer", text: { en: "Oxygen", fr: "Oxygène" }, short: { en: "oxygen saturation", fr: "saturation en oxygène" }, required: false, unit: "%", min: 50, max: 100, topics: [] },
  { id: "weight_kg", section: "readings", type: "decimal", text: { en: "Weight today", fr: "Poids aujourd'hui" }, short: { en: "weight today", fr: "poids aujourd'hui" }, required: false, unit: "kg", min: 20, max: 300, topics: [] },
  yn("weight_gain", "readings", "Gained more than 1 kg in a day or 2 kg in a week?", "Avez-vous pris plus de 1 kg en une journée ou 2 kg en une semaine?", "gained >1 kg/day or >2 kg/week", "pris >1 kg/jour ou >2 kg/semaine", { required: false, concernWhen: "yes", topics: ["weight_gain"] }),

  // Free text
  { id: "other", section: "other", type: "text", text: { en: "Anything else you would like your care team to know?", fr: "Autre chose que vous aimeriez dire à votre équipe de soins?" }, short: { en: "patient comment", fr: "commentaire du patient" }, required: false, topics: [] },
];

export const SECTIONS: Section[] = ["wound", "pain", "feeling", "visit", "readings", "other"];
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

/** The next unanswered, enabled required item in report order (used by conversational channels). */
export function nextMissing(a: Answers): Item | undefined {
  return ITEMS.find((i) => i.required && isEnabled(i, a) && !hasValue(i, a[i.id]));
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

/** One line per item for agent prompts: id, type, allowed values and when it is asked. */
export function itemGuide(lang: Lang): string {
  return ITEMS.map((i) => {
    const values =
      i.type === "boolean"
        ? "yes|no"
        : i.type === "scale"
          ? `integer ${i.min}-${i.max}`
          : i.options
            ? i.options.map((o) => o.code).join("|") + (i.type === "multichoice" ? " (one or more, comma-separated)" : "")
            : i.type === "text"
              ? "free text"
              : `number${i.unit ? ` in ${i.unit}` : ""}`;
    const when = i.enableWhen ? ` — only if ${i.enableWhen.item}=yes` : "";
    return `- ${i.id} [${values}]${i.required ? "" : " (optional)"}${when}: "${i.text[lang]}"`;
  }).join("\n");
}
