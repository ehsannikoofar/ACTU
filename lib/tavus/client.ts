// Tavus CVI client (docs.tavus.io, verified 2026-11-29): conversations for Agent 3 + minute-usage log.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { config, videoCallSeconds } from "@/lib/config";

const API = "https://tavusapi.com/v2";
const USAGE_FILE = path.join(process.cwd(), "data", "tavus-usage.jsonl");

export class TavusError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function tavus<T>(pathPart: string, init: RequestInit): Promise<T> {
  if (!config.tavus.apiKey) throw new TavusError(0, "TAVUS_API_KEY is not configured");
  const res = await fetch(`${API}${pathPart}`, {
    ...init,
    headers: { "Content-Type": "application/json", "x-api-key": config.tavus.apiKey, ...init.headers },
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text.slice(0, 300);
    try {
      const j = JSON.parse(text) as { error?: string; message?: string };
      msg = j.error ?? j.message ?? msg;
    } catch {
      /* keep raw */
    }
    throw new TavusError(res.status, msg);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

export interface CreatedConversation { conversation_id: string; conversation_url: string; meeting_token?: string; status: string }

/** The opaque marker our LLM endpoint uses to find the avatar session (no PHI). */
export const sessionMarker = (sessionId: string) => `ACTU-SESSION:${sessionId}`;

export function createConversation(params: { sessionId: string; lang: "en" | "fr"; greeting: string }): Promise<CreatedConversation> {
  return tavus<CreatedConversation>("/conversations", {
    method: "POST",
    body: JSON.stringify({
      pal_id: config.tavus.palId,
      face_id: config.tavus.faceId || undefined,
      conversation_name: `ACTU virtual assistant ${params.sessionId.slice(0, 6)}`,
      conversational_context: `${sessionMarker(params.sessionId)}\nThe backend manages the questionnaire state for this session.`,
      custom_greeting: params.greeting,
      require_auth: true,
      ...(config.tavus.testMode ? { test_mode: true } : {}),
      properties: {
        max_call_duration: videoCallSeconds(),
        participant_left_timeout: 20,
        participant_absent_timeout: 90,
        enable_closed_captions: true,
        languages: params.lang === "fr" ? ["fr", "en"] : ["en", "fr"],
      },
    }),
  });
}

/**
 * Make Maya say `text` now, from the server (Tavus "Send App Message" with a conversation.echo
 * interaction, documented at docs.tavus.io › Interaction Events). A 200 means queued, not yet spoken.
 * Used for the early wrap-up when the call's time limit is close (V3.1 item 3).
 */
export function sendEcho(conversationId: string, text: string): Promise<unknown> {
  return tavus(`/conversations/${encodeURIComponent(conversationId)}/send-app-message`, {
    method: "POST",
    body: JSON.stringify({ message_type: "conversation", event_type: "conversation.echo", properties: { modality: "text", text, done: true } }),
  });
}

export function endConversation(conversationId: string): Promise<unknown> {
  return tavus(`/conversations/${encodeURIComponent(conversationId)}/end`, { method: "POST" });
}

export function logUsage(entry: { conversationId: string; startedAt: string; endedAt: string; seconds: number }): void {
  fs.mkdirSync(path.dirname(USAGE_FILE), { recursive: true });
  fs.appendFileSync(USAGE_FILE, JSON.stringify(entry) + "\n");
}

/** Approximate minutes used this calendar month (wall-clock connect→disconnect as measured by the app). */
export function usageThisMonth(): { sessions: number; minutes: number } {
  try {
    const month = new Date().toISOString().slice(0, 7);
    const rows = fs
      .readFileSync(USAGE_FILE, "utf8")
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as { startedAt: string; seconds: number })
      .filter((r) => r.startedAt.startsWith(month));
    // Tavus bills in 6-second increments with a 30-second minimum per conversation.
    const billed = rows.reduce((s, r) => s + Math.max(30, Math.ceil(r.seconds / 6) * 6), 0);
    return { sessions: rows.length, minutes: Math.round((billed / 60) * 10) / 10 };
  } catch {
    return { sessions: 0, minutes: 0 };
  }
}

interface TavusConversationRow { conversation_id: string; status: string; created_at: string; updated_at: string }

/**
 * Minutes used, read from the Tavus account itself (all machines, not just this laptop).
 * Approximate: call length = created → last update; billed in 6-second steps with a 30-second minimum.
 * Counts the current calendar month; the Tavus billing month may start on another day.
 */
export async function accountUsage(): Promise<{ minutes: number; calls: number; since: string } | null> {
  if (!config.tavus.apiKey) return null;
  const since = new Date();
  since.setUTCDate(1);
  since.setUTCHours(0, 0, 0, 0);
  let billed = 0;
  let calls = 0;
  for (let page = 1; page <= 10; page++) {
    const r = await tavus<{ data?: TavusConversationRow[]; total_count?: number }>(`/conversations?limit=100&page=${page}`, { method: "GET" });
    const rows = r.data ?? [];
    for (const c of rows) {
      if (Date.parse(c.created_at) < since.getTime() || c.status !== "ended") continue;
      const secs = Math.max(0, (Date.parse(c.updated_at) - Date.parse(c.created_at)) / 1000);
      if (secs < 2) continue; // ended at once (test mode or failed start): not billed
      billed += Math.max(30, Math.ceil(secs / 6) * 6);
      calls++;
    }
    if (rows.length < 100) break;
  }
  return { minutes: Math.round((billed / 60) * 10) / 10, calls, since: since.toISOString().slice(0, 10) };
}
