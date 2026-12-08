// Fixed (non-generated) texts spoken or shown by Maya, the ACTU virtual assistant (Agent 3).
// Everything safety-related, every medical fact, the photo coaching and the read-back are written
// here (or in the reviewed knowledge cards), never by the model. Plain sentences only: they are also
// spoken by the Tavus avatar, so no lists or markdown. EN/FR (FR is a draft translation).
import {
  concernItems,
  concernLabel,
  barrierItems,
  formatAnswer,
  itemById,
  type Answers,
} from "@/lib/pathway/questionnaire";

type L = "en" | "fr";
export const ASSISTANT_NAME = "Maya";

const hi = (name: string | null, lang: L) => (name ? (lang === "fr" ? `Bonjour ${name}` : `Hi ${name}`) : lang === "fr" ? "Bonjour" : "Hi");

/** The appointment day as spoken, e.g. "Thursday, December 10" / "jeudi 10 décembre" (Ottawa time). */
export function appointmentDay(iso: string, lang: L): string {
  return new Intl.DateTimeFormat(lang === "fr" ? "fr-CA" : "en-CA", { weekday: "long", month: "long", day: "numeric", timeZone: "America/Toronto" }).format(new Date(iso));
}

/**
 * Maya's opening line (wording approved by the project lead, 2026-12-08). The appointment sentence is
 * left out when the visit date is unknown, so Maya never states a wrong date. The 911 sentence is said
 * whenever a red flag comes up (engine.ts), not in the opening.
 */
export function greeting(lang: L, firstName: string | null = null, visitIso: string | null = null): string {
  const day = visitIso && !Number.isNaN(Date.parse(visitIso)) ? appointmentDay(visitIso, lang) : null;
  if (lang === "fr") {
    return [
      `${firstName ? `Bonjour ${firstName}!` : "Bonjour!"} Je suis ${ASSISTANT_NAME}, une assistante IA, ici au nom de l'Institut de cardiologie.`,
      day ? `Votre prochain rendez-vous est le ${day}.` : "",
      "Avant votre visite, je peux vous aider à remplir un court questionnaire pour votre équipe de soins.",
      "Si quelque chose n'est pas clair, demandez-moi simplement de le répéter ou de l'expliquer.",
      "On commence?",
    ].filter(Boolean).join(" ");
  }
  return [
    `${firstName ? `Hi, ${firstName}!` : "Hi!"} I'm ${ASSISTANT_NAME}, an AI assistant here on behalf of the Heart Institute.`,
    day ? `Your next appointment is on ${day}.` : "",
    "Before your visit, I can help you fill out a short questionnaire for your care team.",
    "If anything's unclear, just ask me to repeat it or explain it.",
    "Ready to get started?",
  ].filter(Boolean).join(" ");
}

export function resumeGreeting(lang: L, firstName: string | null = null): string {
  return lang === "fr"
    ? `${hi(firstName, lang)}, c'est ${ASSISTANT_NAME}, l'assistante virtuelle. Reprenons là où on s'était arrêtés.`
    : `${hi(firstName, lang)}, it's ${ASSISTANT_NAME}, the virtual assistant, again. Let's pick up where we left off.`;
}

/** Acknowledgements for a concerning answer. Rotated so Maya never repeats the same sentence. */
const CONCERN_ACKS: Record<L, string[]> = {
  en: [
    "Sorry you're dealing with that, I've noted it for your care team.",
    "Okay, I've flagged that for the team to look at.",
    "Got it, your nurse practitioner will see that.",
  ],
  fr: [
    "Désolée que vous viviez ça, je l'ai noté pour votre équipe de soins.",
    "D'accord, je l'ai signalé à l'équipe.",
    "C'est noté, votre infirmière praticienne le verra.",
  ],
};

export function concernAck(lang: L, index: number): string {
  const list = CONCERN_ACKS[lang];
  return list[index % list.length];
}

export function emergency(lang: L): string {
  return lang === "fr"
    ? "Si c'est une urgence en ce moment, raccrochez et composez le 911."
    : "If this is an emergency right now, please hang up and call 911.";
}

export function emergencyContinue(lang: L): string {
  return lang === "fr" ? "Voulez-vous continuer, ou arrêter ici?" : "Would you like to keep going, or stop here?";
}

export function cannotAnswer(lang: L, phone: string): string {
  return lang === "fr"
    ? `C'est une bonne question pour votre équipe de soins, et je ne veux pas vous donner une mauvaise réponse. Vous pouvez joindre l'Unité au ${phone}.`
    : `That's a good question for your care team, and I don't want to give you a wrong answer. You can reach the unit at ${phone}.`;
}

