"use client";
// Outreach page: the demo date and clock (ticking), a timeline of the outreach steps, and the
// fast-forward button (+24 h per click). After each jump the phones below re-render on the server.
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n-client";

const STEPS = [
  { h: 72, key: "pv2.stepInvite" },
  { h: 48, key: "pv2.stepReminder" },
  { h: 24, key: "pv2.stepCall" },
  { h: 0, key: "pv2.stepVisit" },
] as const;

export function OutreachClock({ now: initialNow, visit }: { now: string; visit: string }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const offset = useRef(Date.parse(initialNow) - Date.now());
  const [now, setNow] = useState(Date.parse(initialNow));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    offset.current = Date.parse(initialNow) - Date.now();
    setNow(Date.parse(initialNow));
  }, [initialNow]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset.current), 1000);
    return () => clearInterval(id);
  }, []);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  const v = Date.parse(visit);
  const hoursToVisit = (v - now) / 3_600_000;
  const locale = lang === "fr" ? "fr-CA" : "en-CA";
  const date = new Date(now).toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" });
  const time = new Date(now).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  // Timeline from V−96 h (start) to the visit
  const pct = Math.min(100, Math.max(0, ((96 - hoursToVisit) / 96) * 100));
  const next = STEPS.find((s) => hoursToVisit > s.h + 0.02);

  return (
    <section className="oclock" aria-label={t("pv2.clock")}>
      <div className="oclock-top">
        <div>
          <p className="oclock-date">{date}</p>
          <p className="oclock-time" aria-live="off">{time}</p>
          <p className="small muted">
            {hoursToVisit > 0 ? t("pv2.untilVisit", { h: Math.ceil(hoursToVisit) }) : t("pv2.visitPassed")}
            {next ? ` · ${t("pv2.nextStep", { step: t(next.key) })}` : ""}
          </p>
        </div>
        <div className="oclock-actions">
          <button type="button" className="btn oclock-ff" disabled={busy} onClick={() => act({ action: "advance", hours: 24 })}>
            ⏩ {t("pv2.ff")}
          </button>
          <button type="button" className="btn small ghost" disabled={busy} onClick={() => act({ action: "scene", scene: "outreach-start" })}>
            {t("pv2.reset")}
          </button>
        </div>
      </div>
      <div className="otimeline" role="img" aria-label={t("pv2.timelineAria", { pct: Math.round(pct) })}>
        <div className="otimeline-track"><div className="otimeline-fill" style={{ width: `${pct}%` }} /></div>
        {STEPS.map((s) => {
          const left = ((96 - s.h) / 96) * 100;
          const done = hoursToVisit <= s.h + 0.02;
          return (
            <div key={s.h} className={`otimeline-step ${done ? "is-done" : ""}`} style={{ left: `${left}%` }}>
              <span className="otimeline-dot" />
              <span className="otimeline-label">{s.h ? `V−${s.h} h` : t("pv2.visit")}<br /><span className="muted">{t(s.key)}</span></span>
            </div>
          );
        })}
      </div>
      {msg && <p className="notice warn small" role="status">{msg}</p>}
    </section>
  );
}
