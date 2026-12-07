#!/usr/bin/env node
// V3.1 item 6 acceptance test (text mode), against a RUNNING app with a real Claude key:
//   Warren McGinnis (no patient portal) + 2 other sandbox patients, each: open Maya's single-use link,
//   answer her questions in text, send the synthetic wound photo, finish the closing, then check the
//   worklist record (answers tagged "avatar", QuestionnaireResponse tag, photo) and run the CDS brief.
//
//   npm run acceptance:maya                         # app at http://localhost:3000, DATA_SOURCE=offline
//   ACTU_URL=https://… ACTU_CLINICIAN_COOKIE='…' npm run acceptance:maya   # Epic mode: signed-in clinician cookie
//
// Synthetic sandbox data only. Prints IDs, phases and results; never prints tokens or cookies.
// Each patient's Maya answers replace any earlier answers for that patient (demo data).

const BASE = (process.env.ACTU_URL ?? "http://localhost:3000").replace(/\/$/, "");
const CLINICIAN = process.env.ACTU_CLINICIAN_COOKIE ?? "";
const MAX_TURNS = 30;

/** What each simulated patient says. Only the answers differ; the questions come from Maya. */
const PERSONAS = {
  noPortal: { label: "all clear", concerns: {} },
  sutures: { label: "weight gain", concerns: { weight: "Yes, I've put on about two kilos this week." } },
  redFlags: { label: "fluid + fever", concerns: { wound: "It's leaking a bit of fluid, but it isn't open or red.", fluid_type: "It's cloudy and yellowish.", feeling: "I've had a fever since yesterday, but no breathing trouble or chest pain." } },
};

/** The patient's reply to Maya's last message (keyed on the fixed question wording). */
function answer(last, concerns) {
  const t = last.toLowerCase();
  const say = (step, fallback) => concerns[step] ?? fallback;
  if (t.includes("anything else")) return "No, that's everything. Thank you.";
  if (t.includes("what does the fluid look like")) return say("fluid_type", "It's clear.");
  if (t.includes("incision") && (t.includes("open") || t.includes("redder"))) return say("wound", "No, it looks fine. Not open, no fluid, no redness.");
  if (t.includes("breastbone")) return say("sternum", "No, nothing like that.");
  if (t.includes("fever")) return say("feeling", "No, none of those.");
  if (t.includes("nausea")) return say("feeling2", "No, I'm eating fine and the pain is controlled.");
  if (t.includes("medicines")) return say("meds", "Yes, every day as prescribed.");
  if (t.includes("gained")) return say("weight", "No, my weight is steady.");
  if (t.includes("video call from home")) return say("video", "Yes, I can do a video call.");
  if (t.includes("prefer")) return say("preference", "Video, please.");
  if (t.includes("ready")) return "Yes, I'm ready.";
  return "Sorry, could you repeat the question?";
}

