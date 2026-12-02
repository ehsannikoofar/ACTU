"use client";
// Presenter view (V3 · E1 scenes, E2 split screen, E4 backup, F1 shadow switch).
// Left: the patient's phone. Right: the APN's screen, refreshed automatically when anything changes.
import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n-client";

type Pane = { label: string; src: string };
const STAGES = [72, 48, 24] as const;

/** Hide the app chrome inside the panes (same-origin iframes), so each pane shows just the screen. */
function compact(frame: HTMLIFrameElement | null) {
  try {
    const d = frame?.contentDocument;
    if (!d || d.getElementById("present-compact")) return;
    const st = d.createElement("style");
    st.id = "present-compact";
    st.textContent = "header.site, footer.site, .skip-link, div.site-inner[role=status] { display: none !important; } main { padding-top: 8px !important; }";
    d.head.appendChild(st);
  } catch {
    /* not same-origin (e.g. Epic sign-in): leave as is */
  }
}

export function PresentClient({ hasBackupVideo }: { hasBackupVideo: boolean }) {
  const { t } = useI18n();
  const [left, setLeft] = useState<Pane>({ label: t("pv.phones"), src: "/patient" });
  const [right, setRight] = useState<Pane>({ label: t("pv.worklist"), src: "/worklist" });
  const [stage, setStage] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<{ v: string; backup: { exists: boolean; at: string | null }; shadowMode: boolean }>({ v: "", backup: { exists: false, at: null }, shadowMode: false });
  const [showVideo, setShowVideo] = useState(false);
  const leftRef = useRef<HTMLIFrameElement>(null);
  const rightRef = useRef<HTMLIFrameElement>(null);
  const lastV = useRef<string>("");

  const demo = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
    return j as { link?: string | null };
  }, []);

  // Auto-refresh the APN pane when the demo state changes (patient submits, Kory finishes, decision…).
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const j = (await (await fetch("/api/demo", { cache: "no-store" })).json()) as typeof info;
        setInfo(j);
        if (lastV.current && j.v !== lastV.current && rightRef.current) {
          const busyRun = rightRef.current.contentDocument?.querySelector('[aria-busy="true"], .steps .dot.run');
          if (!busyRun) rightRef.current.contentWindow?.location.reload();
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

  const reloadBoth = () => {
    leftRef.current?.contentWindow?.location.reload();
    rightRef.current?.contentWindow?.location.reload();
  };

  return (
    <div className="present stack">
      <section className="card present-bar" aria-label={t("pv.controls")}>
        <div className="row" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong>{t("pv.timeline")}:</strong>
          {STAGES.map((h) => (
            <button key={h} className={`btn small ${stage === h ? "" : "secondary"}`} disabled={busy}
              onClick={() => act(async () => { await demo({ action: "jump", hoursBeforeVisit: h }); setStage(h); reloadBoth(); })}>
              V−{h} h
            </button>
          ))}
          <span className="sep" aria-hidden="true">|</span>
          <strong>{t("pv.scenes")}:</strong>
          <button className="btn small" disabled={busy} onClick={() => act(async () => { await demo({ action: "scene", scene: "start" }); setStage(72); setLeft({ label: t("pv.phones"), src: "/patient" }); setRight({ label: t("pv.worklist"), src: "/worklist" }); reloadBoth(); }, t("pv.started"))}>↺ {t("pv.sceneStart")}</button>
          <button className="btn small" disabled={busy} onClick={() => act(async () => { const j = await demo({ action: "scene", scene: "camila-mid" }); if (j.link) setLeft({ label: "Camila · Kory", src: j.link }); setRight({ label: "Camila", src: "/patients/enr-01" }); }, t("pv.camilaReady"))}>🎥 {t("pv.sceneCamila")}</button>
          <button className="btn small secondary" disabled={busy} onClick={() => act(async () => { await demo({ action: "scene", scene: "derrick" }); setRight({ label: "Derrick", src: "/patients/enr-02" }); }, t("pv.seeded"))}>🧵 {t("pv.sceneDerrick")}</button>
          <button className="btn small secondary" disabled={busy} onClick={() => act(async () => { await demo({ action: "scene", scene: "desiree" }); setRight({ label: "Desiree", src: "/patients/enr-03" }); }, t("pv.seeded"))}>🔴 {t("pv.sceneDesiree")}</button>
        </div>
        <div className="row small" style={{ alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
          <label className="row" style={{ gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={info.shadowMode} disabled={busy} onChange={(e) => { const on = e.target.checked; setInfo((i) => ({ ...i, shadowMode: on })); void act(async () => { await demo({ action: "shadow", on }); rightRef.current?.contentWindow?.location.reload(); }); }} />
            🕶️ {t("pv.shadow")}
          </label>
          <span className="sep" aria-hidden="true">|</span>
          <button className="btn small ghost" disabled={busy} onClick={() => act(async () => { await demo({ action: "backup-save" }); }, t("pv.backupSaved"))}>💾 {t("pv.backupSave")}</button>
          <button className="btn small ghost" disabled={busy || !info.backup.exists} onClick={() => act(async () => { await demo({ action: "backup-restore" }); reloadBoth(); }, t("pv.backupRestored"))}>⏪ {t("pv.backupRestore")}</button>
          {info.backup.at && <span className="muted">{t("pv.backupAt", { at: new Date(info.backup.at).toLocaleString() })}</span>}
          {hasBackupVideo && <button className="btn small ghost" onClick={() => setShowVideo((x) => !x)}>▶ {t("pv.backupVideo")}</button>}
          <span role="status" aria-live="polite" className="muted" style={{ marginLeft: "auto" }}>{msg}</span>
        </div>
        {stage !== null && <p className="small present-narration">{t(`pv.narr${stage}`)}</p>}
      </section>

      <div className="present-split">
        <section className="present-pane phone" aria-label={left.label}>
          <div className="row small pane-head">
            <strong>📱 {t("pv.patientSide")}</strong> · {left.label}
            <button className="btn small ghost" style={{ marginLeft: "auto" }} onClick={() => setLeft({ label: t("pv.phones"), src: "/patient" })}>{t("pv.phones")}</button>
          </div>
          {showVideo ? (
            <video src="/demo/kory-backup.mp4" controls autoPlay style={{ width: "100%", borderRadius: 12 }} />
          ) : (
            <iframe ref={leftRef} key={left.src} src={left.src} title={left.label} onLoad={() => compact(leftRef.current)} allow="camera; microphone; autoplay; display-capture" />
          )}
        </section>
        <section className="present-pane" aria-label={right.label}>
          <div className="row small pane-head">
            <strong>🩺 {t("pv.apnSide")}</strong> · {right.label}
            <span style={{ marginLeft: "auto" }} className="row">
              <button className="btn small ghost" onClick={() => setRight({ label: t("pv.worklist"), src: "/worklist" })}>{t("pv.worklist")}</button>
              <button className="btn small ghost" onClick={() => setRight({ label: "Governance", src: "/governance" })}>{t("pv.governance")}</button>
            </span>
          </div>
          <iframe ref={rightRef} key={right.src} src={right.src} title={right.label} onLoad={() => compact(rightRef.current)} />
        </section>
      </div>
      <p className="small muted">{t("pv.tip")}</p>
    </div>
  );
}
