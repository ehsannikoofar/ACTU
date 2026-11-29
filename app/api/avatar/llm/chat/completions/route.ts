import crypto from "node:crypto";
import { audit } from "@/lib/audit";
import { config } from "@/lib/config";
import { describeApiError } from "@/lib/agents/claude";
import { avatarTurn } from "@/lib/avatar/service";
import { avatarSessionById, updateSession } from "@/lib/avatar/store";
import { alreadySubmitted } from "@/lib/avatar/messages";
import { type ChatMessage, bearerMatches, completionJson, extractSessionId, lastUserText, requestKey, sentences, sseChunk } from "@/lib/avatar/openai-compat";

export const maxDuration = 60;

// OpenAI-compatible endpoint called by Tavus (the PAL's custom LLM: base_url = {PUBLIC_BASE_URL}/api/avatar/llm).
// Tavus does voice, STT and turn-taking; this wraps Claude + the questionnaire engine for the patient's session.
export async function POST(req: Request) {
  if (!config.tavus.llmSharedSecret) return new Response("not configured", { status: 503 });
  if (!bearerMatches(req.headers.get("authorization"), config.tavus.llmSharedSecret)) return new Response("unauthorized", { status: 401 });

  const body = (await req.json().catch(() => null)) as { model?: string; messages?: ChatMessage[]; stream?: boolean } | null;
  const messages = Array.isArray(body?.messages) ? body!.messages : [];
  const model = body?.model ?? "actu-claude";
  const id = `chatcmpl-${crypto.randomBytes(8).toString("hex")}`;
  const created = Math.floor(Date.now() / 1000);

  const reply = await (async (): Promise<string> => {
    const sessionId = extractSessionId(messages);
    const s = sessionId ? avatarSessionById(sessionId) : null;
    if (!s || Date.parse(s.expiresAt) <= Date.now() - 6 * 3_600_000) {
      console.warn("[avatar llm] request without a valid session marker"); // no content logged
      return "Sorry, I can't continue this conversation here. Please use the text chat on the page.";
    }
    if (s.phase === "submitted" || s.phase === "ended") return alreadySubmitted(s.lang);
    const text = lastUserText(messages);
    if (!text) return s.lang === "fr" ? "Je vous écoute." : "I'm listening.";
    const key = requestKey(messages);
    if (s.lastLlmRequestKey === key && s.lastReply) return s.lastReply; // same turn requested again
    try {
      const r = await avatarTurn(s.id, text, "video");
      updateSession(s.id, (x) => {
        x.lastLlmRequestKey = key;
        x.lastReply = r.reply;
      });
      return r.reply;
    } catch (e) {
      audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.llm_error", enrollmentId: s.enrollmentId, detail: { error: describeApiError(e).slice(0, 80) } });
      return s.lang === "fr"
        ? "Désolé, j'ai un petit problème technique. Vous pouvez continuer en écrivant dans la zone de texte de la page."
        : "Sorry, I'm having a technical problem. You can continue by typing in the chat box on the page.";
    }
  })();

  if (body?.stream === false) return Response.json(completionJson(id, model, created, reply));

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    start(c) {
      c.enqueue(enc.encode(sseChunk(id, model, created, { role: "assistant" })));
      for (const part of sentences(reply)) c.enqueue(enc.encode(sseChunk(id, model, created, { content: part })));
      c.enqueue(enc.encode(sseChunk(id, model, created, {}, "stop")));
      c.enqueue(enc.encode("data: [DONE]\n\n"));
      c.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" } });
}
