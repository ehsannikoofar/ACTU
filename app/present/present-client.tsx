"use client";
// Presenter view (V3 · E1 scenes, E2 split screen, E4 backup, F1 shadow switch).
// Left: the patient's phone. Right: the APN's screen, refreshed automatically when anything changes.
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n-client";

type Pane = { label: string; src: string };
const STAGES = [72, 48, 24] as const;

/**
 * Inside a pane: hide the app chrome (same-origin iframes) and send every Epic sign-in to the full window,
 * because Epic's login pages refuse to open inside another page. Returns false if the pane left the app.
 */
function preparePane(frame: HTMLIFrameElement | null): boolean {
  try {
    const d = frame?.contentDocument;
    if (!d) return false;
    void d.location.href; // throws if the pane navigated to another site (e.g. Epic)
    if (!d.getElementById("present-compact")) {
      const st = d.createElement("style");
      st.id = "present-compact";
      st.textContent = ".topbar, header.site, footer.site, .skip-link, div.site-inner[role=status], a.btn[href=\"/demo\"] { display: none !important; } body { background: var(--bg) !important; } main { padding-top: 8px !important; }";
      d.head.appendChild(st);
      d.addEventListener("click", (ev) => {
        const a = (ev.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
        if (!a) return;
        const url = new URL(a.href, location.href);
        if (url.origin === location.origin && (url.pathname.startsWith("/api/auth/") || url.pathname === "/signin")) {
          ev.preventDefault();
          if (url.searchParams.has("returnTo")) url.searchParams.set("returnTo", "/present");
          window.top!.location.href = url.pathname + url.search;
        }
      }, true);
    }
    return true;
  } catch {
    return false;
  }
}

type StepId = 1 | 2 | 3 | 4 | 5;

export function PresentClient({ hasBackupVideo }: { hasBackupVideo: boolean }) {
  const { t } = useI18n();
  const [step, setStep] = useState<StepId | null>(null);
  const [left, setLeft] = useState<Pane>({ label: "Camila", src: "/patient/enr-01" });
  const [right, setRight] = useState<Pane>({ label: t("pv.worklist"), src: "/worklist" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<{ v: string; backup: { exists: boolean; at: string | null }; shadowMode: boolean }>({ v: "", backup: { exists: false, at: null }, shadowMode: false });
  const [showVideo, setShowVideo] = useState(false);
  const [leftBlocked, setLeftBlocked] = useState(false);
  const [rightBlocked, setRightBlocked] = useState(false);
  const leftRef = useRef<HTMLIFrameElement>(null);
  const rightRef = useRef<HTMLIFrameElement>(null);
  const lastV = useRef<string>("");

  const demo = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
    return j as { link?: string | null };
  }, []);

  // Refresh the APN pane when the demo state changes (the patient submits, Kory finishes, a decision…).
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const j = (await (await fetch("/api/demo", { cache: "no-store" })).json()) as typeof info;
        setInfo(j);
        if (lastV.current && j.v !== lastV.current && rightRef.current) {
          const running = rightRef.current.contentDocument?.querySelector(".steps .dot.run, form [disabled]");
          if (!running) rightRef.current.contentWindow?.location.reload();
        }
        lastV.current = j.v;
      } catch {
        /* transient */
      }
    }, 2500);
    return () => clearInterval(id);
  }, []);

  async function act(fn: () => Promise<void>, done?: string) {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      if (done) setMsg(done);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }
  const reload = (r: React.RefObject<HTMLIFrameElement | null>) => r.current?.contentWindow?.location.reload();

  /** The five steps of the 3-minute story. Each sets up both panes. */
  const STEPS: Record<StepId, { title: string; run: () => Promise<void> }> = {
    1: { title: t("pv.s1"), run: async () => { await demo({ action: "scene", scene: "start" }); setLeft({ label: "Camila", src: "/patient/enr-01" }); setRight({ label: t("pv.worklist"), src: "/worklist" }); reload(leftRef); reload(rightRef); } },
    2: { title: t("pv.s2"), run: async () => { const j = await demo({ action: "scene", scene: "camila-mid" }); if (j.link) setLeft({ label: "Camila · Kory", src: j.link }); setRight({ label: "Camila", src: "/patients/enr-01" }); } },
    3: { title: t("pv.s3"), run: async () => { setRight({ label: "Camila", src: "/patients/enr-01" }); reload(rightRef); } },
    4: { title: t("pv.s4"), run: async () => { setRight({ label: "Camila", src: "/patients/enr-01#decision-h" }); } },
    5: { title: t("pv.s5"), run: async () => { await demo({ action: "scene", scene: "derrick" }); await demo({ action: "scene", scene: "desiree" }); setRight({ label: t("pv.worklist"), src: "/worklist" }); reload(rightRef); } },
  };
  const go = (n: StepId) => act(async () => { await STEPS[n].run(); setStep(n); });
  const next: StepId | null = step === null ? 1 : step < 5 ? ((step + 1) as StepId) : null;

  return (
    <div className="present">
      <section className="present-bar" aria-label={t("pv.controls")}>
        <ol className="story" aria-label={t("pv.story")}>
          {([1, 2, 3, 4, 5] as StepId[]).map((n) => (
            <li key={n}>
              <button type="button" className={step === n ? "is-current" : step !== null && n < step ? "is-done" : ""} aria-current={step === n ? "step" : undefined} disabled={busy} onClick={() => go(n)}>
                <span className="num" aria-hidden="true">{n}</span>
                <span>{STEPS[n].title}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className="present-say">
          <p className="narration" aria-live="polite">{step === null ? t("pv.n0") : t(`pv.n${step}`)}</p>
          {next !== null && (
            <button className="btn" disabled={busy} onClick={() => go(next)}>
              {step === null ? t("pv.begin") : t("pv.next", { title: STEPS[next].title })}
            </button>
          )}
        </div>
        {msg && <p className="small muted" role="status">{msg}</p>}
        <details className="present-tools">
          <summary>{t("pv.tools")}</summary>
          <div className="tools-grid">
            <div>
              <p className="small muted">{t("pv.timeline")}</p>
              <div className="row">
                {[72, 48, 24].map((h) => (
                  <button key={h} className="btn small ghost" disabled={busy} onClick={() => act(async () => { await demo({ action: "jump", hoursBeforeVisit: h }); reload(leftRef); reload(rightRef); }, t(`pv.narr${h}`))}>V−{h} h</button>
                ))}
              </div>
            </div>
            <div>
              <p className="small muted">{t("pv.contrasts")}</p>
              <div className="row">
                <button className="btn small ghost" disabled={busy} onClick={() => act(async () => { await demo({ action: "scene", scene: "derrick" }); setRight({ label: "Derrick", src: "/patients/enr-02" }); })}>Derrick · {t("pv.sutures")}</button>
                <button className="btn small ghost" disabled={busy} onClick={() => act(async () => { await demo({ action: "scene", scene: "desiree" }); setRight({ label: "Desiree", src: "/patients/enr-03" }); })}>Desiree · {t("pv.redFlags")}</button>
              </div>
            </div>
            <div>
              <label className="row small" style={{ gap: 8 }}>
                <input type="checkbox" checked={info.shadowMode} disabled={busy} onChange={(e) => { const on = e.target.checked; setInfo((i) => ({ ...i, shadowMode: on })); void act(async () => { await demo({ action: "shadow", on }); reload(rightRef); }); }} />
                {t("pv.shadow")}
              </label>
            </div>
            <div>
              <div className="row">
                <button className="btn small ghost" disabled={busy} onClick={() => act(async () => { await demo({ action: "backup-save" }); }, t("pv.backupSaved"))}>{t("pv.backupSave")}</button>
                <button className="btn small ghost" disabled={busy || !info.backup.exists} onClick={() => act(async () => { await demo({ action: "backup-restore" }); reload(leftRef); reload(rightRef); }, t("pv.backupRestored"))}>{t("pv.backupRestore")}</button>
                {hasBackupVideo && <button className="btn small ghost" onClick={() => setShowVideo((x) => !x)}>{t("pv.backupVideo")}</button>}
              </div>
              {info.backup.at && <p className="small muted">{t("pv.backupAt", { at: new Date(info.backup.at).toLocaleString() })}</p>}
            </div>
          </div>
        </details>
      </section>

      <div className="present-split">
        <figure className="present-phone">
          {showVideo ? (
            <video src="/demo/kory-backup.mp4" controls autoPlay />
          ) : leftBlocked ? (
            <div className="pane-blocked">
              <p>{t("pv.epicFull")}</p>
              <a className="btn" href="/api/auth/login/patient?returnTo=/present" target="_top">{t("ph.signIn")}</a>
              <button className="btn ghost small" onClick={() => { setLeftBlocked(false); setLeft({ label: "Camila", src: "/patient/enr-01" }); }}>{t("pv.back")}</button>
            </div>
          ) : (
            <iframe ref={leftRef} key={left.src} src={left.src} title={left.label} onLoad={() => setLeftBlocked(!preparePane(leftRef.current))} allow="camera; microphone; autoplay" />
          )}
          <figcaption>{t("pv.patientSide")} · {left.label}</figcaption>
        </figure>
        <section className="present-screen" aria-label={right.label}>
          <div className="screen-bar">
            <span>{t("pv.apnSide")} · {right.label}</span>
            <span className="row">
              <button className="linkish" onClick={() => setRight({ label: t("pv.worklist"), src: "/worklist" })}>{t("pv.worklist")}</button>
              <button className="linkish" onClick={() => setRight({ label: t("pv.governance"), src: "/governance" })}>{t("pv.governance")}</button>
            </span>
          </div>
          {rightBlocked ? (
            <div className="pane-blocked">
              <p>{t("pv.epicFull")}</p>
              <a className="btn" href="/signin" target="_top">{t("auth.signIn")}</a>
              <button className="btn ghost small" onClick={() => { setRightBlocked(false); setRight({ label: t("pv.worklist"), src: "/worklist" }); }}>{t("pv.back")}</button>
            </div>
          ) : (
            <iframe ref={rightRef} key={right.src} src={right.src} title={right.label} onLoad={() => setRightBlocked(!preparePane(rightRef.current))} />
          )}
        </section>
      </div>
    </div>
  );
}
