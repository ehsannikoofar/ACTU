// Kory (Agent 3) orchestration: one patient turn (text or video), the guided photo, persistence,
// submission and audit.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { audit } from "@/lib/audit";
import { now } from "@/lib/clock";
import { config } from "@/lib/config";
import { enrollmentById } from "@/lib/demo/cohort";
import { recordScreening, savePhotoFromDataUrl, savePhotoFromSynthetic } from "@/lib/service";
import { type AvatarSession, PHOTO_DIR, enrollmentState, update } from "@/lib/store";
import { claudeAvatarModel } from "./claude-turn";
import { type EngineState, type ModelFn, applyPhotoCheck, runTurn } from "./engine";
import { greeting, resumeGreeting } from "./messages";
import { checkPhotoQuality } from "./photo-check";
import { updateSession } from "./store";

/** First name of the synthetic sandbox test patient (public Epic test data; approved by the owner). */
export function firstNameFor(enrollmentId: string): string | null {
  return enrollmentById(enrollmentId)?.sandboxName.split(" ")[0] ?? null;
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
    turnsSinceComplete: s.turnsSinceComplete ?? 0,
  };
}

function saveEngineState(x: AvatarSession, st: EngineState) {
  x.lang = st.lang;
  x.phase = st.phase;
  x.draft = st.draft;
  x.redFlagAcknowledged = st.redFlagAcknowledged;
  x.ackIndex = st.ackIndex;
  x.photoAttempts = st.photoAttempts;
  x.turnsSinceComplete = st.turnsSinceComplete;
}

export function contactPhone(): string {
  return config.actuContactPhone;
}

/** Adds the AI-disclosure greeting once (text mode); returns it. */
export function ensureGreeting(s: AvatarSession, via: "text" | "video"): string {
  const name = firstNameFor(s.enrollmentId);
  const text = s.turns.length > 0 ? resumeGreeting(s.lang, name) : greeting(s.lang, name);
  updateSession(s.id, (x) => {
    x.greeted = true;
    x.turns.push({ role: "assistant", text, at: now().toISOString(), via });
  });
  return text;
}

export async function avatarTurn(sessionId: string, patientText: string, via: "text" | "video", model: ModelFn = claudeAvatarModel): Promise<{ reply: string; session: AvatarSession; submitted: boolean }> {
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
  });
  const session = updateSession(sessionId, (x) => {
    saveEngineState(x, r.state);
    x.turns.push({ role: "assistant", text: r.reply, at: now().toISOString(), via });
  });
  audit({
    actor: { kind: "agent", name: "virtual-assistant" },
    action: "avatar.turn",
    enrollmentId: session.enrollmentId,
    detail: { via, intent: r.intent, answersRecorded: r.appliedUpdates.length, phase: r.state.phase },
  });
  if (r.submitted) {
    await recordScreening({ enrollmentId: session.enrollmentId, answers: { ...r.state.draft }, source: "avatar", actor: { kind: "agent", name: "virtual-assistant" } });
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.submitted", enrollmentId: session.enrollmentId, detail: { via } });
  }
  return { reply: r.reply, session, submitted: r.submitted };
}

/**
 * Guided wound photo (end of the interview): save the photo for the APN, check its quality, and let
 * Kory coach a retake (up to 3 attempts) or move on to the read-back.
 */
export async function avatarPhoto(
  sessionId: string,
  src: { dataUrl?: string; synthetic?: string },
  via: "text" | "video",
  check: typeof checkPhotoQuality = checkPhotoQuality,
): Promise<{ reply: string; session: AvatarSession; usable: boolean }> {
  const s0 = updateSession(sessionId, () => undefined);
  if (s0.phase !== "photo") throw new Error("Kory is not asking for a photo right now.");
  const file = src.dataUrl ? savePhotoFromDataUrl(s0.enrollmentId, src.dataUrl) : savePhotoFromSynthetic(s0.enrollmentId, String(src.synthetic ?? ""));
  update(() => {
    enrollmentState(s0.enrollmentId).photo = { file, source: "avatar", at: now().toISOString() };
  });
  const bytes = fs.readFileSync(path.join(PHOTO_DIR, file));
  const quality = await check({ data: bytes.toString("base64"), media: file.endsWith(".png") ? "image/png" : "image/jpeg" });
  const r = applyPhotoCheck(engineState(s0), quality);
  const session = updateSession(sessionId, (x) => {
    saveEngineState(x, r.state);
    x.turns.push({ role: "patient", text: "[photo]", at: now().toISOString(), via });
    x.turns.push({ role: "assistant", text: r.reply, at: now().toISOString(), via });
  });
  audit({
    actor: { kind: "agent", name: "virtual-assistant" },
    action: "avatar.photo_checked",
    enrollmentId: s0.enrollmentId,
    detail: { via, usable: quality.usable, issues: quality.issues.join(",") || null, attempt: r.state.photoAttempts },
  });
  return { reply: r.reply, session, usable: quality.usable };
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
  };
}
