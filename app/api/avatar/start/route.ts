import { NextResponse } from "next/server";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { ensureGreeting, publicView } from "@/lib/avatar/service";
import { avatarSessionById, updateSession } from "@/lib/avatar/store";
import { isLang } from "@/lib/i18n";

// Starts (or resumes) the text conversation in the chosen language: adds the AI-disclosure greeting.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { lang?: string };
  if (isLang(body.lang)) updateSession(g.session.id, (x) => { x.lang = body.lang as "en" | "fr"; });
  const s = avatarSessionById(g.session.id)!;
  const lastAssistant = [...s.turns].reverse().find((t) => t.role === "assistant");
  // Greet on first start; on resume, greet again only if the conversation has gone quiet with a patient turn last.
  if (!s.greeted || !lastAssistant) ensureGreeting(s, "text");
  return NextResponse.json(publicView(avatarSessionById(g.session.id)!));
}
