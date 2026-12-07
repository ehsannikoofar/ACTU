// Maya (Agent 3) conversation controller. Pure: the model is injected, so every rule is unit-testable.
// The model understands the patient and writes a short acknowledgement; this code owns everything that
// must be exact: which question comes next and its wording (lib/avatar/script.ts), answer validation and
// storage, concern acknowledgements, the 911 sentence, every medical fact (reviewed knowledge cards
// only), the required wound photo, and the closing sequence (almost done → read-back → anything else →
// goodbye) that always runs before submission.
import { CARDS } from "@/lib/knowledge/cards";
import { answerFromAgent, concernItems, isComplete, itemById, ITEM_IDS, noConcernValue, PHOTO_ITEMS, type Answers, type ItemId } from "@/lib/pathway/questionnaire";
import { type KbTopic, KB_TOPICS, kbAnswer } from "./kb";
import * as M from "./messages";
import { type StepId, nextStep, openItems, stepById, stepQuestion } from "./script";

export type Lang = "en" | "fr";
export type Mode = "text" | "video";
/** collecting → photo (→ photo_reason) → closing → submitted. */
export type Phase = "collecting" | "photo" | "photo_reason" | "closing" | "submitted" | "ended";
export const INTENTS = [
  "answer",
  "kb_question",
  "medical_question",
  "emergency",
  "switch_language",
  "decline_photo",
  "retry_photo",
  "nothing_else",
  "correction",
  "stop",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

/** Cards Maya may read to patients (they have reviewed plain-language wording). */
export const PATIENT_CARDS = CARDS.filter((c) => c.patient);
export const PATIENT_CARD_IDS = PATIENT_CARDS.map((c) => c.id);

export interface ModelTurn {
  /** A brief warm reaction (≤ ~10 words), or "". Never a question; code adds the next question. */
  ack: string;
  /** One short clarifying question when the answer to the question just asked was unclear, else null. */
  clarify: string | null;
  updates: { linkId: string; value: string }[];
  /** For the question just asked: the patient indicated the things they did not mention are fine. */
  rest_are_fine: boolean;
  intent: Intent;
  language: Lang;
  kb_topic: KbTopic | null;
  /** A patient-facing knowledge card that answers the patient's medical question, or null. */
  card_id: string | null;
}

export interface EngineState {
  lang: Lang;
  phase: Phase;
  draft: Answers;
  redFlagAcknowledged: boolean;
  firstName: string | null;
  ackIndex: number;
  photoAttempts: number;
  /** The step Maya asked last (so "none of those" applies only to what was actually asked — CQ-1). */
  askedStep: StepId | null;
  photoOutcome: M.PhotoOutcome;
  /** True when the closing was started early because the video call's time limit is close. */
  earlyClose: boolean;
}

export interface ModelInput {
  lang: Lang;
  phase: Phase;
  mode: Mode;
  draft: Answers;
  firstName: string | null;
  askedStep: StepId | null;
  /** The exact question Maya last asked (for the model's context). */
  lastQuestion: string | null;
  transcript: { role: "assistant" | "patient"; text: string }[];
  patientText: string;
}

export type ModelFn = (input: ModelInput) => Promise<ModelTurn>;

export interface TurnResult {
  state: EngineState;
  reply: string;
  submitted: boolean;
  appliedUpdates: { linkId: ItemId; value: Answers[ItemId] }[];
  intent: Intent | "none";
}

export const MAX_PHOTO_ATTEMPTS = 3;
/** Hard caps on model-written text (the reply-length guarantee does not depend on max_tokens). */
export const ACK_MAX_WORDS = 12;
export const CLARIFY_MAX_WORDS = 25;

export function initialState(lang: Lang, firstName: string | null): EngineState {
  return { lang, phase: "collecting", draft: {}, redFlagAcknowledged: false, firstName, ackIndex: 0, photoAttempts: 0, askedStep: null, photoOutcome: null, earlyClose: false };
}

/** Video items are not asked on a video call: the patient is already on video (CQ-6). */
export function prefillForMode(draft: Answers, mode: Mode): Answers {
  if (mode !== "video") return draft;
  const out = { ...draft };
  for (const id of ["has_device", "has_internet", "can_video"] as const) out[id] ??= "yes";
  return out;
}

function applyUpdates(draft: Answers, raw: ModelTurn["updates"]) {
  const applied: TurnResult["appliedUpdates"] = [];
  for (const u of raw ?? []) {
    if (!(ITEM_IDS as string[]).includes(u.linkId) || (PHOTO_ITEMS as string[]).includes(u.linkId)) continue;
    const id = u.linkId as ItemId;
    let v = answerFromAgent(itemById(id), String(u.value ?? ""));
    if (v === null) continue;
    if (id === "other" && typeof draft.other === "string" && draft.other && draft.other !== v) v = `${draft.other} ${v}`.slice(0, 1000);
    draft[id] = v;
    applied.push({ linkId: id, value: v });
  }
  return applied;
}

/** First sentence only, at most `max` words; "" if it is a question or too long. */
export function capSentence(text: string, max: number, allowQuestion = false): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const m = /^.*?[.!?](\s|$)/.exec(t);
  const first = (m ? m[0] : t).trim();
  if (!allowQuestion && first.endsWith("?")) return "";
  if (first.split(" ").length > max) return "";
  return /[.!?]$/.test(first) ? first : `${first}.`;
}

