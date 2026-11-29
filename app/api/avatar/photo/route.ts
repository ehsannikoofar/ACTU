import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { now } from "@/lib/clock";
import { requireAvatarSession } from "@/lib/avatar/guard";
import { savePhotoFromSynthetic } from "@/lib/service";
import { enrollmentState, update } from "@/lib/store";

// Same synthetic photo picker as the form, so Agent 2 gets a photo for avatar submissions too.
export async function POST(req: Request) {
  const g = await requireAvatarSession(req);
  if (!g.ok) return g.res;
  const body = (await req.json().catch(() => ({}))) as { syntheticPhoto?: string };
  try {
    const file = savePhotoFromSynthetic(g.session.enrollmentId, String(body.syntheticPhoto ?? ""));
    update(() => {
      enrollmentState(g.session.enrollmentId).photo = { file, source: "avatar", at: now().toISOString() };
    });
    audit({ actor: { kind: "patient", enrollmentId: g.session.enrollmentId }, action: "avatar.photo_added", enrollmentId: g.session.enrollmentId });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "unknown photo" }, { status: 400 });
  }
}
