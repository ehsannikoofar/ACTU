// One-click demo scenes for the presenter (V3 · E1) and the rehearsal backup (V3 · E4).
// Everything here is synthetic demo data; it only prepares states the real flows also produce.
import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { mintAvatarLink } from "@/lib/avatar/store";
import { greeting } from "@/lib/avatar/messages";
import { now, setNow as jumpTo } from "@/lib/clock";
import { COHORT, visitAt } from "@/lib/demo/cohort";
import type { Answers } from "@/lib/pathway/questionnaire";
import { recordScreening, savePhotoFromSynthetic, syncOutreach } from "@/lib/service";
import { type AvatarSession, enrollmentState, getState, reloadState, resetState, update } from "@/lib/store";

// Own copy of the data folder path (importing it from the store creates an import cycle at load time).
const DATA_DIR = path.join(process.cwd(), "data");

export type SceneId = "start" | "outreach-start" | "camila-mid" | "derrick" | "desiree" | "maya-warren";

const CLEAR: Answers = {
  wound_open: "no", wound_fluid: "no", wound_redness: "no", sternum_click: "no", photo_sent: "yes",
  pain_score: 2, pain_worse: "no", pain_controlled: "yes",
  fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes",
  has_device: "yes", has_internet: "yes", can_video: "yes", preference: "video", family_doctor: "yes",
};

/** Reset, then move the demo clock to V−72 h so the MyChart invitations exist. */
export function sceneStart(): void {
  resetState();
  const v = Date.parse(visitAt(getState().demo.startedAt));
  jumpTo(new Date(v - 72 * 3_600_000 + 60_000));
  syncOutreach();
}

/**
 * Outreach page: reset and put the clock at 4 days before the visit, so each "+24 h" lands exactly on
 * the next outreach step: V−72 h invitation, V−48 h reminder, V−24 h call, then the visit.
 */
export function sceneOutreachStart(): void {
  resetState();
  const v = Date.parse(visitAt(getState().demo.startedAt));
  jumpTo(new Date(v - 96 * 3_600_000 + 60_000));
  syncOutreach();
}

function ensureStarted() {
  const v = Date.parse(visitAt(getState().demo.startedAt));
  if (now().getTime() < v - 72 * 3_600_000) jumpTo(new Date(v - 72 * 3_600_000 + 60_000));
  syncOutreach();
}

/**
 * Camila, mid-interview with Maya: wound, pain and "how you are feeling" already answered, so the live
 * segment is about 60 seconds (visit questions, readings, the guided photo, read-back). Returns a fresh
 * single-use link to open in the patient pane.
 */
export function sceneCamilaMid(): string {
  ensureStarted();
  const e = COHORT[0];
  const draft: Answers = { ...CLEAR };
  for (const k of ["can_video", "preference", "family_doctor", "photo_sent"] as const) delete draft[k];
  const at = now().toISOString();
  const first = e.sandboxName.split(" ")[0];
  const turns: AvatarSession["turns"] = [
    { role: "assistant", text: greeting("en", first), at, via: "text" },
    { role: "patient", text: "Sure, let's do it.", at, via: "text" },
    { role: "assistant", text: "Great. First, is any part of your incision open, or are the edges pulling apart?", at, via: "text" },
    { role: "patient", text: "No, it's closed.", at, via: "text" },
    { role: "assistant", text: "Okay, nice and closed. … (wound, pain and how you're feeling: all answered)", at, via: "text" },
    { role: "patient", text: "Pain is about a two now, much better than last week.", at, via: "text" },
    { role: "assistant", text: "Got it, about a two and easing. Now a few quick questions about your visit. Can you send photos and join a video call, on your own or with help from family?", at, via: "text" },
  ];
  update((st) => {
    st.avatarSessions ??= {};
    for (const s of Object.values(st.avatarSessions)) if (s.enrollmentId === e.id && s.phase !== "submitted") s.phase = "ended";
    const id = crypto.randomBytes(18).toString("base64url");
    st.avatarSessions[id] = {
      id,
      cookieHash: "",
      enrollmentId: e.id,
      lang: "en",
      phase: "collecting",
      draft,
      turns,
      redFlagAcknowledged: false,
      greeted: true,
      createdAt: at,
      expiresAt: visitAt(st.demo.startedAt),
      video: null,
      ackIndex: 0,
      photoAttempts: 0,
      turnsSinceComplete: 0,
    };
  });
  return mintAvatarLink(e.id);
}

