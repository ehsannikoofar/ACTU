import { describe, expect, it } from "vitest";
import { assessGlycemia, type ObservationLite } from "@/lib/pathway/glycemia";
import { outreachStatus, worklistPriority } from "@/lib/pathway/outreach";
import {
  type Answers,
  ITEMS,
  answerFromAgent,
  applyChecklist,
  applyVideo,
  barrierItems,
  concernItems,
  concernLabel,
  isComplete,
  itemById,
  missingItems,
  nextMissing,
  noConcernValue,
  normalizeAnswer,
  sanitizeAnswers,
} from "@/lib/pathway/questionnaire";
import { computeSuitability, digitalReadiness, type PhotoFindings } from "@/lib/pathway/suitability";

/** A complete V3.1 short response with nothing concerning (the comment is optional). */
const ALL_CLEAR: Answers = {
  wound_open: "no",
  wound_fluid: "no",
  wound_redness: "no",
  sternum_click: "no",
  photo_sent: "yes",
  pain_worse: "no",
  pain_controlled: "yes",
  fever: "no",
  breathless: "no",
  chest_pain: "no",
  nausea: "no",
  meds_taken: "yes",
  weight_gain: "no",
  has_device: "yes",
  has_internet: "yes",
  can_video: "yes",
  preference: "video",
};

const CLEAN_PHOTO: PhotoFindings = {
  usable: true,
  findings: {
    incision_opening: { present: false, confidence: 1, evidence: "" },
    drainage: { present: false, confidence: 1, evidence: "" },
    spreading_redness: { present: false, confidence: 1, evidence: "" },
    protruding_suture_or_wire: { present: false, confidence: 1, evidence: "" },
  },
};

const base = { answers: ALL_CLEAR, photo: CLEAN_PHOTO, closure: "absorbable" as const, orNoteFound: true, glycemia: null };

describe("questionnaire (report Table 9)", () => {
  it("keeps every red-flag and CDS input of Table 9 in the V3.1 short version", () => {
    expect(ITEMS.map((i) => i.id)).toEqual([
      "wound_open", "wound_fluid", "wound_fluid_type", "wound_redness", "sternum_click",
      "fever", "breathless", "chest_pain", "nausea", "pain_worse", "pain_controlled", "meds_taken", "weight_gain",
      "has_device", "has_internet", "can_video", "preference",
      "photo_sent", "photo_missing_reason",
      "other",
    ]);
    expect(itemById("wound_open").text.en).toBe("Is any part of your incision open, or are the edges pulling apart?");
    expect(itemById("chest_pain").text.en).toBe("Do you have chest pain or pressure that feels different from your incision pain?");
  });

  it("the comment is optional; the fluid type is asked only after a yes; no photo needs a reason", () => {
    expect(isComplete(ALL_CLEAR)).toBe(true);
    expect(missingItems({ ...ALL_CLEAR, wound_fluid: "yes" })).toEqual(["wound_fluid_type"]);
    expect(isComplete({ ...ALL_CLEAR, wound_fluid: "yes", wound_fluid_type: ["cloudy", "smell"] })).toBe(true);
    expect(missingItems({ ...ALL_CLEAR, fever: undefined })).toEqual(["fever"]);
    expect(nextMissing({})?.id).toBe("wound_open");
    expect(missingItems({ ...ALL_CLEAR, photo_sent: "no" })).toEqual(["photo_missing_reason"]);
    expect(isComplete({ ...ALL_CLEAR, photo_sent: "no", photo_missing_reason: "No one to help me" })).toBe(true);
    expect(missingItems({ ...ALL_CLEAR, weight_gain: undefined })).toEqual(["weight_gain"]);
  });

  it("concerns: a 'yes' to a symptom, or a 'no' to pain control / medicines", () => {
    expect(concernItems(ALL_CLEAR)).toEqual([]);
    expect(concernItems({ ...ALL_CLEAR, fever: "yes", wound_open: "yes", meds_taken: "no" })).toEqual(["wound_open", "fever", "meds_taken"]);
    expect(concernLabel("meds_taken", "en")).toBe("missed or stopped some medicines");
    expect(concernItems({ ...ALL_CLEAR, weight_gain: "yes" })).toEqual(["weight_gain"]);
    expect(barrierItems({ ...ALL_CLEAR, has_internet: "no" })).toEqual(["has_internet"]);
  });

  it("checklist screens: unticked means the reassuring answer; reversed items tick to 'no' (CQ-1)", () => {
    expect(applyChecklist("symptoms", [])).toEqual({ fever: "no", breathless: "no", chest_pain: "no", nausea: "no", pain_worse: "no", pain_controlled: "yes", meds_taken: "yes" });
    const a = applyChecklist("symptoms", ["fever", "meds_taken"]);
    expect(a.fever).toBe("yes");
    expect(a.meds_taken).toBe("no");
    expect(concernItems({ ...ALL_CLEAR, ...a })).toEqual(["fever", "meds_taken"]);
    expect(applyChecklist("wound", ["wound_fluid"])).toEqual({ wound_open: "no", wound_fluid: "yes", wound_redness: "no", sternum_click: "no" });
    expect(noConcernValue("pain_controlled")).toBe("yes");
    expect(noConcernValue("chest_pain")).toBe("no");
  });

  it("video screen: Yes → all three yes; No → only the named barriers (CQ-6)", () => {
    expect(applyVideo(true)).toEqual({ has_device: "yes", has_internet: "yes", can_video: "yes" });
    expect(applyVideo(false, ["has_internet"])).toEqual({ has_device: "yes", has_internet: "no", can_video: "yes" });
    expect(barrierItems({ ...ALL_CLEAR, ...applyVideo(false, ["has_internet"]) })).toEqual(["has_internet"]);
  });

  it("answers saved by older versions are cleaned: removed items dropped, current ones kept", () => {
    const old = { ...ALL_CLEAR, pain_score: 2, temp_c: 37.2, family_doctor: "yes" } as Record<string, unknown>;
    expect(sanitizeAnswers(old)).toEqual(ALL_CLEAR);
  });

  it("validates answers from forms and agents", () => {
    expect(normalizeAnswer(itemById("preference"), "teleport")).toBeNull();
    expect(answerFromAgent(itemById("wound_fluid_type"), "cloudy, smell")).toEqual(["cloudy", "smell"]);
    expect(answerFromAgent(itemById("fever"), "Yes")).toBe("yes");
  });
});

