"use client";
// Starts Maya's call for the patient without MyChart and opens it full screen.
import { useState } from "react";
import { useI18n } from "../../i18n-client";

export function MayaStart() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await fetch("/api/demo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "scene", scene: "maya-no-portal" }) });
      const j = (await r.json().catch(() => ({}))) as { link?: string; error?: string };
      if (!r.ok || !j.link) throw new Error(j.error ?? `HTTP ${r.status}`);
      window.location.href = `${j.link}?full=1`;
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "error");
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <button type="button" className="btn maya-start" onClick={start} disabled={busy}>
        🎥 {busy ? t("pv2.mayaStarting") : t("pv2.mayaStart")}
      </button>
      {msg && <p className="notice danger small" role="alert">{msg}</p>}
    </div>
  );
}
