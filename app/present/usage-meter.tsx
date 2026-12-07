"use client";
// V3.1 item 7: presenter counter of Claude tokens (used / budget / remaining, per-agent breakdown on hover
// or keyboard focus) and Tavus minutes. Data comes from /api/usage (server-side totals; no keys here).
import { useCallback, useEffect, useState } from "react";
import type { BudgetLevel } from "@/lib/usage/budget";
import { useI18n } from "../i18n-client";

interface AgentRow { id: "maya" | "maya-photo" | "cds" | "outreach"; calls: number; input: number; output: number }
interface Usage {
  claude: { since: string; used: number; budget: number | null; remaining: number | null; fraction: number | null; level: BudgetLevel; agents: AgentRow[] };
  tavus: { minutes: number; calls: number; since: string; planMinutes: number } | null;
}

const LIGHT: Record<BudgetLevel, "green" | "amber" | "red"> = { ok: "green", amber: "amber", red: "red", no_budget: "amber" };

export function UsageMeter() {
  const { t, lang } = useI18n();
  const [u, setU] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const fmt = (n: number) => new Intl.NumberFormat(lang === "fr" ? "fr-CA" : "en-CA").format(n);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/usage", { cache: "no-store" });
      if (r.ok) setU((await r.json()) as Usage);
    } catch {
      /* keep the last result */
    }
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 15_000);
    return () => clearInterval(id);
  }, [load]);

  async function reset() {
    if (!window.confirm(t("tk.resetConfirm"))) return;
    setBusy(true);
    try {
      await fetch("/api/usage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset" }) });
      await load();
    } finally {
      setBusy(false);
    }
  }

  const c = u?.claude;
  const light = c ? LIGHT[c.level] : "amber";
  const pct = c?.fraction != null ? Math.round(c.fraction * 100) : null;
  const tv = u?.tavus;
  const tavusLeft = tv ? tv.planMinutes - tv.minutes : null;
  const tavusLight = tavusLeft === null ? "amber" : tavusLeft <= 0 ? "red" : tavusLeft <= tv!.planMinutes * 0.2 ? "amber" : "green";
  return (
    <section className="usage-meter" aria-label={t("tk.title")}>
      <div className={`status-tile usage-claude is-${light}`} tabIndex={0} aria-describedby="usage-breakdown">
        <span className="status-dot" aria-hidden="true" />
        <div className="usage-main">
          <p className="status-name">
            {t("tk.title")}
            {c && c.level !== "ok" && c.level !== "no_budget" && <span className="usage-warn"> · {t(`tk.level.${c.level}`)}</span>}
          </p>
          {!c ? (
            <p className="status-state">{t("pv2.checking")}</p>
          ) : c.budget ? (
            <>
              <p className="status-state">{t("tk.used", { used: fmt(c.used), budget: fmt(c.budget) })}</p>
              <div className="usage-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0} aria-label={t("tk.pct", { pct: pct ?? 0 })}>
                <span style={{ width: `${pct ?? 0}%` }} />
              </div>
              <p className="status-detail">{t("tk.left", { n: fmt(c.remaining ?? 0) })} · {t("tk.pct", { pct: pct ?? 0 })}</p>
            </>
          ) : (
            <>
              <p className="status-state">{t("tk.usedNoBudget", { used: fmt(c.used) })}</p>
              <p className="status-detail">{t("tk.noBudget")}</p>
            </>
          )}
        </div>
        <div className="usage-pop" id="usage-breakdown" role="tooltip">
          <p className="status-name">{t("tk.breakdown")}</p>
          <table className="usage-table">
            <thead>
              <tr><th scope="col">{t("tk.agent")}</th><th scope="col">{t("tk.calls")}</th><th scope="col">{t("tk.in")}</th><th scope="col">{t("tk.out")}</th></tr>
            </thead>
            <tbody>
              {(c?.agents ?? []).map((a) => (
                <tr key={a.id}><th scope="row">{t(`tk.agent.${a.id}`)}</th><td>{fmt(a.calls)}</td><td>{fmt(a.input)}</td><td>{fmt(a.output)}</td></tr>
              ))}
            </tbody>
          </table>
          {c && <p className="status-detail">{t("tk.since", { date: new Date(c.since).toLocaleString(lang === "fr" ? "fr-CA" : "en-CA") })}</p>}
          <p className="status-detail">{t("tk.note")}</p>
        </div>
      </div>
      <div className={`status-tile usage-tavus is-${tavusLight}`}>
        <span className="status-dot" aria-hidden="true" />
        <div>
          <p className="status-name">{t("tk.tavus")}</p>
          <p className="status-state">{u?.tavus ? t("tk.tavusMin", { used: u.tavus.minutes, plan: u.tavus.planMinutes }) : t("tk.tavusNone")}</p>
          {u?.tavus && <p className="status-detail">{t("tk.tavusCalls", { n: u.tavus.calls, since: u.tavus.since })}</p>}
        </div>
      </div>
      <button type="button" className="btn small ghost usage-reset" onClick={() => void reset()} disabled={busy}>
        {t("tk.reset")}
      </button>
    </section>
  );
}
