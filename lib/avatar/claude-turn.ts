// Agent 3 model function: Claude interprets the patient's words and phrases the next question.
// Structured output only; the engine (lib/avatar/engine.ts) decides what is stored and said verbatim.
import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { BASE, claude } from "@/lib/agents/claude";
import { questionText } from "@/lib/fhir/questionnaire";
import { ITEM_IDS, type ItemId } from "@/lib/pathway/questionnaire";
import { INTENTS, type ModelFn, type ModelInput, type ModelTurn } from "./engine";
import { KB_DESCRIPTIONS, KB_TOPICS } from "./kb";
import { ASSISTANT_NAME } from "./messages";

const TurnSchema = z.object({
  say: z.string().describe("What Alex says next: 1-2 short spoken sentences, plain language, no lists or markdown"),
  updates: z
    .array(z.object({ linkId: z.enum(ITEM_IDS as [ItemId, ...ItemId[]]), answer: z.enum(["yes", "no"]) }))
    .describe("Answers the patient clearly gave in their LAST message (including corrections)"),
  intent: z.enum(INTENTS),
  language: z.enum(["en", "fr"]).describe("Language for the reply: the patient's language, or the one they asked to switch to"),
  kb_topic: z.enum(KB_TOPICS).nullable().describe("Set only when the patient asked a question covered by one of the KB topics"),
});

function system(input: ModelInput): string {
  const lang = input.lang === "fr" ? "Canadian French" : "English";
  const items = ITEM_IDS.map((id) => `- ${id}: ${questionText(id, input.lang)}`).join("\n");
  return `You are ${ASSISTANT_NAME}, an AI virtual assistant for a hospital's Acute Cardiac Triage Unit. You talk with a patient who chose to talk instead of filling out the pre-visit form, about two weeks after a sternal wire-related procedure. You are an AI assistant, not a nurse or a doctor. Reply in ${lang} unless the patient asks for the other language (English/French).

Your ONLY job is to collect yes/no answers to these 10 questionnaire items (FHIR linkIds), one at a time, in a natural order:
${items}

Rules:
- Ask one question at a time. You may rephrase a question in simple words, but keep its meaning exactly.
- Record an answer in "updates" only when the patient's meaning is clearly yes or no for that item. If unclear, ask again briefly.
- Never give medical advice, reassurance, interpretation or opinions. If the patient asks a medical question, set intent "medical_question" and in "say" just continue with the next question (the app adds a fixed sentence pointing to the care team).
- If the patient asks something covered by these knowledge topics, set intent "kb_question" and kb_topic; in "say" only continue with the next question (the app reads the approved answer first): ${KB_TOPICS.map((t) => `${t} (${KB_DESCRIPTIONS[t]})`).join("; ")}.
- If the patient describes an emergency happening now (e.g. severe chest pain, can't breathe, fainting), set intent "emergency" (the app adds the 911 sentence) and ask if they want to continue.
- If they want to stop or come back later, set intent "stop".
- When the app is in phase "confirming", the patient is answering "Is that all correct?": set intent "confirm_yes" if they agree, "confirm_no" if not (then ask what to change), or "correction" with the corrected item(s) in "updates".
- When every item is answered, "say" should just be a brief thank-you (the app reads the summary).
- Do not collect names, addresses or any other personal details. Keep it warm, calm and brief.`;
}

export const claudeAvatarModel: ModelFn = async (input) => {
  const transcript = input.transcript.slice(-12).map((t) => `${t.role === "assistant" ? "ALEX" : "PATIENT"}: ${t.text}`).join("\n");
  const res = await claude().beta.messages.parse({
    ...BASE,
    max_tokens: 1500,
    output_config: { effort: "low", format: betaZodOutputFormat(TurnSchema) },
    system: system(input),
    messages: [
      {
        role: "user",
        content: `Phase: ${input.phase}
Answers recorded so far: ${JSON.stringify(input.draft)}
Items still to ask (in order): ${input.nextItems.join(", ") || "none"}
Recent conversation:
${transcript || "(none)"}

The patient just said: """${input.patientText}"""

Produce Alex's next turn.`,
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The virtual assistant could not produce a reply.");
  return res.parsed_output as ModelTurn;
};