class Client {
  cookies = new Map();
  async req(path, init = {}) {
    const headers = { ...(init.headers ?? {}) };
    const jar = [...this.cookies].map(([k, v]) => `${k}=${v}`);
    if (CLINICIAN) jar.push(CLINICIAN);
    if (jar.length) headers.cookie = jar.join("; ");
    if (init.json !== undefined) {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(init.json);
    }
    const res = await fetch(BASE + path, { ...init, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      this.cookies.set(kv.slice(0, i), kv.slice(i + 1));
    }
    return res;
  }
  async json(path, init) {
    const res = await this.req(path, init);
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} → ${res.status} ${body.error ?? ""}`.trim());
    return body;
  }
}

async function interview(patient, persona) {
  const c = new Client();
  const { link } = await c.json("/api/demo", { method: "POST", json: { action: "maya-link", enrollmentId: patient.id } });
  const open = await c.req(link);
  if (open.status !== 303 || !String(open.headers.get("location")).includes("/assistant")) throw new Error(`link rejected (${open.status} → ${open.headers.get("location")})`);
  let view = await c.json("/api/avatar/start", { method: "POST", json: { lang: "en" } });
  const t0 = Date.now();
  let turns = 0;
  let photos = 0;
  const longest = { sentences: 0, text: "" };
  while (view.phase !== "submitted" && turns < MAX_TURNS) {
    turns++;
    if (view.phase === "photo") {
      photos++;
      // The photo endpoint returns { reply, usable, view }: the conversation is in `view`.
      const shot = await c.json("/api/avatar/photo", { method: "POST", json: { syntheticPhoto: patient.photo, via: "text" } });
      if (!shot.view?.turns) throw new Error("photo step returned no conversation view");
      view = shot.view;
      continue;
    }
    const last = [...view.turns].reverse().find((x) => x.role === "assistant")?.text ?? "";
    view = await c.json("/api/avatar/text", { method: "POST", json: { text: answer(last, persona.concerns) } });
    const reply = [...view.turns].reverse().find((x) => x.role === "assistant")?.text ?? "";
    const n = reply.split(/(?<=[.!?])\s+/).filter(Boolean).length;
    if (n > longest.sentences) Object.assign(longest, { sentences: n, text: reply });
  }
  return { phase: view.phase, turns, photos, seconds: Math.round((Date.now() - t0) / 1000), longest, transcript: view.turns };
}

async function runCds(c, id) {
  const res = await c.req(`/api/patients/${id}/assistant`, { method: "POST" });
  if (!res.ok) throw new Error(`CDS → ${res.status} ${(await res.text()).slice(0, 120)}`);
  const text = await res.text();
  const events = text.split("\n\n").map((b) => b.replace(/^data: /, "")).filter(Boolean).map((b) => { try { return JSON.parse(b); } catch { return null; } }).filter(Boolean);
  const err = events.find((e) => e.type === "error");
  if (err) throw new Error(`CDS error: ${err.message ?? JSON.stringify(err).slice(0, 120)}`);
  const r = events.find((e) => e.type === "result")?.result;
  if (!r) throw new Error("CDS returned no result");
  return { score: r.suitability.score, concern: r.suitability.keyQuestions.concern, sutures: r.suitability.keyQuestions.sutures, suggested: r.suitability.options[0], apnAttention: r.suitability.apnAttention, photoUsable: r.photo?.usable ?? null };
}

async function main() {
  const c = new Client();
  const demo = await c.json("/api/demo");
  const status = await c.json("/api/status");
  const claude = status.services?.find?.((s) => /claude/i.test(s.name ?? s.id ?? ""));
  console.log(`ACTU Maya acceptance (text mode) — ${BASE}`);
  if (claude) console.log(`Claude: ${claude.state} (${claude.light})`);
  if (claude?.light === "red" && !process.argv.includes("--force")) {
    console.error("The app's Claude key is not working, so Maya can't run. This test needs a real ANTHROPIC_API_KEY in the app's .env.");
    process.exit(2);
  }
  const cast = demo.cast;
  const photos = { noPortal: "wound-healing.jpg", sutures: "wound-retention-sutures.jpg", redFlags: "wound-redness-drainage.jpg" };
  const picks = Object.entries(PERSONAS).map(([role, persona]) => ({ role, persona, patient: cast[role] && { ...cast[role], photo: photos[role] } }));
  if (picks.some((p) => !p.patient) || new Set(picks.map((p) => p.patient.id)).size !== picks.length) throw new Error("need three different cohort patients");

  const results = [];
  for (const { role, persona, patient } of picks) {
    const row = { patient: patient.name, id: patient.id, persona: persona.label, pass: false, checks: {}, error: null };
    process.stdout.write(`\n▶ ${patient.name} (${patient.id}, ${persona.label}) … `);
    try {
      const iv = await interview(patient, persona);
      row.interview = { phase: iv.phase, patientTurns: iv.turns, photoAttempts: iv.photos, wallSeconds: iv.seconds, maxSentencesPerReply: iv.longest.sentences };
      const rec = await c.json(`/api/patients/${patient.id}/record`);
      row.record = rec;
      row.cds = await runCds(c, patient.id);
      const expectConcern = role !== "noPortal";
      Object.assign(row.checks, {
        submitted: iv.phase === "submitted",
        answersTaggedAvatar: rec.answersSource === "avatar",
        qrTaggedAvatar: rec.questionnaireResponse?.channel === "avatar",
        progressCleared: rec.inProgress === null,
        photoInRecord: rec.photo?.source === "avatar" && rec.photo.onDisk === true,
        cdsRecommendation: Boolean(row.cds.suggested),
        cdsConcernMatches: row.cds.concern === (expectConcern ? "yes" : "no"),
      });
      row.pass = Object.values(row.checks).every(Boolean);
      console.log(row.pass ? "PASS" : "FAIL");
    } catch (e) {
      row.error = e instanceof Error ? e.message : String(e);
      console.log(`ERROR: ${row.error}`);
    }
    results.push(row);
  }

  console.log("\nResults per patient");
  for (const r of results) {
    console.log(`\n${r.pass ? "✔" : "✘"} ${r.patient} (${r.id}) — ${r.persona}`);
    if (r.error) console.log(`  error: ${r.error}`);
    if (r.interview) console.log(`  interview: ${JSON.stringify(r.interview)}`);
    if (r.record) console.log(`  record: source=${r.record.answersSource} qr=${r.record.questionnaireResponse?.channel} photo=${JSON.stringify(r.record.photo)} followUp=${r.record.photoFollowUp?.kind ?? "none"}`);
    if (r.cds) console.log(`  CDS: ${JSON.stringify(r.cds)}`);
    for (const [k, v] of Object.entries(r.checks)) console.log(`  ${v ? "✔" : "✘"} ${k}`);
  }
  const passed = results.filter((r) => r.pass).length;
  console.log(`\n${passed}/${results.length} patients passed.`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});
