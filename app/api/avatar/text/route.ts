import { NextResponse } from "next/server";
import { describeApiError } from "@/lib/agents/claude";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { avatarTurn, publicView } from "@/lib/avatar/service";

export const maxDuration = 60;

// Text mode: one patient message → one assistant reply (same engine as the video avatar).
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { text?: string };
  const text = String(body.text ?? "").trim();
  if (!text) return NextResponse.json({ error: "empty" }, { status: 400 });
  try {
    const r = await avatarTurn(g.session.id, text, "text");
    return NextResponse.json({ ...publicView(r.session), submitted: r.submitted });
  } catch (e) {
    return NextResponse.json({ error: describeApiError(e) }, { status: 502 });
  }
}