/** Closing line after a reviewed medical answer (the facts come from lib/knowledge/cards.ts). */
export function cardClosing(lang: L): string {
  return lang === "fr" ? "Votre équipe de soins pourra vous en dire plus pour votre situation." : "Your care team can tell you more about your own situation.";
}

export function stopped(lang: L, phone: string): string {
  return lang === "fr"
    ? `D'accord, on s'arrête ici. Vos réponses sont gardées et vous pourrez reprendre sur cette page avant votre visite. Pour toute question, joignez l'Unité au ${phone}.`
    : `Okay, we'll stop here. Your answers are saved, and you can come back to this page before your visit. For any questions, you can reach the unit at ${phone}.`;
}

/** Step 4 of the closing sequence: warm goodbye after the answers are sent. */
export function submitted(lang: L, firstName: string | null = null, photo = true): string {
  const name = firstName ? `, ${firstName}` : "";
  const what = photo ? (lang === "fr" ? "vos réponses et votre photo" : "your answers and photo") : lang === "fr" ? "vos réponses" : "your answers";
  return lang === "fr"
    ? `C'est envoyé${name}. Une infirmière praticienne regardera ${what} avant votre visite. Prenez soin de vous, au revoir!`
    : `All sent${name}. A nurse practitioner will review ${what} before your visit. Take care, bye for now!`;
}

export function alreadySubmitted(lang: L): string {
  return lang === "fr" ? "Vos réponses ont déjà été envoyées à votre équipe de soins." : "Your answers have already been sent to your care team.";
}

// ---------- Guided wound photo (end of the interview) ----------

export function photoIntro(lang: L, firstName: string | null): string {
  const n = firstName ? `, ${firstName}` : "";
  return lang === "fr"
    ? `Maintenant, une photo rapide de votre incision${n}. Près d'une fenêtre ou d'une bonne lumière, sans flash, tenez le téléphone à trente centimètres au-dessus de la poitrine pour voir toute l'incision, puis appuyez sur le bouton photo.`
    : `Now a quick photo of your incision${n}. By a window or bright light, flash off, hold the phone about a foot above your chest so the whole incision fits, then tap the photo button.`;
}

/** Said when the patient talks during the photo step without taking one. */
export function photoNudge(lang: L): string {
  return lang === "fr" ? "Quand vous êtes prêt, appuyez sur le bouton photo." : "Whenever you're ready, just tap the photo button.";
}

/** The photo is required: a patient who can't or won't take one is asked why (recorded for nurse follow-up). */
export function photoReasonAsk(lang: L): string {
  return lang === "fr"
    ? "Ce n'est pas grave. Pouvez-vous me dire ce qui rend la photo difficile, pour que l'équipe fasse le suivi avec vous?"
    : "That's okay. Can you tell me what makes the photo hard, so the team can follow up with you?";
}

export function photoReasonNoted(lang: L): string {
  return lang === "fr" ? "Merci, je l'ai noté et l'équipe fera le suivi pour la photo." : "Thanks, I've noted that and the team will follow up about the photo.";
}

export function photoRetry(lang: L): string {
  return lang === "fr" ? "Bien sûr, essayons. Appuyez sur le bouton photo quand vous êtes prêt." : "Sure, let's try. Tap the photo button whenever you're ready.";
}

export type PhotoIssue = "blurry" | "too_dark" | "glare" | "incision_cut_off" | "too_far" | "too_close" | "not_incision";

const RETAKE_TIPS: Record<PhotoIssue, { en: string; fr: string }> = {
  blurry: { en: "It came out a little blurry. Try resting your elbows on your sides, and hold still for a second after you tap.", fr: "Elle est un peu floue. Appuyez vos coudes sur vos côtés et restez immobile une seconde après avoir appuyé." },
  too_dark: { en: "It's a bit dark. Try moving closer to a window or turning on a bright light.", fr: "Elle est un peu sombre. Rapprochez-vous d'une fenêtre ou allumez une lumière vive." },
  glare: { en: "There's some glare on the skin. Turn off the flash and tilt the phone slightly.", fr: "Il y a un reflet sur la peau. Désactivez le flash et inclinez légèrement le téléphone." },
  incision_cut_off: { en: "Part of the incision is cut off. Move the phone back a little so the whole line fits, top to bottom.", fr: "Une partie de l'incision est coupée. Reculez un peu le téléphone pour que toute la ligne soit visible, du haut jusqu'en bas." },
  too_far: { en: "The incision looks quite small. Bring the phone a little closer.", fr: "L'incision paraît petite. Rapprochez un peu le téléphone." },
  too_close: { en: "It's a bit too close. Move the phone back a little.", fr: "C'est un peu trop près. Reculez légèrement le téléphone." },
  not_incision: { en: "I can't see the incision in that one. Point the camera at the middle of your chest where the incision is.", fr: "Je ne vois pas l'incision sur celle-ci. Pointez la caméra vers le milieu de votre poitrine, là où se trouve l'incision." },
};

