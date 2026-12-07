import Link from "next/link";
import { notFound } from "next/navigation";
import type { AssistantResult } from "@/lib/agents/assistant";
import { readAudit } from "@/lib/audit";
import { now } from "@/lib/clock";
import { config } from "@/lib/config";
import { enrollmentById, procedureDate, visitAt } from "@/lib/demo/cohort";
import { patientName } from "@/lib/epic/fhir";
import { formatDate, formatDateTime } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { outreachStatus } from "@/lib/pathway/outreach";
import { ITEMS, SECTIONS, SECTION_TITLES, concernItems, concernLabel, formatAnswer, isEnabled } from "@/lib/pathway/questionnaire";
import { SETTINGS } from "@/lib/pathway/suitability";
import { getSession, validToken } from "@/lib/session";
import { clinicianFhir, photoUrl, syncOutreach } from "@/lib/service";
import { enrollmentState, getState } from "@/lib/store";
import { StageBadge, WriteBadge } from "../../components";
import { ApnBrief } from "./apn-brief";
import { AssistantRunner } from "./assistant-runner";
import { DecisionForm } from "./decision-form";

export const dynamic = "force-dynamic";

export default async function PatientReview(props: PageProps<"/patients/[id]">) {
  const { id } = await props.params;
  const e = enrollmentById(id);
  if (!e) notFound();
  const { t, lang } = await getT();
  const session = await getSession();
  if (config.dataSource === "epic" && !validToken(session?.clinician)) {
    return (
      <div className="stack">
        <p className="notice">{t("wl.signInNeeded")}</p>
        <a className="btn" href="/signin" target="_top">{t("auth.signIn")}</a>
      </div>
    );
  }
  syncOutreach();
  const fhir = clinicianFhir(session);
  const patient = await fhir?.read("Patient", e.fhirPatientId).catch(() => null);
  const s = getState();
  const st = enrollmentState(e.id);
  const v = visitAt(s.demo.startedAt);
  const status = outreachStatus(v, st.events, e.mychartUser !== null, now());
  const a = st.assistant as AssistantResult | null;
  // V3 · F1 shadow mode: the APN decides first; the AI's view is revealed only after the decision.
  const shadowHidden = Boolean(getState().demo.shadowMode) && !st.decision;
  const age = patient?.birthDate ? Math.floor((now().getTime() - Date.parse(patient.birthDate)) / (365.25 * 86_400_000)) : null;
  const img = photoUrl(st, e.id);
  const audits = readAudit(12, e.id, s.demo.startedAt);

  return (
    <div className="stack">
      <p><Link href="/worklist">← {t("pr.back")}</Link></p>
      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h1>{patientName(patient) ?? e.sandboxName}</h1>
          <p className="lead">
            {age !== null && `${t("pr.age", { age })} · `}
            {patient?.gender ? `${t(`sex.${patient.gender}`)} · ` : ""}
            {t(`proc.${e.procedure.code}`)} {t("pr.on")} {formatDate(procedureDate(e, s.demo.startedAt), lang)} ({t("wl.synthetic")})
            <br />
            {t("pr.visit")}: <strong>{formatDateTime(v, lang)}</strong> · {t("pr.distance", { km: e.distanceKm })}
          </p>
        </div>
        <StageBadge stage={status.stage} t={t} />
      </div>
      {!patient && <p className="notice warn">{t("pr.patientUnavailable")}</p>}

      <div className="review">
        {/* ---------- Main: the AI brief and the APN decision ---------- */}
        <div className="review-main stack">
          <section className="card" aria-labelledby="assist-h">
            <h2 id="assist-h">{t("as.title")}</h2>
            <p className="small muted">{t("as.what")}</p>
            <AssistantRunner enrollmentId={e.id} hasResult={a !== null} ready={st.answers !== null} claudeReady={config.claude.configured} />
            {a && shadowHidden && <p className="notice info" style={{ marginTop: 16 }}>🕶️ {t("sh.hidden")}</p>}
            {a && !shadowHidden && (
              <div style={{ marginTop: 16 }}>
                {st.decision?.aiSuggested && (
                  <p className={`notice ${st.decision.aiSuggested === st.decision.route ? "ok" : "warn"}`}>
                    {st.decision.shadow ? "🕶️ " : ""}
                    {t(st.decision.aiSuggested === st.decision.route ? "sh.agreed" : "sh.disagreed", { apn: t(`route.${st.decision.route}`), ai: t(`route.${st.decision.aiSuggested}`) })}
                  </p>
                )}
                <ApnBrief a={a} answers={st.answers ?? {}} t={t} lang={lang} />
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="decision-h">
            <h2 id="decision-h">{t("dec.title")}</h2>
            <DecisionForm
              enrollmentId={e.id}
              options={a && !shadowHidden ? [...a.suitability.options, ...SETTINGS.filter((x) => !a.suitability.options.includes(x))] : SETTINGS}
              suggested={shadowHidden ? null : a?.suitability.options[0] ?? null}
              existing={st.decision}
              distanceKm={e.distanceKm}
            />
          </section>
        </div>

        {/* ---------- Side: what was collected, quieter ---------- */}
        <aside className="review-side stack" aria-label={t("pr.collected")}>
          <section className="card" aria-labelledby="photo-h">
            <h2 id="photo-h">{t("pr.photo")}</h2>
            {img ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="photo" src={img} alt={t("pr.photoAlt")} />
                <p className="small muted">{t("pr.photoSource", { source: t(`source.${st.photo!.source}`) })}</p>
              </>
            ) : (
              <p className="muted">{t("pr.noPhoto")}</p>
            )}
            {st.photoFollowUp && (
              <p className="notice warn small" role="status">
                <strong>{t("pr.photoFollowUp")}:</strong> {st.photoFollowUp.detail}
              </p>
            )}
          </section>

          <section className="card" aria-labelledby="answers-h">
            <h2 id="answers-h">{t("pr.answers")}</h2>
            {st.answers && (
              <p className="small">
                {concernItems(st.answers).length === 0 ? (
                  <span className="badge ok">{t("pr.noConcerns")}</span>
                ) : (
                  concernItems(st.answers).map((id) => <span key={id} className="badge danger" style={{ margin: "0 6px 6px 0" }}>{concernLabel(id, lang)}</span>)
                )}
              </p>
            )}
            {!st.answers && st.answersInProgress ? (
              <>
                <p className="notice small" role="status">{t("pr.inProgress")}</p>
                <p className="small">
                  {concernItems(st.answersInProgress.answers).map((id) => <span key={id} className="badge danger" style={{ margin: "0 6px 6px 0" }}>{concernLabel(id, lang)}</span>)}
                </p>
                <table className="data">
                  <tbody>
                    {ITEMS.filter((i) => st.answersInProgress!.answers[i.id] !== undefined).map((i) => (
                      <tr key={i.id}>
                        <th scope="row" style={{ textTransform: "none", fontSize: "0.92rem", color: "inherit", letterSpacing: 0 }}>{i.text[lang]}</th>
                        <td style={{ width: 120 }}>{formatAnswer(i, st.answersInProgress!.answers[i.id], lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            ) : !st.answers ? (
              <p className="muted">{t("pr.noAnswers")}</p>
            ) : (
              <>
                <p className="small muted">{t("pr.answersSource", { source: t(`source.${st.answersSource ?? "mychart"}`) })}</p>
                <details>
                  <summary className="small">{t("pr.allAnswers")}</summary>
                {SECTIONS.map((sec) => {
                  const rows = ITEMS.filter((i) => i.section === sec && isEnabled(i, st.answers!) && (i.required || st.answers![i.id] !== undefined));
                  if (!rows.length) return null;
                  return (
                    <table key={sec} className="data" style={{ marginBottom: 12 }}>
                      <caption style={{ textAlign: "left", fontWeight: 700 }}>{SECTION_TITLES[sec][lang]}</caption>
                      <tbody>
                        {rows.map((i) => {
                          const ans = st.answers![i.id];
                          const tone = ans !== undefined && ans === i.concernWhen ? "danger" : ans !== undefined && ans === i.barrierWhen ? "warn" : "neutral";
                          return (
                            <tr key={i.id}>
                              <th scope="row" style={{ textTransform: "none", fontSize: "0.92rem", color: "inherit", letterSpacing: 0 }}>{i.text[lang]}</th>
                              <td style={{ width: 120 }}>
                                <span className={`badge ${tone}`}>{formatAnswer(i, ans, lang)}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  );
                })}
                </details>
              </>
            )}
          </section>

          <section className="card" aria-labelledby="outreach-h">
            <h2 id="outreach-h">{t("pr.outreach")}</h2>
            <ol className="timeline">
              {st.events.length === 0 && <li>{t("pr.noOutreach")}</li>}
              {st.events.map((ev, i) => (
                <li key={i} className="done">
                  <strong>{t(`event.${ev.type}`)}</strong> <span className="small muted">{formatDateTime(ev.at, lang)}</span>
                </li>
              ))}
              {status.next && status.stage !== "completed" && (
                <li className="now">{t(`next.${status.next.label}`)} · <span className="small muted">{formatDateTime(status.next.at, lang)}</span></li>
              )}
            </ol>
          </section>

          <details className="card side-fold" aria-labelledby="writes-h">
            <summary><h2 id="writes-h">{t("pr.writes")}</h2></summary>
            
            {st.writes.length === 0 ? <p className="muted small">{t("pr.noWrites")}</p> : (
              <ul className="stack" style={{ listStyle: "none", padding: 0 }}>
                {st.writes.map((w, i) => (
                  <li key={i}><WriteBadge w={w} t={t} />{w.note && <span className="small muted"> {w.note}</span>}</li>
                ))}
              </ul>
            )}
          </details>

          <details className="card side-fold" aria-labelledby="audit-h">
            <summary><h2 id="audit-h">{t("pr.audit")}</h2></summary>
            
            <ul className="small" style={{ paddingLeft: 18 }}>
              {audits.map((x, i) => (
                <li key={i}><span className="mono">{x.at.slice(11, 19)}</span> · {x.actor.kind === "clinician" ? `${t("actor.clinician")} ${x.actor.id}` : x.actor.kind === "agent" ? t(`actor.${x.actor.name}`) : t(`actor.${x.actor.kind}`)} · <span className="mono">{x.action}</span></li>
              ))}
            </ul>
          </details>
        </aside>
      </div>
    </div>
  );
}
