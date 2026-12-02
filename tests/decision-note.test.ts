import { describe, expect, it } from "vitest";
import en from "@/lib/i18n/en.json";
import { decisionNoteText } from "@/lib/epic/decision-note";
import { computeSuitability } from "@/lib/pathway/suitability";
import { ITEMS, isEnabled, type Answers } from "@/lib/pathway/questionnaire";

const answers: Answers = {
  wound_open: "no", wound_fluid: "yes", wound_fluid_type: ["cloudy"], wound_redness: "no", sternum_click: "no", photo_sent: "yes",
  pain_score: 3, pain_worse: "no", pain_controlled: "yes",
  fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes",
  has_device: "yes", has_internet: "no", can_video: "yes", preference: "phone", family_doctor: "yes",
  temp_c: 37.6,
};
const f = { present: false, confidence: 0.9, evidence: "" };
const photo = { usable: true, description: "Midline incision.", findings: { incision_opening: f, drainage: { ...f, present: true }, spreading_redness: f, protruding_suture_or_wire: f } };

describe("decision note filed to Epic (Option A)", () => {
  const suitability = computeSuitability({ answers, photo, closure: "absorbable", orNoteFound: true, glycemia: null });
  const text = decisionNoteText({
    route: "in_person_actu", apnNote: "Bring in tomorrow.", decidedAt: "2026-11-29T10:00:00Z",
    answers, answersSource: "mychart", photoSource: "mychart",
    assistant: { suitability, photo, chart: { closure_method: "absorbable", closure_evidence: "absorbable sutures", headline: "Cloudy fluid reported; photo shows drainage.", key_observations: [{ text: "Cloudy drainage reported by the patient", source: "questionnaire" }] } },
    labels: en,
  });

  it("contains every applicable Table 9 answer with concerns and barriers marked", () => {
    for (const i of ITEMS.filter((x) => x.required && isEnabled(x, answers))) expect(text).toContain(i.text.en);
    expect(text).toMatch(/Is any fluid leaking from your incision\? Yes {2}\[concern\]/);
    expect(text).toContain("If yes, what does it look like? Cloudy, yellow or green");
    expect(text).toMatch(/Do you have reliable internet at home\? No {2}\[barrier\]/);
    expect(text).toContain("Highest temperature 37.6 °C");
    expect(text).not.toContain("Heart rate"); // optional readings not given are left out
  });

  it("states the report's two key questions and the assistant's headline", () => {
    expect(text).toContain("Key question 1 — sutures to remove: NO");
    expect(text).toContain("Key question 2 — new or ongoing clinical concern: YES");
    expect(text).toContain("In one line: Cloudy fluid reported");
    expect(text).toContain("  - Cloudy drainage reported by the patient [questionnaire]");
  });

  it("contains the decision, the APN note, the index, flags and the AI disclaimer", () => {
    expect(text).toContain("Decision: In-person ACTU visit");
    expect(text).toContain("APN note: Bring in tomorrow.");
    expect(text).toContain(`${suitability.score}/100`);
    expect(text).toContain("CONCERN (patient-reported): fluid leaking");
    expect(text).toContain("RED FLAG (photo review)");
    expect(text).toContain("AI recommends; the APN decides.");
    expect(text).toContain("DEMONSTRATION ONLY");
  });

  it("still produces a complete note when the assistant was not run", () => {
    const t = decisionNoteText({ route: "virtual_visit", apnNote: "", decidedAt: "x", answers: null, answersSource: null, photoSource: null, assistant: null, labels: en });
    expect(t).toContain("Not completed.");
    expect(t).toContain("CLINICAL DECISION ASSISTANT: not run.");
  });
});
