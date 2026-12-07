"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Lang = "en" | "fr";
interface View {
  lang: Lang;
  phase: "collecting" | "photo" | "photo_reason" | "closing" | "submitted" | "ended";
  answered: number;
  photoAttempts?: number;
  turns: { role: "assistant" | "patient" | "system"; text: string; via: "text" | "video" }[];
  video: { active: boolean } | null;
  wrapUpDone?: boolean;
}
type Dict = Record<string, string>;

// Minimal shape of the daily-js call frame we use.
interface CallFrame {
  join(o: { url: string; token?: string; userName?: string }): Promise<unknown>;
  leave(): Promise<unknown>;
  destroy(): Promise<void>;
  on(ev: string, cb: (e?: unknown) => void): CallFrame;
  sendAppMessage(data: unknown, to?: string): unknown;
}

const MAX_PHOTO_ATTEMPTS = 3;

/** Short, non-identifying reason code from a video-service error event (e.g. "cam-in-use"). */
function dailyReason(e: unknown, prefix: string): string {
  const x = (e ?? {}) as { error?: { type?: unknown; msg?: unknown }; errorMsg?: unknown };
  const raw = [x.error?.type, x.errorMsg, x.error?.msg].find((v) => typeof v === "string") ?? "";
  const code = String(raw).toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return code ? `${prefix}:${code}` : prefix;
}