/**
 * Maya calls Warren, the patient without MyChart (Agent 1's V−24 h call, made by the avatar):
 * closes any earlier conversation of his and returns a fresh single-use link for the full-screen call.
 */
export function sceneMayaWarren(): string {
  ensureStarted();
  const e = COHORT.find((x) => x.mychartUser === null) ?? COHORT[COHORT.length - 1];
  update((st) => {
    for (const s of Object.values(st.avatarSessions ?? {})) if (s.enrollmentId === e.id && s.phase !== "submitted") s.phase = "ended";
  });
  return mintAvatarLink(e.id);
}

/** A completed screening for one demo patient (as if they had used the MyChart form). */
async function seedScreening(enrollmentId: string, answers: Answers, photo: string) {
  ensureStarted();
  const file = savePhotoFromSynthetic(enrollmentId, photo);
  update(() => {
    enrollmentState(enrollmentId).photo = { file, source: "mychart", at: now().toISOString() };
  });
  await recordScreening({ enrollmentId, answers, source: "mychart", actor: { kind: "patient", enrollmentId } });
}

/** Derrick: well, but has retention sutures (OR note) → suture removal closer to home. */
export const sceneDerrick = () => seedScreening("enr-02", { ...CLEAR }, "wound-retention-sutures.jpg");

/** Desiree: redness, cloudy smelly fluid and fever → concern → in-person ACTU. */
export const sceneDesiree = () =>
  seedScreening("enr-03", { ...CLEAR, wound_fluid: "yes", wound_fluid_type: ["cloudy", "smell"], wound_redness: "yes", fever: "yes", pain_score: 5, pain_worse: "yes", photo_sent: "yes" }, "wound-redness-drainage.jpg");

// ---------- Rehearsal backup (E4): save the whole demo state after a good run, restore it on the day ----------

const BACKUP = path.join(DATA_DIR, "backup");

export function backupInfo(): { exists: boolean; at: string | null } {
  try {
    return { exists: true, at: fs.statSync(path.join(BACKUP, "state.json")).mtime.toISOString() };
  } catch {
    return { exists: false, at: null };
  }
}

export function saveBackup(): void {
  fs.rmSync(BACKUP, { recursive: true, force: true });
  fs.mkdirSync(BACKUP, { recursive: true });
  fs.writeFileSync(path.join(BACKUP, "state.json"), JSON.stringify(getState(), null, 2));
  const photos = path.join(DATA_DIR, "photos");
  if (fs.existsSync(photos)) fs.cpSync(photos, path.join(BACKUP, "photos"), { recursive: true });
}

export function restoreBackup(): boolean {
  if (!backupInfo().exists) return false;
  fs.copyFileSync(path.join(BACKUP, "state.json"), path.join(DATA_DIR, "state.json"));
  const photos = path.join(DATA_DIR, "photos");
  fs.rmSync(photos, { recursive: true, force: true });
  if (fs.existsSync(path.join(BACKUP, "photos"))) fs.cpSync(path.join(BACKUP, "photos"), photos, { recursive: true });
  reloadState();
  return true;
}

/** Changes whenever the demo state is written; lets the presenter view refresh the APN pane. */
export function stateVersion(): string {
  try {
    return String(fs.statSync(path.join(DATA_DIR, "state.json")).mtimeMs);
  } catch {
    return "0";
  }
}
