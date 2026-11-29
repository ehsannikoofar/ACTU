import { NextResponse } from "next/server";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { publicView } from "@/lib/avatar/service";

// Polled by the page for live captions/progress (both modes share one server-side transcript).
export async function GET(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  return NextResponse.json(publicView(g.session), { headers: { "Cache-Control": "no-store" } });
}
