import Link from "next/link";
import { COHORT, procedureDate, visitAt } from "@/lib/demo/cohort";
import { formatDate, formatDateTime } from "@/lib/i18n";
import { getT } from "@/lib/i18n/server";
import { getState } from "@/lib/store";
import { AgentSprite } from "../agent-sprites";
import { MayaStart } from "./maya-start";

export const dynamic = "force-dynamic";

// Agent 2 · Maya: the patient without MyChart gets a call from the avatar, full screen.
export default async function MayaPage() {
  const { t, lang } = await getT();
  const s = getState();
  const e = COHORT.find((x) => x.mychartUser === null) ?? COHORT[COHORT.length - 1];
  return (
    <div className="stack">
      <p><Link href="/present">← {t("pv2.back")}</Link></p>
      <header className="agent-head">
        <AgentSprite kind="maya" size={88} label={t("pv2.a2")} />
        <div>
          <h1>{t("pv2.a2")}</h1>
          <p className="lead">{t("pv2.a2lead", { name: e.sandboxName.split(" ")[0] })}</p>
        </div>
      </header>
      <div className="grid grid-2">
        <section className="card stack">
          <h2>{e.sandboxName}</h2>
          <p className="small">
            {t(`proc.${e.procedure.code}`)} · {formatDate(procedureDate(e, s.demo.startedAt), lang)} ({t("wl.synthetic")})
            <br />
            {t("pr.visit")}: <strong>{formatDateTime(visitAt(s.demo.startedAt), lang)}</strong> · {t("pr.distance", { km: e.distanceKm })}
          </p>
          <p><span className="badge warn">{t("pv2.noMyChart")}</span></p>
          <p className="small muted">{t("pv2.mayaWhy")}</p>
        </section>
        <section className="card stack">
          <h2>{t("pv2.mayaWhat")}</h2>
          <ul className="small">
            <li>{t("pv2.mayaPoint1")}</li>
            <li>{t("pv2.mayaPoint2")}</li>
            <li>{t("pv2.mayaPoint3")}</li>
            <li>{t("pv2.mayaPoint4")}</li>
          </ul>
          <MayaStart />
        </section>
      </div>
    </div>
  );
}
