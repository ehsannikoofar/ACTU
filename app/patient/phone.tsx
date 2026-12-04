// Server component: one simulated MyChart-style phone screen for an enrolled patient.
import Link from "next/link";
import type { Enrollment } from "@/lib/demo/cohort";
import { type Lang, formatDateTime } from "@/lib/i18n";
import type { OutreachStatus } from "@/lib/pathway/outreach";
import type { EnrollmentState } from "@/lib/store";
import { getState } from "@/lib/store";
import { messagesFor } from "@/lib/avatar/store";
import { hashToken } from "@/lib/avatar/link-core";

type T = (key: string, vars?: Record<string, string | number>) => string;

export function Phone({ e, name, status, st, visit, t, lang, children, newTab = false }: {
  e: Enrollment; name: string; status: OutreachStatus; st: EnrollmentState; visit: string; t: T; lang: Lang; children?: React.ReactNode;
  /** Presenter Outreach page: open MyChart links in a new tab so the phones stay on screen. */
  newTab?: boolean;
}) {
  const tab = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  const invite = st.events.find((x) => x.type === "invite_sent");
  const reminder = st.events.find((x) => x.type === "reminder_sent");
  const checkinOpen = e.mychartUser && (status.stage === "invited" || status.stage === "reminded" || status.stage === "call_due");
  return (
    <section className="phone" aria-label={t("ph.phoneOf", { name })}>
      <div className="phone-bar">
        <span>{e.mychartUser ? t("ph.portal") : t("ph.phone")}</span>
        <small>{name}</small>
      </div>
      <div className="phone-body">
        <p className="sim-tag">{t("ph.simulated")}</p>
        <p className="small">{t("ph.visit", { when: formatDateTime(visit, lang) })}</p>

        {status.stage === "call_due" && (
          <div className="notif new" role="status">
            <strong>📞 {t("ph.incoming")}</strong>
            <p className="small">{t("ph.incomingFrom")}</p>
            <div className="row">
              <Link className="btn ok small" href={`/patient/${e.id}/call`} {...tab}>{t("ph.answer")}</Link>
            </div>
          </div>
        )}
        {reminder && status.stage !== "completed" && (
          <div className="notif new">
            <strong>{t("ph.reminderTitle")}</strong>
            <p className="small">{t("ph.reminderBody")}</p>
            <MessageLinks e={e} kind="reminder" t={t} newTab={newTab} />
            <span className="small muted">{formatDateTime(reminder.at, lang)}</span>
          </div>
        )}
        {invite && (
          <div className={`notif ${status.stage === "completed" ? "" : "new"}`}>
            <strong>{t("ph.inviteTitle")}</strong>
            <p className="small">{t("ph.inviteBody")}</p>
            <MessageLinks e={e} kind="invite" t={t} newTab={newTab} />
            <span className="small muted">{formatDateTime(invite.at, lang)}</span>
          </div>
        )}
        {checkinOpen && !children && (
          <Link className="btn" href={`/patient/${e.id}`} {...tab}>{t("ph.openCheckin")}</Link>
        )}
        {status.stage === "scheduled" && <p className="muted small">{t("ph.nothingYet")}</p>}
        {status.stage === "awaiting_call" && <p className="muted small">{t("ph.noPortal")}</p>}
        {status.stage === "completed" && <p className="notice ok small">{t("ph.thanks")}</p>}
        {status.stage === "unreached" && <p className="notice warn small">{t("ph.missed")}</p>}
        {children}
      </div>
    </section>
  );
}

/** The two links in the simulated MyChart message: the form, and the optional single-use assistant link. */
function MessageLinks({ e, kind, t, newTab = false }: { e: Enrollment; kind: "invite" | "reminder"; t: T; newTab?: boolean }) {
  const tab = newTab ? { target: "_blank" } : {};
  const msg = [...messagesFor(e.id)].reverse().find((m) => m.kind === kind);
  if (!msg) return null;
  const token = msg.avatarLink?.split("/").pop() ?? "";
  const used = token ? Boolean(getState().avatarLinks?.[hashToken(token)]?.usedAt) : false;
  return (
    <div className="stack" style={{ margin: "6px 0" }}>
      <Link className="small" style={{ display: "block" }} href={msg.questionnaireLink} {...tab} rel={newTab ? "noopener noreferrer" : undefined}>{t("ph.formLink")}</Link>
      {msg.avatarLink &&
        (used ? (
          <span className="small muted" style={{ display: "block" }}>{t("ph.avatarLinkUsed")}</span>
        ) : (
          // Plain <a>, never <Link>: Next.js would prefetch it and consume the single-use token.
          <a className="small" style={{ display: "block" }} href={msg.avatarLink} rel="nofollow noreferrer noopener" {...tab}>{t("ph.avatarLink")}</a>
        ))}
    </div>
  );
}
