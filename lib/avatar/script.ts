// V3.1: the spoken version of the approved short questionnaire (docs/questionnaire-v3.1.md).
// Same items as the MyChart screens (GROUPS in lib/pathway/questionnaire.ts); a long checklist screen
// is split into two short spoken questions so each turn stays at one or two sentences. Code (not the
// model) chooses and words the next question, so Maya never skips a red-flag item, asks one question at
// a time, and only asks about items not already answered in passing.
import { isEnabled, itemById, type Answers, type ItemId, type Lang } from "@/lib/pathway/questionnaire";

export type StepId = "wound" | "fluid_type" | "sternum" | "feeling" | "feeling2" | "meds" | "weight" | "video" | "preference";

export interface Step {
  id: StepId;
  items: ItemId[];
  /** Asked only in text mode: on a video call the patient is already on video (CQ-6). */
  textOnly?: boolean;
}

/** Spoken order. Every required item except the photo items belongs to exactly one step (unit-tested). */
export const STEPS: readonly Step[] = [
  { id: "wound", items: ["wound_open", "wound_fluid", "wound_redness"] },
  { id: "fluid_type", items: ["wound_fluid_type"] },
  { id: "sternum", items: ["sternum_click"] },
  { id: "feeling", items: ["fever", "breathless", "chest_pain"] },
  { id: "feeling2", items: ["nausea", "pain_worse", "pain_controlled"] },
  { id: "meds", items: ["meds_taken"] },
  { id: "weight", items: ["weight_gain"] },
  { id: "video", items: ["has_device", "has_internet", "can_video"], textOnly: true },
  { id: "preference", items: ["preference"] },
];

export const stepById = (id: StepId): Step => STEPS.find((s) => s.id === id) as Step;

/** Items of a step that are enabled and still unanswered. */
export function openItems(step: Step, a: Answers): ItemId[] {
  return step.items.filter((id) => isEnabled(itemById(id), a) && a[id] === undefined);
}

/** The next step with something left to ask, or null when every spoken question is answered. */
export function nextStep(a: Answers, mode: "text" | "video"): Step | null {
  return STEPS.find((s) => !(mode === "video" && s.textOnly) && openItems(s, a).length > 0) ?? null;
}

// ---------- Wording ----------

/** What the patient would "have" for each checklist item (so a partial question lists only what is left). */
const FRAGMENT: Partial<Record<ItemId, Record<Lang, string>>> = {
  wound_open: { en: "open or pulling apart", fr: "est ouverte ou s'écarte" },
  wound_fluid: { en: "leaking fluid", fr: "laisse couler du liquide" },
  wound_redness: { en: "getting redder, warmer, more swollen or hard", fr: "devient plus rouge, plus chaude, enflée ou dure" },
  fever: { en: "fever, chills or night sweats", fr: "de la fièvre, des frissons ou des sueurs nocturnes" },
  breathless: { en: "more shortness of breath at rest or lying flat", fr: "plus d'essoufflement, au repos ou couché" },
  chest_pain: { en: "chest pain or pressure that's different from your incision pain", fr: "une douleur ou une pression à la poitrine différente de celle de l'incision" },
  nausea: { en: "nausea or trouble eating or drinking", fr: "des nausées ou du mal à manger ou à boire" },
  pain_worse: { en: "incision pain that's getting worse", fr: "une douleur à l'incision qui s'aggrave" },
  pain_controlled: { en: "pain your medicine doesn't control", fr: "une douleur que vos médicaments ne soulagent pas" },
};

function orList(parts: string[], lang: Lang): string {
  if (parts.length <= 1) return parts[0] ?? "";
  if (parts.length === 2) return `${parts[0]}${lang === "fr" ? " ou " : ", or "}${parts[1]}`;
  return `${parts.slice(0, -1).join(", ")}${lang === "fr" ? " ou " : ", or "}${parts[parts.length - 1]}`;
}

/** The one question Maya asks for a step (only the items still open). */
export function stepQuestion(step: Step, a: Answers, lang: Lang): string {
  const open = openItems(step, a);
  const frag = (ids: ItemId[]) => orList(ids.map((id) => FRAGMENT[id]![lang]), lang);
  const partial = open.length < step.items.length;
  switch (step.id) {
    case "wound":
      if (lang === "fr") return `${partial ? "Et est-ce que" : "Pour commencer, est-ce que"} votre incision ${frag(open)}?`;
      return partial ? `And is your incision ${frag(open)}?` : `First, your incision: is it ${frag(open)}?`;
    case "fluid_type":
      return lang === "fr"
        ? "À quoi ressemble le liquide : clair, avec du sang, ou trouble, jaune ou vert, et a-t-il une mauvaise odeur?"
        : "What does the fluid look like: clear, bloody, or cloudy, yellow or green, and does it smell bad?";
    case "sternum":
      return lang === "fr"
        ? "Sentez-vous des clics, des craquements ou un mouvement dans votre sternum quand vous toussez ou bougez?"
        : "Any clicking, popping or movement in your breastbone when you cough or move?";
    case "feeling":
      return lang === "fr" ? `${partial ? "Et avez-vous eu" : "Depuis votre retour à la maison, avez-vous eu"} ${frag(open)}?` : `${partial ? "And any" : "Since you got home, any"} ${frag(open)}?`;
    case "feeling2":
      return lang === "fr" ? `Et avez-vous eu ${frag(open)}?` : `And any ${frag(open)}?`;
    case "meds":
      return lang === "fr" ? "Avez-vous pu prendre tous vos médicaments comme prescrit?" : "Have you been taking all your medicines as prescribed?";
    case "weight":
      return lang === "fr" ? "Avez-vous pris plus d'un kilo en une journée, ou deux kilos en une semaine?" : "Have you gained more than a kilo in a day, or two in a week?";
    case "video":
      if (partial)
        return lang === "fr"
          ? "Qu'est-ce qui rend ça difficile : pas d'appareil avec caméra, ou pas d'Internet fiable à la maison?"
          : "What makes it hard: no device with a camera, or no reliable internet at home?";
      return lang === "fr"
        ? "Pourriez-vous faire un appel vidéo de la maison, seul ou avec l'aide de votre famille?"
        : "Could you join a video call from home, on your own or with family's help?";
    case "preference":
      return lang === "fr"
        ? "Et pour ce suivi, préférez-vous la vidéo, le téléphone ou en personne?"
        : "And for this follow-up, would you prefer video, phone, or in person?";
  }
}

/** Plain description of the step for the model (real item questions and their answer values). */
export function stepForModel(step: Step, a: Answers): string {
  return openItems(step, a)
    .map((id) => {
      const i = itemById(id);
      const values = i.type === "boolean" ? "yes|no" : i.options ? i.options.map((o) => o.code).join("|") + (i.type === "multichoice" ? " (one or more)" : "") : "free text";
      return `  - ${id}: "${i.text.en}" (${values})`;
    })
    .join("\n");
}