export function photoRetake(lang: L, issues: PhotoIssue[], attempt: number, maxAttempts: number): string {
  const tips = (issues.length ? issues : (["blurry"] as PhotoIssue[])).slice(0, 2).map((i) => RETAKE_TIPS[i][lang]);
  const left = maxAttempts - attempt;
  const tail = lang === "fr" ? `Essayons encore une fois.${left === 1 ? " Ce sera le dernier essai." : ""}` : `Let's try once more.${left === 1 ? " This will be the last try." : ""}`;
  return `${lang === "fr" ? "Presque!" : "Almost there."} ${tips.join(" ")} ${tail}`;
}

export function photoAccepted(lang: L): string {
  return lang === "fr" ? "Parfait, celle-ci est bien claire." : "That one came out nice and clear.";
}

export function photoGaveUp(lang: L): string {
  return lang === "fr"
    ? "Ce n'est pas grave, je garde la meilleure et l'équipe la regardera."
    : "That's okay, I'll keep the best one and the team will take a look.";
}

// ---------- Closing sequence (always runs before the call ends) ----------

/** Step 1. */
export function closingStart(lang: L): string {
  return lang === "fr" ? "On a presque fini. Juste une dernière chose." : "We're almost done. Just one last thing.";
}

/** Step 1, when the call's time limit is close: wrap up early, with at least a minute left. */
export function timeUp(lang: L): string {
  return lang === "fr" ? "Il nous reste peu de temps, alors on va conclure." : "We're nearly out of time, so let's wrap up.";
}

/** Step 3. */
export function anythingElse(lang: L): string {
  return lang === "fr"
    ? "Y a-t-il autre chose que vous aimeriez que je transmette à votre équipe de soins?"
    : "Is there anything else you'd like me to pass on to your care team?";
}

/** After a correction during the closing: re-read and ask again. */
export function updated(lang: L): string {
  return lang === "fr" ? "D'accord, c'est corrigé." : "Got it, I've fixed that.";
}

/** Goodbye after an early wrap-up when some questions are still open (they can finish in text). */
export function partialSaved(lang: L, firstName: string | null = null): string {
  const name = firstName ? `, ${firstName}` : "";
  return lang === "fr"
    ? `C'est noté${name}, vos réponses sont gardées. Vous pourrez finir les dernières questions ici par écrit, au revoir pour l'instant!`
    : `Got it${name}, your answers are saved. You can finish the last few questions here in the chat, bye for now!`;
}

// ---------- Step 2: deterministic read-back (generated by code, never by the model) ----------

export type PhotoOutcome = "clear" | "unclear" | "none" | null;

export function summary(answers: Answers, lang: L, photo: PhotoOutcome = null): string {
  const parts: string[] = [];
  const concerns = concernItems(answers);
  if (concerns.length) {
    parts.push((lang === "fr" ? "vous m'avez parlé de : " : "you told me about ") + concerns.map((id) => concernLabel(id, lang)).join(lang === "fr" ? ", " : ", "));
  } else {
    parts.push(lang === "fr" ? "aucun problème signalé pour votre incision ou votre état" : "no problems with your incision or how you're feeling");
  }
  if (Array.isArray(answers.wound_fluid_type)) parts.push((lang === "fr" ? "le liquide est " : "the fluid looks ") + formatAnswer(itemById("wound_fluid_type"), answers.wound_fluid_type, lang).toLowerCase());
  if (typeof answers.preference === "string")
    parts.push((lang === "fr" ? "vous préférez un suivi " : "you'd prefer a follow-up ") + formatAnswer(itemById("preference"), answers.preference, lang).toLowerCase());
  const barriers = barrierItems(answers);
  if (barriers.length) parts.push((lang === "fr" ? "sans " : "without ") + barriers.map((id) => itemById(id).short[lang]).join(", "));
  if (photo === "clear") parts.push(lang === "fr" ? "et votre photo est bien reçue" : "and your photo came through clearly");
  if (photo === "unclear") parts.push(lang === "fr" ? "et j'ai gardé votre meilleure photo" : "and I kept your best photo");
  if (photo === "none") parts.push(lang === "fr" ? "et pas de photo cette fois" : "and no photo this time");
  const body = parts.join(", ");
  return lang === "fr" ? `Voici ce que j'ai noté : ${body}.` : `Here's what I noted: ${body}.`;
}
