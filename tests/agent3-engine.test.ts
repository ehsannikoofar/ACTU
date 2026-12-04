import { describe, expect, it } from "vitest";
import { type EngineState, type ModelFn, type ModelTurn, MAX_PHOTO_ATTEMPTS, PATIENT_CARD_IDS, applyPhotoCheck, dethank, nextItems, runTurn } from "@/lib/avatar/engine";
import { kbAnswer } from "@/lib/avatar/kb";
import * as M from "@/lib/avatar/messages";
import { cardById } from "@/lib/knowledge/cards";
import { type Answers, isComplete } from "@/lib/pathway/questionnaire";

// Scripted test double for the model: returns the given turn; records how often it was called.
function scripted(turn: Partial<ModelTurn>): ModelFn & { calls: number } {
  const fn = (async () => {
    fn.calls++;
    return { say: "Next question?", updates: [], intent: "answer", language: "en", kb_topic: null, card_id: null, ready_for_photo: false, ...turn } as ModelTurn;
  }) as unknown as ModelFn & { calls: number };
  fn.calls = 0;
  return fn;
}

const PHONE = "613-000-0000";
const start: EngineState = { lang: "en", phase: "collecting", draft: {}, redFlagAcknowledged: false, firstName: "Camila", ackIndex: 0, photoAttempts: 0, turnsSinceComplete: 0 };
/** Every required question answered except the photo (which the photo step answers). */
const answered: Answers = {
  wound_open: "no", wound_fluid: "no", wound_redness: "no", sternum_click: "no",
  pain_score: 2, pain_worse: "no", pain_controlled: "yes",
  fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes",
  has_device: "yes", has_internet: "yes", can_video: "yes", preference: "video", family_doctor: "yes",
};
const lastMissing: Answers = { ...answered };
delete lastMissing.family_doctor;

const run = (state: EngineState, model: ModelFn, text = "…", transcript: { role: "assistant" | "patient"; text: string }[] = []) =>
  runTurn({ state, patientText: text, transcript, model, phone: PHONE });

describe("Maya engine — answers", () => {
  it("stores only valid items and values (numbers, choices, yes/no)", async () => {
    const r = await run(start, scripted({
      updates: [
        { linkId: "fever", value: "no" },
        { linkId: "pain_score", value: "4" },
        { linkId: "made_up", value: "yes" },
        { linkId: "wound_open", value: "maybe" },
        { linkId: "pain_worse", value: "12" },
        { linkId: "photo_sent", value: "yes" }, // only the photo step may answer this
      ],
    }));
    expect(r.state.draft).toEqual({ fever: "no", pain_score: 4 });
    expect(r.reply).toBe("Next question?");
  });

  it("lists the remaining required questions, never the photo question", () => {
    expect(nextItems({})[0]).toBe("wound_open");
    expect(nextItems(answered)).toEqual([]);
    expect(nextItems({ ...answered, wound_fluid: "yes" })).toEqual(["wound_fluid_type"]);
  });
});

