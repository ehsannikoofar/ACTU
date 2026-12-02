// The report's decision pathway (Table 8, Figure 7) + the Virtual-care Suitability Index (0–100).
//  Key question 1: are there sutures to remove?            (from the OR note / closure method)
//  Key question 2: is there a new or ongoing clinical concern? (questionnaire + wound photo)
//  → one of four follow-up settings: virtual visit with the cardiac surgeon, suture removal closer to
//    home, in-person ACTU visit, or phone advice for a minor issue.
// Report rules used as written: in-person care is the default; the visit stays in person if there is a
// new concern or any doubt; patient characteristics inform but never exclude (glycemia only flags).
// Deterministic and explainable: AI only supplies the photo findings and the closure method.
// The index is ILLUSTRATIVE — NOT A VALIDATED MODEL (report §8.3). The APN always decides.
import {
  COMPLETENESS_POINTS,
  DIGITAL_PHONE_ONLY_POINTS,
  PHOTO_FINDING_THRESHOLD,
  SUITABILITY_WEIGHTS as W,
} from "./clinical-config";
import type { GlycemiaResult } from "./glycemia";
import { ITEMS, type Answers, type ItemId, barrierItems, concernItems, isComplete } from "./questionnaire";

export type PhotoFindingKey = "incision_opening" | "drainage" | "spreading_redness" | "protruding_suture_or_wire";
export const PHOTO_FINDING_KEYS: PhotoFindingKey[] = ["incision_opening", "drainage", "spreading_redness", "protruding_suture_or_wire"];

export interface PhotoFinding { present: boolean; confidence: number; evidence: string }
export interface PhotoFindings {
  usable: boolean;
  findings: Record<PhotoFindingKey, PhotoFinding>;
}

export type ClosureMethod = "absorbable" | "retention_or_stay_sutures" | "unknown";

export interface SuitabilityInput {
  answers: Answers;
  photo: PhotoFindings | null; // null = no photo received
  closure: ClosureMethod;
  orNoteFound: boolean;
  glycemia: GlycemiaResult | null;
}

export interface Component { key: string; points: number; max: number; detail: string }

export type Flag =
  | { kind: "concern_questionnaire"; items: ItemId[] }
  | { kind: "red_flag_photo"; findings: PhotoFindingKey[] }
  | { kind: "glycemia"; reasons: GlycemiaResult["reasons"] }
  | { kind: "questionnaire_incomplete" }
  | { kind: "photo_missing_or_unusable" }
  | { kind: "closure_unknown" }
  | { kind: "prefers_in_person" }
  | { kind: "digital_barrier"; items: ItemId[] };

/** The report's four follow-up settings (Figure 7). */
export type Setting = "virtual_visit" | "closer_to_home" | "in_person_actu" | "phone_advice";
export const SETTINGS: Setting[] = ["virtual_visit", "closer_to_home", "in_person_actu", "phone_advice"];

export interface KeyQuestions {
  /** Q1 — sutures to remove (from the OR note). */
  sutures: "yes" | "no" | "unknown";
  /** Q2 — new or ongoing clinical concern. "uncertain" = data missing, which the report treats as doubt. */
  concern: "yes" | "no" | "uncertain";
}

export interface SuitabilityResult {
  score: number;
  components: Component[];
  flags: Flag[];
  apnAttention: boolean; // any concern, photo red flag or glycemia flag
  keyQuestions: KeyQuestions;
  digital: "video" | "phone";
  /** For a virtual visit: video or phone, from readiness and the patient's stated preference. */
  virtualMode: "video" | "phone";
  /** Ordered settings the APN chooses from; the first is the suggestion. The APN always decides. */
  options: Setting[];
}

export function photoRedFlags(photo: PhotoFindings | null): PhotoFindingKey[] {
  if (!photo || !photo.usable) return [];
  return PHOTO_FINDING_KEYS.filter((k) => photo.findings[k].present && photo.findings[k].confidence >= PHOTO_FINDING_THRESHOLD);
}

/** Video-capable when the patient has a camera device, reliable internet and can join a video call. */
export function digitalReadiness(a: Answers): "video" | "phone" {
  return a.has_device === "yes" && a.has_internet === "yes" && a.can_video === "yes" ? "video" : "phone";
}

const CONCERN_ITEMS = ITEMS.filter((i) => i.concernWhen && i.required).map((i) => i.id);

