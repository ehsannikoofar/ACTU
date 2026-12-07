import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { now, setNow } from "@/lib/clock";
import { COHORT, visitAt } from "@/lib/demo/cohort";
import { requireClinician, sameOrigin } from "@/lib/guards";
import { seedOrNote, syncOutreach } from "@/lib/service";
import { checkMcpTools } from "@/lib/mcp/check";
import { getState, resetState, update } from "@/lib/store";
import { type ScenePatient, backupInfo, featuredPatient, storyCast, restoreBackup, saveBackup, sceneMayaFor, sceneMayaMid, sceneOutreachStart, sceneRedFlags, sceneStart, sceneSutures, stateVersion } from "@/lib/demo/scenes";

// Demo controls: fast-forward the clock, reset, file synthetic OR notes to the sandbox.
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "cross-origin" }, { status: 403 });
  const body = (await req.json()) as { action: string; hoursBeforeVisit?: number; hours?: number; scene?: string; on?: boolean };
  if (body.action === "scene") {
    const scene = String((body as { scene?: string }).scene ?? "");
    let link: string | null = null;
    let patient: ScenePatient | null = null;
    if (scene === "start") {
      sceneStart();
      patient = featuredPatient();
    } else if (scene === "outreach-start") sceneOutreachStart();
    else if (scene === "maya-mid") ({ link, patient } = sceneMayaMid());
    else if (scene === "sutures") patient = await sceneSutures();
    else if (scene === "red-flags") patient = await sceneRedFlags();
    else if (scene === "maya-no-portal") ({ link, patient } = sceneMayaFor());
    else return NextResponse.json({ error: "unknown scene" }, { status: 400 });
    audit({ actor: { kind: "system" }, action: "demo.scene", detail: { scene } });
    return NextResponse.json({ ok: true, link, patient });
  }
  // A Maya link for ANY enrolled patient (demo and acceptance testing).
  if (body.action === "maya-link") {
    const id = String((body as { enrollmentId?: string }).enrollmentId ?? "");
    if (!COHORT.some((e) => e.id === id)) return NextResponse.json({ error: "unknown patient" }, { status: 404 });
    const { link, patient } = sceneMayaFor(id);
    audit({ actor: { kind: "system" }, action: "demo.maya_link", enrollmentId: id });
    return NextResponse.json({ ok: true, link, patient });
  }
  // Fast-forward the demo clock by N hours (Outreach page). The clock only moves forward.
  if (body.action === "advance" && typeof body.hours === "number" && body.hours > 0 && body.hours <= 96) {
    setNow(new Date(now().getTime() + body.hours * 3_600_000));
    syncOutreach();
    audit({ actor: { kind: "system" }, action: "demo.clock.advance", detail: { hours: body.hours } });
    return NextResponse.json({ ok: true, now: now().toISOString() });
  }
  if (body.action === "backup-save") {
    saveBackup();
    audit({ actor: { kind: "system" }, action: "demo.backup_saved" });
    return NextResponse.json({ ok: true, backup: backupInfo() });
  }
  if (body.action === "backup-restore") {
    if (!restoreBackup()) return NextResponse.json({ error: "No backup saved yet." }, { status: 404 });
    audit({ actor: { kind: "system" }, action: "demo.backup_restored" });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "shadow") {
    const on = Boolean((body as { on?: boolean }).on);
    update((st) => {
      st.demo.shadowMode = on;
    });
    audit({ actor: { kind: "system" }, action: "demo.shadow_mode", detail: { on } });
    return NextResponse.json({ ok: true, shadowMode: on });
  }
  if (body.action === "reset") {
    resetState();
    audit({ actor: { kind: "system" }, action: "demo.reset" });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "jump" && typeof body.hoursBeforeVisit === "number" && Math.abs(body.hoursBeforeVisit) <= 200) {
    const v = Date.parse(visitAt(getState().demo.startedAt));
    const target = new Date(v - body.hoursBeforeVisit * 3_600_000 + 60_000);
    if (target.getTime() < now().getTime()) return NextResponse.json({ error: "The demo clock only moves forward. Reset the demo to start over." }, { status: 409 });
    setNow(target);
    syncOutreach();
    audit({ actor: { kind: "system" }, action: "demo.clock.jump", detail: { hoursBeforeVisit: body.hoursBeforeVisit } });
    return NextResponse.json({ ok: true, now: now().toISOString() });
  }
  if (body.action === "seed-or-notes") {
    const g = await requireClinician();
    if (!g.ok) return g.res;
    const results: Record<string, string> = {};
    for (const e of COHORT) results[e.id] = await seedOrNote(e.id);
    return NextResponse.json({ ok: true, results });
  }
  if (body.action === "check-mcp") {
    const g = await requireClinician();
    if (!g.ok) return g.res;
    const results = await checkMcpTools(g.value.fhir, g.value.session?.clinician?.accessToken ?? null);
    audit({ actor: g.value.actor, action: "demo.mcp_check" });
    return NextResponse.json({ ok: true, results });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}

// Presenter view: a version stamp that changes whenever the demo state is written, plus backup status.
export async function GET() {
  return NextResponse.json({ v: stateVersion(), featured: featuredPatient(), cast: storyCast(), backup: backupInfo(), shadowMode: Boolean(getState().demo.shadowMode), now: now().toISOString(), visit: visitAt(getState().demo.startedAt) });
}
