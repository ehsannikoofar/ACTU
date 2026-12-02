// Agent 3 knowledge base: the ONLY factual answers the assistant may give, read verbatim by code.
// Non-clinical process facts drawn from the pathway in the report (Fig. 7, Tables 9-11).
// ⚠ NEEDS CLINICAL / COMMUNICATIONS SIGN-OFF before any real use.

export const KB_TOPICS = ["why_asking", "what_next", "who_reviews", "visit_types", "photo", "contact", "privacy", "ai"] as const;
export type KbTopic = (typeof KB_TOPICS)[number];

export const KB_DESCRIPTIONS: Record<KbTopic, string> = {
  why_asking: "why we ask these questions / purpose of the questionnaire",
  what_next: "what happens after the questionnaire",
  who_reviews: "who looks at the answers / who decides",
  visit_types: "what kinds of follow-up visit are possible",
  photo: "how to send a photo of the incision",
  contact: "how to reach the unit / phone number",
  privacy: "what happens to this conversation / is it private / is this a demo",
  ai: "are you a real person / are you a nurse or doctor / can you give medical advice",
};

export function kbAnswer(topic: KbTopic, lang: "en" | "fr", phone: string): string {
  const en: Record<KbTopic, string> = {
    why_asking: "Your care team uses these answers to plan the right kind of follow-up for you, so you only travel to the hospital when you need to be seen in person.",
    what_next: "After you finish, a nurse practitioner reviews your answers before your visit, and the team will confirm how your follow-up will happen.",
    who_reviews: "Your answers go to your care team. A nurse practitioner reviews them and makes every decision about your follow-up.",
    visit_types: "Depending on your answers, your follow-up could be a video or phone visit, a visit at the unit, or, if you have stitches to remove, removal closer to home with a short check by the nurse practitioner.",
    photo: "At the end of our conversation I'll help you take a clear photo of your incision with your phone's camera. It goes only to your care team. If you can't take one, that's okay, just tell me.",
    contact: `You can reach the unit at ${phone}.`,
    privacy: "This conversation is used only to prepare your follow-up. This is a demonstration that uses made-up information.",
    ai: "I'm an AI assistant, not a real person, and not a nurse or a doctor. I can't give medical advice, but your care team can.",
  };
  const fr: Record<KbTopic, string> = {
    why_asking: "Votre équipe de soins utilise ces réponses pour planifier le bon type de suivi, afin que vous ne vous déplaciez à l'hôpital que lorsqu'une visite en personne est nécessaire.",
    what_next: "Une fois terminé, une infirmière praticienne examine vos réponses avant votre visite, et l'équipe vous confirmera comment se fera votre suivi.",
    who_reviews: "Vos réponses vont à votre équipe de soins. Une infirmière praticienne les examine et prend toutes les décisions concernant votre suivi.",
    visit_types: "Selon vos réponses, votre suivi pourrait se faire par vidéo ou par téléphone, par une visite à l'Unité ou, si vous avez des points de suture à retirer, par un retrait près de chez vous avec une courte vérification par l'infirmière praticienne.",
    photo: "À la fin de notre conversation, je vous aiderai à prendre une photo claire de votre incision avec la caméra de votre téléphone. Elle va seulement à votre équipe de soins. Si ce n'est pas possible, ce n'est pas grave, dites-le-moi.",
    contact: `Vous pouvez joindre l'Unité au ${phone}.`,
    privacy: "Cette conversation sert uniquement à préparer votre suivi. Il s'agit d'une démonstration qui utilise des renseignements fictifs.",
    ai: "Je suis un assistant d'intelligence artificielle, pas une vraie personne, ni une infirmière ni un médecin. Je ne peux pas donner de conseils médicaux, mais votre équipe de soins le peut.",
  };
  return (lang === "fr" ? fr : en)[topic];
}
