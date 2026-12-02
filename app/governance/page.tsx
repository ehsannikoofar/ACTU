// "How the AI is governed" (V3 · F2): what each agent does and never does, where data goes, the safety
// guardrails, live knowledge-base and shadow-mode results, the audit log and the readiness checklist.
// Bilingual content is kept here, next to the page, because it is long-form text.
import { readAudit } from "@/lib/audit";
import { config } from "@/lib/config";
import { COHORT } from "@/lib/demo/cohort";
import { getT } from "@/lib/i18n/server";
import { CARDS, GAPS, booksAvailable, verifyCitations } from "@/lib/knowledge/corpus";
import { enrollmentState, getState } from "@/lib/store";

export const dynamic = "force-dynamic";

type L = "en" | "fr";
const x = (en: string, fr: string) => ({ en, fr });

const PRINCIPLES = [
  x("AI recommends; the APN makes every decision.", "L'IA recommande; l'IPA prend chaque décision."),
  x("In-person care stays the default. A new concern or any doubt keeps the visit in person (report Table 8).", "Les soins en personne restent la norme. Une nouvelle préoccupation ou un doute maintient la visite en personne (tableau 8 du rapport)."),
  x("Patient characteristics inform but never exclude: the 2026 chart review found no factor that predicted a concern.", "Les caractéristiques des patients éclairent mais n'excluent jamais : la revue de dossiers de 2026 n'a trouvé aucun facteur prédictif."),
  x("Before any real use, the assistant runs in shadow mode and is validated on local data (report §8.3, Table 12).", "Avant toute utilisation réelle, l'assistant fonctionne en mode fantôme et est validé sur des données locales (rapport §8.3, tableau 12)."),
];

const AGENTS = [
  { name: x("Agent 1 · Outreach", "Agent 1 · Liaison"), does: x("Sends the MyChart questionnaire (V−72 h), a reminder (V−48 h), and calls non-responders (V−24 h) to collect the same answers.", "Envoie le questionnaire MyChart (V−72 h), un rappel (V−48 h) et appelle les non-répondants (V−24 h) pour recueillir les mêmes réponses."), never: x("Gives medical advice or decides where the patient is seen.", "Donne des conseils médicaux ou décide où le patient est vu.") },
  { name: x("Agent 2 · Clinical Decision Assistant", "Agent 2 · Assistant à la décision clinique"), does: x("Reviews the photo, answers and Epic chart (read-only MCP), grounded in the reference books and current literature; applies the report's 2 questions → 4 settings; writes a one-glance brief with sources.", "Examine la photo, les réponses et le dossier Epic (MCP en lecture seule), avec les ouvrages de référence et la littérature récente; applique les 2 questions → 4 milieux du rapport; rédige un résumé avec sources."), never: x("Records a decision, writes to Epic on its own, or cites anything it was not given.", "Enregistre une décision, écrit seul dans Epic ou cite une source qu'on ne lui a pas fournie.") },
  { name: x("Agent 3 · Kory (virtual assistant)", "Agent 3 · Kory (assistant virtuel)"), does: x("Talks with the patient by video or text to complete the same questionnaire, answers common questions from reviewed content only, and coaches a clear wound photo.", "Parle avec le patient par vidéo ou texte pour remplir le même questionnaire, répond aux questions courantes à partir de contenu révisé seulement et guide une photo claire de la plaie."), never: x("Says it is a nurse or doctor, gives personal medical advice, or interprets symptoms. Always discloses it is an AI.", "Se présente comme infirmière ou médecin, donne des conseils médicaux personnels ou interprète des symptômes. Il dit toujours qu'il est une IA.") },
];

