import Link from "next/link";
import { now } from "@/lib/clock";
import { COHORT, visitAt } from "@/lib/demo/cohort";
import { getT } from "@/lib/i18n/server";
import { outreachStatus } from "@/lib/pathway/outreach";
import { syncOutreach } from "@/lib/service";
import { enrollmentState, getState } from "@/lib/store";
import { Phone } from "../../patient/phone";
import { AgentSprite } from "../agent-sprites";
import { OutreachClock } from "./outreach-clock";

export const dynamic = "force-dynamic";

// Agent 1 · Outreach: fast-forward the demo clock and watch the patients' phones receive the
// MyChart invitation (V−72 h), the reminder (V−48 h) and the call (V−24 h).
export default async function OutreachPage() {
  const { t, lang } = await getT();
  syncOutreach();
  const s = getState();
  const v = visitAt(s.demo.startedAt);
  return (
    <div className="stack">
      <p><Link href="/present">← {t("pv2.back")}</Link></p>
      <header className="agent-head">
        <AgentSprite kind="outreach" size={88} label={t("pv2.a1")} />
        <div>
          <h1>{t("pv2.a1")}</h1>
          <p className="lead">{t("pv2.a1lead")}</p>
        </div>
      </header>
      <OutreachClock now={now().toISOString()} visit={v} />
      <div className="phones phones-live">
        {COHORT.map((e) => {
          const st = enrollmentState(e.id);
          const status = outreachStatus(v, st.events, e.mychartUser !== null, now());
          return <Phone key={`${e.id}-${st.events.length}`} e={e} name={e.sandboxName} status={status} st={st} visit={v} t={t} lang={lang} newTab />;
        })}
      </div>
    </div>
  );
}
