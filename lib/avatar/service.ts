// Maya (Agent 3) orchestration: one patient turn (text or video), the guided photo, persistence,
// submission and audit.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { audit } from "@/lib/audit";
import { now } from "@/lib/clock";
import { config } from "@/lib/config";
import type { Answers } from "@/lib/pathway/questionnaire";
import { enrollmentById, visitAt } from "@/lib/demo/cohort";
import { recordScreening, saveAndVerify, savePhotoFromDataUrl, savePhotoFromSynthetic } from "@/lib/service";
import { type AvatarSession, PHOTO_DIR, enrollmentState, getState, update } from "@/lib/store";
import { claudeAvatarModel } from "./claude-turn";
import { type EngineState, type ModelFn, applyPhotoCheck, forceClosing, runTurn } from "./engine";
import type { StepId } from "./script";
import { greeting, resumeGreeting } from "./messages";
import { checkPhotoQuality } from "./photo-check";
import { avatarSessionById, updateSession } from "./store";

/** First name of the synthetic sandbox test patient (public Epic test data; approved by the owner). */
export function firstNameFor(enrollmentId: string): string | null {
  return enrollmentById(enrollmentId)?.sandboxName.split(" ")[0] ?? null;
}

/** The patient's follow-up visit (ISO), for Maya's opening line; null if the patient is not enrolled. */
export function visitDateFor(enrollmentId: string): string | null {
  return enrollmentById(enrollmentId) ? visitAt(getState().demo.startedAt) : null;
}

function engineState(s: AvatarSession): EngineState {
  return {
    lang: s.lang,
    phase: s.phase,
    draft: s.draft,
    redFlagAcknowledged: s.redFlagAcknowledged,
    firstName: firstNameFor(s.enrollmentId),
    ackIndex: s.ackIndex ?? 0,
    photoAttempts: s.photoAttempts ?? 0,
    askedStep: (s.askedStep as StepId | null | undefined) ?? null,
    photoOutcome: s.photoOutcome ?? null,
    earlyClose: s.earlyClose ?? false,
  };
}

function saveEngineState(x: AvatarSession, st: EngineState) {
  x.lang = st.lang;
  x.phase = st.phase;
  x.draft = st.draft;
  x.redFlagAcknowledged = st.redFlagAcknowledged;
  x.ackIndex = st.ackIndex;
  x.photoAttempts = st.photoAttempts;
  x.askedStep = st.askedStep;
  x.photoOutcome = st.photoOutcome;
  x.earlyClose = st.earlyClose;
}

// ---------- One turn at a time per session ----------
// Tavus can send a new request for the same conversation before the previous one has finished. Each
// turn reads the session, waits for Claude, then saves: two overlapping turns used to save from the same
// stale snapshot, so the second one wiped the answers recorded by the first (V3.1 item 6 root cause).
const g = globalThis as unknown as { __actuAvatarLocks?: Map<string, Promise<unknown>> };
const locks = (g.__actuAvatarLocks ??= new Map());

export function withSessionLock<T>(sessionId: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(sessionId) ?? Promise.resolve();
  const run = prev.catch(() => undefined).then(fn);
  const tail = run.catch(() => undefined);
  locks.set(sessionId, tail);
  void tail.then(() => {
    if (locks.get(sessionId) === tail) locks.delete(sessionId);
  });
  return run;
}

/**
 * Keep the patient's answers on their record after EVERY turn (not only at the final confirmation), so
 * a dropped or time-limited call still shows on the worklist as "in progress" with what was said.
 */
function saveProgress(enrollmentId: string, draft: Answers): void {
  const answers = { ...draft };
  const has = Object.keys(answers).length > 0;
  saveAndVerify(
    enrollmentId,
    "progress",
    () => {
      enrollmentState(enrollmentId).answersInProgress = has ? { answers, source: "avatar", at: now().toISOString() } : null;
    },
    (disk) => (has ? JSON.stringify(disk.answersInProgress?.answers) === JSON.stringify(answers) : !disk.answersInProgress),
  );
}