export function computeSuitability(input: SuitabilityInput): SuitabilityResult {
  const { answers, photo, closure, orNoteFound, glycemia } = input;
  const components: Component[] = [];
  const flags: Flag[] = [];

  // 1. No clinical concern in the questionnaire (30)
  const complete = isComplete(answers);
  const concerns = concernItems(answers);
  const allConcernItemsAnswered = CONCERN_ITEMS.every((id) => answers[id] === "yes" || answers[id] === "no");
  components.push({
    key: "noQuestionnaireRedFlags",
    points: allConcernItemsAnswered && concerns.length === 0 ? W.noQuestionnaireRedFlags : 0,
    max: W.noQuestionnaireRedFlags,
    detail: concerns.length ? `concerns: ${concerns.join(", ")}` : allConcernItemsAnswered ? "no concerning answers" : "screening questions not all answered",
  });
  if (concerns.length) flags.push({ kind: "concern_questionnaire", items: concerns });
  if (!complete) flags.push({ kind: "questionnaire_incomplete" });

  // 2. Wound photo (30), scaled by confidence that each finding is absent
  let photoPoints = 0;
  if (photo && photo.usable) {
    const perFinding = PHOTO_FINDING_KEYS.map((k) => {
      const f = photo.findings[k];
      const c = Math.min(1, Math.max(0, f.confidence));
      return f.present ? 0 : c;
    });
    photoPoints = Math.round((W.woundPhotoReassuring * perFinding.reduce((s, x) => s + x, 0)) / PHOTO_FINDING_KEYS.length);
  } else {
    flags.push({ kind: "photo_missing_or_unusable" });
  }
  const pFlags = photoRedFlags(photo);
  if (pFlags.length) flags.push({ kind: "red_flag_photo", findings: pFlags });
  components.push({
    key: "woundPhotoReassuring",
    points: photoPoints,
    max: W.woundPhotoReassuring,
    detail: !photo ? "no photo received" : !photo.usable ? "photo not usable" : pFlags.length ? `concerning: ${pFlags.join(", ")}` : "no concerning findings",
  });

  // 3. Hands-on need (20)
  if (closure === "unknown") flags.push({ kind: "closure_unknown" });
  components.push({
    key: "noHandsOnNeed",
    points: closure === "absorbable" ? W.noHandsOnNeed : 0,
    max: W.noHandsOnNeed,
    detail: closure === "absorbable" ? "absorbable closure" : closure === "retention_or_stay_sutures" ? "retention/stay sutures need removal" : "closure method not found",
  });

  // 4. Digital readiness (10): video-capable = 10, otherwise a phone visit is still possible = 5
  const digital = digitalReadiness(answers);
  const barriers = barrierItems(answers);
  if (barriers.length) flags.push({ kind: "digital_barrier", items: barriers });
  components.push({
    key: "digitalReadiness",
    points: digital === "video" ? W.digitalReadiness : DIGITAL_PHONE_ONLY_POINTS,
    max: W.digitalReadiness,
    detail: digital === "video" ? "video-capable" : "phone only",
  });

  // 5. Data completeness (10)
  const completeness =
    (complete ? COMPLETENESS_POINTS.questionnaire : 0) +
    (photo && photo.usable ? COMPLETENESS_POINTS.photo : 0) +
    (orNoteFound ? COMPLETENESS_POINTS.orNote : 0);
  components.push({
    key: "dataCompleteness",
    points: completeness,
    max: W.dataCompleteness,
    detail: [complete ? "questionnaire ✓" : "questionnaire ✗", photo?.usable ? "photo ✓" : "photo ✗", orNoteFound ? "OR note ✓" : "OR note ✗"].join(" · "),
  });

  // Attention flag: glycemia (context only — never changes the score or the setting)
  if (glycemia?.flag) flags.push({ kind: "glycemia", reasons: glycemia.reasons });

  const score = components.reduce((s, c) => s + c.points, 0);
  const redFlag = concerns.length > 0 || pFlags.length > 0;
  const apnAttention = redFlag || Boolean(glycemia?.flag);

  // The two key questions
  const keyQuestions: KeyQuestions = {
    sutures: closure === "retention_or_stay_sutures" ? "yes" : closure === "absorbable" ? "no" : "unknown",
    concern: redFlag ? "yes" : !complete || !photo || !photo.usable ? "uncertain" : "no",
  };

  // Settings (first = suggestion). Report: concern → in person or phone advice; any doubt → in person.
  let options: Setting[];
  if (keyQuestions.concern === "yes") {
    options = ["in_person_actu", "phone_advice"];
  } else if (keyQuestions.concern === "uncertain" || keyQuestions.sutures === "unknown") {
    options = ["in_person_actu", keyQuestions.sutures === "yes" ? "closer_to_home" : "virtual_visit"];
  } else if (keyQuestions.sutures === "yes") {
    options = ["closer_to_home", "in_person_actu"];
  } else {
    options = ["virtual_visit", "in_person_actu"];
  }
  // Patient preference: a patient who prefers to come in keeps the in-person visit as the suggestion.
  if (answers.preference === "in_person") {
    flags.push({ kind: "prefers_in_person" });
    options = ["in_person_actu", ...options.filter((o) => o !== "in_person_actu")];
  }

  const virtualMode: "video" | "phone" = digital === "video" && answers.preference !== "phone" ? "video" : "phone";
  return { score, components, flags, apnAttention, keyQuestions, digital, virtualMode, options };
}
