import { describe, expect, it } from "vitest";
import { bearerMatches, completionJson, extractSessionId, lastUserText, requestKey, sentences, sseChunk } from "@/lib/avatar/openai-compat";

const sys = { role: "system", content: "You are Kory.\nACTU-SESSION:AbCdEf0123456789xyzABC\nThe backend manages the questionnaire state." };

describe("OpenAI-compatible endpoint helpers (Tavus custom LLM)", () => {
  it("finds the opaque session marker from conversational_context", () => {
    expect(extractSessionId([sys, { role: "user", content: "hi" }])).toBe("AbCdEf0123456789xyzABC");
    expect(extractSessionId([{ role: "system", content: "no marker" }])).toBeNull();
  });

  it("takes the latest user utterance and strips perception blocks", () => {
    const msgs = [sys, { role: "user", content: "yes" }, { role: "assistant", content: "Any fever?" }, { role: "user", content: "<user_visual_analysis>Webcam: a person.</user_visual_analysis> No fever." }];
    expect(lastUserText(msgs)).toBe("No fever.");
    expect(lastUserText([sys, { role: "user", content: [{ type: "text", text: "Oui" }] }])).toBe("Oui");
    expect(lastUserText([sys])).toBeNull();
  });

  it("gives the same key to a repeated request for the same turn, and a new key for the next turn", () => {
    const a = [sys, { role: "user", content: "yes" }];
    expect(requestKey(a)).toBe(requestKey([...a]));
    expect(requestKey([...a, { role: "assistant", content: "ok" }, { role: "user", content: "yes" }])).not.toBe(requestKey(a));
  });

  it("checks the shared secret in constant time", () => {
    expect(bearerMatches("Bearer s3cret-value", "s3cret-value")).toBe(true);
    expect(bearerMatches("Bearer wrong", "s3cret-value")).toBe(false);
    expect(bearerMatches(null, "s3cret-value")).toBe(false);
    expect(bearerMatches("Bearer ", "")).toBe(false);
  });

  it("splits replies into sentences and formats OpenAI-style SSE chunks", () => {
    expect(sentences("Thank you. Any fever or chills? Okay")).toEqual(["Thank you. ", "Any fever or chills? ", "Okay"]);
    const chunk = sseChunk("id1", "m", 1, { content: "Hi." });
    expect(chunk.startsWith("data: ")).toBe(true);
    expect(JSON.parse(chunk.slice(6)).choices[0].delta.content).toBe("Hi.");
    expect(completionJson("id1", "m", 1, "Hi").choices[0].message.content).toBe("Hi");
  });
});
