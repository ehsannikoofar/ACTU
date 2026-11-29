// Pure link-token logic for Agent 3 entry links (no storage, no framework) — unit-tested.
// The raw token only ever appears in the link itself; storage keeps SHA-256(token).
import crypto from "node:crypto";

export const LINK_MAX_HOURS = 72;

export interface LinkRecord {
  tokenHash: string;
  enrollmentId: string;
  questionnaire: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  sessionId: string | null;
}

export function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token, "utf8").digest("hex");
}

export function newToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

/** Token shape check before any lookup (43 base64url chars for 32 bytes). */
export function looksLikeToken(t: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(t);
}

/** Expiry = the earlier of the follow-up visit and now + 72 h. */
export function linkExpiry(now: Date, visitAt: string): string {
  return new Date(Math.min(Date.parse(visitAt), now.getTime() + LINK_MAX_HOURS * 3_600_000)).toISOString();
}

export function mintRecord(params: { enrollmentId: string; questionnaire: string; now: Date; visitAt: string }): { token: string; record: LinkRecord } {
  const token = newToken();
  return {
    token,
    record: {
      tokenHash: hashToken(token),
      enrollmentId: params.enrollmentId,
      questionnaire: params.questionnaire,
      createdAt: params.now.toISOString(),
      expiresAt: linkExpiry(params.now, params.visitAt),
      usedAt: null,
      sessionId: null,
    },
  };
}

export type ConsumeResult =
  | { ok: true; record: LinkRecord }
  | { ok: false; reason: "invalid" | "unknown" | "expired" | "used" };

/** Validates a presented token. Does not mutate; the caller marks it used. */
export function checkToken(token: string, links: Record<string, LinkRecord>, now: Date): ConsumeResult {
  if (!looksLikeToken(token)) return { ok: false, reason: "invalid" };
  const rec = links[hashToken(token)];
  if (!rec) return { ok: false, reason: "unknown" };
  if (rec.usedAt) return { ok: false, reason: "used" };
  if (Date.parse(rec.expiresAt) <= now.getTime()) return { ok: false, reason: "expired" };
  return { ok: true, record: rec };
}
