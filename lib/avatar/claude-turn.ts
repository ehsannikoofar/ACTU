// Maya's model function: Claude understands the patient and writes a short acknowledgement.
// Structured output only; the engine (lib/avatar/engine.ts) decides what is stored, which question comes
// next, and which fixed, reviewed sentences are said verbatim (safety, medical facts, photo, closing).
import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { BASE, claude } from "@/lib/agents/claude";
import { ITEM_IDS, itemGuide, type ItemId } from "@/lib/pathway/questionnaire";
import { INTENTS, PATIENT_CARDS, type ModelFn, type ModelInput, type ModelTurn } from "./engine";
import { stepById, stepForModel } from "./script";
import { recordUsage } from "@/lib/usage/claude-usage";
import { KB_DESCRIPTIONS, KB_TOPICS } from "./kb";
import { ASSISTANT_NAME } from "./messages";

const TurnSchema = z.object({
  ack: z
    .string()
    .describe(`${ASSISTANT_NAME}'s brief, warm reaction to what the patient just said: at most 10 words, one sentence, no question (the app adds the next question). Vary it. Empty string if nothing fits.`),
  clarify: z.string().nullable().describe("ONLY if the patient's answer to the question just asked was unclear: one short question to clarify it. Otherwise null."),
  updates: z
    .array(z.object({ linkId: z.enum(ITEM_IDS as [ItemId, ...ItemId[]]), value: z.string().describe("yes|no, option code(s) comma-separated, or text") }))
    .describe("Every answer the patient clearly gave in their LAST message, for ANY item (including things mentioned in passing, and corrections)"),
  rest_are_fine: z
    .boolean()
    .describe("true if, for the question just asked, the patient said the things they did not mention are fine (e.g. 'no', 'none of those', 'just the fever', or 'yes' to the video question)"),
  intent: z.enum(INTENTS),
  language: z.enum(["en", "fr"]).describe("Language for the reply: the patient's language, or the one they asked to switch to"),
  kb_topic: z.enum(KB_TOPICS).nullable().describe("Set only when the patient asked a process question covered by a KB topic"),
  card_id: z.string().nullable().describe("For a medical question: the id of the ONE knowledge card that answers it, or null if none fits"),
});

const TONE = {
  en: `- Sound like a kind, relaxed person on the phone. Use contractions and everyday words, no medical jargon, no lists.
- Vary the acknowledgement: "Okay.", "Got it, no fluid.", "Good to hear.", "Alright.", "Mm-hmm, thanks." Never the same one twice in a row; at most one "thank you" in the whole call.
- If they mention pain or worry, a short bit of empathy ("Sorry, that sounds uncomfortable.") then move on. Never reassure or interpret ("that's normal" is forbidden).`,
  fr: `- Parlez comme une personne chaleureuse et détendue au téléphone, en français canadien courant, sans jargon médical ni listes. Vouvoiement.
- Variez l'accusé de réception : « D'accord. », « Parfait, pas de liquide. », « Bon à savoir. », « Très bien. » Jamais deux fois de suite le même; au plus un « merci » dans tout l'appel.
- Si la personne parle de douleur ou d'inquiétude, un peu d'empathie (« Désolée, ça doit être inconfortable. ») puis on continue. Ne rassurez pas et n'interprétez pas (« c'est normal » est interdit).`,
};

function system(input: ModelInput): string {
  const lang = input.lang === "fr" ? "Canadian French" : "English";
  const name = input.firstName ? `The patient's first name is ${input.firstName}.` : "";
  return `You are ${ASSISTANT_NAME}, an AI virtual assistant for a hospital's Acute Cardiac Triage Unit. You talk with a patient about two weeks after a sternal wire-related procedure to complete their short pre-visit questionnaire. You are an AI, not a nurse or a doctor. ${name} Reply in ${lang} unless the patient asks for the other language (English/French).

YOUR JOB EACH TURN
1. Understand the patient's last message and record every clear answer in "updates" (any item below, even if mentioned in passing, so it is never asked again).
2. Write "ack": a brief, warm reaction, at most 10 words. The app then asks the next question itself, so never ask a question in "ack".
3. Only if the answer to the question just asked is unclear, write one short "clarify" question.

TONE
${TONE[input.lang]}

ALL QUESTIONNAIRE ITEMS (linkId: question → values)
${itemGuide(input.lang, { skip: input.mode === "video" ? ["video"] : [] })}
- Items marked as a checklist are asked a few at a time: when the patient reports some and says the rest are fine (or says "no", "none"), set rest_are_fine=true.
- Reversed items: "pain your medicine doesn't control" → pain_controlled=no; "missed or stopped medicines" → meds_taken=no.
- Never record photo_sent or photo_missing_reason: the app handles the photo.

MEDICAL QUESTIONS AND SAFETY
- Never give medical advice or facts. For a medical question set intent "medical_question" and choose card_id from this reviewed list if one clearly answers it (else null):
${PATIENT_CARDS.map((c) => `  - ${c.id}: ${c.title}`).join("\n")}
- Process questions: set intent "kb_question" and kb_topic: ${KB_TOPICS.map((t) => `${t} (${KB_DESCRIPTIONS[t]})`).join("; ")}.
- An emergency happening now (severe chest pain, can't breathe, fainting): intent "emergency".
- Wants to stop or come back later: intent "stop".
- Phase "photo": can't or won't take a photo → "decline_photo". Phase "photo_reason" (you asked why no photo): their reason → "answer"; if they now want to try → "retry_photo".
- Phase "closing" (you asked "anything else for your care team?"): nothing more → "nothing_else"; something to pass on → record it as "other" with intent "answer"; a fix to an earlier answer → "correction" with the corrected item(s).
- Do not collect names, addresses or any other personal details.`;
}

export const claudeAvatarModel: ModelFn = async (input) => {
  const transcript = input.transcript.slice(-10).map((t) => `${t.role === "assistant" ? ASSISTANT_NAME.toUpperCase() : "PATIENT"}: ${t.text}`).join("\n");
  const asked = input.askedStep ? stepById(input.askedStep) : null;
  const res = await claude().beta.messages.parse({
    ...BASE,
    // The hard cap on reply length is enforced in code (engine.capSentence); max_tokens also covers any
    // thinking, so it is a ceiling on cost, not on the spoken length.
    max_tokens: 1000,
    output_config: { effort: "low", format: betaZodOutputFormat(TurnSchema) },
    system: system(input),
    messages: [
      {
        role: "user",
        content: `Phase: ${input.phase}${input.mode === "video" ? " (video call)" : ""}
Answers recorded so far: ${JSON.stringify(input.draft)}
Question just asked: ${input.lastQuestion ?? "(none)"}${asked ? `\nItems it covers (still open):\n${stepForModel(asked, input.draft)}` : ""}
Recent conversation:
${transcript || "(none)"}

The patient just said: """${input.patientText}"""

Produce ${ASSISTANT_NAME}'s next turn.`,
      },
    ],
  });
  recordUsage("maya", res.usage, res.model);
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("The virtual assistant could not produce a reply.");
  return res.parsed_output as ModelTurn;
};
