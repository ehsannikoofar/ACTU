"use client";
// Presenter hub, bottom strip: reset, shadow mode, rehearsal backup, and the older split-screen story.
import Link from "next/link";
import { useEffect, useState } from "react";
import { useI18n } from "../i18n-client";

export function HubTools({ storyLabel }: { storyLabel: string }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [info, setInfo] = useState<{ backup: { exists: boolean; at: string | null }; shadowMode: boolean }>({ backup: { exists: false, at: null }, shadowMode: false });

  useEffect(() => {
    fetch("/api/demo", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => setInfo(j))
      .catch(() => undefined);
  }, []);

  async function demo(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${r.status}`);
      setMsg(done);
      const s = await (await fetch("/api/demo", { cache: "no-store" })).json();
      setInfo(s);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="hub-tools">
      <summary>{t("pv.tools")}</summary>
      <div className="row" style={{ marginTop: 10 }}>
        <button className="btn small ghost" disabled={busy} onClick={() => demo({ action: "scene", scene: "outreach-start" }, t("pv2.resetDone"))}>{t("pv2.reset")}</button>
        <label className="row small" style={{ gap: 6 }}>
          <input type="checkbox" checked={info.shadowMode} disabled={busy} onChange={(e) => demo({ action: "shadow", on: e.target.checked }, e.target.checked ? t("pv2.shadowOn") : t("pv2.shadowOff"))} />
          {t("pv.shadow")}
        </label>
        <button className="btn small ghost" disabled={busy} onClick={() => demo({ action: "backup-save" }, t("pv.backupSaved"))}>{t("pv.backupSave")}</button>
        <button className="btn small ghost" disabled={busy || !info.backup.exists} onClick={() => demo({ action: "backup-restore" }, t("pv.backupRestored"))}>{t("pv.backupRestore")}</button>
        <Link className="small" href="/present/story">{storyLabel}</Link>
        <Link className="small" href="/demo">{t("nav.demo")}</Link>
      </div>
      {info.backup.at && <p className="small muted">{t("pv.backupAt", { at: new Date(info.backup.at).toLocaleString() })}</p>}
      <p className="small muted" role="status">{msg}</p>
    </details>
  );
}
