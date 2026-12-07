// V3.1 item 6: the Maya data path for ANY patient, end to end through the real server modules.
//   link token → patient → Maya session → answers saved every turn → QuestionnaireResponse (avatar tag)
//   → photo on the record → worklist row → CDS input (Suitability Index).
// Runs in a temporary working directory so data/ is never touched. Claude and the photo check are
// replaced by scripted test doubles, so this proves the plumbing, NOT the live model: the acceptance
// run with a real Claude key is scripts/acceptance-maya.mjs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ModelFn, ModelInput, ModelTurn } from "@/lib/avatar/engine";
import type { Answers } from "@/lib/pathway/questionnaire";

const REPO = process.cwd();
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "actu-datapath-"));
fs.symlinkSync(path.join(REPO, "public"), path.join(TMP, "public"));
vi.spyOn(process, "cwd").mockReturnValue(TMP);

vi.mock("server-only", () => ({}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.has(k) ? { name: k, value: jar.get(k)! } : undefined),
    set: (k: string, v: string) => void jar.set(k, v),
  }),
}));

// Modules read process.cwd() when they load, so import them after the spy.
const { COHORT } = await import("@/lib/demo/cohort");
const store = await import("@/lib/store");
const links = await import("@/lib/avatar/store");
const maya = await import("@/lib/avatar/service");
const svc = await import("@/lib/service");
const { stepById } = await import("@/lib/avatar/script");
const { computeSuitability } = await import("@/lib/pathway/suitability");
const { isComplete } = await import("@/lib/pathway/questionnaire");

afterAll(() => {
  vi.restoreAllMocks();
  fs.rmSync(TMP, { recursive: true, force: true });
});

/** Scripted stand-in for Claude: answers whatever Maya just asked; `concerns` are reported, the rest denied. */
function patientModel(concerns: Partial<Answers>): ModelFn {
  return (async (input: ModelInput): Promise<ModelTurn> => {
    const base: ModelTurn = { ack: "Okay.", clarify: null, updates: [], rest_are_fine: false, intent: "answer", language: "en", kb_topic: null, card_id: null };
    if (input.phase === "closing") return { ...base, intent: "nothing_else" };
    const step = input.askedStep ? stepById(input.askedStep) : null;
    if (!step) return base;
    if (step.id === "fluid_type") return { ...base, updates: [{ linkId: "wound_fluid_type", value: String(concerns.wound_fluid_type ?? "clear") }] };
    if (step.id === "preference") return { ...base, updates: [{ linkId: "preference", value: "video" }] };
    const updates = step.items.filter((id) => concerns[id] !== undefined).map((id) => ({ linkId: id, value: String(concerns[id]) }));
    return { ...base, updates, rest_are_fine: true };
  }) as ModelFn;
}
const clearPhoto = async () => ({ usable: true, issues: [] });

/** Open the patient's single-use link (as the browser would) and run a whole text-mode interview. */
async function interview(enrollmentId: string, concerns: Partial<Answers>, photo: string) {
  const url = links.mintAvatarLink(enrollmentId);
  const opened = await links.consumeAvatarLink(url.split("/").pop()!);
  expect(opened.ok).toBe(true);
  const session = opened.session!;
  expect(session.enrollmentId).toBe(enrollmentId); // token → the right patient
  expect((await links.currentAvatarSession())?.id).toBe(session.id); // cookie → the right session
  maya.ensureGreeting(session, "text");
  const model = patientModel(concerns);
  let progressSeen = false;
  for (let i = 0; i < 40; i++) {
    const s = links.avatarSessionById(session.id)!;
    if (s.phase === "submitted") break;
    if (s.phase === "photo") {
      await maya.avatarPhoto(session.id, { synthetic: photo }, "text", clearPhoto);
      continue;
    }
    await maya.avatarTurn(session.id, "No", "text", model);
    // Saved after EVERY turn: what is in the session draft is already on the patient's record (on disk).
    const after = links.avatarSessionById(session.id)!;
    if (after.phase !== "submitted" && Object.keys(after.draft).length) {
      expect(store.savedEnrollment(enrollmentId)?.answersInProgress?.answers).toEqual(after.draft);
      progressSeen = true;
    }
  }
  expect(progressSeen).toBe(true);
  return links.avatarSessionById(session.id)!;
}

// Patients chosen by attribute, never by a hard-coded ID: the one without a patient portal (Warren
// McGinnis in the sandbox cohort, named in the brief's acceptance test) plus two portal users.
const noPortal = COHORT.find((e) => e.mychartUser === null)!;
const others = COHORT.filter((e) => e.mychartUser !== null).slice(0, 2);
const CASES: { e: (typeof COHORT)[number]; concerns: Partial<Answers>; expectConcern: boolean }[] = [
  { e: noPortal, concerns: {}, expectConcern: false },
  { e: others[0], concerns: { wound_fluid: "yes", wound_fluid_type: "cloudy", fever: "yes" }, expectConcern: true },
  { e: others[1], concerns: { weight_gain: "yes" }, expectConcern: true },
];