describe("report pathway: 2 key questions → 4 settings (Table 8, Figure 7)", () => {
  it("no concern, no sutures → virtual visit with the surgeon (video), index 100", () => {
    const r = computeSuitability(base);
    expect(r.score).toBe(100);
    expect(r.flags).toEqual([]);
    expect(r.keyQuestions).toEqual({ sutures: "no", concern: "no" });
    expect(r.options[0]).toBe("virtual_visit");
    expect(r.virtualMode).toBe("video");
  });

  it("a new concern → in-person ACTU visit, or phone advice for a minor issue (−30 points)", () => {
    const r = computeSuitability({ ...base, answers: { ...ALL_CLEAR, wound_redness: "yes" } });
    expect(r.score).toBe(70);
    expect(r.apnAttention).toBe(true);
    expect(r.keyQuestions.concern).toBe("yes");
    expect(r.flags).toContainEqual({ kind: "concern_questionnaire", items: ["wound_redness"] });
    expect(r.options).toEqual(["in_person_actu", "phone_advice"]);
  });

  it("every Table 9 concern item counts as a concern", () => {
    for (const i of ITEMS.filter((x) => x.concernWhen && x.required)) {
      const r = computeSuitability({ ...base, answers: { ...ALL_CLEAR, [i.id]: i.concernWhen } });
      expect(r.keyQuestions.concern, i.id).toBe("yes");
    }
  });

  it("sutures to remove and no concern → suture removal closer to home (or ACTU), −20 points", () => {
    const r = computeSuitability({ ...base, closure: "retention_or_stay_sutures" });
    expect(r.score).toBe(80);
    expect(r.keyQuestions.sutures).toBe("yes");
    expect(r.options).toEqual(["closer_to_home", "in_person_actu"]);
  });

  it("any doubt stays in person: missing photo or incomplete answers", () => {
    for (const photo of [null, { ...CLEAN_PHOTO, usable: false }]) {
      const r = computeSuitability({ ...base, photo });
      expect(r.score).toBe(67);
      expect(r.keyQuestions.concern).toBe("uncertain");
      expect(r.options[0]).toBe("in_person_actu");
    }
    const r = computeSuitability({ ...base, answers: { ...ALL_CLEAR, nausea: undefined } });
    expect(r.flags).toContainEqual({ kind: "questionnaire_incomplete" });
    expect(r.options[0]).toBe("in_person_actu");
  });

  it("unknown closure is a doubt too: in person first, −20, flagged", () => {
    const r = computeSuitability({ ...base, closure: "unknown", orNoteFound: false });
    expect(r.score).toBe(77);
    expect(r.flags).toContainEqual({ kind: "closure_unknown" });
    expect(r.options[0]).toBe("in_person_actu");
  });

  it("a patient who prefers to come in keeps the in-person visit as the suggestion", () => {
    const r = computeSuitability({ ...base, answers: { ...ALL_CLEAR, preference: "in_person" } });
    expect(r.options[0]).toBe("in_person_actu");
    expect(r.flags).toContainEqual({ kind: "prefers_in_person" });
    expect(r.score).toBe(100);
  });

  it("digital readiness: video 10, otherwise phone 5; phone preference gives a phone visit", () => {
    expect(digitalReadiness(ALL_CLEAR)).toBe("video");
    const noNet = { ...ALL_CLEAR, has_internet: "no" as const };
    expect(digitalReadiness(noNet)).toBe("phone");
    const r = computeSuitability({ ...base, answers: noNet });
    expect(r.score).toBe(95);
    expect(r.options[0]).toBe("virtual_visit");
    expect(r.virtualMode).toBe("phone");
    expect(computeSuitability({ ...base, answers: { ...ALL_CLEAR, preference: "phone" } }).virtualMode).toBe("phone");
  });

  it("a photo finding at/above the 0.5 confidence threshold is a concern", () => {
    const photo: PhotoFindings = { ...CLEAN_PHOTO, findings: { ...CLEAN_PHOTO.findings, drainage: { present: true, confidence: 0.5, evidence: "serous drainage at lower pole" } } };
    const r = computeSuitability({ ...base, photo });
    expect(r.flags).toContainEqual({ kind: "red_flag_photo", findings: ["drainage"] });
    expect(r.keyQuestions.concern).toBe("yes");
    expect(r.components.find((c) => c.key === "woundPhotoReassuring")!.points).toBe(23);
  });

  it("a low-confidence 'present' finding below threshold loses points but is not a concern", () => {
    const photo: PhotoFindings = { ...CLEAN_PHOTO, findings: { ...CLEAN_PHOTO.findings, spreading_redness: { present: true, confidence: 0.3, evidence: "" } } };
    const r = computeSuitability({ ...base, photo });
    expect(r.flags.some((f) => f.kind === "red_flag_photo")).toBe(false);
    expect(r.score).toBe(93);
  });

  it("the glycemia flag draws APN attention but never changes the score or the setting", () => {
    const glycemia = { diabetic: true, flag: true, reasons: [{ kind: "hba1c_high" as const, valuePercent: 8.2, date: "2026-10-01" }], latestHba1c: null, maxRecentGlucose: null };
    const r = computeSuitability({ ...base, glycemia });
    expect(r.score).toBe(100);
    expect(r.apnAttention).toBe(true);
    expect(r.options[0]).toBe("virtual_visit");
  });

  it("components always sum to the score and never exceed 100", () => {
    const r = computeSuitability({ ...base, closure: "retention_or_stay_sutures", answers: { ...ALL_CLEAR, fever: "yes" } });
    expect(r.components.reduce((sum, c) => sum + c.points, 0)).toBe(r.score);
    expect(r.components.reduce((sum, c) => sum + c.max, 0)).toBe(100);
  });
});

