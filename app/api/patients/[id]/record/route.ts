import fs from "node:fs";
import path from "node:path";
import { NextResponse } from "next/server";
import { enrollmentOr404, requireClinician } from "@/lib/guards";
import { worklist } from "@/lib/service";
import { PHOTO_DIR } from "@/lib/store";

// V3.1 item 6: what the worklist holds for one patient (clinician only), read back for the acceptance
// check. Comes from the same worklist rows the APN sees, so it proves the answers reached the worklist.
export async function GET(_req: Request, ctx: RouteContext<"/api/patients/[id]/record">) {
  const e = enrollmentOr404((await ctx.params).id);
  if (!e.ok) return e.res;
  const g = await requireClinician();
  if (!g.ok) return g.res;
  const { rows } = await worklist();
  const row = rows.find((r) => r.enrollment.id === e.value.id);
  if (!row) return NextResponse.json({ error: "not on the worklist" }, { status: 404 });
  const st = row.state;
  const qr = st.questionnaireResponse as { meta?: { tag?: { code?: string }[] }; authored?: string } | null | undefined;
  return NextResponse.json(
    {
      enrollmentId: e.value.id,
      stage: row.status.stage,
      answersSource: st.answersSource ?? null,
      answers: st.answers ?? null,
      inProgress: st.answersInProgress ? { source: st.answersInProgress.source, count: Object.keys(st.answersInProgress.answers).length } : null,
      questionnaireResponse: qr ? { channel: qr.meta?.tag?.[0]?.code ?? null, authored: qr.authored ?? null } : null,
      photo: st.photo ? { source: st.photo.source, onDisk: fs.existsSync(path.join(PHOTO_DIR, path.basename(st.photo.file))) } : null,
      photoFollowUp: st.photoFollowUp ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
