import { NextResponse } from "next/server";
import { enrollmentOr404, requirePatient, sameOrigin } from "@/lib/guards";
import { ITEMS, isEnabled, missingItems, normalizeAnswer, type Answers } from "@/lib/pathway/questionnaire";
import { recordScreening, savePhotoFromSynthetic } from "@/lib/service";
import { enrollmentState, update } from "@/lib/store";
import { now } from "@/lib/clock";

// MyChart-style self-report: answers + wound photo, submitted by the signed-in patient.
export async function POST(req: Request, ctx: RouteContext<"/api/patients/[id]/questionnaire">) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "cross-origin" }, { status: 403 });
  const e = enrollmentOr404((await ctx.params).id);
  if (!e.ok) return e.res;
  const g = await requirePatient(e.value);
  if (!g.ok) return g.res;
  const body = (await req.json()) as { answers?: Record<string, unknown>; syntheticPhoto?: string | null };
  const answers: Answers = {};
  for (const item of ITEMS) {
    const raw = body.answers?.[item.id];
    if (raw === undefined || raw === null || raw === "") continue;
    const v = normalizeAnswer(item, raw);
    if (v !== null) answers[item.id] = v;
  }
  // Drop answers to questions that do not apply (e.g. fluid type when no fluid is leaking).
  for (const item of ITEMS) if (!isEnabled(item, answers)) delete answers[item.id];
  if (body.syntheticPhoto) answers.photo_sent = "yes";
  if (answers.photo_sent === "yes" && !body.syntheticPhoto) return NextResponse.json({ error: "Please add a photo, or tell us why you can't." }, { status: 400 });
  if (missingItems(answers).length) return NextResponse.json({ error: "Please answer every required question." }, { status: 400 });
  const at = now().toISOString();
  if (body.syntheticPhoto) {
    const file = savePhotoFromSynthetic(e.value.id, body.syntheticPhoto);
    update(() => {
      const st = enrollmentState(e.value.id);
      st.photo = { file, source: "mychart", at };
      st.photoFollowUp = null;
    });
  } else {
    // Item 5: no photo → the reason is kept and the patient is flagged for nurse follow-up.
    update(() => {
      enrollmentState(e.value.id).photoFollowUp = { kind: "no_photo", detail: String(answers.photo_missing_reason ?? ""), at };
    });
  }
  await recordScreening({ enrollmentId: e.value.id, answers, source: "mychart", actor: { kind: "patient", enrollmentId: e.value.id } });
  return NextResponse.json({ ok: true });
}