const THANKS = /^(thank you|thanks|merci)\b[^.!?]*[.!?]\s*/i;
/** Drop an opening "thank you" when Maya already thanked the patient in the last few turns. */
export function dethank(say: string, transcript: ModelInput["transcript"]): string {
  const recent = transcript.filter((t) => t.role === "assistant").slice(-3);
  const thankedRecently = recent.some((t) => /\b(thank|thanks|merci)\b/i.test(t.text));
  if (!thankedRecently) return say;
  const stripped = say.replace(THANKS, "").trim();
  return stripped ? stripped.charAt(0).toUpperCase() + stripped.slice(1) : say;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" ");

/** The closing sequence, steps 1–3 (step 4, the goodbye, follows the patient's answer). */
function startClosing(s: EngineState, lead: string): string {
  s.phase = "closing";
  s.askedStep = null;
  return join(lead, M.summary(s.draft, s.lang, s.photoOutcome), M.anythingElse(s.lang));
}

/** After the closing answer: submit if complete, otherwise save and resume (early wrap-up only). */
function finish(s: EngineState, mode: Mode): { reply: string; submitted: boolean } {
  if (isComplete(s.draft)) {
    s.phase = "submitted";
    return { reply: M.submitted(s.lang, s.firstName, s.draft.photo_sent === "yes"), submitted: true };
  }
  s.earlyClose = false;
  s.phase = nextStep(s.draft, mode) || s.draft.photo_sent !== undefined ? "collecting" : "photo";
  return { reply: M.partialSaved(s.lang, s.firstName), submitted: false };
}

