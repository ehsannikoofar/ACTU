"use client";
// Presenter hub: live connection lights for Epic, Claude, Tavus and Arca (refreshed every 30 s).
import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n-client";

type Light = "green" | "amber" | "red";
interface Service { id: "epic" | "claude" | "tavus" | "arca"; light: Light; state: string; detail: string }

const NAMES: Record<Service["id"], string> = { epic: "Epic", claude: "Claude", tavus: "Tavus", arca: "Arca" };
const ROLES: Record<Service["id"], string> = { epic: "pv2.roleEpic", claude: "pv2.roleClaude", tavus: "pv2.roleTavus", arca: "pv2.roleArca" };

export function StatusBar() {
  const { t } = useI18n();
  const [services, setServices] = useState<Service[] | null>(null);
  const [checking, setChecking] = useState(false);

  const load = useCallback(async (force = false) => {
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
  }, []);

  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 30_000);
    return () => clearInterval(id);
  }, [load]);

  return (
    <section className="status-bar" aria-label={t("pv2.status")} aria-busy={checking}>
      {(services ?? (["epic", "claude", "tavus", "arca"] as const).map((id) => ({ id, light: "amber" as Light, state: t("pv2.checking"), detail: "" }))).map((s) => (
        <div key={s.id} className={`status-tile is-${s.light}`}>
          <span className="status-dot" aria-hidden="true" />
          <div>
            <p className="status-name">
              {NAMES[s.id]} <span className="sr-only">: {t(`pv2.light.${s.light}`)}</span>
            </p>
            <p className="status-state">{s.state}</p>
            <p className="status-detail">{s.detail || t(ROLES[s.id])}</p>
          </div>
        </div>
      ))}
      <button type="button" className="btn small ghost status-refresh" onClick={() => void load(true)} disabled={checking}>
        {checking ? t("pv2.checking") : t("pv2.recheck")}
      </button>
    </section>
  );
}
