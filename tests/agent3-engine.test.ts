import { describe, expect, it } from "vitest";
import {
  type EngineState,
  type ModelFn,
  type ModelInput,
  type ModelTurn,
  ACK_MAX_WORDS,
  MAX_PHOTO_ATTEMPTS,
  PATIENT_CARD_IDS,
  applyPhotoCheck,
  capSentence,
  dethank,
  forceClosing,
  initialState,
  runTurn,
} from "@/lib/avatar/engine";
import { kbAnswer } from "@/lib/avatar/kb";
import * as M from "@/lib/avatar/messages";
import { STEPS, nextStep, stepById, stepQuestion } from "@/lib/avatar/script";
import { cardById } from "@/lib/knowledge/cards";
import { type Answers, ITEMS, PHOTO_ITEMS, isComplete } from "@/lib/pathway/questionnaire";

// Scripted test double for the model: returns the given turn; records how often it was called.
function scripted(turn: Partial<ModelTurn> | ((i: ModelInput) => Partial<ModelTurn>)): ModelFn & { calls: number } {
  const fn = (async (input: ModelInput) => {
    fn.calls++;
    const t = typeof turn === "function" ? turn(input) : turn;
    return { ack: "Okay.", clarify: null, updates: [], rest_are_fine: false, intent: "answer", language: "en", kb_topic: null, card_id: null, ...t } as ModelTurn;
  }) as unknown as ModelFn & { calls: number };
  fn.calls = 0;
  return fn;
}

const PHONE = "613-000-0000";
const start: EngineState = initialState("en", "Camila");
/** Every required question answered except the photo (which the photo step answers). */
const answered: Answers = {
  wound_open: "no", wound_fluid: "no", wound_redness: "no", sternum_click: "no",
  pain_worse: "no", pain_controlled: "yes",
  fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes", weight_gain: "no",
  has_device: "yes", has_internet: "yes", can_video: "yes", preference: "video",
};

const run = (state: EngineState, model: ModelFn, text = "…", mode: "text" | "video" = "text") =>
  runTurn({ state, patientText: text, transcript: [], model, phone: PHONE, mode });

const sentences = (t: string) => t.split(/(?<=[.!?])\s+/).filter((x) => x.trim().length > 0).length;

describe("Maya script — same short questionnaire as the MyChart form (one source of truth)", () => {
  it("every required non-photo item is asked in exactly one spoken step", () => {
    const asked = STEPS.flatMap((s) => s.items);
    const required = ITEMS.filter((i) => i.required && !PHOTO_ITEMS.includes(i.id)).map((i) => i.id);
    expect([...asked].sort()).toEqual([...required].sort());
    expect(new Set(asked).size).toBe(asked.length);
  });

  it("only asks what is still open (things said in passing are not asked again)", () => {
    expect(stepQuestion(stepById("feeling"), {}, "en")).toBe(
      "Since you got home, any fever, chills or night sweats, more shortness of breath at rest or lying flat, or chest pain or pressure that's different from your incision pain?",
    );
    expect(stepQuestion(stepById("feeling"), { fever: "yes" }, "en")).toBe(
      "And any more shortness of breath at rest or lying flat, or chest pain or pressure that's different from your incision pain?",
    );
    expect(nextStep({ ...answered, weight_gain: undefined }, "text")?.id).toBe("weight");
  });

  it("the fluid question is only asked after a yes to fluid", () => {
    expect(nextStep({ ...answered }, "text")).toBeNull();
    expect(nextStep({ ...answered, wound_fluid: "yes" }, "text")?.id).toBe("fluid_type");
  });

  it("on a video call the video question is never asked (CQ-6)", () => {
    const d = { ...answered, has_device: undefined, has_internet: undefined, can_video: undefined };
    expect(nextStep(d, "text")?.id).toBe("video");
    expect(nextStep(d, "video")).toBeNull();
  });
});

