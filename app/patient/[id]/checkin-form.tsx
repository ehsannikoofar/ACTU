"use client";
// MyChart-style pre-visit questionnaire — the report's Table 9, item for item, in the report's order.
// Kept short to use: one-tap answers, the fluid-type question only appears after a "yes", and the
// optional home readings are folded away.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  EMERGENCY_BANNER,
  ITEMS,
  SECTION_TITLES,
  isEnabled,
  missingItems,
  normalizeAnswer,
  type Answers,
  type AnswerValue,
  type Item,
  type Section,
} from "@/lib/pathway/questionnaire";
import { useI18n } from "../../i18n-client";

const MAIN: Section[] = ["wound", "pain", "feeling", "visit"];

export function CheckinForm({ enrollmentId, photos, suggested }: { enrollmentId: string; photos: string[]; suggested: string }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [answers, setAnswers] = useState<Answers>({});
  const [photo, setPhoto] = useState<string | null>(null);
  // What the patient is typing in a reading box (kept as text so "3" on the way to "37.4" is not rejected).
  const [raw, setRaw] = useState<Partial<Record<Item["id"], string>>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null);

  const set = (id: Item["id"], v: AnswerValue | undefined) =>
    setAnswers((a) => {
      const next = { ...a };
      if (v === undefined || v === "") delete next[id];
      else next[id] = v;
      return next;
    });

  // The photo question is answered by the photo itself.
  const effective: Answers = useMemo(() => ({ ...answers, ...(photo && !answers.photo_sent ? { photo_sent: "yes" as const } : {}) }), [answers, photo]);
  const required = ITEMS.filter((i) => i.required && isEnabled(i, effective));
  const missing = missingItems(effective);

  async function submit(ev: React.FormEvent) {
    ev.preventDefault();
    if (missing.length) {
      setMsg({ tone: "danger", text: t("ci.missing", { n: missing.length }) });
      document.getElementById(`q-${missing[0]}`)?.focus();
      return;
    }
    setBusy(true);
    const res = await fetch(`/api/patients/${enrollmentId}/questionnaire`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answers: effective, syntheticPhoto: photo }),
    });
    const j = (await res.json()) as { error?: string };
    setBusy(false);
    if (!res.ok) return setMsg({ tone: "danger", text: j.error ?? `HTTP ${res.status}` });
    setMsg({ tone: "ok", text: t("ci.sent") });
    router.refresh();
  }

  function field(i: Item) {
    if (!isEnabled(i, effective)) return null;
    const id = `q-${i.id}`;
    const label = <span id={`lbl-${i.id}`}>{i.text[lang]}</span>;
    if (i.type === "boolean" || i.type === "choice") {
      const opts = i.type === "boolean" ? [{ code: "yes", text: { en: "Yes", fr: "Oui" } }, { code: "no", text: { en: "No", fr: "Non" } }] : i.options ?? [];
      return (
        <div className="yn" key={i.id} role="radiogroup" aria-labelledby={`lbl-${i.id}`}>
          {label}
          <span className="opts">
            {opts.map((o, k) => (
              <label className="opt" key={o.code}>
                <input id={k === 0 ? id : undefined} type="radio" name={i.id} value={o.code} checked={effective[i.id] === o.code} onChange={() => set(i.id, o.code)} />
                <span>{o.text[lang]}</span>
              </label>
            ))}
          </span>
        </div>
      );
    }
    if (i.type === "multichoice") {
      const cur = (effective[i.id] as string[] | undefined) ?? [];
      return (
        <div className="yn" key={i.id} role="group" aria-labelledby={`lbl-${i.id}`}>
          {label}
          <span className="opts" style={{ flexWrap: "wrap" }}>
            {i.options?.map((o, k) => (
              <label className="opt" key={o.code}>
                <input
                  id={k === 0 ? id : undefined}
                  type="checkbox"
                  checked={cur.includes(o.code)}
                  onChange={(e) => set(i.id, normalizeAnswer(i, e.target.checked ? [...cur, o.code] : cur.filter((c) => c !== o.code)) ?? undefined)}
                />
                <span>{o.text[lang]}</span>
              </label>
            ))}
          </span>
        </div>
      );
    }
    if (i.type === "scale") {
      return (
        <div className="yn" key={i.id} role="radiogroup" aria-labelledby={`lbl-${i.id}`}>
          {label}
          <span className="opts scale">
            {Array.from({ length: (i.max ?? 10) - (i.min ?? 0) + 1 }, (_, k) => k + (i.min ?? 0)).map((n) => (
              <label className="opt" key={n}>
                <input id={n === i.min ? id : undefined} type="radio" name={i.id} value={n} checked={effective[i.id] === n} onChange={() => set(i.id, n)} />
                <span>{n}</span>
              </label>
            ))}
          </span>
        </div>
      );
    }
    if (i.type === "text") {
      return (
        <div key={i.id} style={{ padding: "8px 0" }}>
          <label htmlFor={id}>{i.text[lang]}</label>
          <textarea id={id} rows={2} maxLength={1000} value={(effective[i.id] as string | undefined) ?? ""} onChange={(e) => set(i.id, e.target.value)} />
        </div>
      );
    }
    // decimal / integer reading: free typing, validated quietly (out-of-range values are not sent)
    const text = raw[i.id] ?? "";
    const invalid = text.trim() !== "" && normalizeAnswer(i, text) === null;
    return (
      <div className="yn" key={i.id}>
        <label htmlFor={id}>{i.text[lang]}</label>
        <span className="opts" style={{ alignItems: "center" }}>
          <input
            id={id}
            type="text"
            inputMode={i.type === "decimal" ? "decimal" : "numeric"}
            autoComplete="off"
            style={{ width: 90 }}
            value={text}
            aria-invalid={invalid || undefined}
            aria-describedby={invalid ? `${id}-err` : undefined}
            onChange={(e) => {
              const v = e.target.value;
              setRaw((r) => ({ ...r, [i.id]: v }));
              set(i.id, v.trim() === "" ? undefined : normalizeAnswer(i, v) ?? undefined);
            }}
          />
          <span className="small muted">{i.unit}</span>
        </span>
        {invalid && <span id={`${id}-err`} className="small" style={{ color: "var(--danger, #b00020)", flexBasis: "100%" }}>{t("ci.readingRange", { min: i.min ?? "", max: i.max ?? "" })}</span>}
      </div>
    );
  }

  return (
    <form onSubmit={submit} noValidate aria-labelledby="ci-h">
      <h2 id="ci-h" style={{ fontSize: "1.1rem" }}>{t("ci.title")}</h2>
      <p className="notice danger" role="note"><strong>{EMERGENCY_BANNER[lang]}</strong></p>
      <p className="small muted" aria-live="polite">{t("ci.progress", { done: required.length - missing.length, total: required.length })}</p>

      <fieldset>
        <legend>{t("ci.photoFirst")}</legend>
        <p className="small muted">{t("ci.photoHelp")}</p>
        <div className="row" role="radiogroup" aria-label={t("ci.photo")}>
          {photos.map((p) => (
            <label key={p} className="choice" style={{ padding: 4, margin: 0 }}>
              <input type="radio" name="photo" value={p} checked={photo === p} onChange={() => setPhoto(p)} className="sr-only" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/synthetic/${p}`} alt={t(`photo.${p}`)} width={84} height={84} style={{ objectFit: "cover", borderRadius: 6, outline: photo === p ? "3px solid var(--brand)" : "none" }} />
            </label>
          ))}
        </div>
        <p className="small muted">{t("ci.suggested", { name: t(`photo.${suggested}`) })}</p>
      </fieldset>

      {MAIN.map((sec) => (
        <fieldset key={sec}>
          <legend>{SECTION_TITLES[sec][lang]}</legend>
          {ITEMS.filter((i) => i.section === sec).map(field)}
        </fieldset>
      ))}

      <details className="fieldset-like">
        <summary>{t("ci.readings")}</summary>
        <p className="small muted">{SECTION_TITLES.readings[lang]} — {t("ci.readingsHelp")}</p>
        {ITEMS.filter((i) => i.section === "readings").map(field)}
      </details>

      <fieldset>
        <legend>{SECTION_TITLES.other[lang]}</legend>
        {ITEMS.filter((i) => i.section === "other").map(field)}
      </fieldset>

      <button className="btn" type="submit" disabled={busy} style={{ width: "100%" }}>{t("ci.submit")}</button>
      <div role="status" aria-live="polite">{msg && <p className={`notice ${msg.tone}`}>{msg.text}</p>}</div>
    </form>
  );
}
