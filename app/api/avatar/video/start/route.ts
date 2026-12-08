import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { config, videoCallSeconds } from "@/lib/config";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { greeting, resumeGreeting } from "@/lib/avatar/messages";
import { updateSession } from "@/lib/avatar/store";
import { firstNameFor, visitDateFor } from "@/lib/avatar/service";
import { isLang } from "@/lib/i18n";
import { TavusError, createConversation, endConversation, logUsage } from "@/lib/tavus/client";

/** Seconds before the time limit at which Maya starts the closing sequence (at least 60 s, V3.1 item 3). */
const WRAP_UP_SECONDS = 75;

// Starts the Tavus video avatar for this patient's session. Only on an explicit click (saves minutes).
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  if (!(config.tavus.apiKey && config.tavus.palId && config.publicBaseUrl && config.tavus.llmSharedSecret)) {
    return NextResponse.json({ error: "Video is not configured" }, { status: 503 });
  }
  const body = (await req.json().catch(() => ({}))) as { lang?: string };
  const lang = isLang(body.lang) ? body.lang : g.session.lang;
  // Free plan: one concurrent stream — close any previous call from this session first.
  if (g.session.video && !g.session.video.endedAt) {
    await endConversation(g.session.video.conversationId).catch(() => undefined);
  }
  // Tavus calls our LLM endpoint through PUBLIC_BASE_URL (a tunnel to this computer). If that address is
  // not reachable, Tavus would end the call mid-way ("llm_unable_to_reach_base_url"), so check first.
  const reachable = await fetch(`${config.publicBaseUrl}/api/avatar/llm/health`, { cache: "no-store", signal: AbortSignal.timeout(6000) })
    .then((r) => r.ok)
    .catch(() => false);
  if (!reachable) {
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.video_failed", enrollmentId: g.session.enrollmentId, detail: { reason: "llm_url_unreachable" } });
    return NextResponse.json({ error: "llm-unreachable: the video service cannot reach this app right now" }, { status: 503 });
  }
  const name = firstNameFor(g.session.enrollmentId);
  const text = g.session.turns.length ? resumeGreeting(lang, name) : greeting(lang, name, visitDateFor(g.session.enrollmentId));
  try {
    const conv = await createConversation({ sessionId: g.session.id, lang, greeting: text });
    const startedAt = new Date().toISOString(); // real wall-clock time (minutes are billed in real time)
    updateSession(g.session.id, (x) => {
      if (x.video && !x.video.endedAt) logUsage({ conversationId: x.video.conversationId, startedAt: x.video.startedAt, endedAt: startedAt, seconds: Math.round((Date.parse(startedAt) - Date.parse(x.video.startedAt)) / 1000) });
      x.lang = lang;
      x.greeted = true;
      x.video = { conversationId: conv.conversation_id, startedAt, endedAt: null, seconds: null };
      x.wrapUpDone = false;
      x.turns.push({ role: "assistant", text, at: startedAt, via: "video" });
    });
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.video_started", enrollmentId: g.session.enrollmentId });
    return NextResponse.json({ conversationUrl: conv.conversation_url, meetingToken: conv.meeting_token, conversationId: conv.conversation_id, maxSeconds: videoCallSeconds(), wrapUpAtSeconds: WRAP_UP_SECONDS, userName: name ?? "Patient" });
  } catch (e) {
    const status = e instanceof TavusError ? e.status : 0;
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.video_failed", enrollmentId: g.session.enrollmentId, detail: { status } });
    return NextResponse.json({ error: e instanceof Error ? `Tavus ${status}: ${e.message}` : "Tavus error" }, { status: 502 });
  }
}
