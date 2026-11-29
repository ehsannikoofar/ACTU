// Access check for Agent 3 patient APIs: the browser must hold a valid avatar session cookie.
import "server-only";
import { NextResponse } from "next/server";
import { sameOrigin } from "@/lib/guards";
import type { AvatarSession } from "@/lib/store";
import { currentAvatarSession } from "./store";

export async function requireAvatarSession(req: Request): Promise<{ ok: true; session: AvatarSession } | { ok: false; res: NextResponse }> {
  if (req.method !== "GET" && !sameOrigin(req)) return { ok: false, res: NextResponse.json({ error: "cross-origin" }, { status: 403 }) };
  const session = await currentAvatarSession();
  if (!session) return { ok: false, res: NextResponse.json({ error: "Your link has expired. Please contact the unit." }, { status: 401 }) };
  return { ok: true, session };
}