const FLOWS = [
  { to: x("Epic (sandbox)", "Epic (bac à sable)"), sent: x("Reads the chart with the clinician's SMART on FHIR session (server-side token). Writes one clinical note when the APN decides.", "Lit le dossier avec la session SMART on FHIR du clinicien (jeton côté serveur). Écrit une note clinique quand l'IPA décide."), never: x("Tokens never reach the browser or the logs.", "Les jetons n'atteignent jamais le navigateur ni les journaux."), where: x("Epic", "Epic") },
  { to: x("Anthropic Claude API", "API Claude d'Anthropic"), sent: x("Questionnaire answers, the wound photo, chart excerpts through MCP, conversation text, reference-book excerpts.", "Réponses, photo de la plaie, extraits du dossier par MCP, texte des conversations, extraits des ouvrages de référence."), never: x("Synthetic demo data only in this proof of concept.", "Données de démonstration synthétiques seulement dans cette preuve de concept."), where: x("Vendor cloud; residency and agreement to confirm before a pilot", "Infonuagique du fournisseur; résidence et entente à confirmer avant un projet pilote") },
  { to: x("Tavus (video avatar)", "Tavus (avatar vidéo)"), sent: x("The patient's voice and camera during the call, the conversation text, and the patient's first name in the greeting.", "La voix et la caméra du patient pendant l'appel, le texte de la conversation et le prénom du patient dans la salutation."), never: x("The wound photo: it is uploaded to this app only, never through the video call.", "La photo de la plaie : elle est téléversée dans cette application seulement, jamais par l'appel vidéo."), where: x("Vendor cloud (likely US); to verify", "Infonuagique du fournisseur (probablement aux É.-U.); à vérifier") },
  { to: x("Arca (literature search)", "Arca (recherche documentaire)"), sent: x("Generic topic searches from a fixed list, e.g. \"sternal wound infection after median sternotomy\".", "Recherches par sujet tirées d'une liste fixe, p. ex. « infection de plaie sternale »."), never: x("Any patient information: no names, IDs, dates or chart text.", "Aucune information sur le patient : ni nom, ni identifiant, ni date, ni texte du dossier."), where: x("Public research data, read-only", "Données de recherche publiques, lecture seule") },
  { to: x("This app (local)", "Cette application (locale)"), sent: x("Demo state, photos, and an audit log of clinical actions (who, what, when).", "État de la démo, photos et journal des actions cliniques (qui, quoi, quand)."), never: x("The audit log stores IDs only: no tokens and no patient-identifying fields.", "Le journal ne conserve que des identifiants : ni jetons ni champs identifiants."), where: x("The presenter's laptop", "L'ordinateur du présentateur") },
];

const GUARDRAILS = [
  x("Every medical fact Kory says comes from reviewed knowledge cards, word for word; otherwise it refers the patient to the care team.", "Chaque fait médical dit par Kory provient mot à mot de fiches révisées; sinon il renvoie à l'équipe de soins."),
  x("Safety sentences (AI disclosure, 911, read-back, photo coaching) are fixed text in code, not generated.", "Les phrases de sécurité (divulgation IA, 911, relecture, conseils photo) sont du texte fixe, non généré."),
  x("Answers are submitted only after the patient confirms a code-generated read-back.", "Les réponses ne sont soumises qu'après confirmation d'une relecture générée par le code."),
  x("The pathway logic and the Suitability Index are deterministic, unit-tested code; the model only supplies photo findings and the closure method.", "La logique du cheminement et l'indice sont du code déterministe testé; le modèle ne fournit que les constats de la photo et la méthode de fermeture."),
  x("Book citations are checked word for word against the cited page; citations the model was not given are removed.", "Les citations sont vérifiées mot à mot contre la page citée; celles non fournies au modèle sont retirées."),
  x("Single-use, short-lived links with no personal information in the URL.", "Liens à usage unique et de courte durée, sans renseignement personnel dans l'URL."),
];

const READINESS = [
  { item: x("Synthetic-data proof of concept, connected to the Epic sandbox", "Preuve de concept avec données synthétiques, connectée au bac à sable Epic"), done: true },
  { item: x("Clinical sign-off: questionnaire wording (FR translation), knowledge cards, concern rules, photo coaching", "Approbation clinique : libellés (traduction FR), fiches, règles de préoccupation, conseils photo"), done: false },
  { item: x("Privacy impact assessment (PHIPA) and vendor agreements (Anthropic, Tavus), data residency", "Évaluation des facteurs relatifs à la vie privée (LPRPS) et ententes avec les fournisseurs (Anthropic, Tavus), résidence des données"), done: false },
  { item: x("Licensed copies of the reference books and UOHI patient-education material for patient answers", "Copies sous licence des ouvrages et matériel d'enseignement de l'ICUO pour les réponses aux patients"), done: false },
  { item: x("Shadow-mode validation on local data with agreed thresholds (report Table 14)", "Validation en mode fantôme sur données locales avec seuils convenus (tableau 14 du rapport)"), done: false },
  { item: x("Epic production app review, security review and accessibility audit", "Examen de l'application de production Epic, examen de sécurité et audit d'accessibilité"), done: false },
];

