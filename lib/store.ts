// App-only state (not clinical record of truth) persisted to data/state.json (gitignored).
// Single-process demo store; good enough for a laptop PoC, swap for a DB in production.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import type { OutreachEvent } from "@/lib/pathway/outreach";
import { type Answers, sanitizeAnswers } from "@/lib/pathway/questionnaire";
import type { Setting } from "@/lib/pathway/suitability";

const DATA_DIR = path.join(process.cwd(), "data");
const FILE = path.join(DATA_DIR, "state.json");

export type WriteTarget = "epic" | "local";
export interface WriteRecord {
  at: string;
  resource: string; // e.g. "QuestionnaireResponse"
  target: WriteTarget;
  epicId?: string;
  status: "created" | "failed" | "local_only";
  note?: string; // reason for failure / fallback (no PHI)
}

export interface CallTurn { role: "agent" | "patient"; text: string; at: string }

export interface EnrollmentState {
  events: OutreachEvent[];
  answers: Answers | null;
  answersSource?: "mychart" | "call" | "avatar";
  /** FHIR QuestionnaireResponse (lib/fhir/questionnaire.ts) — identical across channels; kept in the app (Epic does not accept it, V1 audit B3). */
  questionnaireResponse?: unknown | null;
  photo: { file: string; source: "mychart" | "call" | "avatar"; at: string } | null;
  /**
   * V3.1 · item 5: the photo needs a nurse's follow-up — no photo (with the patient's reason), or the
   * best of 3 unclear attempts. Shown on the worklist and in the decision note.
   */
  photoFollowUp?: { kind: "no_photo" | "unclear"; detail: string; at: string } | null;
  /**
   * V3.1 · item 6: answers collected so far in a conversation that has not been submitted yet
   * (e.g. the call dropped). Never treated as a completed screening; shown to the APN as partial.
   */
  answersInProgress?: { answers: Answers; source: "call" | "avatar"; at: string } | null;
  call: { id: string; turns: CallTurn[]; video: boolean | null; lang: "en" | "fr"; draft: Answers; photoCaptured: boolean; ended: boolean } | null;
  assistant: unknown | null; // AssistantResult (lib/agents/assistant.ts)
  decision: {
    route: Setting;
    note: string;
    by: string;
    at: string;
    /** V3 · F1: what the AI suggested at the time, and whether the APN decided before seeing it. */
    aiSuggested?: Setting | null;
    shadow?: boolean;
  } | null;
  orNote: { target: WriteTarget; epicId?: string } | null;
  writes: WriteRecord[];
}

/** Agent 3: a single-use patient link. Only the SHA-256 of the token is stored. */
export interface AvatarLink {
  tokenHash: string;
  enrollmentId: string;
  questionnaire: string; // canonical
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  sessionId: string | null;
}

export interface AvatarTurn { role: "assistant" | "patient" | "system"; text: string; at: string; via: "text" | "video" }

export type AvatarPhase = "collecting" | "photo" | "photo_reason" | "closing" | "submitted" | "ended";

/** Agent 3: one avatar conversation (shared by text and video modes). */
export interface AvatarSession {
  id: string; // opaque; also used as the Tavus session marker
  cookieHash: string; // SHA-256 of the browser cookie value
  enrollmentId: string;
  lang: "en" | "fr";
  phase: AvatarPhase;
  draft: Answers;
  turns: AvatarTurn[];
  redFlagAcknowledged: boolean;
  /** V3: guided wound photo at the end of the interview. */
  photoAttempts?: number;
  /** V3: index into the rotating acknowledgement phrases (keeps Maya from repeating itself). */
  ackIndex?: number;
  /** V3.1: the spoken step Maya asked last, photo result, early wrap-up flag, every photo attempt. */
  askedStep?: string | null;
  photoOutcome?: "clear" | "unclear" | "none" | null;
  earlyClose?: boolean;
  /** Set when an early (time-limit) wrap-up finished with questions still open: end the video, go on in text. */
  wrapUpDone?: boolean;
  photoTries?: { file: string; issues: number; at: string }[];
  greeted: boolean;
  createdAt: string;
  expiresAt: string;
  video: { conversationId: string; startedAt: string; endedAt: string | null; seconds: number | null } | null;
  lastLlmRequestKey?: string; // de-duplicates repeated Tavus requests for the same user turn
  lastReply?: string;
}

/** Simulated MyChart message (Epic has no outbound messaging API for third-party apps). */
export interface SimulatedMessage { at: string; kind: "invite" | "reminder"; questionnaireLink: string; avatarLink: string | null }

export interface AppState {
  demo: { startedAt: string; clockOffsetMs: number; /** V3 · F1: APN decides before seeing the AI's view. */ shadowMode?: boolean };
  enrollments: Record<string, EnrollmentState>;
  avatarLinks?: Record<string, AvatarLink>; // key = tokenHash
  avatarSessions?: Record<string, AvatarSession>; // key = session id
  messages?: Record<string, SimulatedMessage[]>; // key = enrollment id
}

export function emptyEnrollment(): EnrollmentState {
  return { events: [], answers: null, photo: null, call: null, assistant: null, decision: null, orNote: null, writes: [] };
}

function fresh(): AppState {
  return { demo: { startedAt: new Date().toISOString(), clockOffsetMs: 0 }, enrollments: {} };
}

const g = globalThis as unknown as { __actuState?: AppState };

/**
 * State saved by v3.0 can hold answers to questions the V3.1 short questionnaire removed (pain score,
 * home readings, family doctor). Drop them on load so every screen and agent sees only current items.
 */
function migrate(s: AppState): AppState {
  for (const a of Object.values(s.avatarSessions ?? {})) if ((a.phase as string) === "confirming") a.phase = "closing";
  for (const e of Object.values(s.enrollments ?? {})) {
    if (e.answers) e.answers = sanitizeAnswers(e.answers as Record<string, unknown>);
    if (e.answersInProgress) e.answersInProgress.answers = sanitizeAnswers(e.answersInProgress.answers as Record<string, unknown>);
  }
  return s;
}

export function getState(): AppState {
  if (!g.__actuState) {
    try {
      g.__actuState = migrate(JSON.parse(fs.readFileSync(FILE, "utf8")) as AppState);
    } catch {
      g.__actuState = fresh();
    }
  }
  return g.__actuState;
}

function persist(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(getState(), null, 2));
  fs.renameSync(tmp, FILE);
}

export function enrollmentState(id: string): EnrollmentState {
  const s = getState();
  s.enrollments[id] ??= emptyEnrollment();
  return s.enrollments[id];
}

export function update<T>(fn: (s: AppState) => T): T {
  const result = fn(getState());
  persist();
  return result;
}

/**
 * Read one enrollment straight from data/state.json (not the in-memory copy), so a caller can check a
 * save really reached disk (V3.1 item 6: a save must never fail silently). Null if the file can't be read.
 */
export function savedEnrollment(id: string): EnrollmentState | null {
  try {
    const disk = JSON.parse(fs.readFileSync(FILE, "utf8")) as AppState;
    return disk.enrollments?.[id] ?? null;
  } catch {
    return null;
  }
}

/** Forget the in-memory state so the next read loads data/state.json again (used by backup restore). */
export function reloadState(): void {
  g.__actuState = undefined;
}

export function resetState(): void {
  g.__actuState = fresh();
  const photos = path.join(DATA_DIR, "photos");
  fs.rmSync(photos, { recursive: true, force: true });
  persist();
}

export const PHOTO_DIR = path.join(DATA_DIR, "photos");
