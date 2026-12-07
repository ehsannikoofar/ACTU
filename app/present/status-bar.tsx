"use client";
// Presenter hub: live connection lights for Epic, Claude, Tavus and Arca (refreshed every 30 s).
// V3.1 item 7: the Claude tile also shows this app's token count against CLAUDE_TOKEN_BUDGET (per-agent
// breakdown on hover or keyboard focus); the Tavus tile shows the video minutes used this month.
import { useCallback, useEffect, useState } from "react";
import type { BudgetLevel } from "@/lib/usage/budget";
import { useI18n } from "../i18n-client";

type Light = "green" | "amber" | "red";
interface Service { id: "epic" | "claude" | "tavus" | "arca"; light: Light; state: string; detail: string }
interface AgentRow { id: "maya" | "maya-photo" | "cds" | "outreach"; calls: number; input: number; output: number }
interface Tokens { since: string; used: number; budget: number | null; remaining: number | null; fraction: number | null; level: BudgetLevel; agents: AgentRow[] }

const NAMES: Record<Service["id"], string> = { epic: "Epic", claude: "Claude", tavus: "Tavus", arca: "Arca" };
const ROLES: Record<Service["id"], string> = { epic: "pv2.roleEpic", claude: "pv2.roleClaude", tavus: "pv2.roleTavus", arca: "pv2.roleArca" };
const RANK: Record<Light, number> = { green: 0, amber: 1, red: 2 };
const BUDGET_LIGHT: Partial<Record<BudgetLevel, Light>> = { ok: "green", amber: "amber", red: "red" };

export function StatusBar() {
  const { t, lang } = useI18n();
  const [services, setServices] = useState<Service[] | null>(null);
  const [tokens, setTokens] = useState<Tokens | null>(null);
  const [checking, setChecking] = useState(false);
  const [resetting, setResetting] = useState(false);
  const locale = lang === "fr" ? "fr-CA" : "en-CA";
  const fmt = (n: number) => new Intl.NumberFormat(locale).format(n);

  const loadTokens = useCallback(async () => {
    try {
      const r = await fetch("/api/usage", { cache: "no-store" });
      if (r.ok) setTokens(((await r.json()) as { claude: Tokens }).claude);
    } catch {
      /* keep the last result */
    }
  }, []);

  const load = useCallback(
    async (force = false) => {
      setChecking(true);
      try {
        const r = await fetch(`/api/status${force ? "?refresh=1" : ""}`, { cache: "no-store" });
        const j = (await r.json()) as { services: Service[] };
        setServices(j.services);
      } catch {
        /* keep the last result */
      } finally {
        setChecking(false);
      }
      await loadTokens();
    },
    [loadTokens],
  );

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    const tid = setInterval(() => void loadTokens(), 15_000);
    return () => {
      clearInterval(id);
      clearInterval(tid);
    };
  }, [load, loadTokens]);

  async function resetTokens() {
    if (!window.confirm(t("tk.resetConfirm"))) return;
    setResetting(true);
    try {
      await fetch("/api/usage", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "reset" }) });
      await loadTokens();
    } finally {
      setResetting(false);
    }
  }

  const list = services ?? (["epic", "claude", "tavus", "arca"] as const).map((id) => ({ id, light: "amber" as Light, state: t("pv2.checking"), detail: "" }));
  const pct = tokens?.fraction != null ? Math.round(tokens.fraction * 100) : null;

  return (
    <section className="status-bar" aria-label={t("pv2.status")} aria-busy={checking}>
      {list.map((s) => {
        const isClaude = s.id === "claude";
        // The Claude light is the worse of the connection and the token budget (amber ≥ 80 %, red ≥ 95 %).
        const budgetLight = isClaude && tokens ? BUDGET_LIGHT[tokens.level] : undefined;
        const light = budgetLight && RANK[budgetLight] > RANK[s.light] ? budgetLight : s.light;
        return (
          <div
            key={s.id}
            className={`status-tile is-${light}${isClaude ? " has-tokens" : ""}`}
            tabIndex={isClaude ? 0 : undefined}
            aria-describedby={isClaude ? "token-breakdown" : undefined}
          >
            <span className="status-dot" aria-hidden="true" />
            <div className="status-body">
              <p className="status-name">
                {NAMES[s.id]} <span className="sr-only">: {t(`pv2.light.${light}`)}</span>
              </p>
              <p className="status-state">{s.state}</p>
              <p className="status-detail">{s.detail || t(ROLES[s.id])}</p>
              {isClaude && tokens && (
                <div className={`token-line is-${budgetLight ?? "none"}`}>
                  <p className="status-detail token-count">
                    {tokens.budget ? t("tk.used", { used: fmt(tokens.used), budget: fmt(tokens.budget) }) : t("tk.usedNoBudget", { used: fmt(tokens.used) })}
                    {tokens.level === "amber" || tokens.level === "red" ? <strong> · {t(`tk.level.${tokens.level}`)}</strong> : null}
                  </p>
                  {tokens.budget ? (
                    <div className="usage-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0} aria-label={t("tk.pct", { pct: pct ?? 0 })}>
                      <span style={{ width: `${pct ?? 0}%` }} />
                    </div>
                  ) : null}
                </div>
              )}
            </div>
            {isClaude && tokens && (
              <div className="usage-pop" id="token-breakdown" role="tooltip">
                <p className="status-name">{t("tk.breakdown")}</p>
                <table className="usage-table">
                  <thead>
                    <tr><th scope="col">{t("tk.agent")}</th><th scope="col">{t("tk.calls")}</th><th scope="col">{t("tk.in")}</th><th scope="col">{t("tk.out")}</th></tr>
                  </thead>
                  <tbody>
                    {tokens.agents.map((a) => (
                      <tr key={a.id}><th scope="row">{t(`tk.agent.${a.id}`)}</th><td>{fmt(a.calls)}</td><td>{fmt(a.input)}</td><td>{fmt(a.output)}</td></tr>
                    ))}
                  </tbody>
                </table>
                <p className="status-detail">
                  {tokens.budget ? `${t("tk.left", { n: fmt(tokens.remaining ?? 0) })} · ${t("tk.pct", { pct: pct ?? 0 })}` : t("tk.noBudget")}
                </p>
                <p className="status-detail">{t("tk.since", { date: new Date(tokens.since).toLocaleString(locale) })}</p>
                <p className="status-detail">{t("tk.note")}</p>
              </div>
            )}
          </div>
        );
      })}
      <div className="status-actions">
        <button type="button" className="btn small ghost" onClick={() => void load(true)} disabled={checking}>
          {checking ? t("pv2.checking") : t("pv2.recheck")}
        </button>
        <button type="button" className="btn small ghost" onClick={() => void resetTokens()} disabled={resetting}>
          {t("tk.reset")}
        </button>
      </div>
    </section>
  );
}
