// Agent 3 conversation controller. Pure: the model is injected, so every rule is unit-testable.
// The model interprets the patient and phrases the next question; this code owns everything that
// must be exact — answer storage, read-back, red-flag acknowledgement, 911 sentence, KB answers,
// phase changes and submission.
import { ITEM_IDS, ITEMS, isComplete, type Answers, type ItemId } from "@/lib/pathway/questionnaire";
import { type KbTopic, KB_TOPICS, kbAnswer } from "./kb";
import * as M from "./messages";

export type Lang = "en" | "fr";
export type Phase = "collecting" | "confirming" | "submitted" | "ended";
export const INTENTS = [
  "answer",
  "kb_question",
  "medical_question",
  "emergency",
  "switch_language",
  "confirm_yes",
  "confirm_no",
  "correction",
  "stop",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

export interface ModelTurn {
  say: string;
  updates: { linkId: string; answer: string }[];
  intent: Intent;
  language: Lang;
  kb_topic: KbTopic | null;
}

export interface EngineState {
  lang: Lang;
  phase: Phase;
  draft: Answers;
  redFlagAcknowledged: boolean;
}

export interface ModelInput {
  lang: Lang;
  phase: Phase;
  draft: Answers;
  nextItems: ItemId[];
  transcript: { role: "assistant" | "patient"; text: string }[];
  patientText: string;
}

export type ModelFn = (input: ModelInput) => Promise<ModelTurn>;

export interface TurnResult {
  state: EngineState;
  reply: string;
  submitted: boolean;
  appliedUpdates: { linkId: ItemId; answer: "yes" | "no" }[];
  intent: Intent | "none";
}

const RED_FLAG_ITEMS = new Set<ItemId>(ITEMS.filter((i) => i.section !== "patient").map((i) => i.id));

export function nextItems(draft: Answers): ItemId[] {
  return ITEM_IDS.filter((id) => draft[id] !== "yes" && draft[id] !== "no");
}

function validUpdates(raw: ModelTurn["updates"]): { linkId: ItemId; answer: "yes" | "no" }[] {
  return raw.filter(
    (u): u is { linkId: ItemId; answer: "yes" | "no" } =>
      (ITEM_IDS as string[]).includes(u.linkId) && (u.answer === "yes" || u.answer === "no"),
  );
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

  const turn = await model({ lang: s.lang, phase: s.phase, draft: s.draft, nextItems: nextItems(s.draft), transcript, patientText });
  if (turn.language === "en" || turn.language === "fr") s.lang = turn.language;
  const L = s.lang;

  const updates = validUpdates(turn.updates ?? []);
  const newRedFlag = updates.some((u) => u.answer === "yes" && RED_FLAG_ITEMS.has(u.linkId) && s.draft[u.linkId] !== "yes");
  for (const u of updates) s.draft[u.linkId] = u.answer;

  const prefix: string[] = [];
  if (turn.intent === "emergency") prefix.push(M.emergency(L));
  if (turn.kb_topic && (KB_TOPICS as readonly string[]).includes(turn.kb_topic)) prefix.push(kbAnswer(turn.kb_topic, L, phone));
  if (turn.intent === "medical_question") prefix.push(M.cannotAnswer(L, phone));
  if (newRedFlag && !s.redFlagAcknowledged) {
    prefix.push(M.redFlagAck(L));
    s.redFlagAcknowledged = true;
  }
  const say = (turn.say ?? "").trim();
  const join = (...parts: string[]) => parts.filter(Boolean).join(" ");

  if (turn.intent === "stop") {
    return { state: s, reply: join(...prefix, M.stopped(L, phone)), submitted: false, appliedUpdates: updates, intent: turn.intent };
  }

  if (s.phase === "confirming") {
    if (turn.intent === "confirm_yes" && updates.length === 0 && isComplete(s.draft)) {
      s.phase = "submitted";
      return { state: s, reply: join(...prefix, M.submitted(L)), submitted: true, appliedUpdates: updates, intent: turn.intent };
    }
    if (updates.length > 0) {
      // Corrections: read the whole summary back again (or keep collecting if something is now missing).
      if (isComplete(s.draft)) return { state: s, reply: join(...prefix, M.summary(s.draft, L)), submitted: false, appliedUpdates: updates, intent: turn.intent };
      s.phase = "collecting";
      return { state: s, reply: join(...prefix, say), submitted: false, appliedUpdates: updates, intent: turn.intent };
    }
    return { state: s, reply: join(...prefix, say), submitted: false, appliedUpdates: updates, intent: turn.intent };
  }

  // collecting
  if (isComplete(s.draft)) {
    s.phase = "confirming";
    return { state: s, reply: join(...prefix, M.summary(s.draft, L)), submitted: false, appliedUpdates: updates, intent: turn.intent };
  }
  return { state: s, reply: join(...prefix, say), submitted: false, appliedUpdates: updates, intent: turn.intent };
}
