// The APN brief (V3 · B): one screen, read top to bottom in about 20 seconds.
// Order: recommendation → the report's two key questions → flags → key observations → photo →
// context → missing data; textbook notes, latest evidence and the index breakdown are folded.
// Server component: presentation only, all logic is in lib/ (tested).
import type { AssistantResult } from "@/lib/agents/assistant";
import { citeLabel, cardsForTopics } from "@/lib/knowledge/corpus";
import { ITEMS, concernItems, concernLabel, formatAnswer, itemById, type Answers, type Lang } from "@/lib/pathway/questionnaire";
import { PHOTO_FINDING_KEYS } from "@/lib/pathway/suitability";
import { flagText, isRedFlag } from "../../components";

type T = (key: string, vars?: Record<string, string | number>) => string;
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

const Chip = ({ children, tone = "neutral", title }: { children: React.ReactNode; tone?: string; title?: string }) => (
  <span className={`badge ${tone} chip`} title={title}>{children}</span>
);

export function ApnBrief({ a, answers, t, lang }: { a: AssistantResult; answers: Answers; t: T; lang: Lang }) {
  const s = a.suitability;
  const kq = s.keyQuestions;
  const suggestion = s.options[0];
  const concerns = concernItems(answers);
  const red = s.flags.filter(isRedFlag);
  const other = s.flags.filter((f) => !isRedFlag(f));
  const presentFindings = a.photo ? PHOTO_FINDING_KEYS.filter((k) => a.photo!.findings[k].present) : [];
  const topics = [...new Set(ITEMS.filter((i) => concerns.includes(i.id)).flatMap((i) => i.topics))];
  const cards = cardsForTopics(topics.length ? topics : ["wound"]);
  const kqTone = (v: string) => (v === "yes" ? "danger" : v === "no" ? "ok" : "warn");

  return (
    <div className="brief stack">
      {/* 1. Recommendation */}
      <div className={`brief-rec ${s.apnAttention ? "attn" : ""}`}>
        <div className="row" style={{ alignItems: "baseline", justifyContent: "space-between" }}>
          <span className="small muted">{t("br.suggested")}</span>
          <span className="small"><strong>{s.score}</strong>/100 · {t("as.index")}</span>
        </div>
        <p className="brief-setting">
          {t(`route.${suggestion}`)}
          {suggestion === "virtual_visit" && <span className="muted"> · {t(`vm.${s.virtualMode}`)}</span>}
        </p>
        {a.chart.headline && <p className="brief-headline">{a.chart.headline}</p>}
        <p className="small muted">{t("br.apnDecides")}</p>
      </div>

      {/* 2. The two key questions (report Table 8) */}
      <div>
        <h3>{t("kq.title")}</h3>
        <dl className="kq">
          <dt>{t("kq.sutures")}</dt>
          <dd>
            <Chip tone={kq.sutures === "yes" ? "warn" : kqTone(kq.sutures)}>{t(`kq.${kq.sutures === "unknown" ? "unknown" : kq.sutures}`)}</Chip>{" "}
            <span className="small muted">{t(`closure.${a.chart.closure_method}`)} — <q>{a.chart.closure_evidence}</q></span>
          </dd>
          <dt>{t("kq.concern")}</dt>
          <dd>
            <Chip tone={kqTone(kq.concern)}>{t(`kq.${kq.concern}`)}</Chip>{" "}
            {(concerns.length > 0 || presentFindings.length > 0) && (
              <span className="small">
                {[...concerns.map((id) => concernLabel(id, lang)), ...presentFindings.map((k) => `${t(`finding.${k}`)} (${t("src.photo")})`)].join(" · ")}
              </span>
            )}
          </dd>
        </dl>
      </div>

      {/* 3. Flags */}
      {s.flags.length > 0 && (
        <div>
          <h3>{t("as.flags")}</h3>
          <ul className="brief-list">
            {red.map((f, i) => <li key={`r${i}`} className="red">🔴 {flagText(f, t, lang)}</li>)}
            {other.map((f, i) => <li key={`o${i}`} className={f.kind === "glycemia" ? "amber" : "grey"}>{f.kind === "glycemia" ? "🟠" : "⚪"} {flagText(f, t, lang)}</li>)}
          </ul>
        </div>
      )}

      {/* 4. Key observations */}
      {a.chart.key_observations.length > 0 && (
        <div>
          <h3>{t("br.observations")}</h3>
          <ul className="brief-list">
            {a.chart.key_observations.map((o, i) => (
              <li key={i} className={o.important ? "strong" : ""}>
                {o.text} <Chip>{t(`src.${o.source}`)}</Chip>
                {o.citation && <> <Chip tone="info" title={t("br.citeTitle")}>📖 {o.citation}</Chip></>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 5. Photo */}
      <div>
        <h3>{t("as.photoReview")}</h3>
        {!a.photo ? (
          <p className="small muted">{t("pr.noPhoto")}</p>
        ) : (
          <p className="small">
            <Chip tone={a.photo.usable ? "ok" : "warn"}>{a.photo.usable ? t("br.photoUsable") : t("br.photoNotUsable")}</Chip> {a.photo.description}
            {presentFindings.length === 0 && a.photo.usable && <> <span className="muted">· {t("br.noFindings")}</span></>}
          </p>
        )}
      </div>

      {/* 6. Context (never excludes) */}
      {(a.chart.relevant_history.length > 0 || a.chart.medications_of_note.length > 0 || a.glycemia.flag) && (
        <div>
          <h3>{t("br.context")}</h3>
          <ul className="brief-list compact">
            {a.chart.relevant_history.length > 0 && <li><strong>{t("as.history")}:</strong> {a.chart.relevant_history.join(" · ")}</li>}
            {a.chart.medications_of_note.length > 0 && <li><strong>{t("as.meds")}:</strong> {a.chart.medications_of_note.join(" · ")}</li>}
            {typeof answers.pain_score === "number" && <li><strong>{cap(itemById("pain_score").short[lang])}:</strong> {formatAnswer(itemById("pain_score"), answers.pain_score, lang)}</li>}
          </ul>
          <p className="small muted">{t("br.contextNote")}</p>
        </div>
      )}

      {/* 7. Missing */}
      {a.chart.data_gaps.length > 0 && (
        <div>
          <h3>{t("as.gaps")}</h3>
          <ul className="brief-list compact grey">{a.chart.data_gaps.map((g, i) => <li key={i}>{g}</li>)}</ul>
        </div>
      )}

      {/* Folded: textbook notes, latest evidence, index breakdown */}
      <details>
        <summary>📖 {t("br.references", { n: cards.length })}</summary>
        <p className="small muted">{t("br.referencesNote")}</p>
        <ul className="brief-list compact">
          {cards.map((c) => (
            <li key={c.id}>
              <strong>{c.title}.</strong> {c.apn} {c.sources.map((x, i) => <Chip key={i} tone="info">{citeLabel(x.book, x.page)}</Chip>)}
              {c.applicability && <div className="small muted">{c.applicability}</div>}
            </li>
          ))}
        </ul>
      </details>

      <details>
        <summary>🔎 {t("br.evidence")}</summary>
        <p className="small muted">{t("br.evidenceNote")}</p>
        {!a.evidence || a.evidence.status === "disabled" ? (
          <p className="small muted">{t("br.evidenceOff")}</p>
        ) : a.evidence.status === "unavailable" ? (
          <p className="small muted">{t("br.evidenceUnavailable")}</p>
        ) : (
          a.evidence.queries.map((q) => (
            <div key={q.id}>
              <p className="small"><strong>{q.query}</strong> <span className="muted">({q.reason})</span></p>
              <ul className="brief-list compact">
                {q.papers.map((p, i) => (
                  <li key={i}>
                    <a href={p.url} target="_blank" rel="noreferrer">{p.title}</a>{" "}
                    <span className="small muted">{p.journal} {p.year ?? ""}{p.types.length ? ` · ${p.types.join(", ")}` : ""}{p.citedBy !== null ? ` · ${t("br.cited", { n: p.citedBy })}` : ""}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </details>

      <details>
        <summary>{t("br.breakdown", { score: s.score })}</summary>
        <p className="small muted">{t("as.illustrative")}</p>
        <div className="comp">
          {s.components.map((c) => (
            <div key={c.key} style={{ display: "contents" }}>
              <span>{t(`comp.${c.key}`)} <span className="small muted">— {c.detail}</span></span>
              <span className="pts">{c.points}/{c.max}</span>
            </div>
          ))}
        </div>
        {a.photo && (
          <table className="data" style={{ marginTop: 8 }}>
            <tbody>
              {PHOTO_FINDING_KEYS.map((k) => {
                const f = a.photo!.findings[k];
                return (
                  <tr key={k}>
                    <th scope="row" style={{ textTransform: "none", fontSize: "0.9rem", color: "inherit", letterSpacing: 0 }}>{t(`finding.${k}`)}</th>
                    <td><span className={`badge ${f.present ? "danger" : "ok"}`}>{f.present ? t("as.present") : t("as.absent")}</span></td>
                    <td className="small muted">{Math.round(f.confidence * 100)}% · {f.evidence}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </details>

      <details>
        <summary>{t("as.trace", { n: a.trace.length })}</summary>
        <p className="small muted">{t("as.via", { transport: a.mcpTransport, model: a.model })}</p>
        <p className="small muted">{t("as.source")}: {a.chart.or_note_source}</p>
        <ul className="trace">
          {a.trace.map((x, i) => (
            <li key={i} className={x.ok ? "" : "err"}><span className="mono">{x.tool}</span> · {x.ms} ms<br /><span className="small muted">{x.source ?? "—"}</span></li>
          ))}
        </ul>
      </details>
    </div>
  );
}