export async function runTurn(params: {
  state: EngineState;
  patientText: string;
  transcript: ModelInput["transcript"];
  model: ModelFn;
  phone: string;
  mode?: Mode;
}): Promise<TurnResult> {
  const { patientText, transcript, model, phone } = params;
  const mode = params.mode ?? "text";
  const s: EngineState = { ...params.state, draft: { ...prefillForMode(params.state.draft, mode) } };

  if (s.phase === "submitted" || s.phase === "ended") {
    return { state: s, reply: M.alreadySubmitted(s.lang), submitted: false, appliedUpdates: [], intent: "none" };
  }

  const asked = s.askedStep ? stepById(s.askedStep) : null;
  const before = new Set(concernItems(s.draft));
  const turn = await model({
    lang: s.lang,
    phase: s.phase,
    mode,
    draft: s.draft,
    firstName: s.firstName,
    askedStep: s.askedStep,
    lastQuestion: asked ? stepQuestion(asked, s.draft, s.lang) : null,
    transcript,
    patientText,
  });
  if (turn.language === "en" || turn.language === "fr") s.lang = turn.language;
  const L = s.lang;

  const updates = applyUpdates(s.draft, turn.updates);
  // "None of those" / "just the fever": the rest of what was just asked gets its no-concern value (CQ-1).
  if (turn.rest_are_fine && asked && s.phase === "collecting") {
    for (const id of openItems(asked, s.draft)) {
      const v = noConcernValue(id);
      if (v) {
        s.draft[id] = v;
        updates.push({ linkId: id, value: v });
      }
    }
  }
  const newConcern = concernItems(s.draft).some((id) => !before.has(id));

  const result = (reply: string, submitted = false): TurnResult => ({ state: s, reply, submitted, appliedUpdates: updates, intent: turn.intent });

  // Red flags first, in every phase: the 911 sentence, then ask whether to continue.
  if (turn.intent === "emergency") {
    if (newConcern) s.redFlagAcknowledged = true;
    return result(join(M.emergency(L), M.emergencyContinue(L)));
  }

  const prefix: string[] = [];
  if (turn.kb_topic && (KB_TOPICS as readonly string[]).includes(turn.kb_topic)) prefix.push(kbAnswer(turn.kb_topic, L, phone));
  if (turn.intent === "medical_question") {
    const card = PATIENT_CARDS.find((c) => c.id === turn.card_id);
    prefix.push(card?.patient ? `${card.patient[L]} ${M.cardClosing(L)}` : M.cannotAnswer(L, phone));
  }
  if (newConcern) {
    prefix.push(M.concernAck(L, s.ackIndex));
    s.ackIndex += 1;
    s.redFlagAcknowledged = true;
  }
  const ack = newConcern || prefix.length ? "" : dethank(capSentence(turn.ack, ACK_MAX_WORDS), transcript);
  const clarify = capSentence(turn.clarify ?? "", CLARIFY_MAX_WORDS, true);

  if (turn.intent === "stop") return result(join(...prefix, M.stopped(L, phone)));

  if (s.phase === "photo") {
    if (turn.intent === "decline_photo") {
      s.phase = "photo_reason";
      return result(join(...prefix, M.photoReasonAsk(L)));
    }
    return result(join(...prefix, ack, M.photoNudge(L)));
  }

  if (s.phase === "photo_reason") {
    if (turn.intent === "retry_photo") {
      s.phase = "photo";
      return result(join(...prefix, M.photoRetry(L)));
    }
    if (prefix.length && !newConcern) return result(join(...prefix, M.photoReasonAsk(L)));
    s.draft.photo_sent = "no";
    s.draft.photo_missing_reason = patientText.trim().slice(0, 300) || (L === "fr" ? "Aucune raison donnée" : "No reason given");
    s.photoOutcome = "none";
    return result(join(...prefix, M.photoReasonNoted(L), startClosing(s, M.closingStart(L))));
  }

  if (s.phase === "closing") {
    const corrected = updates.some((u) => u.linkId !== "other");
    if (corrected) return result(join(...prefix, M.updated(L), M.summary(s.draft, L, s.photoOutcome), M.anythingElse(L)));
    if (turn.intent === "kb_question" || turn.intent === "medical_question") return result(join(...prefix, M.anythingElse(L)));
    if (turn.intent !== "nothing_else" && !updates.some((u) => u.linkId === "other")) {
      // Something to pass on that the model did not record: keep the patient's own words.
      const words = patientText.trim().slice(0, 1000);
      if (words) s.draft.other = typeof s.draft.other === "string" && s.draft.other ? `${s.draft.other} ${words}` : words;
    }
    const f = finish(s, mode);
    return result(join(...prefix, f.reply), f.submitted);
  }

  // collecting
  if (clarify && asked && openItems(asked, s.draft).length > 0) return result(join(...prefix, ack, clarify));
  const next = nextStep(s.draft, mode);
  if (next) {
    s.askedStep = next.id;
    return result(join(...prefix, ack, stepQuestion(next, s.draft, L)));
  }
  s.askedStep = null;
  if (s.draft.photo_sent !== undefined) return result(join(...prefix, ack, startClosing(s, M.closingStart(L))));
  s.phase = "photo";
  return result(join(...prefix, ack, M.photoIntro(L, s.firstName)));
}

/**
 * Outcome of one photo attempt (the quality check runs in lib/avatar/photo-check.ts). A clear photo, or
 * the best of three, ends the photo step and starts the closing sequence.
 */
export function applyPhotoCheck(state: EngineState, check: { usable: boolean; issues: M.PhotoIssue[] }): { state: EngineState; reply: string; done: boolean; gaveUp: boolean } {
  const s: EngineState = { ...state, draft: { ...state.draft }, photoAttempts: state.photoAttempts + 1 };
  const L = s.lang;
  if (check.usable) {
    s.draft.photo_sent = "yes";
    delete s.draft.photo_missing_reason;
    s.photoOutcome = "clear";
    return { state: s, reply: join(M.photoAccepted(L), afterPhoto(s)), done: true, gaveUp: false };
  }
  if (s.photoAttempts >= MAX_PHOTO_ATTEMPTS) {
    s.draft.photo_sent = "yes"; // the best attempt is kept and flagged for review
    delete s.draft.photo_missing_reason;
    s.photoOutcome = "unclear";
    return { state: s, reply: join(M.photoGaveUp(L), afterPhoto(s)), done: true, gaveUp: true };
  }
  return { state: s, reply: M.photoRetake(L, check.issues, s.photoAttempts, MAX_PHOTO_ATTEMPTS), done: false, gaveUp: false };
}

function afterPhoto(s: EngineState): string {
  return startClosing(s, M.closingStart(s.lang));
}

/**
 * The video call's time limit is close: start the closing sequence now (read-back of what we have and
 * "anything else?"), so the goodbye is said before Tavus ends the call. Unanswered questions can be
 * finished in text afterwards.
 */
export function forceClosing(state: EngineState): { state: EngineState; reply: string } | null {
  if (state.phase === "closing" || state.phase === "submitted" || state.phase === "ended") return null;
  const s: EngineState = { ...state, draft: { ...state.draft }, earlyClose: true };
  return { state: s, reply: startClosing(s, M.timeUp(s.lang)) };
}
