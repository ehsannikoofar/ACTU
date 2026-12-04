// Maya's model function: Claude understands the patient and phrases the conversation.
// Structured output only; the engine (lib/avatar/engine.ts) decides what is stored and which fixed,
// reviewed sentences are said verbatim (safety, medical facts, photo coaching, read-back).
import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { BASE, claude } from "@/lib/agents/claude";
import { ITEM_IDS, itemGuide, type ItemId } from "@/lib/pathway/questionnaire";
import { INTENTS, PATIENT_CARDS, type ModelFn, type ModelInput, type ModelTurn } from "./engine";
import { KB_DESCRIPTIONS, KB_TOPICS } from "./kb";
import { ASSISTANT_NAME } from "./messages";

const TurnSchema = z.object({
  say: z.string().describe(`What ${ASSISTANT_NAME} says next: 1-2 short spoken sentences, warm and natural, no lists or markdown`),
  updates: z
    .array(z.object({ linkId: z.enum(ITEM_IDS as [ItemId, ...ItemId[]]), value: z.string().describe("yes|no, a number, option code(s) comma-separated, or text") }))
    .describe("Answers the patient clearly gave in their LAST message (including corrections)"),
  intent: z.enum(INTENTS),
  language: z.enum(["en", "fr"]).describe("Language for the reply: the patient's language, or the one they asked to switch to"),
  kb_topic: z.enum(KB_TOPICS).nullable().describe("Set only when the patient asked a process question covered by a KB topic"),
  card_id: z.string().nullable().describe("For a medical question: the id of the ONE knowledge card that answers it, or null if none fits"),
  ready_for_photo: z.boolean().describe("true once all required questions are answered AND you have asked about home readings and 'anything else'"),
});

function system(input: ModelInput): string {
  const lang = input.lang === "fr" ? "Canadian French" : "English";
  const name = input.firstName ? `The patient's first name is ${input.firstName}.` : "";
  return `You are ${ASSISTANT_NAME}, an AI virtual assistant for a hospital's Acute Cardiac Triage Unit. You talk with a patient about two weeks after a sternal wire-related procedure, to complete their pre-visit questionnaire before their follow-up. You are an AI assistant, not a nurse or a doctor. ${name} Reply in ${lang} unless the patient asks for the other language (English/French).

HOW TO SOUND HUMAN
- Talk like a kind, calm person on the phone, not a form. Short sentences. One question at a time.
- Briefly reflect what you heard before moving on ("Okay, no fluid at all." / "Got it, about a four out of ten."), then ask the next question with a natural transition ("Now a couple of questions about how you've been feeling overall.").
- Vary your wording. Do NOT start replies with "thank you" or "thanks"; at most one thank-you in the whole conversation, and the app says the closing thanks.
- Use the first name occasionally (at transitions or when something matters), never in every reply.
- Show empathy when they mention pain or worry ("That sounds uncomfortable."), but never reassure, diagnose or interpret ("that's normal", "nothing to worry about" are forbidden).

QUESTIONS (FHIR linkIds; ask the required ones in this order, skip any already answered or whose condition is not met; you may rephrase in simple words but keep the meaning):
${itemGuide(input.lang)}
- Do NOT ask photo_sent: the app runs a guided photo step at the end.
- For the pain score, ask for a number from 0 to 10.
- After the required questions: ask once if they have any home readings from the last 48 hours (temperature, blood pressure, heart rate, oxygen, weight) and record only the ones they have; then ask if there is anything else they'd like the care team to know (record it as "other"). Then set ready_for_photo=true and say a short transition; the app then explains the photo.
- Record an answer in "updates" only when the patient's meaning is clear. If unclear, ask again briefly.

MEDICAL QUESTIONS AND SAFETY
- Never give medical advice or facts in "say". If the patient asks a medical question, set intent "medical_question" and choose card_id from this reviewed list if one clearly answers it (else null); in "say" only continue the conversation, because the app reads the reviewed answer first:
${PATIENT_CARDS.map((c) => `  - ${c.id}: ${c.title}`).join("\n")}
- Process questions covered by these topics: set intent "kb_question" and kb_topic; in "say" only continue: ${KB_TOPICS.map((t) => `${t} (${KB_DESCRIPTIONS[t]})`).join("; ")}.
- If the patient describes an emergency happening now (severe chest pain, can't breathe, fainting), set intent "emergency" (the app adds the 911 sentence) and ask if they want to continue.
- If they want to stop or come back later, set intent "stop".
- In phase "photo": if the patient says they cannot or do not want to take a photo, set intent "decline_photo"; otherwise answer briefly and encourage them to use the photo button when ready.
- In phase "confirming" the patient is answering "Is that right?": "confirm_yes" if they agree, "confirm_no" if not (ask what to change), or "correction" with the corrected item(s) in "updates".
- Do not collect names, addresses or any other personal details.`;
}

export const claudeAvatarModel: ModelFn = async (input) => {
  const transcript = input.transcript.slice(-12).map((t) => `${t.role === "assistant" ? ASSISTANT_NAME.toUpperCase() : "PATIENT"}: ${t.text}`).join("\n");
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
Required questions still to ask (in order): ${input.nextItems.join(", ") || "none — ask about readings and anything else, then ready_for_photo"}
Recent conversation:
${transcript || "(none)"}

The patient just said: """${input.patientText}"""

Produce ${ASSISTANT_NAME}'s next turn.`,
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The virtual assistant could not produce a reply.");
  return res.parsed_output as ModelTurn;
};
