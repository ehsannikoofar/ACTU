import { NextResponse } from "next/server";
import { describeApiError } from "@/lib/agents/claude";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { avatarPhoto, publicView } from "@/lib/avatar/service";

export const maxDuration = 60;

// Kory's guided wound photo: a photo taken with the phone camera (data URL, resized in the browser)
// or, for the demo, one of the synthetic images. The photo goes to this app only, never to Tavus.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { image?: string; syntheticPhoto?: string; via?: string };
  const via = body.via === "video" ? "video" : "text";
  try {
    const r = await avatarPhoto(g.session.id, { dataUrl: body.image || undefined, synthetic: body.syntheticPhoto || undefined }, via);
    return NextResponse.json({ reply: r.reply, usable: r.usable, view: publicView(r.session) });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/invalid image|too large|unknown|ENOENT|not asking/i.test(msg)) return NextResponse.json({ error: msg }, { status: 400 });
    return NextResponse.json({ error: describeApiError(e) }, { status: 502 });
  }
}