function flagNoPhoto(enrollmentId: string, reason: string): void {
  update(() => {
    enrollmentState(enrollmentId).photoFollowUp = { kind: "no_photo", detail: reason, at: now().toISOString() };
  });
  audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.photo_follow_up", enrollmentId, detail: { kind: "no_photo" } });
}

async function submit(session: AvatarSession, draft: Answers, via: "text" | "video"): Promise<void> {
  await recordScreening({ enrollmentId: session.enrollmentId, answers: { ...draft }, source: "avatar", actor: { kind: "agent", name: "virtual-assistant" } });
  saveProgress(session.enrollmentId, {});
  audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.submitted", enrollmentId: session.enrollmentId, detail: { via } });
}

export function contactPhone(): string {
  return config.actuContactPhone;
}

/** Adds the AI-disclosure greeting once (text mode); returns it. */
export function ensureGreeting(s: AvatarSession, via: "text" | "video"): string {
  const name = firstNameFor(s.enrollmentId);
  const text = s.turns.length > 0 ? resumeGreeting(s.lang, name) : greeting(s.lang, name, visitDateFor(s.enrollmentId));
  updateSession(s.id, (x) => {
    x.greeted = true;
    x.turns.push({ role: "assistant", text, at: now().toISOString(), via });
  });
  return text;
}

export function avatarTurn(
  sessionId: string,
  patientText: string,
  via: "text" | "video",
  model: ModelFn = claudeAvatarModel,
  opts: { requestKey?: string } = {},
): Promise<{ reply: string; session: AvatarSession; submitted: boolean }> {
  return withSessionLock(sessionId, async () => {
    // Tavus may send the same turn twice; checked inside the lock so a retry never records the turn twice.
    const current = avatarSessionById(sessionId);
    if (opts.requestKey && current && current.lastLlmRequestKey === opts.requestKey && current.lastReply) {
      return { reply: current.lastReply, session: current, submitted: false };
    }
    const text = patientText.trim().slice(0, 1500);
    const s0 = updateSession(sessionId, (x) => {
      x.turns.push({ role: "patient", text, at: now().toISOString(), via });
    });
    const transcript = s0.turns.filter((t) => t.role !== "system").map((t) => ({ role: t.role as "assistant" | "patient", text: t.text }));
    const r = await runTurn({
      state: engineState(s0),
      patientText: text,
      transcript: transcript.slice(0, -1),
      model,
      phone: contactPhone(),
      mode: via,
    });
    const session = updateSession(sessionId, (x) => {
      saveEngineState(x, r.state);
      if (s0.earlyClose && !r.state.earlyClose && !r.submitted) x.wrapUpDone = true;
      if (opts.requestKey) {
        x.lastLlmRequestKey = opts.requestKey;
        x.lastReply = r.reply;
      }
      x.turns.push({ role: "assistant", text: r.reply, at: now().toISOString(), via });
    });
    audit({
      actor: { kind: "agent", name: "virtual-assistant" },
      action: "avatar.turn",
      enrollmentId: session.enrollmentId,
      detail: { via, intent: r.intent, answersRecorded: r.appliedUpdates.length, phase: r.state.phase },
    });
    saveProgress(session.enrollmentId, r.state.draft);
    if (s0.draft.photo_sent === undefined && r.state.draft.photo_sent === "no") flagNoPhoto(session.enrollmentId, String(r.state.draft.photo_missing_reason ?? ""));
    if (r.submitted) await submit(session, r.state.draft, via);
    return { reply: r.reply, session, submitted: r.submitted };
  });
}

/**
 * Guided wound photo (required before closing): save every attempt, check its quality, and let Maya
 * coach a retake (up to 3 attempts). After 3 unclear attempts the best one (fewest problems) is kept
 * and the patient is flagged on the worklist for review.
 */
