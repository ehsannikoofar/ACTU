import Link from "next/link";
import { getT } from "@/lib/i18n/server";
import { AgentSprite } from "./agent-sprites";
import { HubTools } from "./hub-tools";
import { StatusBar } from "./status-bar";
import { UsageMeter } from "./usage-meter";

export const dynamic = "force-dynamic";

// Presenter hub: live connection lights, then the three agents. Each agent opens its own demo page.
export default async function PresenterHub() {
  const { t } = await getT();
  const agents = [
    { kind: "outreach" as const, href: "/present/outreach", n: 1, title: t("pv2.a1"), body: t("pv2.a1body"), cta: t("pv2.a1cta") },
    { kind: "maya" as const, href: "/present/maya", n: 2, title: t("pv2.a2"), body: t("pv2.a2body"), cta: t("pv2.a2cta") },
    { kind: "assistant" as const, href: "/worklist", n: 3, title: t("pv2.a3"), body: t("pv2.a3body"), cta: t("pv2.a3cta") },
  ];
  return (
    <div className="hub stack">
      <StatusBar />
      <UsageMeter />
      <header className="hub-head">
        <h1>{t("pv2.title")}</h1>
        <p className="lead">{t("pv2.lead")}</p>
      </header>
      <ol className="agent-cards" aria-label={t("pv2.agents")}>
        {agents.map((a) => (
          <li key={a.kind}>
            <Link href={a.href} className={`agent-card agent-${a.kind}`}>
              <AgentSprite kind={a.kind} label={a.title} />
              <span className="agent-num" aria-hidden="true">{a.n}</span>
              <span className="agent-title">{a.title}</span>
              <span className="agent-body">{a.body}</span>
              <span className="agent-cta">{a.cta}</span>
            </Link>
          </li>
        ))}
      </ol>
      <HubTools storyLabel={t("pv2.story")} />
    </div>
  );
}
