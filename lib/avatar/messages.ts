// Fixed (non-generated) texts spoken or shown by Kory, the ACTU virtual assistant (Agent 3).
// Everything safety-related, every medical fact, the photo coaching and the read-back are written
// here (or in the reviewed knowledge cards), never by the model. Plain sentences only: they are also
// spoken by the Tavus avatar, so no lists or markdown. EN/FR (FR is a draft translation).
import {
  ITEMS,
  concernItems,
  concernLabel,
  barrierItems,
  formatAnswer,
  itemById,
  type Answers,
} from "@/lib/pathway/questionnaire";

type L = "en" | "fr";
export const ASSISTANT_NAME = "Kory";

const hi = (name: string | null, lang: L) => (name ? (lang === "fr" ? `Bonjour ${name}` : `Hi ${name}`) : lang === "fr" ? "Bonjour" : "Hi");

export function greeting(lang: L, firstName: string | null = null): string {
  return lang === "fr"
    ? `${hi(firstName, lang)}, je m'appelle ${ASSISTANT_NAME}, l'assistant virtuel de l'Unité de triage cardiaque aiguë. Je suis un assistant d'intelligence artificielle, pas une infirmière ni un médecin. Je vais passer avec vous les questions du formulaire avant la visite, ce qui prend environ cinq minutes, et à la fin je vous aiderai à prendre une photo claire de votre incision. Votre équipe de soins examinera tout avant votre visite. Si vous avez une douleur à la poitrine, de la difficulté à respirer ou si vous vous évanouissez, composez le 911. Quand vous êtes prêt, on commence.`
    : `${hi(firstName, lang)}, I'm ${ASSISTANT_NAME}, the virtual assistant for the Acute Cardiac Triage Unit. I'm an AI assistant, not a nurse or a doctor. I'll go through the questions from your pre-visit form with you, which takes about five minutes, and at the end I'll help you take a clear photo of your incision. Your care team will review everything before your visit. If you have chest pain, trouble breathing or you faint, call 911. Whenever you're ready, we can start.`;
}

export function resumeGreeting(lang: L, firstName: string | null = null): string {
  return lang === "fr"
    ? `${hi(firstName, lang)}, c'est ${ASSISTANT_NAME} de nouveau. Je suis une intelligence artificielle, pas une infirmière ni un médecin. Reprenons là où nous nous étions arrêtés.`
    : `${hi(firstName, lang)}, it's ${ASSISTANT_NAME} again. I'm an AI, not a nurse or a doctor. Let's pick up where we left off.`;
}

/** Acknowledgements for a concerning answer. Rotated so Kory never repeats the same sentence. */
const CONCERN_ACKS: Record<L, string[]> = {
  en: [
    "I've noted that for your care team so they can look at it before your visit.",
    "That's important, and it's now in your notes for the nurse practitioner.",
    "Okay, I've flagged that for the team to review.",
  ],
  fr: [
    "Je l'ai noté pour votre équipe de soins, qui pourra le regarder avant votre visite.",
    "C'est important, et c'est maintenant dans vos notes pour l'infirmière praticienne.",
    "D'accord, je l'ai signalé à l'équipe pour qu'elle l'examine.",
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

export function submitted(lang: L, firstName: string | null = null): string {
  const name = firstName ? (lang === "fr" ? `, ${firstName}` : `, ${firstName}`) : "";
  return lang === "fr"
    ? `C'est envoyé${name}. Une infirmière praticienne examinera vos réponses et votre photo avant votre visite, et l'équipe vous confirmera comment se fera votre suivi. Prenez bien soin de vous.`
    : `All sent${name}. A nurse practitioner will review your answers and your photo before your visit, and the team will confirm how your follow-up will happen. Take good care of yourself.`;
}

export function alreadySubmitted(lang: L): string {
  return lang === "fr" ? "Vos réponses ont déjà été envoyées à votre équipe de soins." : "Your answers have already been sent to your care team.";
}

// ---------- Guided wound photo (end of the interview) ----------

export function photoIntro(lang: L, firstName: string | null): string {
  const n = firstName ? (lang === "fr" ? `, ${firstName}` : `, ${firstName}`) : "";
  return lang === "fr"
    ? `Merci pour toutes ces réponses${n}. Dernière étape : une photo de votre incision, c'est l'une des choses les plus utiles pour votre équipe. Placez-vous près d'une fenêtre ou sous une bonne lumière, sans flash. Tenez le téléphone à environ trente centimètres, droit au-dessus de la poitrine, pour que toute l'incision soit visible, du haut jusqu'en bas. Quand vous êtes prêt, appuyez sur le bouton photo. Si quelqu'un peut vous aider, c'est encore plus facile.`
    : `Thanks for going through all of that${n}. Last step: a photo of your incision, which is one of the most useful things for your care team. Find a spot near a window or under good light, and turn off the flash. Hold the phone about a foot away, straight above your chest, so the whole incision fits in the picture from top to bottom. When you're ready, tap the photo button. If someone can help you hold the phone, even better.`;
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
    ? "Ce n'est pas grave, je garde la dernière photo et je note qu'elle n'était pas très claire. L'équipe pourra vous en redemander une au besoin."
    : "That's okay. I'll keep the last one and note that it wasn't very clear, so the team can ask for another if they need it.";
}

export function photoDeclined(lang: L): string {
  return lang === "fr" ? "D'accord, sans problème. Je le note pour l'équipe." : "No problem at all. I'll let the team know.";
}

// ---------- Deterministic read-back (generated by code, never by the model) ----------

export function summary(answers: Answers, lang: L): string {
  const parts: string[] = [];
  const concerns = concernItems(answers);
  if (concerns.length) {
    parts.push((lang === "fr" ? "Vous m'avez signalé : " : "You told me about ") + concerns.map((id) => concernLabel(id, lang)).join("; "));
  } else {
    parts.push(lang === "fr" ? "Aucun problème signalé pour votre plaie ou votre état général" : "No problems with your wound or how you're feeling");
  }
  if (Array.isArray(answers.wound_fluid_type)) parts.push((lang === "fr" ? "le liquide est " : "the fluid looks ") + formatAnswer(itemById("wound_fluid_type"), answers.wound_fluid_type, lang).toLowerCase());
  if (typeof answers.pain_score === "number") parts.push(lang === "fr" ? `une douleur à ${answers.pain_score} sur 10` : `pain at ${answers.pain_score} out of 10`);
  if (typeof answers.preference === "string")
    parts.push((lang === "fr" ? "vous préférez un suivi " : "you'd prefer a follow-up ") + formatAnswer(itemById("preference"), answers.preference, lang).toLowerCase());
  const barriers = barrierItems(answers);
  if (barriers.length) parts.push((lang === "fr" ? "sans " : "without ") + barriers.map((id) => itemById(id).short[lang]).join(", "));
  const readings = ITEMS.filter((i) => i.section === "readings" && i.type !== "boolean" && typeof answers[i.id] === "number");
  if (readings.length) parts.push(readings.map((i) => `${i.short[lang]} ${formatAnswer(i, answers[i.id], lang)}`).join(", "));
  if (answers.photo_sent === "yes") parts.push(lang === "fr" ? "et votre photo est bien reçue" : "and your photo came through");
  if (answers.photo_sent === "no") parts.push(lang === "fr" ? "et la photo n'était pas claire" : "and the photo wasn't clear");
  return lang === "fr" ? `Voici ce que j'ai noté. ${parts.join(", ")}. Est-ce que c'est exact?` : `Here's what I noted. ${parts.join(", ")}. Is that right?`;
}