describe("Maya engine — sounding human", () => {
  it("acknowledges each new concern with a rotating, fixed sentence (no repeated wording)", async () => {
    const a = await run(start, scripted({ updates: [{ linkId: "wound_fluid", value: "yes" }], say: "What does the fluid look like?" }));
    expect(a.reply).toBe(`${M.concernAck("en", 0)} What does the fluid look like?`);
    const b = await run(a.state, scripted({ updates: [{ linkId: "fever", value: "yes" }] }));
    expect(b.reply.startsWith(M.concernAck("en", 1))).toBe(true);
    expect(M.concernAck("en", 0)).not.toBe(M.concernAck("en", 1));
    // The same concern repeated is not acknowledged twice.
    const c = await run(b.state, scripted({ updates: [{ linkId: "fever", value: "yes" }] }));
    expect(c.reply).toBe("Next question?");
  });

  it("drops an opening thank-you when Maya thanked the patient recently", () => {
    const recent = [{ role: "assistant" as const, text: "Thank you, that helps." }];
    expect(dethank("Thanks for that. Any fever?", recent)).toBe("Any fever?");
    expect(dethank("Thanks for that. Any fever?", [])).toBe("Thanks for that. Any fever?");
  });

  it("greets the patient by first name and discloses it is an AI, not a nurse or doctor", () => {
    expect(M.greeting("en", "Camila")).toMatch(/^Hi Camila, I'm Maya/);
    expect(M.greeting("en", "Camila")).toContain("I'm an AI assistant, not a nurse or a doctor.");
    expect(M.greeting("fr", "Camila")).toContain("pas une infirmière ni un médecin");
    expect(M.greeting("en", "Camila")).toContain("call 911");
  });
});

describe("Maya engine — medical questions use reviewed knowledge only", () => {
  it("reads the reviewed card wording, never the model's medical text", async () => {
    const id = PATIENT_CARD_IDS[0];
    const r = await run(start, scripted({ intent: "medical_question", card_id: id, say: "Shall we continue?" }));
    expect(r.reply).toBe(`${cardById(id)!.patient!.en} ${M.cardClosing("en")} Shall we continue?`);
  });

  it("falls back to the care team when no reviewed card fits (or the id is invented)", async () => {
    for (const card_id of [null, "made-up-card"]) {
      const r = await run(start, scripted({ intent: "medical_question", card_id, say: "Shall we continue?" }));
      expect(r.reply).toBe(`${M.cannotAnswer("en", PHONE)} Shall we continue?`);
    }
  });

  it("clinician-only cards are never offered to patients", () => {
    expect(PATIENT_CARD_IDS).not.toContain("dswi-risk");
    expect(PATIENT_CARD_IDS).not.toContain("postpericardiotomy");
  });

  it("emergency always adds the 911 sentence; KB answers are verbatim", async () => {
    const e = await run(start, scripted({ intent: "emergency", say: "Do you want to continue?" }));
    expect(e.reply).toBe(`${M.emergency("en")} Do you want to continue?`);
    const k = await run(start, scripted({ intent: "kb_question", kb_topic: "who_reviews" }));
    expect(k.reply).toBe(`${kbAnswer("who_reviews", "en", PHONE)} Next question?`);
  });
});

describe("Maya engine — guided wound photo at the end", () => {
  it("moves to the photo step once the questions are done and the model is ready", async () => {
    const r = await run({ ...start, draft: lastMissing }, scripted({ updates: [{ linkId: "family_doctor", value: "yes" }], ready_for_photo: true, say: "MODEL TEXT" }));
    expect(r.state.phase).toBe("photo");
    expect(r.reply).toBe(M.photoIntro("en", "Camila"));
  });

  it("safety valve: moves to the photo after 3 turns even if the model never says it is ready", async () => {
    let s: EngineState = { ...start, draft: answered };
    for (let i = 0; i < 3; i++) s = (await run(s, scripted({}))).state;
    expect(s.phase).toBe("photo");
  });

  it("coaches specific retakes, then accepts a usable photo and reads back", () => {
    const photo: EngineState = { ...start, phase: "photo", draft: answered };
    const first = applyPhotoCheck(photo, { usable: false, issues: ["blurry", "too_dark"] });
    expect(first.done).toBe(false);
    expect(first.reply).toContain("blurry");
    expect(first.reply).toContain("dark");
    const ok = applyPhotoCheck(first.state, { usable: true, issues: [] });
    expect(ok.done).toBe(true);
    expect(ok.state.draft.photo_sent).toBe("yes");
    expect(ok.state.phase).toBe("confirming");
    expect(ok.reply).toBe(`${M.photoAccepted("en")} ${M.summary(ok.state.draft, "en")}`);
  });

  it(`gives up gracefully after ${MAX_PHOTO_ATTEMPTS} unclear photos and records 'no'`, () => {
    let s: EngineState = { ...start, phase: "photo", draft: answered };
    let r = applyPhotoCheck(s, { usable: false, issues: ["glare"] });
    for (let i = 1; i < MAX_PHOTO_ATTEMPTS; i++) r = applyPhotoCheck((s = r.state), { usable: false, issues: ["glare"] });
    expect(r.done).toBe(true);
    expect(r.state.draft.photo_sent).toBe("no");
    expect(r.reply.startsWith(M.photoGaveUp("en"))).toBe(true);
  });

  it("a patient who cannot take a photo moves straight to the read-back", async () => {
    const r = await run({ ...start, phase: "photo", draft: answered }, scripted({ intent: "decline_photo" }));
    expect(r.state.draft.photo_sent).toBe("no");
    expect(r.state.phase).toBe("confirming");
    expect(r.reply).toBe(`${M.photoDeclined("en")} ${M.summary(r.state.draft, "en")}`);
  });
});

describe("Maya engine — read-back and submission", () => {
  const complete: Answers = { ...answered, photo_sent: "yes" };

  it("read-back is code-generated and mentions concerns, pain, preference and the photo", () => {
    const text = M.summary({ ...complete, fever: "yes", pain_score: 6 }, "en");
    expect(text).toContain("fever, chills or night sweats");
    expect(text).toContain("pain at 6 out of 10");
    expect(text).toContain("you'd prefer a follow-up video");
    expect(text).toContain("your photo came through");
    expect(M.summary(complete, "en")).toContain("No problems with your wound or how you're feeling");
  });

  it("submits only after an explicit confirmation with no pending changes", async () => {
    expect(isComplete(complete)).toBe(true);
    const confirming: EngineState = { ...start, phase: "confirming", draft: complete };
    const ok = await run(confirming, scripted({ intent: "confirm_yes" }));
    expect(ok.submitted).toBe(true);
    expect(ok.state.phase).toBe("submitted");
    expect(ok.reply).toBe(M.submitted("en", "Camila"));
    const notYet = await run(confirming, scripted({ intent: "confirm_no", say: "What should I change?" }));
    expect(notYet.submitted).toBe(false);
    expect(notYet.reply).toBe("What should I change?");
  });

  it("a correction during confirmation re-reads the summary instead of submitting", async () => {
    const r = await run({ ...start, phase: "confirming", draft: complete }, scripted({ intent: "correction", updates: [{ linkId: "fever", value: "yes" }] }));
    expect(r.submitted).toBe(false);
    expect(r.reply).toContain(M.summary(r.state.draft, "en"));
  });

  it("after submission, nothing else is stored and the model is not called", async () => {
    const model = scripted({ updates: [{ linkId: "fever", value: "yes" }] });
    const r = await run({ ...start, phase: "submitted", draft: complete }, model);
    expect(model.calls).toBe(0);
    expect(r.reply).toBe(M.alreadySubmitted("en"));
  });

  it("stop keeps the answers and gives the fixed message with the phone number", async () => {
    const r = await run({ ...start, draft: { fever: "no" } }, scripted({ intent: "stop" }));
    expect(r.reply).toBe(M.stopped("en", PHONE));
    expect(r.state.draft).toEqual({ fever: "no" });
  });

  it("switches language when the patient asks", async () => {
    const r = await run(start, scripted({ language: "fr", say: "Bien sûr." }));
    expect(r.state.lang).toBe("fr");
  });
});
