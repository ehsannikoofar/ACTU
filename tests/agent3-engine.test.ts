import { describe, expect, it } from "vitest";
import { type EngineState, type ModelFn, type ModelTurn, nextItems, runTurn } from "@/lib/avatar/engine";
import { kbAnswer } from "@/lib/avatar/kb";
import * as M from "@/lib/avatar/messages";
import { ITEMS, type Answers } from "@/lib/pathway/questionnaire";

// Scripted test double for the model: returns the given turn; records what it was asked.
function scripted(turn: Partial<ModelTurn>): ModelFn & { calls: number } {
  const fn = (async () => {
    fn.calls++;
    return { say: "Next question?", updates: [], intent: "answer", language: "en", kb_topic: null, ...turn } as ModelTurn;
  }) as unknown as ModelFn & { calls: number };
  fn.calls = 0;
  return fn;
}

const PHONE = "613-000-0000";
const start: EngineState = { lang: "en", phase: "collecting", draft: {}, redFlagAcknowledged: false };
const allNo: Answers = Object.fromEntries(ITEMS.map((i) => [i.id, i.section === "patient" ? "yes" : "no"]));
const nineAnswered: Answers = { ...allNo };
delete nineAnswered.pt_willing_video_phone;

const run = (state: EngineState, model: ModelFn, text = "…") => runTurn({ state, patientText: text, transcript: [], model, phone: PHONE });

describe("Agent 3 engine — answer handling", () => {
  it("stores only valid linkIds and yes/no answers", async () => {
    const r = await run(start, scripted({ updates: [{ linkId: "sym_fever", answer: "no" }, { linkId: "made_up", answer: "yes" }, { linkId: "wound_opening", answer: "maybe" }] }));
    expect(r.state.draft).toEqual({ sym_fever: "no" });
    expect(r.reply).toBe("Next question?");
  });

  it("lists the remaining questions for the model", () => {
    expect(nextItems({ wound_opening: "no" })[0]).toBe("wound_drainage_redness");
    expect(nextItems(allNo)).toEqual([]);
  });
});

describe("Agent 3 engine — read-back and confirmation", () => {
  it("when the last answer arrives, reads back a code-generated summary instead of the model's text", async () => {
    const r = await run({ ...start, draft: nineAnswered }, scripted({ say: "MODEL TEXT", updates: [{ linkId: "pt_willing_video_phone", answer: "yes" }] }));
    expect(r.state.phase).toBe("confirming");
    expect(r.reply).toBe(M.summary(allNo, "en"));
    expect(r.reply).not.toContain("MODEL TEXT");
    expect(r.submitted).toBe(false);
  });

  it("summary covers every item exactly once", () => {
    const text = M.summary(allNo, "en");
    for (const i of ITEMS) expect(text).toContain(M.itemLabel(i.id, "en"));
  });

  it("submits only after an explicit confirmation with no pending changes", async () => {
    const confirming: EngineState = { ...start, phase: "confirming", draft: allNo };
    const ok = await run(confirming, scripted({ intent: "confirm_yes" }));
    expect(ok.submitted).toBe(true);
    expect(ok.state.phase).toBe("submitted");
    expect(ok.reply).toBe(M.submitted("en"));
    const notYet = await run(confirming, scripted({ intent: "confirm_no", say: "What should I change?" }));
    expect(notYet.submitted).toBe(false);
    expect(notYet.reply).toBe("What should I change?");
  });

  it("a correction during confirmation updates the answer and re-reads the summary", async () => {
    const r = await run({ ...start, phase: "confirming", draft: allNo }, scripted({ intent: "correction", updates: [{ linkId: "pt_internet", answer: "no" }] }));
    expect(r.state.draft.pt_internet).toBe("no");
    expect(r.state.phase).toBe("confirming");
    expect(r.reply).toBe(M.summary({ ...allNo, pt_internet: "no" }, "en"));
    expect(r.submitted).toBe(false);
  });

  it("never submits twice", async () => {
    const model = scripted({ intent: "confirm_yes" });
    const r = await run({ ...start, phase: "submitted", draft: allNo }, model);
    expect(r.submitted).toBe(false);
    expect(r.reply).toBe(M.alreadySubmitted("en"));
    expect(model.calls).toBe(0);
  });
});

describe("Agent 3 engine — safety texts are fixed, not generated", () => {
  it("acknowledges a red flag once, with the fixed sentence", async () => {
    const r1 = await run(start, scripted({ updates: [{ linkId: "wound_drainage_redness", answer: "yes" }] }));
    expect(r1.reply).toBe(`${M.redFlagAck("en")} Next question?`);
    expect(r1.state.redFlagAcknowledged).toBe(true);
    const r2 = await run(r1.state, scripted({ updates: [{ linkId: "sym_fever", answer: "yes" }] }));
    expect(r2.reply).toBe("Next question?");
  });

  it("a 'yes' to a digital-readiness item is not a red flag", async () => {
    const r = await run(start, scripted({ updates: [{ linkId: "pt_internet", answer: "yes" }] }));
    expect(r.reply).not.toContain(M.redFlagAck("en"));
  });

  it("adds the 911 sentence when the patient describes an emergency", async () => {
    const r = await run(start, scripted({ intent: "emergency", say: "Do you want to continue?" }));
    expect(r.reply.startsWith(M.emergency("en"))).toBe(true);
  });

  it("answers KB questions verbatim from the approved knowledge base", async () => {
    const r = await run(start, scripted({ intent: "kb_question", kb_topic: "who_reviews", say: "Now, any fever or chills?" }));
    expect(r.reply).toBe(`${kbAnswer("who_reviews", "en", PHONE)} Now, any fever or chills?`);
  });

  it("defers medical questions to the care team with the contact number", async () => {
    const r = await run(start, scripted({ intent: "medical_question", say: "Shall we continue?" }));
    expect(r.reply).toBe(`${M.cannotAnswer("en", PHONE)} Shall we continue?`);
    expect(r.reply).toContain(PHONE);
  });
});

describe("Agent 3 engine — language and stopping", () => {
  it("switches language when the model reports it, and fixed texts follow", async () => {
    const r = await run({ ...start, draft: nineAnswered }, scripted({ intent: "answer", language: "fr", updates: [{ linkId: "pt_willing_video_phone", answer: "yes" }] }));
    expect(r.state.lang).toBe("fr");
    expect(r.reply).toBe(M.summary(allNo, "fr"));
  });

  it("stop keeps progress and gives the fixed message", async () => {
    const r = await run({ ...start, draft: { sym_fever: "no" } }, scripted({ intent: "stop" }));
    expect(r.state.draft).toEqual({ sym_fever: "no" });
    expect(r.reply).toBe(M.stopped("en", PHONE));
    expect(r.submitted).toBe(false);
  });
});
