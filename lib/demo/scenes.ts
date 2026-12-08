// One-click demo scenes for the presenter (V3 · E1) and the rehearsal backup (V3 · E4).
// Everything here is synthetic demo data; it only prepares states the real flows also produce.
import "server-only";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { mintAvatarLink } from "@/lib/avatar/store";
import { greeting } from "@/lib/avatar/messages";
import { stepById, stepQuestion } from "@/lib/avatar/script";
import { now, setNow as jumpTo } from "@/lib/clock";
import { COHORT, type Enrollment, visitAt } from "@/lib/demo/cohort";
import type { Answers } from "@/lib/pathway/questionnaire";
import { recordScreening, savePhotoFromSynthetic, syncOutreach } from "@/lib/service";
import { type AvatarSession, enrollmentState, getState, reloadState, resetState, update } from "@/lib/store";

// Own copy of the data folder path (importing it from the store creates an import cycle at load time).
const DATA_DIR = path.join(process.cwd(), "data");

export type SceneId = "start" | "outreach-start" | "maya-mid" | "sutures" | "red-flags" | "maya-no-portal";

/** A demo patient as the presenter page needs it: the enrollment id and the synthetic sandbox name. */
export interface ScenePatient {
  id: string;
  name: string;
  /** Synthetic story details for the presenter's narration. */
  days: number;
  km: number;
  procedure: string;
}

// Scenes choose their patient from the cohort by what the scene needs (MyChart or not, the synthetic
// photo that shows sutures or red flags), never by a fixed id or name (V3.1 item 6).
function pick(pred: (e: Enrollment) => boolean, what: string): Enrollment {
  const e = COHORT.find(pred);
  if (!e) throw new Error(`No demo patient fits this scene (${what}).`);
  return e;
}
const asScene = (e: Enrollment): ScenePatient => ({ id: e.id, name: e.sandboxName, days: e.procedure.offsetDaysBeforeVisit, km: e.distanceKm, procedure: e.procedure.code });

/** The story's lead patient: the first one with a MyChart account. */
export const featuredPatient = (): ScenePatient => asScene(pick((e) => e.mychartUser !== null, "has MyChart"));

/** Who plays each part of the presenter's story (derived from the cohort, for the narration). */
export function storyCast(): Record<"lead" | "sutures" | "redFlags" | "noPortal", ScenePatient | null> {
  const opt = (f: (e: Enrollment) => boolean) => {
    const e = COHORT.find(f);
    return e ? asScene(e) : null;
  };
  return {
    lead: opt((e) => e.mychartUser !== null),
    sutures: opt((e) => e.suggestedPhoto === "wound-retention-sutures.jpg"),
    redFlags: opt((e) => e.suggestedPhoto === "wound-redness-drainage.jpg"),
    noPortal: opt((e) => e.mychartUser === null),
  };
}

const CLEAR: Answers = {
  wound_open: "no", wound_fluid: "no", wound_redness: "no", sternum_click: "no", photo_sent: "yes",
  pain_worse: "no", pain_controlled: "yes",
  fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes", weight_gain: "no",
  has_device: "yes", has_internet: "yes", can_video: "yes", preference: "video",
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
 * The lead patient, mid-interview with Maya: incision and "how you are feeling" already answered, so the live
 * segment is about 60 seconds (visit questions, the guided photo, the closing sequence). Returns a fresh
 * single-use link to open in the patient pane.
 */
export function sceneMayaMid(): { link: string; patient: ScenePatient } {
  ensureStarted();
  const e = pick((x) => x.mychartUser !== null, "has MyChart");
  const draft: Answers = { ...CLEAR };
  for (const k of ["has_device", "has_internet", "can_video", "preference", "photo_sent"] as const) delete draft[k];
  const at = now().toISOString();
  const first = e.sandboxName.split(" ")[0];
  const turns: AvatarSession["turns"] = [
    { role: "assistant", text: greeting("en", first, visitAt(getState().demo.startedAt)), at, via: "text" },
    { role: "patient", text: "Sure, let's do it.", at, via: "text" },
    { role: "assistant", text: stepQuestion(stepById("wound"), {}, "en"), at, via: "text" },
    { role: "patient", text: "No, it's all closed and dry.", at, via: "text" },
    { role: "assistant", text: "… (incision and how you're feeling: all answered)", at, via: "text" },
    { role: "patient", text: "No weight gain, I check every morning.", at, via: "text" },
    { role: "assistant", text: `Good to hear. ${stepQuestion(stepById("video"), draft, "en")}`, at, via: "text" },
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
      askedStep: "video",
    };
  });
  return { link: mintAvatarLink(e.id), patient: asScene(e) };
}

/**
 * Maya calls a patient (by default the one without MyChart: Agent 1's V−24 h call, made by the avatar):
 * closes any earlier unfinished conversation of theirs and returns a fresh single-use link.
 * Works for ANY enrolled patient (V3.1 item 6).
 */
export function sceneMayaFor(enrollmentId?: string): { link: string; patient: ScenePatient } {
  ensureStarted();
  const e = enrollmentId ? pick((x) => x.id === enrollmentId, "unknown patient") : pick((x) => x.mychartUser === null, "no MyChart");
  update((st) => {
    for (const s of Object.values(st.avatarSessions ?? {})) if (s.enrollmentId === e.id && s.phase !== "submitted") s.phase = "ended";
  });
  return { link: mintAvatarLink(e.id), patient: asScene(e) };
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

/** Contrast 1: well, but has retention sutures (OR note + photo) → suture removal closer to home. */
export async function sceneSutures(): Promise<ScenePatient> {
  const e = pick((x) => x.suggestedPhoto === "wound-retention-sutures.jpg", "sutures photo");
  await seedScreening(e.id, { ...CLEAR }, e.suggestedPhoto);
  return asScene(e);
}

/** Contrast 2: redness, cloudy smelly fluid and fever → concern → in-person ACTU. */
export async function sceneRedFlags(): Promise<ScenePatient> {
  const e = pick((x) => x.suggestedPhoto === "wound-redness-drainage.jpg", "red-flag photo");
  await seedScreening(e.id, { ...CLEAR, wound_fluid: "yes", wound_fluid_type: ["cloudy", "smell"], wound_redness: "yes", fever: "yes", pain_worse: "yes", photo_sent: "yes" }, e.suggestedPhoto);
  return asScene(e);
}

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
