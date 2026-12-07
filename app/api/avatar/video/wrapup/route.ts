import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { avatarWrapUp, publicView } from "@/lib/avatar/service";
import { sendEcho } from "@/lib/tavus/client";

// The video call's time limit is close (the page calls this with at least 60 s left): Maya starts the
// closing sequence now (read-back, "anything else?"), so the goodbye happens before Tavus ends the call.
// The text is spoken through Tavus from the server; the API key never reaches the browser.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const v = g.session.video;
  if (!v || v.endedAt) return NextResponse.json({ error: "No video call" }, { status: 409 });
  const r = await avatarWrapUp(g.session.id, "video");
  if (!r) return NextResponse.json({ ok: true, alreadyClosing: true, view: publicView(g.session) });
  let spoken = true;
  try {
    await sendEcho(v.conversationId, r.reply);
  } catch (e) {
    spoken = false;
    audit({ actor: { kind: "agent", name: "virtual-assistant" }, action: "avatar.wrap_up_echo_failed", enrollmentId: g.session.enrollmentId, detail: { status: (e as { status?: number }).status ?? 0 } });
  }
  return NextResponse.json({ ok: true, spoken, view: publicView(r.session) });
}
