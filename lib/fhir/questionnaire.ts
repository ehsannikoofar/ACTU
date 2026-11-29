// One questionnaire definition for every channel (MyChart-style form, Agent 1 call, Agent 3 avatar):
// a FHIR R4 Questionnaire generated from the same 10 items, and a QuestionnaireResponse builder whose
// output is identical across channels (only `authored` and the channel tag differ).
// Pure module (no server imports) so it can be unit-tested and used on the client.
import en from "@/lib/i18n/en.json";
import fr from "@/lib/i18n/fr.json";
import { ITEMS, type Answers, type ItemId, type Section } from "@/lib/pathway/questionnaire";

export const QUESTIONNAIRE_URL = "urn:actu-poc:Questionnaire:pre-visit-screening";
export const QUESTIONNAIRE_VERSION = "1.0.0";
export const QUESTIONNAIRE_CANONICAL = `${QUESTIONNAIRE_URL}|${QUESTIONNAIRE_VERSION}`;
const TRANSLATION = "http://hl7.org/fhir/StructureDefinition/translation";

export type Channel = "form" | "call" | "avatar";
const EN = en as Record<string, string>;
const FR = fr as Record<string, string>;

const SECTIONS: Section[] = ["wound", "symptoms", "patient"];

function translated(text: string, frText: string) {
  return {
    text,
    _text: { extension: [{ url: TRANSLATION, extension: [{ url: "lang", valueCode: "fr-CA" }, { url: "content", valueString: frText }] }] },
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
    title: "ACTU pre-visit screening (sternal wire-related procedures)",
    status: "draft",
    subjectType: ["Patient"],
    language: "en-CA",
    description: "Report Table 10 / slide 8: wound, symptoms and digital readiness, 48-72 h before the ~2-week follow-up. Demonstration only.",
    item: SECTIONS.map((sec) => ({
      linkId: `section-${sec}`,
      type: "group",
      ...translated(EN[`section.${sec}`], FR[`section.${sec}`]),
      item: ITEMS.filter((i) => i.section === sec).map((i) => ({
        linkId: i.id,
        type: "boolean",
        required: true,
        ...translated(EN[`q.${i.id}`], FR[`q.${i.id}`]),
      })),
    })),
  };
}

export function questionText(id: ItemId, lang: "en" | "fr"): string {
  return (lang === "fr" ? FR : EN)[`q.${id}`] ?? id;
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
    status: ITEMS.every((i) => answers[i.id]) ? "completed" : "in-progress",
    subject: { reference: `Patient/${patientId}` },
    authored,
    item: SECTIONS.map((sec) => ({
      linkId: `section-${sec}`,
      text: EN[`section.${sec}`],
      item: ITEMS.filter((i) => i.section === sec && answers[i.id]).map((i) => ({
        linkId: i.id,
        text: EN[`q.${i.id}`],
        answer: [{ valueBoolean: answers[i.id] === "yes" }],
      })),
    })).filter((g) => g.item.length > 0),
  };
}

/** Inverse mapping, used to check a response round-trips to the same answers. */
export function answersFromResponse(qr: ReturnType<typeof fhirQuestionnaireResponse>): Answers {
  const out: Answers = {};
  for (const g of qr.item) for (const it of g.item) out[it.linkId as ItemId] = it.answer[0].valueBoolean ? "yes" : "no";
  return out;
}