export function avatarPhoto(
  sessionId: string,
  src: { dataUrl?: string; synthetic?: string },
  via: "text" | "video",
  check: typeof checkPhotoQuality = checkPhotoQuality,
): Promise<{ reply: string; session: AvatarSession; usable: boolean }> {
  return withSessionLock(sessionId, async () => {
    const s0 = updateSession(sessionId, () => undefined);
    if (s0.phase !== "photo") throw new Error("Maya is not asking for a photo right now.");
    const stem = `${s0.enrollmentId}-try${(s0.photoAttempts ?? 0) + 1}`;
    const file = src.dataUrl ? savePhotoFromDataUrl(s0.enrollmentId, src.dataUrl, stem) : savePhotoFromSynthetic(s0.enrollmentId, String(src.synthetic ?? ""), stem);
    update(() => {
      enrollmentState(s0.enrollmentId).photo = { file, source: "avatar", at: now().toISOString() };
    });
    const bytes = fs.readFileSync(path.join(PHOTO_DIR, file));
    const quality = await check({ data: bytes.toString("base64"), media: file.endsWith(".png") ? "image/png" : "image/jpeg" });
    const r = applyPhotoCheck(engineState(s0), quality);
    const tries = [...(s0.photoTries ?? []), { file, issues: quality.usable ? 0 : Math.max(1, quality.issues.length), at: now().toISOString() }];
    const session = updateSession(sessionId, (x) => {
      saveEngineState(x, r.state);
      x.photoTries = tries;
      x.turns.push({ role: "patient", text: "[photo]", at: now().toISOString(), via });
      x.turns.push({ role: "assistant", text: r.reply, at: now().toISOString(), via });
    });
    if (quality.usable) {
      update(() => {
        enrollmentState(s0.enrollmentId).photoFollowUp = null;
      });
    } else if (r.gaveUp) {
      // Fewest problems wins; on a tie, the latest attempt.
      const best = tries.reduce((a, b) => (b.issues <= a.issues ? b : a));
      update(() => {
        const st = enrollmentState(s0.enrollmentId);
        st.photo = { file: best.file, source: "avatar", at: best.at };
        st.photoFollowUp = { kind: "unclear", detail: `Best of ${tries.length} attempts kept; quality issues: ${quality.issues.join(", ") || "unclear"}`, at: now().toISOString() };
      });
    }
    saveProgress(s0.enrollmentId, r.state.draft);
    audit({
      actor: { kind: "agent", name: "virtual-assistant" },
      action: "avatar.photo_checked",
      enrollmentId: s0.enrollmentId,
      detail: { via, usable: quality.usable, issues: quality.issues.join(",") || null, attempt: r.state.photoAttempts, keptBest: r.gaveUp },
    });
    return { reply: r.reply, session, usable: quality.usable };
  });
}

/**
 * The video call's time limit is close (V3.1 item 3): start the closing sequence now so Maya can say the
 * read-back, ask "anything else?" and say goodbye before Tavus ends the call. Returns null if the
 * closing already started.
 */
export function avatarWrapUp(sessionId: string, via: "text" | "video"): Promise<{ reply: string; session: AvatarSession } | null> {
  return withSessionLock(sessionId, async () => {
    const s0 = updateSession(sessionId, () => undefined);
    const r = forceClosing(engineState(s0));
    if (!r) return null;
    const session = updateSession(sessionId, (x) => {
      saveEngineState(x, r.state);
      x.turns.push({ role: "assistant", text: r.reply, at: now().toISOString(), via });
    });
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.wrap_up", enrollmentId: s0.enrollmentId, detail: { via, reason: "time_limit" } });
    return { reply: r.reply, session };
  });
}

/** Public view of a session for the patient's page (no internal IDs beyond what the page needs). */
export function publicView(s: AvatarSession) {
  return {
    lang: s.lang,
    phase: s.phase,
    answered: Object.keys(s.draft).length,
    photoAttempts: s.photoAttempts ?? 0,
    turns: s.turns.filter((t) => t.role !== "system").slice(-60).map((t) => ({ role: t.role, text: t.text, via: t.via })),
    video: s.video ? { active: s.video.endedAt === null } : null,
    wrapUpDone: s.wrapUpDone ?? false,
  };
}