/** Resize a camera photo in the browser (max 1600 px, JPEG) so uploads stay small and fast. */
async function resizeImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, fail) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => fail(new Error("Could not read the photo"));
      i.src = url;
    });
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.85);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function AssistantClient({ initial, dicts, photos, videoAvailable, total, full = false }: { initial: View; dicts: Record<Lang, Dict>; photos: string[]; videoAvailable: boolean; total: number; full?: boolean }) {
  const [view, setView] = useState<View>(initial);
  const [mode, setMode] = useState<"start" | "text" | "video">(initial.turns.length ? "text" : "start");
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingPhoto, setCheckingPhoto] = useState(false);
  const cameraRef = useRef<HTMLInputElement>(null);
  const conversationIdRef = useRef<string | null>(null);
  // Tavus plans cap each call (Free: 5 min). Show the time left and explain when the limit ends the call.
  const videoEndsRef = useRef<number | null>(null);
  const callSecondsRef = useRef<number>(300);
  const wrapUpAtRef = useRef<number>(75); // seconds left when Maya starts the closing sequence
  const wrapUpSentRef = useRef(false);
  const endingRef = useRef(false); // goodbye said: end the call once Maya has finished speaking
  const phaseRef = useRef<View["phase"]>("collecting");
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<CallFrame | null>(null);
  const fallingBack = useRef(false); // fallback runs once even if several call events fire together
  const t = (k: string, vars?: Record<string, string | number>) => {
    let s = dicts[view.lang][k] ?? dicts.en[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.replaceAll(`{${a}}`, String(b));
    return s;
  };

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [view.turns.length]);

  const call = useCallback(async (url: string, body?: unknown, method = "POST") => {
    const res = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((j as { error?: string }).error ?? `HTTP ${res.status}`);
    return j as View & { submitted?: boolean; conversationUrl?: string; meetingToken?: string; conversationId?: string; maxSeconds?: number; wrapUpAtSeconds?: number; userName?: string; reply?: string; view?: View };
  }, []);

  async function start(lang: Lang) {
    setBusy(true);
    setError(null);
    try {
      setView(await call("/api/avatar/start", { lang }));
      setMode("text");
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  async function switchLang(lang: Lang) {
    if (lang === view.lang) return;
    try {
      setView(await call("/api/avatar/lang", { lang }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    }
  }

  async function send(text: string) {
    const v = text.trim();
    if (!v || busy) return;
    setBusy(true);
    setError(null);
    setView((x) => ({ ...x, turns: [...x.turns, { role: "patient", text: v, via: "text" }] }));
    setInput("");
    try {
      setView(await call("/api/avatar/text", { text: v }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setBusy(false);
    }
  }

  /** In a video call, have the avatar say Maya's reply aloud (Tavus "echo" interaction). */
  function speak(text: string) {
    const f = frameRef.current;
    if (!f || !conversationIdRef.current) return;
    try {
      f.sendAppMessage({ message_type: "conversation", event_type: "conversation.echo", conversation_id: conversationIdRef.current, properties: { modality: "text", text, done: true } }, "*");
    } catch {
      /* captions still show the reply */
    }
  }

  async function sendPhoto(src: { image?: string; syntheticPhoto?: string }) {
    setCheckingPhoto(true);
    setError(null);
    try {
      const r = await call("/api/avatar/photo", { ...src, via: mode === "video" ? "video" : "text" });
      if (r.view) setView(r.view);
      if (r.reply && mode === "video") speak(r.reply);
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    } finally {
      setCheckingPhoto(false);
    }
  }

  async function onCamera(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    try {
      await sendPhoto({ image: await resizeImage(file) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "error");
    }
  }

  // ---------- Video (Tavus CVI via daily-js) with automatic fallback to text ----------
  const fallback = useCallback(
    async (reasonKey: string, code?: string) => {
      if (fallingBack.current) return;
      fallingBack.current = true;
      // Technical reason only (no patient data), so a failed demo call can be diagnosed.
      if (code) console.warn("[video] switched to text:", code);
      // Switch the patient to text immediately; tidy up the call in the background (never block on it).
      const f = frameRef.current;
      frameRef.current = null;
      setMode("text");
      setNotice(code && reasonKey === "av.videoFailed" ? `${t(reasonKey)} (${code})` : t(reasonKey));
      void f?.destroy().catch(() => undefined);
      void fetch("/api/avatar/video/end", { method: "POST" }).catch(() => undefined);
      try {
        setView(await call("/api/avatar/state", undefined, "GET"));
      } catch {
        /* keep current view */
      } finally {
        fallingBack.current = false;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [call, view.lang],
  );

  async function startVideo(fromStart = false) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (fromStart) await call("/api/avatar/lang", { lang: view.lang });
      const r = await call("/api/avatar/video/start", { lang: view.lang });
      conversationIdRef.current = r.conversationId ?? null;
      callSecondsRef.current = r.maxSeconds ?? 300;
      wrapUpAtRef.current = r.wrapUpAtSeconds ?? 75;
      wrapUpSentRef.current = false;
      endingRef.current = false;
      // Tavus counts the time limit from when the conversation is created (now), not from when the
      // patient presses Join, so the countdown starts here.
      videoEndsRef.current = Date.now() + callSecondsRef.current * 1000;
      setMode("video");
      const { default: Daily } = await import("@daily-co/daily-js");
      // The video area mounts only in video mode; wait until React has put it on the page.
      // (Never clear the ref here: React sets it once, on mount.) Without a container the video
      // service would open a small floating window instead, which the full-screen view covers.
      for (let i = 0; i < 150 && !videoRef.current?.isConnected; i++) await new Promise((ok) => setTimeout(ok, 20));
      if (!videoRef.current?.isConnected) throw new Error("no video container");
      // Supplying the name skips the video service's "What's your name?" box before joining.
      const frame = Daily.createFrame(videoRef.current!, {
        userName: r.userName ?? "Patient",
        showUserNameChangeUI: false,
        showLeaveButton: true,
        iframeStyle: { width: "100%", height: "100%", border: "0", borderRadius: "14px" },
      }) as unknown as CallFrame;
      frameRef.current = frame;
      // Watchdog. The video service first shows a "Join" screen (camera/microphone check and the
      // browser's permission prompt); the patient may take as long as they need there, so we never
      // time out on it. We only give up if the video page itself does not load within 30 s.
      // Connection failures after that arrive as the video service's own "error" event.
      const live = () => frameRef.current === frame; // false once we switched to text
      const watchdog = setTimeout(() => live() && void fallback("av.videoFailed", "load-timeout"), 30_000);
      const joinHint = setTimeout(() => live() && setNotice(t("av.pressJoin")), 15_000);
      const clearTimers = () => {
        clearTimeout(watchdog);
        clearTimeout(joinHint);
      };
      frame.on("loaded", () => clearTimeout(watchdog));
      frame.on("joined-meeting", () => {
        clearTimers();
        setNotice(null);
      });
      // After the goodbye, end the call when Maya has finished saying it (Tavus "stopped speaking" event
      // for the PAL; "replica" is the legacy role name).
      frame.on("app-message", (e) => {
        const d = ((e ?? {}) as { data?: { event_type?: string; properties?: { role?: string } } }).data;
        if (endingRef.current && d?.event_type === "conversation.stopped_speaking" && (d.properties?.role === "pal" || d.properties?.role === "replica")) {
          setTimeout(() => live() && void finishVideo(), 800);
        }
      });
      frame.on("left-meeting", () => {
        clearTimers();
        const hitLimit = videoEndsRef.current !== null && Date.now() >= videoEndsRef.current - 15_000;
        videoEndsRef.current = null;
        if (endingRef.current) return void finishVideo();
        void fallback(hitLimit ? "av.videoTimeLimit" : "av.videoEnded", "left");
      });
      frame.on("error", (e) => {
        clearTimers();
        void fallback("av.videoFailed", dailyReason(e, "error"));
      });
      // A camera or microphone problem does not end the call: the patient can fix the permission
      // in the browser, talk without camera, or press "Switch to text".
      frame.on("camera-error", (e) => {
        console.warn("[video] camera-error", dailyReason(e, "camera"));
        setNotice(t("av.cameraProblem"));
      });
      await frame.join({ url: r.conversationUrl!, token: r.meetingToken, userName: r.userName ?? "Patient" });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      await fallback(/minute|quota|limit|concurren|402|429/i.test(msg) ? "av.videoNoMinutes" : "av.videoFailed", `start:${msg.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}`);
    } finally {
      setBusy(false);
    }
  }

  async function stopVideo() {
    await fallback("av.videoStopped");
  }

  /** The closing sequence is over (answers sent, or saved after an early wrap-up): end the video call. */
  function finishVideo() {
    if (!endingRef.current) return;
    endingRef.current = false;
    void fallback(phaseRef.current === "submitted" ? "av.videoDoneSubmitted" : "av.videoWrappedUp");
  }

  // Live captions while in video: poll the shared server-side transcript.
  useEffect(() => {
    if (mode !== "video") return;
    const id = setInterval(async () => {
      try {
        const v = await call("/api/avatar/state", undefined, "GET");
        setView(v);
        phaseRef.current = v.phase;
        // Never cut Maya off: once the goodbye is said, wait for her to finish speaking (or 15 s at most).
        if ((v.phase === "submitted" || v.wrapUpDone) && !endingRef.current) {
          endingRef.current = true;
          setTimeout(() => finishVideo(), 15_000);
        }
      } catch {
        /* transient */
      }
    }, 1500);
    return () => clearInterval(id);
  }, [mode, call, fallback]);

  useEffect(() => () => void frameRef.current?.destroy(), []);

  useEffect(() => {
    if (mode !== "video") {
      setSecondsLeft(null);
      return;
    }
    const id = setInterval(() => {
      const end = videoEndsRef.current;
      const left = end === null ? null : Math.max(0, Math.round((end - Date.now()) / 1000));
      setSecondsLeft(left);
      // Time limit close: Maya starts the closing sequence with at least a minute left.
      if (left !== null && left <= wrapUpAtRef.current && !wrapUpSentRef.current) {
        wrapUpSentRef.current = true;
        void call("/api/avatar/video/wrapup", {})
          .then((r) => r?.view && setView(r.view))
          .catch(() => undefined);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [mode]);

  const done = view.phase === "submitted";
  return (
    <div className={`stack ${full ? "av-full" : ""}`} lang={view.lang === "fr" ? "fr-CA" : "en-CA"}>
      <div className="av-bar" role="region" aria-label={t("av.identity")}>
        <span className="badge info av-ai" aria-label={t("av.aiBadgeLong")}>🤖 {t("av.aiBadge")}</span>
        <strong>{t("av.name")}</strong>
        {mode === "video" && secondsLeft !== null && (
          <span className={`av-bar-timer ${secondsLeft <= 30 ? "is-low" : ""}`} role="timer" aria-label={t("av.timeLeft", { t: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` })}>
            ⏱ {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, "0")}
          </span>
        )}
        {full && (
          <button type="button" className="btn small ghost" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void document.documentElement.requestFullscreen().catch(() => undefined))}>
            ⛶ {t("av.fullscreen")}
          </button>
        )}
        <span className="row" role="group" aria-label={t("av.language")} style={{ marginLeft: "auto" }}>
          {(["en", "fr"] as Lang[]).map((l) => (
            <button key={l} type="button" className={`btn small ${view.lang === l ? "" : "ghost"}`} aria-pressed={view.lang === l} onClick={() => (mode === "start" ? setView((x) => ({ ...x, lang: l })) : switchLang(l))} lang={l}>
              {l === "en" ? "English" : "Français"}
            </button>
          ))}
        </span>
      </div>

      {mode === "start" && (
        <section className="card stack" aria-labelledby="av-start">
          <h1 id="av-start" style={{ fontSize: "1.4rem" }}>{t("av.startTitle")}</h1>
          <p>{t("av.startBody")}</p>
          <p className="notice small">{t("av.disclosure")}</p>
          {videoAvailable ? (
            <div className="stack">
              <button className="btn" style={{ fontSize: "1.1rem", padding: "14px 22px" }} onClick={() => startVideo(true)} disabled={busy}>
                🎥 {t("av.startVideoPrimary")}
              </button>
              <p className="small muted">{t("av.permissionHint")}</p>
              <button className="btn ghost" onClick={() => start(view.lang)} disabled={busy}>{t("av.startTextSecondary")}</button>
            </div>
          ) : (
            <div className="stack">
              <button className="btn" onClick={() => start(view.lang)} disabled={busy}>{t("av.startText")}</button>
              <p className="notice warn small">{t("av.videoOffPresenter")}</p>
            </div>
          )}
          <p className="small muted">{t("av.emergency")}</p>
        </section>
      )}

      {mode !== "start" && (
        <div className={`av-grid ${mode === "video" ? "is-video" : "is-text"}`}>
          <section className="card stack" aria-labelledby="av-video-h">
            <h2 id="av-video-h" className="sr-only">{t("av.videoArea")}</h2>
            {mode === "video" && (
              <div className="av-video" ref={videoRef}>
                <span className="av-overlay badge info" aria-hidden="true">🤖 {t("av.aiBadge")}</span>
                {secondsLeft !== null && (
                  <span className={`av-timer badge ${secondsLeft <= 30 ? "warn" : "neutral"}`}>
                    {t("av.timeLeft", { t: `${Math.floor(secondsLeft / 60)}:${String(secondsLeft % 60).padStart(2, "0")}` })}
                  </span>
                )}
              </div>
            )}
            {mode === "video" && secondsLeft !== null && secondsLeft <= 30 && <p className="notice warn small" role="status">{t("av.timeSoon")}</p>}
            <div className="row">
              {mode === "text" && videoAvailable && !done && (
                <button className="btn" onClick={() => startVideo()} disabled={busy}>🎥 {t("av.startVideo")}</button>
              )}
              {mode === "video" && <button className="btn secondary" onClick={stopVideo}>{t("av.switchToText")}</button>}
            </div>
            {!videoAvailable && <p className="small muted">{t("av.videoUnavailable")}</p>}
            {view.phase === "photo" && (
              <fieldset className="av-photo" aria-busy={checkingPhoto}>
                <legend><strong>{t("av.photoTitle")}</strong></legend>
                <p className="small">{t("av.photoTips")}</p>
                <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={onCamera} tabIndex={-1} aria-hidden="true" />
                <div className="row">
                  <button className="btn" type="button" onClick={() => cameraRef.current?.click()} disabled={checkingPhoto}>📷 {t("av.photoTake")}</button>
                  <span className="small muted">{t("av.photoAttempt", { n: Math.min((view.photoAttempts ?? 0) + 1, MAX_PHOTO_ATTEMPTS), max: MAX_PHOTO_ATTEMPTS })}</span>
                </div>
                {checkingPhoto && <p className="small" role="status">{t("av.photoChecking")}</p>}
                <details>
                  <summary className="small">{t("av.photoDemo")}</summary>
                  <div className="row">
                    {photos.map((p) => (
                      <button key={p} type="button" className="choice" style={{ padding: 4 }} onClick={() => sendPhoto({ syntheticPhoto: p })} aria-label={t(`photo.${p}`)} disabled={checkingPhoto}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={`/synthetic/${p}`} alt="" width={64} height={64} style={{ objectFit: "cover", borderRadius: 6 }} />
                      </button>
                    ))}
                  </div>
                </details>
                <p className="small muted">{t("av.photoPrivacy")}</p>
              </fieldset>
            )}
            <p className="small muted" aria-live="polite">{t("av.progress", { n: view.answered, total })}</p>
          </section>

          <section className="card stack" aria-labelledby="av-captions-h">
            <h2 id="av-captions-h" style={{ fontSize: "1rem" }}>{t("av.captions")}</h2>
            <div ref={logRef} className="transcript" role="log" aria-live="polite" aria-label={t("av.captions")}>
              {view.turns.map((x, i) => (
                <div key={i} className={`bubble ${x.role === "assistant" ? "agent" : "patient"}`}>
                  <span className="who">{x.role === "assistant" ? t("av.short") : t("av.you")}</span>
                  {x.text}
                </div>
              ))}
              {busy && mode === "text" && <div className="bubble agent"><span className="who">{t("av.short")}</span>…</div>}
            </div>
            {mode === "text" && !done && (
              <>
                <div className="row">
                  <button className="btn secondary" onClick={() => send(t("av.yes"))} disabled={busy}>{t("av.yes")}</button>
                  <button className="btn secondary" onClick={() => send(t("av.no"))} disabled={busy}>{t("av.no")}</button>
                </div>
                <form className="row" onSubmit={(e) => { e.preventDefault(); void send(input); }}>
                  <label htmlFor="av-input" className="sr-only">{t("av.typeLabel")}</label>
                  <input id="av-input" type="text" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("av.typePlaceholder")} autoComplete="off" style={{ flex: 1 }} />
                  <button className="btn" type="submit" disabled={busy || !input.trim()}>{t("av.send")}</button>
                </form>
              </>
            )}
            {mode === "video" && <p className="small muted">{t("av.videoTip")}</p>}
            {done && <p className="notice ok" role="status">{t("av.submitted")}</p>}
          </section>
        </div>
      )}

      <div role="status" aria-live="polite">{notice && <p className="notice warn">{notice}</p>}</div>
      {error && <p className="notice danger" role="alert">{error}</p>}
      <p className="small muted">{t("av.footer")}</p>
    </div>
  );
}
