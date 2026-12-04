// Maya (Agent 3) conversation controller. Pure: the model is injected, so every rule is unit-testable.
// The model understands the patient and phrases the conversation; this code owns everything that must
// be exact: answer validation and storage, concern acknowledgements, the 911 sentence, every medical
// fact (reviewed knowledge cards only), the guided photo step, the read-back and submission.
import { CARDS } from "@/lib/knowledge/cards";
import { answerFromAgent, concernItems, isComplete, itemById, ITEM_IDS, missingItems, type Answers, type ItemId } from "@/lib/pathway/questionnaire";
import { type KbTopic, KB_TOPICS, kbAnswer } from "./kb";
import * as M from "./messages";

export type Lang = "en" | "fr";
export type Phase = "collecting" | "photo" | "confirming" | "submitted" | "ended";
export const INTENTS = [
  "answer",
  "kb_question",
  "medical_question",
  "emergency",
  "switch_language",
  "decline_photo",
  "confirm_yes",
  "confirm_no",
  "correction",
  "stop",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

/** Cards Maya may read to patients (they have reviewed plain-language wording). */
export const PATIENT_CARDS = CARDS.filter((c) => c.patient);
export const PATIENT_CARD_IDS = PATIENT_CARDS.map((c) => c.id);

export interface ModelTurn {
  say: string;
  updates: { linkId: string; value: string }[];
  intent: Intent;
  language: Lang;
  kb_topic: KbTopic | null;
  /** A patient-facing knowledge card that answers the patient's medical question, or null. */
  card_id: string | null;
  /** True once the optional readings and "anything else" have been asked (or declined). */
  ready_for_photo: boolean;
}

export interface EngineState {
  lang: Lang;
  phase: Phase;
  draft: Answers;
  redFlagAcknowledged: boolean;
  firstName: string | null;
  ackIndex: number;
  photoAttempts: number;
  /** Turns since every required question was answered (safety valve for moving to the photo). */
  turnsSinceComplete: number;
}

export interface ModelInput {
  lang: Lang;
  phase: Phase;
  draft: Answers;
  firstName: string | null;
  nextItems: ItemId[];
  requiredDone: boolean;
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

/** Required questions still to ask in conversation (the photo question is answered by the photo step). */
export function nextItems(draft: Answers): ItemId[] {
  return missingItems(draft).filter((id) => id !== "photo_sent");
}

function applyUpdates(draft: Answers, raw: ModelTurn["updates"]) {
  const applied: TurnResult["appliedUpdates"] = [];
  for (const u of raw ?? []) {
    if (!(ITEM_IDS as string[]).includes(u.linkId) || u.linkId === "photo_sent") continue;
    const id = u.linkId as ItemId;
    const v = answerFromAgent(itemById(id), String(u.value ?? ""));
    if (v === null) continue;
    draft[id] = v;
    applied.push({ linkId: id, value: v });
  }
  return applied;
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

export async function runTurn(params: {
  state: EngineState;
  patientText: string;
  transcript: ModelInput["transcript"];
  model: ModelFn;
  phone: string;
}): Promise<TurnResult> {
  const { patientText, transcript, model, phone } = params;
  const s: EngineState = { ...params.state, draft: { ...params.state.draft } };

  if (s.phase === "submitted" || s.phase === "ended") {
    return { state: s, reply: M.alreadySubmitted(s.lang), submitted: false, appliedUpdates: [], intent: "none" };
  }

  const before = new Set(concernItems(s.draft));
  const turn = await model({
    lang: s.lang,
    phase: s.phase,
    draft: s.draft,
    firstName: s.firstName,
    nextItems: nextItems(s.draft),
    requiredDone: nextItems(s.draft).length === 0,
    transcript,
    patientText,
  });
  if (turn.language === "en" || turn.language === "fr") s.lang = turn.language;
  const L = s.lang;

  const updates = applyUpdates(s.draft, turn.updates);
  const newConcern = concernItems(s.draft).some((id) => !before.has(id));

  const prefix: string[] = [];
  if (turn.intent === "emergency") prefix.push(M.emergency(L));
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
  const say = dethank((turn.say ?? "").trim(), transcript);
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ");
  const result = (reply: string, submitted = false): TurnResult => ({ state: s, reply, submitted, appliedUpdates: updates, intent: turn.intent });

  if (turn.intent === "stop") return result(join(...prefix, M.stopped(L, phone)));

  if (s.phase === "photo") {
    if (turn.intent === "decline_photo") {
      s.draft.photo_sent = "no";
      s.phase = "confirming";
      return result(join(...prefix, M.photoDeclined(L), M.summary(s.draft, L)));
    }
    return result(join(...prefix, say));
  }

  if (s.phase === "confirming") {
    if (turn.intent === "confirm_yes" && updates.length === 0 && isComplete(s.draft)) {
      s.phase = "submitted";
      return result(join(...prefix, M.submitted(L, s.firstName)), true);
    }
    if (updates.length > 0) {
      if (isComplete(s.draft)) return result(join(...prefix, M.summary(s.draft, L)));
      s.phase = "collecting";
    }
    return result(join(...prefix, say));
  }

  // collecting
  if (nextItems(s.draft).length === 0) {
    s.turnsSinceComplete += 1;
    if (turn.ready_for_photo || s.turnsSinceComplete >= 3) {
      s.phase = "photo";
      return result(join(...prefix, M.photoIntro(L, s.firstName)));
    }
  }
  return result(join(...prefix, say));
}

/** Outcome of one photo attempt (the quality check runs in lib/avatar/photo-check.ts). */
export function applyPhotoCheck(state: EngineState, check: { usable: boolean; issues: M.PhotoIssue[] }): { state: EngineState; reply: string; done: boolean } {
  const s: EngineState = { ...state, draft: { ...state.draft }, photoAttempts: state.photoAttempts + 1 };
  const L = s.lang;
  if (check.usable) {
    s.draft.photo_sent = "yes";
    s.phase = "confirming";
    return { state: s, reply: `${M.photoAccepted(L)} ${M.summary(s.draft, L)}`, done: true };
  }
  if (s.photoAttempts >= MAX_PHOTO_ATTEMPTS) {
    s.draft.photo_sent = "no";
    s.phase = "confirming";
    return { state: s, reply: `${M.photoGaveUp(L)} ${M.summary(s.draft, L)}`, done: true };
  }
  return { state: s, reply: M.photoRetake(L, check.issues, s.photoAttempts, MAX_PHOTO_ATTEMPTS), done: false };
}
