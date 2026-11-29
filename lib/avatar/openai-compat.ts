// Helpers for the OpenAI-compatible /chat/completions endpoint that Tavus calls (custom LLM layer).
// Pure — unit-tested. Tavus requires a streamable (SSE) /chat/completions endpoint (docs: pal/llm).
import crypto from "node:crypto";

export interface ChatMessage { role: string; content: string | { type: string; text?: string }[] | null }

export function contentText(c: ChatMessage["content"]): string {
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => (p.type === "text" ? p.text ?? "" : "")).join(" ");
  return "";
}

/** Finds our opaque session marker (from conversational_context) anywhere in the messages. */
export function extractSessionId(messages: ChatMessage[]): string | null {
  for (const m of messages) {
    const hit = /ACTU-SESSION:([A-Za-z0-9_-]{16,64})/.exec(contentText(m.content));
    if (hit) return hit[1];
  }
  return null;
}

/** The patient's latest utterance, without Tavus perception blocks (Raven observations). */
export function lastUserText(messages: ChatMessage[]): string | null {
  const users = messages.filter((m) => m.role === "user");
  const last = users.at(-1);
  if (!last) return null;
  const text = contentText(last.content).replace(/<user_visual_analysis>[\s\S]*?<\/user_visual_analysis>/g, " ").replace(/\s+/g, " ").trim();
  return text || null;
}

/** Identifies one user turn, so a repeated request for the same turn is answered once. */
export function requestKey(messages: ChatMessage[]): string {
  const users = messages.filter((m) => m.role === "user");
  return crypto.createHash("sha256").update(`${users.length}|${contentText(users.at(-1)?.content ?? "")}`).digest("hex").slice(0, 32);
}

export function bearerMatches(header: string | null, secret: string): boolean {
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7));
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Splits a reply into sentence-sized pieces so the avatar can start speaking sooner. */
export function sentences(text: string): string[] {
  return text.match(/[^.!?…]+[.!?…]+["»”']?\s*|[^.!?…]+$/g)?.map((s) => s) ?? [text];
}

export function sseChunk(id: string, model: string, created: number, delta: Record<string, string>, finish: string | null = null): string {
  return `data: ${JSON.stringify({ id, object: "chat.completion.chunk", created, model, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
}

export function completionJson(id: string, model: string, created: number, text: string) {
  return {
    id,
    object: "chat.completion",
    created,
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}
