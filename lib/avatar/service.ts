// Agent 3 orchestration: one patient turn (text or video), persistence, submission, audit.
import "server-only";
import { audit } from "@/lib/audit";
import { now } from "@/lib/clock";
import { config } from "@/lib/config";
import { recordScreening } from "@/lib/service";
import type { AvatarSession } from "@/lib/store";
import { claudeAvatarModel } from "./claude-turn";
import { type ModelFn, runTurn } from "./engine";
import { greeting, resumeGreeting } from "./messages";
import { updateSession } from "./store";

export function contactPhone(): string {
  return config.actuContactPhone;
}

/** Adds the AI-disclosure greeting once (text mode); returns it. */
export function ensureGreeting(s: AvatarSession, via: "text" | "video"): string {
  const text = s.turns.length > 0 ? resumeGreeting(s.lang) : greeting(s.lang);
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
    state: { lang: s0.lang, phase: s0.phase, draft: s0.draft, redFlagAcknowledged: s0.redFlagAcknowledged },
    patientText: text,
    transcript: transcript.slice(0, -1),
    model,
    phone: contactPhone(),
  });
  const session = updateSession(sessionId, (x) => {
    x.lang = r.state.lang;
    x.phase = r.state.phase;
    x.draft = r.state.draft;
    x.redFlagAcknowledged = r.state.redFlagAcknowledged;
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

/** Public view of a session for the patient's page (no internal IDs beyond what the page needs). */
export function publicView(s: AvatarSession) {
  return {
    lang: s.lang,
    phase: s.phase,
    answered: Object.keys(s.draft).length,
    turns: s.turns.filter((t) => t.role !== "system").slice(-60).map((t) => ({ role: t.role, text: t.text, via: t.via })),
    video: s.video ? { active: s.video.endedAt === null } : null,
  };
}
