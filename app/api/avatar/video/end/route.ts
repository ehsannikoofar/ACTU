import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { updateSession } from "@/lib/avatar/store";
import { endConversation, logUsage } from "@/lib/tavus/client";

// Ends the Tavus call (also used by the automatic fallback) and logs its length for minute tracking.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const v = g.session.video;
  if (!v || v.endedAt) return NextResponse.json({ ok: true });
  // Mark ended atomically first, so concurrent end requests log the call only once.
  const endedAt = new Date().toISOString();
  const seconds = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(v.startedAt)) / 1000));
  let first = false;
  updateSession(g.session.id, (x) => {
    if (x.video && !x.video.endedAt) {
      x.video.endedAt = endedAt;
      x.video.seconds = seconds;
      first = true;
    }
  });
  if (!first) return NextResponse.json({ ok: true });
  await endConversation(v.conversationId).catch(() => undefined);
  logUsage({ conversationId: v.conversationId, startedAt: v.startedAt, endedAt, seconds });
  audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.video_ended", enrollmentId: g.session.enrollmentId, detail: { seconds } });
  return NextResponse.json({ ok: true, seconds });
}
