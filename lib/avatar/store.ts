// Agent 3 persistence: entry links, avatar sessions (cookie-bound), simulated MyChart messages.
import "server-only";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { now } from "@/lib/clock";
import { visitAt } from "@/lib/demo/cohort";
import { QUESTIONNAIRE_CANONICAL } from "@/lib/fhir/questionnaire";
import { type AvatarSession, type SimulatedMessage, getState, update } from "@/lib/store";
import { type ConsumeResult, checkToken, hashToken, mintRecord } from "./link-core";

const COOKIE = "actu_av";

/** Creates a single-use avatar link for an enrollment and returns its relative URL (/a/<token>). */
export function mintAvatarLink(enrollmentId: string): string {
  const s = getState();
  const { token, record } = mintRecord({ enrollmentId, questionnaire: QUESTIONNAIRE_CANONICAL, now: now(), visitAt: visitAt(s.demo.startedAt) });
  update((st) => {
    st.avatarLinks ??= {};
    st.avatarLinks[record.tokenHash] = record;
  });
  return `/a/${token}`;
}

export function recordSimulatedMessage(enrollmentId: string, kind: SimulatedMessage["kind"], withAvatar: boolean): void {
  const avatarLink = withAvatar ? mintAvatarLink(enrollmentId) : null;
  update((st) => {
    st.messages ??= {};
    (st.messages[enrollmentId] ??= []).push({ at: now().toISOString(), kind, questionnaireLink: `/patient/${enrollmentId}`, avatarLink });
  });
}

export function messagesFor(enrollmentId: string): SimulatedMessage[] {
  return getState().messages?.[enrollmentId] ?? [];
}

export function activeSessionFor(enrollmentId: string): AvatarSession | null {
  const t = now().getTime();
  return (
    Object.values(getState().avatarSessions ?? {}).find(
      (x) => x.enrollmentId === enrollmentId && x.phase !== "submitted" && x.phase !== "ended" && Date.parse(x.expiresAt) > t,
    ) ?? null
  );
}

/**
 * Consumes a link: marks it used, creates (or resumes) the enrollment's avatar session and binds it to a
 * fresh httpOnly cookie. Route handlers only.
 */
export async function consumeAvatarLink(token: string): Promise<ConsumeResult & { session?: AvatarSession }> {
  const res = checkToken(token, getState().avatarLinks ?? {}, now());
  if (!res.ok) return res;
  const cookieValue = crypto.randomBytes(32).toString("base64url");
  const cookieHash = hashToken(cookieValue);
  const existing = activeSessionFor(res.record.enrollmentId);
  const session: AvatarSession = existing ?? {
    id: crypto.randomBytes(18).toString("base64url"),
    cookieHash,
    enrollmentId: res.record.enrollmentId,
    lang: "en",
    phase: "collecting",
    draft: {},
    turns: [],
    redFlagAcknowledged: false,
    greeted: false,
    createdAt: now().toISOString(),
    expiresAt: res.record.expiresAt,
    video: null,
  };
  update((st) => {
    st.avatarSessions ??= {};
    const s2 = st.avatarSessions[session.id] ?? session;
    s2.cookieHash = cookieHash; // a newer link moves the conversation to this browser
    st.avatarSessions[session.id] = s2;
    const link = st.avatarLinks![res.record.tokenHash];
    link.usedAt = now().toISOString();
    link.sessionId = session.id;
  });
  (await cookies()).set(COOKIE, cookieValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 72,
  });
  return { ...res, session: getState().avatarSessions![session.id] };
}

/** The avatar session bound to this browser's cookie, if valid and not expired. */
export async function currentAvatarSession(): Promise<AvatarSession | null> {
  const v = (await cookies()).get(COOKIE)?.value;
  if (!v) return null;
  const h = hashToken(v);
  const s = Object.values(getState().avatarSessions ?? {}).find((x) => x.cookieHash === h) ?? null;
  if (!s || Date.parse(s.expiresAt) <= now().getTime()) return null;
  return s;
}

export function avatarSessionById(id: string): AvatarSession | null {
  return getState().avatarSessions?.[id] ?? null;
}

export function updateSession(id: string, fn: (s: AvatarSession) => void): AvatarSession {
  return update((st) => {
    const s = st.avatarSessions![id];
    fn(s);
    return s;
  });
}