export default async function Governance() {
  const { t, lang } = await getT();
  const L = lang as L;
  const cites = verifyCitations();
  const decisions = COHORT.map((e) => enrollmentState(e.id).decision).filter((d): d is NonNullable<typeof d> => Boolean(d && d.aiSuggested));
  const agreed = decisions.filter((d) => d.aiSuggested === d.route).length;
  const shadow = decisions.filter((d) => d.shadow);
  const audits = readAudit(30, undefined, getState().demo.startedAt);

  return (
    <div className="stack">
      <h1>{t("gov.title")}</h1>
      <p className="lead">{t("gov.lead")}</p>

      <section className="card">
        <h2>{t("gov.principles")}</h2>
        <ul>{PRINCIPLES.map((p, i) => <li key={i}>{p[L]}</li>)}</ul>
      </section>

      <section className="card">
        <h2>{t("gov.agents")}</h2>
        <table className="data">
          <thead><tr><th>{t("gov.agent")}</th><th>{t("gov.does")}</th><th>{t("gov.never")}</th></tr></thead>
          <tbody>{AGENTS.map((a, i) => <tr key={i}><th scope="row" style={{ textTransform: "none", letterSpacing: 0, color: "inherit" }}>{a.name[L]}</th><td>{a.does[L]}</td><td>{a.never[L]}</td></tr>)}</tbody>
        </table>
      </section>

      <section className="card">
        <h2>{t("gov.flows")}</h2>
        <table className="data">
          <thead><tr><th>{t("gov.to")}</th><th>{t("gov.sent")}</th><th>{t("gov.notSent")}</th><th>{t("gov.where")}</th></tr></thead>
          <tbody>{FLOWS.map((f, i) => <tr key={i}><th scope="row" style={{ textTransform: "none", letterSpacing: 0, color: "inherit" }}>{f.to[L]}</th><td>{f.sent[L]}</td><td>{f.never[L]}</td><td className="small">{f.where[L]}</td></tr>)}</tbody>
        </table>
        <p className="small muted">{t(config.arca.enabled ? "gov.arcaOn" : "gov.arcaOff")}</p>
      </section>

      <div className="grid grid-2">
        <section className="card">
          <h2>{t("gov.guardrails")}</h2>
          <ul>{GUARDRAILS.map((g, i) => <li key={i}>{g[L]}</li>)}</ul>
        </section>
        <section className="card">
          <h2>{t("gov.kb")}</h2>
          <ul>
            <li>{t("gov.kbCards", { cards: CARDS.length, gaps: GAPS.length })}</li>
            <li>{booksAvailable() ? t("gov.kbBooks") : t("gov.kbNoBooks")}</li>
            <li>{cites ? <><span className={`badge ${cites.found === cites.checked ? "ok" : "danger"}`}>{cites.found}/{cites.checked}</span> {t("gov.kbCites")}</> : t("gov.kbCitesOff")}</li>
          </ul>
          <h2 style={{ marginTop: 12 }}>{t("gov.shadow")}</h2>
          {decisions.length === 0 ? (
            <p className="small muted">{t("gov.shadowNone")}</p>
          ) : (
            <p>{t("gov.shadowStats", { n: decisions.length, agreed, pct: Math.round((100 * agreed) / decisions.length), shadow: shadow.length })}</p>
          )}
          <p className="small muted">{t("gov.shadowNote")}</p>
        </section>
      </div>

      <section className="card">
        <h2>{t("gov.readiness")}</h2>
        <ul style={{ listStyle: "none", padding: 0 }} className="stack">
          {READINESS.map((r, i) => <li key={i}>{r.done ? "✅" : "⬜"} {r.item[L]}</li>)}
        </ul>
      </section>

      <section className="card">
        <h2>{t("gov.audit")}</h2>
        <p className="small muted">{t("gov.auditNote")}</p>
        <ul className="small" style={{ paddingLeft: 18 }}>
          {audits.map((a, i) => (
            <li key={i}><span className="mono">{a.at.slice(11, 19)}</span> · {a.actor.kind === "agent" ? t(`actor.${a.actor.name}`) : t(`actor.${a.actor.kind}`)} · <span className="mono">{a.action}</span>{a.enrollmentId ? <span className="muted"> · {a.enrollmentId}</span> : null}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}