describe("glycemia attention flag", () => {
  const now = new Date("2026-11-26T12:00:00Z");
  const diabetes = [{ code: { text: "Type 2 diabetes mellitus", coding: [{ system: "http://hl7.org/fhir/sid/icd-10-cm", code: "E11.9" }] } }];
  const a1c = (value: number, date: string, unit = "%"): ObservationLite => ({ code: { coding: [{ code: "4548-4" }] }, valueQuantity: { value, unit }, effectiveDateTime: date });
  const glu = (value: number, unit: string, date: string, code = "2345-7"): ObservationLite => ({ code: { coding: [{ code }] }, valueQuantity: { value, unit }, effectiveDateTime: date });

  it("flags HbA1c above 7.0% but not at 7.0%", () => {
    expect(assessGlycemia(diabetes, [a1c(7.1, "2026-10-01")], now).reasons).toEqual([{ kind: "hba1c_high", valuePercent: 7.1, date: "2026-10-01" }]);
    expect(assessGlycemia(diabetes, [a1c(7.0, "2026-10-01")], now).flag).toBe(false);
  });

  it("converts IFCC mmol/mol HbA1c", () => {
    // 64 mmol/mol ≈ 8.0%
    expect(assessGlycemia(diabetes, [a1c(64, "2026-10-01", "mmol/mol")], now).latestHba1c?.valuePercent).toBe(8);
  });

  it("uses only the most recent HbA1c", () => {
    expect(assessGlycemia(diabetes, [a1c(9.5, "2026-06-30"), a1c(6.5, "2026-10-01")], now).flag).toBe(false);
  });

  it("flags a diabetic patient with no HbA1c in 6 months as glycemic control unknown", () => {
    const r = assessGlycemia(diabetes, [a1c(6.2, "2026-03-01")], now);
    expect(r.reasons).toEqual([{ kind: "no_recent_hba1c", lastDate: "2026-03-01" }]);
    expect(assessGlycemia(diabetes, [], now).reasons).toEqual([{ kind: "no_recent_hba1c", lastDate: null }]);
  });

  it("flags glucose above 10.0 mmol/L in the last 14 days, converting mg/dL", () => {
    expect(assessGlycemia([], [glu(10.5, "mmol/L", "2026-11-20", "15074-8")], now).flag).toBe(true);
    expect(assessGlycemia([], [glu(10.0, "mmol/L", "2026-11-20", "15074-8")], now).flag).toBe(false);
    expect(assessGlycemia([], [glu(190, "mg/dL", "2026-11-20")], now).reasons[0]).toMatchObject({ kind: "glucose_high", valueMmolL: 10.5 });
    expect(assessGlycemia([], [glu(250, "mg/dL", "2026-11-01")], now).flag).toBe(false); // older than 14 days
  });

  it("flags a diagnosis coded 'with hyperglycemia'", () => {
    const coded = [{ code: { coding: [{ code: "E11.65", display: "Type 2 diabetes mellitus with hyperglycemia" }] } }];
    expect(assessGlycemia(coded, [a1c(6.5, "2026-10-01")], now).reasons[0].kind).toBe("coded_hyperglycemia");
  });

  it("ignores resolved conditions and does not flag non-diabetic patients without labs", () => {
    const resolved = [{ ...diabetes[0], clinicalStatus: { coding: [{ code: "resolved" }] } }];
    expect(assessGlycemia(resolved, [], now).flag).toBe(false);
    expect(assessGlycemia([{ code: { text: "Hypertension" } }], [], now).flag).toBe(false);
  });
});

