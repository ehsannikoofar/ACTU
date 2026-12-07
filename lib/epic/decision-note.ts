// Text of the single clinical note filed to Epic when the APN records the decision (Option A).
// It carries the patient's screening answers (report Table 9), the two key questions, the assistant's
// findings and the APN decision.
// Why a note and not a QuestionnaireResponse: Epic's QuestionnaireResponse.Create only accepts
// answers to patient-entered questionnaires built in Epic and assigned to an appointment or
// questionnaire series, and is not offered to patient-facing apps (Epic API spec, id 10023).
// Pure function (no server imports) so it can be unit-tested.
import { ITEMS, SECTIONS, SECTION_TITLES, concernLabel, formatAnswer, isEnabled, itemById, type Answers } from "@/lib/pathway/questionnaire";
import type { Flag, PhotoFindingKey, Setting, SuitabilityResult } from "@/lib/pathway/suitability";

export interface DecisionNoteInput {
  route: Setting;
  apnNote: string;
  decidedAt: string;
  answers: Answers | null;
  answersSource: "mychart" | "call" | "avatar" | null;
  photoSource: "mychart" | "call" | "avatar" | null;
  /** V3.1: why the photo needs a nurse's follow-up (no photo, or the best of 3 unclear attempts). */
  photoFollowUp?: string | null;
  /** V3.1 (CQ-5): Patient.generalPractitioner from Epic, no longer asked of the patient. */
  familyDoctor?: string | null;
  assistant: {
    suitability: Pick<SuitabilityResult, "score" | "components" | "flags" | "options" | "keyQuestions">;
    photo: { usable: boolean; description: string; findings: Record<PhotoFindingKey, { present: boolean; confidence: number }> } | null;
    chart: { closure_method: string; closure_evidence: string; headline: string; key_observations: Array<{ text: string; source: string }> };
  } | null;
  /** English UI dictionary (labels for questions, routes, findings). */
  labels: Record<string, string>;
}

const SOURCE: Record<"mychart" | "call" | "avatar", string> = { mychart: "MyChart (patient self-report)", call: "outreach agent call", avatar: "AI virtual assistant (Agent 3)" };

function flagLine(f: Flag, L: Record<string, string>): string {
  switch (f.kind) {
    case "concern_questionnaire":
      return `CONCERN (patient-reported): ${f.items.map((i) => concernLabel(i, "en")).join(", ")}`;
    case "digital_barrier":
      return `ACCESS: ${f.items.map((i) => itemById(i).short.en).join(", ")}`;
    case "prefers_in_person":
      return "PREFERENCE: patient prefers an in-person visit";
    case "red_flag_photo":
      return `RED FLAG (photo review): ${f.findings.map((k) => L[`finding.${k}`] ?? k).join(", ")}`;
    case "glycemia":
      return `ATTENTION (glycemic control): ${f.reasons.map((r) => r.kind).join(", ")}`;
    case "questionnaire_incomplete":
      return "DATA GAP: questionnaire incomplete";
    case "photo_missing_or_unusable":
      return "DATA GAP: no usable wound photo";
    case "closure_unknown":
      return "DATA GAP: closure method not found in OR note";
  }
}

export function decisionNoteText(i: DecisionNoteInput): string {
  const L = i.labels;
  const lines: string[] = [];
  lines.push("ACTU PRE-VISIT SCREENING — APN DECISION");
  lines.push("DEMONSTRATION ONLY — synthetic data, not a real patient.");
  lines.push("");
  lines.push(`Decision: ${L[`route.${i.route}`] ?? i.route}`);
  lines.push(`Decided: ${i.decidedAt}`);
  if (i.apnNote.trim()) lines.push(`APN note: ${i.apnNote.trim()}`);

  lines.push("");
  lines.push(`PRE-VISIT QUESTIONNAIRE${i.answersSource ? ` (via ${SOURCE[i.answersSource]})` : ""}`);
  if (!i.answers) {
    lines.push("Not completed.");
  } else {
    for (const sec of SECTIONS) {
      const items = ITEMS.filter((x) => x.section === sec && isEnabled(x, i.answers!));
      const answered = items.filter((x) => i.answers![x.id] !== undefined && i.answers![x.id] !== "");
      const onlyAnswered = sec === "photo" || sec === "other";
      if (onlyAnswered && !answered.length) continue;
      lines.push(SECTION_TITLES[sec].en);
      for (const item of onlyAnswered ? answered : items) {
        const a = i.answers[item.id];
        const tag = a !== undefined && a === item.concernWhen ? "  [concern]" : a !== undefined && a === item.barrierWhen ? "  [barrier]" : "";
        lines.push(`  - ${item.text.en} ${a === undefined || a === "" ? "UNANSWERED" : formatAnswer(item, a, "en")}${tag}`);
      }
    }
  }
  lines.push("");
  lines.push(`WOUND PHOTO: ${i.photoSource ? `received via ${SOURCE[i.photoSource]}` : "not received"}${i.photoFollowUp ? ` — NURSE FOLLOW-UP: ${i.photoFollowUp}` : ""}`);
  lines.push(`FAMILY DOCTOR / NP (from Epic): ${i.familyDoctor ?? "not recorded in Epic — confirm at visit"}`);

  const a = i.assistant;
  lines.push("");
  if (!a) {
    lines.push("CLINICAL DECISION ASSISTANT: not run.");
  } else {
    lines.push("CLINICAL DECISION ASSISTANT (AI — recommends only; the APN decides)");
    lines.push(`Virtual-care Suitability Index (illustrative, not validated): ${a.suitability.score}/100`);
    for (const c of a.suitability.components) lines.push(`  - ${L[`comp.${c.key}`] ?? c.key}: ${c.points}/${c.max}`);
    const kq = a.suitability.keyQuestions;
    lines.push(`Key question 1 — sutures to remove: ${kq.sutures.toUpperCase()}`);
    lines.push(`Key question 2 — new or ongoing clinical concern: ${kq.concern.toUpperCase()}`);
    lines.push(`Assistant suggestion: ${L[`route.${a.suitability.options[0]}`] ?? a.suitability.options[0]}`);
    if (a.chart.headline) lines.push(`In one line: ${a.chart.headline}`);
    lines.push("Flags:");
    if (a.suitability.flags.length === 0) lines.push("  - none");
    for (const f of a.suitability.flags) lines.push(`  - ${flagLine(f, L)}`);
    if (a.photo) {
      lines.push(`Photo review: ${a.photo.usable ? "usable" : "NOT usable"} — ${a.photo.description}`);
      for (const [k, f] of Object.entries(a.photo.findings)) {
        lines.push(`  - ${L[`finding.${k}`] ?? k}: ${f.present ? "present" : "absent"} (${Math.round(f.confidence * 100)}%)`);
      }
    }
    lines.push(`Closure method (from OR note): ${L[`closure.${a.chart.closure_method}`] ?? a.chart.closure_method} — "${a.chart.closure_evidence}"`);
    if (a.chart.key_observations.length) {
      lines.push("Key observations:");
      for (const o of a.chart.key_observations) lines.push(`  - ${o.text} [${o.source}]`);
    }
  }
  lines.push("");
  lines.push("AI recommends; the APN decides.");
  return lines.join("\n");
}