describe("Maya engine — answers", () => {
  it("stores only valid items and values; the photo items only through the photo step", async () => {
    const r = await run(start, scripted({
      updates: [
        { linkId: "fever", value: "no" },
        { linkId: "preference", value: "phone" },
        { linkId: "made_up", value: "yes" },
        { linkId: "wound_open", value: "maybe" },
        { linkId: "pain_score", value: "4" }, // removed in V3.1
        { linkId: "photo_sent", value: "yes" },
        { linkId: "photo_missing_reason", value: "x" },
      ],
    }));
    expect(r.state.draft).toEqual({ fever: "no", preference: "phone" });
    expect(r.reply).toBe(`Okay. ${stepQuestion(stepById("wound"), {}, "en")}`);
    expect(r.state.askedStep).toBe("wound");
  });

  it("'none of those' fills only the items just asked, with their reassuring value (CQ-1)", async () => {
    const asked: EngineState = { ...start, draft: { ...answered, pain_worse: undefined, pain_controlled: undefined, nausea: undefined }, askedStep: "feeling2" };
    const r = await run(asked, scripted({ rest_are_fine: true }));
    expect(r.state.draft).toMatchObject({ nausea: "no", pain_worse: "no", pain_controlled: "yes" });
    // Without an explicit answer nothing is assumed.
    const r2 = await run(asked, scripted({ rest_are_fine: false, clarify: "Sorry, was that a no to all three?" }));
    expect(r2.state.draft.nausea).toBeUndefined();
    expect(r2.reply).toBe("Okay. Sorry, was that a no to all three?");
  });

  it("'just the fever' records the fever and the rest of the step as no", async () => {
    const r = await run({ ...start, draft: { wound_open: "no", wound_fluid: "no", wound_redness: "no", sternum_click: "no" }, askedStep: "feeling" }, scripted({ updates: [{ linkId: "fever", value: "yes" }], rest_are_fine: true }));
    expect(r.state.draft).toMatchObject({ fever: "yes", breathless: "no", chest_pain: "no" });
    expect(r.reply).toBe(`${M.concernAck("en", 0)} ${stepQuestion(stepById("feeling2"), r.state.draft, "en")}`);
  });

  it("video mode records the video items as yes without asking (CQ-6)", async () => {
    const r = await run(start, scripted({}), "Ready", "video");
    expect(r.state.draft).toMatchObject({ has_device: "yes", has_internet: "yes", can_video: "yes" });
  });
});