describe("V3.1 item 6 — Maya answers reach the worklist and CDS for any patient", () => {
  beforeAll(() => {
    store.resetState();
    links; // the demo clock starts now, the visit is 80 h away: links are valid
  });

  it("the cohort has a no-portal patient and two portal patients to test", () => {
    expect(noPortal.sandboxName).toBe("Warren McGinnis");
    expect(others).toHaveLength(2);
  });

  for (const c of CASES) {
    it(`${c.e.sandboxName}: avatar answers, QR tag, photo, worklist row and CDS input`, async () => {
      const s = await interview(c.e.id, c.concerns, c.e.suggestedPhoto);
      expect(s.phase).toBe("submitted");

      // Stored on disk, tagged as avatar, progress cleared.
      const disk = store.savedEnrollment(c.e.id)!;
      expect(disk.answersSource).toBe("avatar");
      expect(isComplete(disk.answers!)).toBe(true);
      for (const [k, v] of Object.entries(c.concerns)) expect([disk.answers![k as keyof Answers]].flat()).toEqual([v].flat());
      expect(disk.answersInProgress ?? null).toBeNull();
      const qr = disk.questionnaireResponse as { subject: { reference: string }; meta: { tag: { code: string }[] } };
      expect(qr.meta.tag[0].code).toBe("avatar");
      expect(qr.subject.reference).toBe(`Patient/${c.e.fhirPatientId}`);

      // The photo is on the record and the file exists.
      expect(disk.photo?.source).toBe("avatar");
      expect(fs.existsSync(path.join(store.PHOTO_DIR, disk.photo!.file))).toBe(true);
      expect(disk.photoFollowUp ?? null).toBeNull();

      // Worklist row for this patient shows the answers.
      const { rows } = await svc.worklist();
      const row = rows.find((r) => r.enrollment.id === c.e.id)!;
      expect(row.state.answersSource).toBe("avatar");
      expect(row.state.answers).toEqual(disk.answers);

      // CDS input: the deterministic index consumes exactly these answers.
      const cds = computeSuitability({ answers: row.state.answers!, photo: { usable: true, findings: noFindings() }, closure: "absorbable", orNoteFound: true, glycemia: null });
      expect(cds.keyQuestions.concern).toBe(c.expectConcern ? "yes" : "no");
      expect(cds.options.length).toBeGreaterThan(0);
    });
  }

  it("no answers from one patient leak into another patient's record", () => {
    const fluid = CASES[1];
    for (const c of CASES.filter((x) => x !== fluid)) expect(store.savedEnrollment(c.e.id)?.answers?.wound_fluid).toBe("no");
  });

  it("two overlapping turns for the same session both keep their answers (session lock)", async () => {
    const e = COHORT.find((x) => !CASES.some((c) => c.e.id === x.id)) ?? noPortal;
    store.update((st) => {
      st.enrollments[e.id] = store.emptyEnrollment();
    });
    const url = links.mintAvatarLink(e.id);
    const { session } = await links.consumeAvatarLink(url.split("/").pop()!);
    maya.ensureGreeting(session!, "video");
    await maya.avatarTurn(session!.id, "Ready", "video", patientModel({})); // Maya now asks the first question
    // Two turns arrive together: a slow one recording the incision, a fast one recording fever. Without
    // the lock the slow one saved from a stale snapshot and wiped the fever answer.
    const said = (linkId: string, ms: number): ModelFn =>
      (async () => {
        await new Promise((r) => setTimeout(r, ms));
        return { ack: "Okay.", clarify: null, updates: [{ linkId, value: "no" }], rest_are_fine: false, intent: "answer", language: "en", kb_topic: null, card_id: null };
      }) as ModelFn;
    await Promise.all([
      maya.avatarTurn(session!.id, "It's not open", "video", said("wound_open", 40)),
      maya.avatarTurn(session!.id, "No fever", "video", said("fever", 0)),
    ]);
    const draft = links.avatarSessionById(session!.id)!.draft;
    expect(draft.wound_open).toBe("no");
    expect(draft.fever).toBe("no");
    expect(store.savedEnrollment(e.id)?.answersInProgress?.answers).toEqual(draft);
  });

  it("a save that does not reach disk is reported, never silent", () => {
    const e = noPortal;
    const audit = path.join(TMP, "data", "audit.jsonl");
    const before = fs.readFileSync(audit, "utf8").split("\n").length;
    expect(() =>
      svc.saveAndVerify(e.id, "test", () => undefined, () => false),
    ).toThrow(svc.SaveError);
    const lines = fs.readFileSync(audit, "utf8").trim().split("\n");
    expect(lines.length).toBeGreaterThanOrEqual(before);
    expect(JSON.parse(lines[lines.length - 1])).toMatchObject({ action: "store.save_failed", enrollmentId: e.id, detail: { what: "test" } });
  });
});

function noFindings() {
  const f = { present: false, confidence: 0.9, evidence: "" };
  return { incision_opening: f, drainage: f, spreading_redness: f, protruding_suture_or_wire: f };
}
