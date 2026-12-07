"use client";
// MyChart-style pre-visit questionnaire — V3.1 short version (docs/questionnaire-v3.1.md, approved).
// Five short screens + the photo. The two checklists record every item separately (CQ-1): ticked boxes
// are "yes" (or "no" for the two reversed items), unticked boxes count as the reassuring answer only after
// the patient ticked something or "None of these". The video question asks "what makes it hard?" only
// after a No (CQ-6). The photo is required: a photo, or the reason there isn't one (item 5).
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import {
  EMERGENCY_BANNER,
  GROUPS,
  NONE_OF_THESE,
  applyChecklist,
  applyVideo,
  itemById,
  missingItems,
  normalizeAnswer,
  type Answers,
  type Group,
  type GroupId,
  type ItemId,
} from "@/lib/pathway/questionnaire";
import { resizeImage } from "@/lib/image/resize";
import { useI18n } from "../../i18n-client";

type Check = { ticked: ItemId[]; none: boolean };
const emptyCheck: Check = { ticked: [], none: false };

export function CheckinForm({ enrollmentId, photos, suggested }: { enrollmentId: string; photos: string[]; suggested: string }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [checks, setChecks] = useState<Partial<Record<GroupId, Check>>>({});
  const [fluidType, setFluidType] = useState<string[]>([]);
  const [weight, setWeight] = useState<"yes" | "no" | null>(null);
  const [video, setVideo] = useState<{ canJoin: boolean | null; barriers: ItemId[] }>({ canJoin: null, barriers: [] });
  const [preference, setPreference] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null); // a synthetic demo image
  const [uploaded, setUploaded] = useState<string | null>(null); // an uploaded image (resized JPEG data URL)
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [noPhoto, setNoPhoto] = useState(false);
  const [noPhotoReason, setNoPhotoReason] = useState("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);

  // The answers this screen state stands for (same item ids and values as every other channel).
  const answers: Answers = useMemo(() => {
    const a: Answers = {};
    for (const id of ["wound", "symptoms"] as const) {
      const c = checks[id];
      if (c && (c.none || c.ticked.length)) Object.assign(a, applyChecklist(id, c.none ? [] : c.ticked));
    }
    if (a.wound_fluid === "yes" && fluidType.length) a.wound_fluid_type = fluidType;
    if (weight) a.weight_gain = weight;
    if (video.canJoin === true) Object.assign(a, applyVideo(true));
    if (video.canJoin === false && video.barriers.length) Object.assign(a, applyVideo(false, video.barriers));
    if (preference) a.preference = preference;
    if (photo || uploaded) a.photo_sent = "yes";
    else if (noPhoto) {
      a.photo_sent = "no";
      if (noPhotoReason.trim()) a.photo_missing_reason = noPhotoReason.trim();
    }
    if (other.trim()) a.other = other.trim();
    return a;
  }, [checks, fluidType, weight, video, preference, photo, uploaded, noPhoto, noPhotoReason, other]);

  const missing = missingItems(answers);
  const screens = GROUPS.filter((g) => !g.optional);
  const screenDone = (g: Group) => !g.items.some((id) => missing.includes(id));
  const done = screens.filter(screenDone).length;

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (missing.length) {
      const first = screens.find((g) => !screenDone(g));
      setMsg({ tone: "danger", text: t("ci.missing", { n: screens.length - done }) });
      if (first) document.getElementById(`g-${first.id}`)?.focus();
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/patients/${enrollmentId}/questionnaire`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers, syntheticPhoto: uploaded ? null : photo, image: uploaded }),
    });
    const j = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) return setMsg({ tone: "danger", text: j.error ?? `HTTP ${res.status}` });
    setMsg({ tone: "ok", text: t("ci.sent") });
    router.refresh();
  }

  async function onUpload(ev: React.ChangeEvent<HTMLInputElement>) {
    const file = ev.target.files?.[0];
    ev.target.value = "";
    if (!file) return;
    setUploadErr(null);
    try {
      setUploaded(await resizeImage(file)); // max 1600 px JPEG, so the upload stays small
      setPhoto(null);
      setNoPhoto(false);
    } catch {
      setUploadErr(t("ci.uploadFailed"));
    }
  }

  function checklist(g: Group) {
    const c = checks[g.id] ?? emptyCheck;
    const toggle = (id: ItemId, on: boolean) =>
      setChecks((x) => ({ ...x, [g.id]: { none: false, ticked: on ? [...c.ticked, id] : c.ticked.filter((y) => y !== id) } }));
    const fluid = itemById("wound_fluid_type");
    return (
      <div role="group" aria-labelledby={`lbl-${g.id}`} className="stack" style={{ gap: 4 }}>
        {g.options!.map((o) => (
          <label className="opt opt-block" key={o.item}>
            <input type="checkbox" checked={c.ticked.includes(o.item)} onChange={(e) => toggle(o.item, e.target.checked)} />
            <span>{o.label[lang]}</span>
          </label>
        ))}
        <label className="opt opt-block">
          <input type="checkbox" checked={c.none} onChange={(e) => setChecks((x) => ({ ...x, [g.id]: { none: e.target.checked, ticked: [] } }))} />
          <span><strong>{NONE_OF_THESE[lang]}</strong></span>
        </label>
        {g.id === "wound" && c.ticked.includes("wound_fluid") && (
          <div className="yn" role="group" aria-labelledby="lbl-fluid">
            <span id="lbl-fluid">{fluid.text[lang]}</span>
            <span className="opts" style={{ flexWrap: "wrap" }}>
              {fluid.options!.map((o) => (
                <label className="opt" key={o.code}>
                  <input
                    type="checkbox"
                    checked={fluidType.includes(o.code)}
                    onChange={(e) => setFluidType((cur) => (normalizeAnswer(fluid, e.target.checked ? [...cur, o.code] : cur.filter((x) => x !== o.code)) as string[] | null) ?? [])}
                  />
                  <span>{o.text[lang]}</span>
                </label>
              ))}
            </span>
          </div>
        )}
      </div>
    );
  }

  const yesNo = (name: string, value: "yes" | "no" | null, set: (v: "yes" | "no") => void) => (
    <span className="opts">
      {(["yes", "no"] as const).map((v) => (
        <label className="opt" key={v}>
          <input type="radio" name={name} checked={value === v} onChange={() => set(v)} />
          <span>{v === "yes" ? (lang === "fr" ? "Oui" : "Yes") : lang === "fr" ? "Non" : "No"}</span>
        </label>
      ))}
    </span>
  );

  function screen(g: Group) {
    let body: React.ReactNode = null;
    if (g.kind === "checklist") body = checklist(g);
    else if (g.kind === "boolean") body = yesNo(g.id, weight, setWeight);
    else if (g.kind === "video")
      body = (
        <div className="stack" style={{ gap: 4 }}>
          {yesNo("video", video.canJoin === null ? null : video.canJoin ? "yes" : "no", (v) => setVideo({ canJoin: v === "yes", barriers: [] }))}
          {video.canJoin === false && (
            <div role="group" aria-labelledby="lbl-video-why" className="stack" style={{ gap: 4 }}>
              <span id="lbl-video-why">{g.followText![lang]}</span>
              {g.options!.map((o) => (
                <label className="opt opt-block" key={o.item}>
                  <input
                    type="checkbox"
                    checked={video.barriers.includes(o.item)}
                    onChange={(e) => setVideo((v) => ({ ...v, barriers: e.target.checked ? [...v.barriers, o.item] : v.barriers.filter((x) => x !== o.item) }))}
                  />
                  <span>{o.label[lang]}</span>
                </label>
              ))}
            </div>
          )}
        </div>
      );
    else if (g.kind === "choice")
      body = (
        <span className="opts">
          {itemById("preference").options!.map((o) => (
            <label className="opt" key={o.code}>
              <input type="radio" name="preference" checked={preference === o.code} onChange={() => setPreference(o.code)} />
              <span>{o.text[lang]}</span>
            </label>
          ))}
        </span>
      );
    else if (g.kind === "photo")
      body = (
        <div className="stack" style={{ gap: 6 }}>
          <div className="row" style={{ alignItems: "center", gap: 10 }}>
            <button type="button" className="btn secondary small" onClick={() => fileRef.current?.click()}>
              {uploaded ? t("ci.uploadAgain") : t("ci.upload")}
            </button>
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/heic,image/heif,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={onUpload} />
            {uploaded && (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={uploaded} alt={t("ci.uploadedAlt")} width={84} height={84} style={{ objectFit: "cover", borderRadius: 6, outline: "3px solid var(--brand)" }} />
                <button type="button" className="btn ghost small" onClick={() => setUploaded(null)}>{t("ci.uploadRemove")}</button>
              </>
            )}
          </div>
          <p className="small muted">{t("ci.uploadNote")}</p>
          {uploadErr && <p className="small" role="alert" style={{ color: "var(--danger)" }}>{uploadErr}</p>}
          <p className="small muted">{t("ci.photoHelp")}</p>
          <div className="row" role="radiogroup" aria-label={t("ci.photo")}>
            {photos.map((p) => (
              <label key={p} className="choice" style={{ padding: 4, margin: 0 }}>
                <input type="radio" name="photo" value={p} checked={photo === p && !uploaded} onChange={() => { setPhoto(p); setUploaded(null); setNoPhoto(false); }} className="sr-only" />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/synthetic/${p}`} alt={t(`photo.${p}`)} width={84} height={84} style={{ objectFit: "cover", borderRadius: 6, outline: photo === p && !uploaded ? "3px solid var(--brand)" : "none" }} />
              </label>
            ))}
          </div>
          <p className="small muted">{t("ci.suggested", { name: t(`photo.${suggested}`) })}</p>
          <label className="opt opt-block">
            <input type="checkbox" checked={noPhoto} onChange={(e) => { setNoPhoto(e.target.checked); if (e.target.checked) { setPhoto(null); setUploaded(null); } }} />
            <span>{t("ci.noPhoto")}</span>
          </label>
          {noPhoto && (
            <>
              <label htmlFor="no-photo-reason" className="small">{t("ci.noPhotoReason")}</label>
              <textarea id="no-photo-reason" rows={2} maxLength={500} value={noPhotoReason} onChange={(e) => setNoPhotoReason(e.target.value)} />
            </>
          )}
        </div>
      );
    else body = <textarea id="q-other" rows={2} maxLength={1000} value={other} onChange={(e) => setOther(e.target.value)} aria-labelledby="lbl-other" />;

    return (
      <fieldset key={g.id} id={`g-${g.id}`} tabIndex={-1}>
        <legend id={`lbl-${g.id}`}>
          {g.text[lang]}
          {g.optional ? <span className="muted small"> ({t("ci.optional")})</span> : screenDone(g) ? <span className="sr-only"> — {t("ci.answered")}</span> : null}
        </legend>
        {body}
      </fieldset>
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="ci-h">
      <h2 id="ci-h" style={{ fontSize: "1.1rem" }}>{t("ci.title")}</h2>
      <p className="notice danger" role="note"><strong>{EMERGENCY_BANNER[lang]}</strong></p>
      <p className="small muted" aria-live="polite">{t("ci.progress", { done, total: screens.length })}</p>
      {GROUPS.map(screen)}
      <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{t("ci.submit")}</button>
      <div role="status" aria-live="polite">{msg && <p className={`notice ${msg.tone}`}>{msg.text}</p>}</div>
    </form>
  );
}