describe("outreach timeline (V−72 invite, V−48 reminder, V−24 call)", () => {
  const visit = "2026-12-01T14:00:00.000Z";
  const at = (hoursBefore: number) => new Date(Date.parse(visit) - hoursBefore * 3_600_000);

  it("is scheduled before V−72h", () => {
    expect(outreachStatus(visit, [], true, at(80))).toMatchObject({ stage: "scheduled", dueActions: [], next: { label: "invite" } });
  });

  it("sends the MyChart invite at V−72h", () => {
    expect(outreachStatus(visit, [], true, at(72)).dueActions).toEqual(["send_invite"]);
    expect(outreachStatus(visit, [{ type: "invite_sent", at: at(72).toISOString() }], true, at(60)).stage).toBe("invited");
  });

  it("sends a reminder at V−48h if no response", () => {
    const ev = [{ type: "invite_sent" as const, at: at(72).toISOString() }];
    expect(outreachStatus(visit, ev, true, at(48)).dueActions).toEqual(["send_reminder"]);
    expect(outreachStatus(visit, [...ev, { type: "reminder_sent" as const, at: at(48).toISOString() }], true, at(30)).stage).toBe("reminded");
  });

  it("makes the call due at V−24h if still no response, and stops sending reminders", () => {
    const ev = [{ type: "invite_sent" as const, at: "" }, { type: "reminder_sent" as const, at: "" }];
    expect(outreachStatus(visit, ev, true, at(24))).toMatchObject({ stage: "call_due", dueActions: [] });
  });

  it("completes as soon as the questionnaire is submitted or the call completes", () => {
    expect(outreachStatus(visit, [{ type: "questionnaire_submitted", at: "" }], true, at(50)).stage).toBe("completed");
    expect(outreachStatus(visit, [{ type: "call_completed", at: "" }], true, at(10)).stage).toBe("completed");
  });

  it("patients without MyChart wait for the call window", () => {
    expect(outreachStatus(visit, [], false, at(60))).toMatchObject({ stage: "awaiting_call", dueActions: [] });
    expect(outreachStatus(visit, [], false, at(20)).stage).toBe("call_due");
  });

  it("an unreached call is surfaced for ACTU RN follow-up and becomes overdue at V", () => {
    expect(outreachStatus(visit, [{ type: "call_unreached", at: "" }], true, at(1))).toMatchObject({ stage: "unreached", overdue: false });
    expect(outreachStatus(visit, [{ type: "call_unreached", at: "" }], true, at(-1)).overdue).toBe(true);
  });

  it("worklist puts APN-attention cases awaiting decision first, then overdue, then calls due", () => {
    expect(worklistPriority("completed", true, true, false)).toBe(0);
    expect(worklistPriority("unreached", false, false, false)).toBe(1);
    expect(worklistPriority("call_due", false, false, false)).toBe(2);
    expect(worklistPriority("completed", false, true, false)).toBe(3);
    expect(worklistPriority("invited", false, false, false)).toBe(4);
  });
});
