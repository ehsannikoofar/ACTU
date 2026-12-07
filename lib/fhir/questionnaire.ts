// One questionnaire definition for every channel (MyChart-style form, Agent 1 call, Maya avatar):
// a FHIR R4 Questionnaire generated from the report's Table 9 items (lib/pathway/questionnaire.ts),
// and a QuestionnaireResponse builder whose output is identical across channels (only `authored`
// and the channel tag differ). Pure module: unit-tested and usable on the client.
import {
  EMERGENCY_BANNER,
  ITEMS,
  SECTIONS,
  SECTION_TITLES,
  isComplete,
  isEnabled,
  normalizeAnswer,
  type Answers,
  type AnswerValue,
  type Item,
  type ItemId,
  type Lang,
} from "@/lib/pathway/questionnaire";

export const QUESTIONNAIRE_URL = "urn:actu-poc:Questionnaire:pre-visit-screening";
/** 2.0.0 = the report's Table 9 (V3). 1.0.0 was the 10-item V1/V2 version. */
export const QUESTIONNAIRE_VERSION = "3.1.0";
export const QUESTIONNAIRE_CANONICAL = `${QUESTIONNAIRE_URL}|${QUESTIONNAIRE_VERSION}`;
const TRANSLATION = "http://hl7.org/fhir/StructureDefinition/translation";
const OPTION_SYSTEM = "urn:actu-poc:CodeSystem:screening-options";

export type Channel = "form" | "call" | "avatar";

function translated(t: { en: string; fr: string }) {
  return {
    text: t.en,
    _text: { extension: [{ url: TRANSLATION, extension: [{ url: "lang", valueCode: "fr-CA" }, { url: "content", valueString: t.fr }] }] },
  };
}

const FHIR_TYPE: Record<Item["type"], string> = {
  boolean: "boolean",
  scale: "integer",
  choice: "choice",
  multichoice: "choice",
  decimal: "decimal",
  integer: "integer",
  text: "text",
};

function questionnaireItem(i: Item) {
  return {
    linkId: i.id,
    type: FHIR_TYPE[i.type],
    required: i.required,
    ...(i.type === "multichoice" ? { repeats: true } : {}),
    ...translated(i.text),
    ...(i.enableWhen ? { enableWhen: [{ question: i.enableWhen.item, operator: "=", answerBoolean: i.enableWhen.equals === "yes" }] } : {}),
    ...(i.options ? { answerOption: i.options.map((o) => ({ valueCoding: { system: OPTION_SYSTEM, code: o.code, display: o.text.en } })) } : {}),
    ...(i.unit ? { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/questionnaire-unit", valueCoding: { display: i.unit } }] } : {}),
  };
}

/** The FHIR R4 Questionnaire resource (EN text with FR translations). */
export function fhirQuestionnaire() {
  return {
    resourceType: "Questionnaire",
    id: "actu-pre-visit-screening",
    url: QUESTIONNAIRE_URL,
    version: QUESTIONNAIRE_VERSION,
    name: "ACTUPreVisitScreening",
    title: "ACTU pre-visit screening questionnaire (sternal wire-related procedures)",
    status: "draft",
    subjectType: ["Patient"],
    language: "en-CA",
    description: "Final report, Table 9: completed 48-72 h before the first post-procedure follow-up. Demonstration only.",
    item: [
      { linkId: "emergency", type: "display", ...translated(EMERGENCY_BANNER) },
      ...SECTIONS.map((sec) => ({
        linkId: `section-${sec}`,
        type: "group",
        ...translated(SECTION_TITLES[sec]),
        item: ITEMS.filter((i) => i.section === sec).map(questionnaireItem),
      })),
    ],
  };
}

export function questionText(id: ItemId, lang: Lang): string {
  return ITEMS.find((i) => i.id === id)?.text[lang] ?? id;
}

function answerValues(i: Item, v: AnswerValue): Array<Record<string, unknown>> {
  switch (i.type) {
    case "boolean":
      return [{ valueBoolean: v === "yes" }];
    case "scale":
    case "integer":
      return [{ valueInteger: v }];
    case "decimal":
      return [{ valueDecimal: v }];
    case "choice":
    case "multichoice":
      return (Array.isArray(v) ? v : [String(v)]).map((code) => ({
        valueCoding: { system: OPTION_SYSTEM, code, display: i.options?.find((o) => o.code === code)?.text.en ?? code },
      }));
    case "text":
      return [{ valueString: v }];
  }
}

/**
 * FHIR R4 QuestionnaireResponse. Same structure and content for every channel; `channel` is recorded
 * only as a meta tag so the APN can see how the answers were collected.
 */
export function fhirQuestionnaireResponse(params: { patientId: string; answers: Answers; authored: string; channel: Channel }) {
  const { patientId, answers, authored, channel } = params;
  return {
    resourceType: "QuestionnaireResponse",
    meta: { tag: [{ system: "urn:actu-poc:channel", code: channel }] },
    questionnaire: QUESTIONNAIRE_CANONICAL,
    status: isComplete(answers) ? "completed" : "in-progress",
    subject: { reference: `Patient/${patientId}` },
    authored,
    item: SECTIONS.map((sec) => ({
      linkId: `section-${sec}`,
      text: SECTION_TITLES[sec].en,
      item: ITEMS.filter((i) => i.section === sec && isEnabled(i, answers) && answers[i.id] !== undefined && answers[i.id] !== "").map((i) => ({
        linkId: i.id,
        text: i.text.en,
        answer: answerValues(i, answers[i.id] as AnswerValue),
      })),
    })).filter((g) => g.item.length > 0),
  };
}

type QR = ReturnType<typeof fhirQuestionnaireResponse>;

/** Inverse mapping, used to check a response round-trips to the same answers. */
export function answersFromResponse(qr: QR): Answers {
  const out: Answers = {};
  for (const g of qr.item)
    for (const it of g.item) {
      const item = ITEMS.find((x) => x.id === it.linkId);
      if (!item) continue;
      const vals = it.answer as Array<Record<string, unknown>>;
      const raw =
        item.type === "boolean"
          ? (vals[0].valueBoolean ? "yes" : "no")
          : item.type === "choice"
            ? (vals[0].valueCoding as { code: string }).code
            : item.type === "multichoice"
              ? vals.map((x) => (x.valueCoding as { code: string }).code)
              : (vals[0].valueInteger ?? vals[0].valueDecimal ?? vals[0].valueString);
      const v = normalizeAnswer(item, raw);
      if (v !== null) out[item.id] = v;
    }
  return out;
}