describe("Maya engine — natural, short turns (item 4)", () => {
  it("hard cap: the model's acknowledgement is one short sentence, never a question", () => {
    expect(capSentence("Okay, no fluid at all. That's good to hear, let me note it.", ACK_MAX_WORDS)).toBe("Okay, no fluid at all.");
    expect(capSentence("Could you tell me more?", ACK_MAX_WORDS)).toBe("");
    expect(capSentence("Alright then so what I am hearing from you is that everything has been totally fine lately", ACK_MAX_WORDS)).toBe("");
    expect(capSentence("Got it", ACK_MAX_WORDS)).toBe("Got it.");
  });

  it("acknowledges each new concern with a rotating fixed sentence (no repeated wording)", async () => {
    const a = await run({ ...start, askedStep: "wound" }, scripted({ updates: [{ linkId: "wound_fluid", value: "yes" }] }));
    expect(a.reply).toBe(`${M.concernAck("en", 0)} ${stepQuestion(stepById("wound"), a.state.draft, "en")}`);
    const b = await run(a.state, scripted({ updates: [{ linkId: "fever", value: "yes" }] }));
    expect(b.reply.startsWith(M.concernAck("en", 1))).toBe(true);
    expect(M.concernAck("en", 0)).not.toBe(M.concernAck("en", 1));
    const c = await run(b.state, scripted({ updates: [{ linkId: "fever", value: "yes" }] }));
    expect(c.reply.startsWith("Okay.")).toBe(true);
  });

  it("drops an opening thank-you when Maya thanked the patient recently", () => {
    const recent = [{ role: "assistant" as const, text: "Thank you, that helps." }];
    expect(dethank("Thanks for that. Any fever?", recent)).toBe("Any fever?");
    expect(dethank("Thanks for that. Any fever?", [])).toBe("Thanks for that. Any fever?");
  });

  it("opens with the approved greeting: first name, AI disclosure, appointment day, EN and FR", () => {
    const visit = "2026-12-10T15:00:00.000Z"; // Thursday 10 Dec, 10:00 in Ottawa
    expect(M.greeting("en", "Camila", visit)).toBe(
      "Hi, Camila! I'm Maya, an AI assistant here on behalf of the Heart Institute. Your next appointment is on Thursday, December 10. Before your visit, I can help you fill out a short questionnaire for your care team. If anything's unclear, just ask me to repeat it or explain it. Ready to get started?",
    );
    expect(M.greeting("fr", "Camila", visit)).toContain("Bonjour Camila! Je suis Maya, une assistante IA");
    expect(M.greeting("fr", "Camila", visit)).toContain("Votre prochain rendez-vous est le jeudi 10 décembre.");
    // Unknown date: the appointment sentence is left out rather than guessed.
    expect(M.greeting("en", "Camila")).not.toContain("appointment");
    expect(M.greeting("en", null, visit)).toMatch(/^Hi! I'm Maya/);
  });
});

describe("Maya engine — medical questions use reviewed knowledge only", () => {
  it("reads the reviewed card wording, then repeats the question", async () => {
    const id = PATIENT_CARD_IDS[0];
    const r = await run({ ...start, askedStep: "wound" }, scripted({ intent: "medical_question", card_id: id }));
    expect(r.reply).toBe(`${cardById(id)!.patient!.en} ${M.cardClosing("en")} ${stepQuestion(stepById("wound"), {}, "en")}`);
  });

  it("falls back to the care team when no reviewed card fits (or the id is invented)", async () => {
    for (const card_id of [null, "made-up-card"]) {
      const r = await run(start, scripted({ intent: "medical_question", card_id }));
      expect(r.reply.startsWith(M.cannotAnswer("en", PHONE))).toBe(true);
    }
  });

  it("clinician-only cards are never offered to patients", () => {
    expect(PATIENT_CARD_IDS).not.toContain("dswi-risk");
    expect(PATIENT_CARD_IDS).not.toContain("postpericardiotomy");
  });

  it("KB answers are verbatim", async () => {
    const k = await run(start, scripted({ intent: "kb_question", kb_topic: "who_reviews" }));
    expect(k.reply.startsWith(kbAnswer("who_reviews", "en", PHONE))).toBe(true);
  });
});

describe("Maya engine — red flags take priority over everything (item 5)", () => {
  for (const phase of ["collecting", "photo", "photo_reason", "closing"] as const) {
    it(`emergency in phase ${phase}: the 911 sentence first, nothing else, phase unchanged`, async () => {
      const r = await run({ ...start, phase, draft: answered }, scripted({ intent: "emergency", updates: [{ linkId: "chest_pain", value: "yes" }] }));
      expect(r.reply).toBe(`${M.emergency("en")} ${M.emergencyContinue("en")}`);
      expect(r.state.phase).toBe(phase);
      expect(r.state.draft.chest_pain).toBe("yes");
      expect(r.submitted).toBe(false);
    });
  }
});

describe("Maya engine — the wound photo is required (item 5)", () => {
  it("after the last question Maya gives step-by-step photo guidance", async () => {
    const r = await run({ ...start, draft: { ...answered, preference: undefined }, askedStep: "preference" }, scripted({ updates: [{ linkId: "preference", value: "video" }] }));
    expect(r.state.phase).toBe("photo");
    expect(r.reply).toBe(`Okay. ${M.photoIntro("en", "Camila")}`);
  });

  it("talking instead of taking the photo never skips it", async () => {
    for (const intent of ["answer", "other", "nothing_else", "correction"] as const) {
      const r = await run({ ...start, phase: "photo", draft: answered }, scripted({ intent }));
      expect(r.state.phase).toBe("photo");
      expect(r.reply.endsWith(M.photoNudge("en"))).toBe(true);
    }
  });

  it("can't or won't: Maya asks why, records the reason, then closes", async () => {
    const a = await run({ ...start, phase: "photo", draft: answered }, scripted({ intent: "decline_photo" }));
    expect(a.state.phase).toBe("photo_reason");
    expect(a.reply).toBe(M.photoReasonAsk("en"));
    expect(a.state.draft.photo_sent).toBeUndefined();
    const b = await run(a.state, scripted({}), "My phone camera is broken.");
    expect(b.state.draft.photo_sent).toBe("no");
    expect(b.state.draft.photo_missing_reason).toBe("My phone camera is broken.");
    expect(b.state.phase).toBe("closing");
    expect(b.reply.startsWith(`${M.photoReasonNoted("en")} ${M.closingStart("en")}`)).toBe(true);
    expect(b.reply).toContain("no photo this time");
  });

  it("changing their mind goes back to the photo", async () => {
    const r = await run({ ...start, phase: "photo_reason", draft: answered }, scripted({ intent: "retry_photo" }));
    expect(r.state.phase).toBe("photo");
  });

  it("coaches specific retakes, then accepts a usable photo and starts the closing", () => {
    const photo: EngineState = { ...start, phase: "photo", draft: answered };
    const first = applyPhotoCheck(photo, { usable: false, issues: ["blurry", "too_dark"] });
    expect(first.done).toBe(false);
    expect(first.reply).toContain("blurry");
    expect(first.reply).toContain("dark");
    const ok = applyPhotoCheck(first.state, { usable: true, issues: [] });
    expect(ok.state.draft.photo_sent).toBe("yes");
    expect(ok.state.phase).toBe("closing");
    expect(ok.reply).toBe(`${M.photoAccepted("en")} ${M.closingStart("en")} ${M.summary(ok.state.draft, "en", "clear")} ${M.anythingElse("en")}`);
  });

  it(`after ${MAX_PHOTO_ATTEMPTS} unclear photos the best attempt is kept and flagged`, () => {
    let r = applyPhotoCheck({ ...start, phase: "photo", draft: answered }, { usable: false, issues: ["glare"] });
    for (let i = 1; i < MAX_PHOTO_ATTEMPTS; i++) r = applyPhotoCheck(r.state, { usable: false, issues: ["glare"] });
    expect(r.done).toBe(true);
    expect(r.gaveUp).toBe(true);
    expect(r.state.draft.photo_sent).toBe("yes");
    expect(r.state.photoOutcome).toBe("unclear");
    expect(r.reply.startsWith(M.photoGaveUp("en"))).toBe(true);
  });
});

describe("Maya engine — closing sequence always runs before submission (item 3)", () => {
  const closing: EngineState = { ...start, phase: "closing", draft: { ...answered, photo_sent: "yes" }, photoOutcome: "clear" };

  it("read-back is code-generated and mentions concerns, preference and the photo", () => {
    const text = M.summary({ ...answered, fever: "yes" }, "en", "clear");
    expect(text).toContain("fever, chills or night sweats");
    expect(text).toContain("you'd prefer a follow-up video");
    expect(text).toContain("your photo came through");
    expect(M.summary(answered, "en")).toContain("no problems with your incision or how you're feeling");
  });

  it("'nothing else' submits and says a warm goodbye", async () => {
    const r = await run(closing, scripted({ intent: "nothing_else" }));
    expect(r.submitted).toBe(true);
    expect(r.state.phase).toBe("submitted");
    expect(r.reply).toBe(M.submitted("en", "Camila", true));
  });

  it("something to pass on is recorded as 'other', then submits", async () => {
    const r = await run(closing, scripted({ updates: [{ linkId: "other", value: "My scar itches." }] }));
    expect(r.state.draft.other).toBe("My scar itches.");
    expect(r.submitted).toBe(true);
    const r2 = await run(closing, scripted({ intent: "answer" }), "Tell them I'm sleeping badly.");
    expect(r2.state.draft.other).toBe("Tell them I'm sleeping badly.");
    expect(r2.submitted).toBe(true);
  });

  it("a correction re-reads and asks again (no submission)", async () => {
    const r = await run(closing, scripted({ intent: "correction", updates: [{ linkId: "preference", value: "phone" }] }));
    expect(r.submitted).toBe(false);
    expect(r.state.phase).toBe("closing");
    expect(r.reply).toBe(`${M.updated("en")} ${M.summary(r.state.draft, "en", "clear")} ${M.anythingElse("en")}`);
  });

  it("time limit: wraps up early with the closing sequence; unfinished questions continue in text", async () => {
    const mid: EngineState = { ...start, draft: { wound_open: "no", wound_fluid: "no", wound_redness: "no" }, askedStep: "sternum" };
    const w = forceClosing(mid)!;
    expect(w.state.phase).toBe("closing");
    expect(w.reply).toBe(`${M.timeUp("en")} ${M.summary(w.state.draft, "en")} ${M.anythingElse("en")}`);
    const r = await run(w.state, scripted({ intent: "nothing_else" }), "No.", "video");
    expect(r.submitted).toBe(false);
    expect(r.reply).toBe(M.partialSaved("en", "Camila"));
    expect(r.state.phase).toBe("collecting");
    expect(forceClosing({ ...mid, phase: "closing" })).toBeNull();
  });

  it("after submission, nothing else is stored and the model is not called", async () => {
    const model = scripted({ updates: [{ linkId: "fever", value: "yes" }] });
    const r = await run({ ...start, phase: "submitted", draft: answered }, model);
    expect(model.calls).toBe(0);
    expect(r.reply).toBe(M.alreadySubmitted("en"));
  });

  it("stop keeps the answers and gives the fixed message with the phone number", async () => {
    const r = await run({ ...start, draft: { fever: "no" } }, scripted({ intent: "stop" }));
    expect(r.reply).toBe(M.stopped("en", PHONE));
    expect(r.state.draft).toEqual({ fever: "no" });
  });

  it("switches language when the patient asks", async () => {
    const r = await run(start, scripted({ language: "fr" }));
    expect(r.state.lang).toBe("fr");
    expect(r.reply).toContain(stepQuestion(stepById("wound"), {}, "fr"));
  });
});

// ---------- Whole conversations (text mode, scripted patient) ----------

/** A simulated patient: answers whatever was just asked. `concerns` are reported, the rest denied. */
function simulatedPatient(concerns: Partial<Answers> = {}, closingSay: "nothing_else" | "other" = "nothing_else"): ModelFn {
  const acks = ["Okay.", "Got it.", "Good to hear.", "Alright.", "Mm-hmm."];
  let n = 0;
  return scripted((input) => {
    const ack = acks[n++ % acks.length];
    if (input.phase === "closing") return closingSay === "other" ? { updates: [{ linkId: "other", value: "Thanks for calling." }], ack } : { intent: "nothing_else", ack };
    if (input.phase === "photo") return { intent: "answer", ack };
    const step = input.askedStep ? stepById(input.askedStep) : null;
    if (!step) return { ack: "Great." }; // "ready to start"
    if (step.id === "fluid_type") return { updates: [{ linkId: "wound_fluid_type", value: String(concerns.wound_fluid_type ?? "clear") }], ack };
    if (step.id === "preference") return { updates: [{ linkId: "preference", value: "video" }], ack };
    const updates = step.items.filter((id) => concerns[id] !== undefined).map((id) => ({ linkId: id, value: String(concerns[id]) }));
    return { updates, rest_are_fine: true, ack };
  });
}

async function converse(model: ModelFn, mode: "text" | "video", photo: "clear" | "decline" | "unclear" = "clear") {
  let s = initialState("en", "Warren");
  const replies: string[] = [M.greeting("en", "Warren")];
  let patientTurns = 0;
  for (let i = 0; i < 40 && s.phase !== "submitted"; i++) {
    if (s.phase === "photo" && photo !== "decline") {
      const r = applyPhotoCheck(s, photo === "clear" ? { usable: true, issues: [] } : { usable: false, issues: ["blurry"] });
      s = r.state;
      replies.push(r.reply);
      patientTurns++;
      continue;
    }
    const decline = s.phase === "photo" && photo === "decline";
    const r = await runTurn({ state: s, patientText: decline ? "I can't" : "No", transcript: [], model: decline ? scripted({ intent: "decline_photo" }) : model, phone: PHONE, mode });
    s = r.state;
    replies.push(r.reply);
    patientTurns++;
  }
  // Estimate: Maya speaks ~2.5 words/s (150 words/min); each short patient answer plus the response
  // delay (speech-to-text, Claude, text-to-speech) ~5 s. The photo itself is not timed.
  const words = replies.join(" ").split(/\s+/).length;
  const seconds = words / 2.5 + patientTurns * 5;
  return { s, replies, patientTurns, seconds };
}

describe("Maya — full conversations stay short and always close properly (verification)", () => {
  // Limits: 3 min when nothing is reported; up to 3.5 min when concerns add a follow-up and acknowledgements.
  for (const [name, concerns, mode, limit] of [
    ["all clear, text mode", {}, "text", 180],
    ["all clear, video mode", {}, "video", 180],
    ["fluid + fever, text mode", { wound_fluid: "yes", wound_fluid_type: "cloudy", fever: "yes" }, "text", 210],
    ["fluid + fever, video mode", { wound_fluid: "yes", wound_fluid_type: "cloudy", fever: "yes" }, "video", 210],
  ] as const) {
    it(`${name}: 2–3 minutes, 1–2 sentences per question turn, closing sequence, submitted`, async () => {
      const { s, replies, seconds } = await converse(simulatedPatient(concerns as Partial<Answers>), mode);
      expect(s.phase).toBe("submitted");
      expect(isComplete(s.draft)).toBe(true);
      expect(seconds).toBeLessThanOrEqual(limit);
      // Every question turn is at most 2 sentences (fixed multi-sentence turns: greeting, photo guidance, closing, goodbye).
      const fixed = (r: string) => r.startsWith("Hi") || r.includes(M.photoIntro("en", "Warren")) || r.includes(M.anythingElse("en")) || r.startsWith("All sent");
      for (const r of replies.filter((x) => !fixed(x))) expect(sentences(r), r).toBeLessThanOrEqual(2);
      // The closing sequence, in order, before the goodbye.
      const closing = replies.findIndex((r) => r.includes(M.closingStart("en")));
      expect(closing).toBeGreaterThan(0);
      const c = replies[closing];
      expect(c.indexOf(M.closingStart("en"))).toBeLessThan(c.indexOf("Here's what I noted"));
      expect(c.indexOf("Here's what I noted")).toBeLessThan(c.indexOf(M.anythingElse("en")));
      expect(replies[replies.length - 1]).toBe(M.submitted("en", "Warren", true));
      if (mode === "video") expect(replies.some((r) => r.includes("video call from home"))).toBe(false);
      expect(seconds).toBeGreaterThan(60); // sanity: the estimate is not trivially zero
    });
  }

  it("declined photo: reason recorded, closing runs, submitted with photo_sent=no", async () => {
    const { s, replies } = await converse(simulatedPatient(), "text", "decline");
    expect(s.phase).toBe("submitted");
    expect(s.draft.photo_sent).toBe("no");
    expect(s.draft.photo_missing_reason).toBe("No"); // the patient's own words
    expect(replies.some((r) => r.includes(M.closingStart("en")))).toBe(true);
    expect(replies[replies.length - 1]).toBe(M.submitted("en", "Warren", false));
  });

  it("three unclear photos: best kept, closing runs, submitted", async () => {
    const { s, replies } = await converse(simulatedPatient({}, "other"), "text", "unclear");
    expect(s.phase).toBe("submitted");
    expect(s.photoOutcome).toBe("unclear");
    expect(s.draft.other).toBe("Thanks for calling.");
    expect(replies.some((r) => r.includes("I kept your best photo"))).toBe(true);
  });
});
