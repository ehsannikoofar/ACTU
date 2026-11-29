import { NextResponse } from "next/server";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { publicView } from "@/lib/avatar/service";
import { updateSession } from "@/lib/avatar/store";
import { isLang } from "@/lib/i18n";

// Explicit EN/FR switch from the page; the assistant also follows a spoken/typed request to switch.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { lang?: string };
  if (!isLang(body.lang)) return NextResponse.json({ error: "lang must be en or fr" }, { status: 400 });
  const s = updateSession(g.session.id, (x) => { x.lang = body.lang as "en" | "fr"; });
  return NextResponse.json(publicView(s));
}
