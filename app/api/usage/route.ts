import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { config } from "@/lib/config";
import { sameOrigin } from "@/lib/guards";
import { budgetView } from "@/lib/usage/budget";
import { PRICES_CHECKED } from "@/lib/usage/pricing";
import { AGENTS, creditView, resetUsage, setCredit, usageTotals } from "@/lib/usage/claude-usage";

// V3.1 item 7: the presenter's Claude counter. Tokens this app has used since the last reset (summed from
// each response's `usage`, per agent) against CLAUDE_TOKEN_BUDGET, their estimated list-price cost, and an
// ESTIMATE of the Console credit left (the balance typed in by the presenter minus the cost since then; no
// Anthropic API returns the balance). Tavus minutes are in /api/status. Totals only: no keys, no patient data.
export async function GET() {
  const u = usageTotals();
  return NextResponse.json(
    {
      claude: {
        since: u.since,
        ...budgetView(u.total, config.claude.tokenBudget),
        agents: AGENTS.map((id) => {
          const a = u.agents[id] ?? { calls: 0, input: 0, output: 0 };
          return { id, calls: a.calls, input: a.input, output: a.output, costUsd: a.costUsd ?? 0, unpriced: a.unpriced ?? 0 };
        }),
        costUsd: u.costUsd,
        unpriced: u.unpriced,
        pricesChecked: PRICES_CHECKED,
      },
      credit: creditView(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Reset the token counter, or start the credit estimate from the balance shown in the Claude Console. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "cross-origin" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { action?: string; usd?: unknown };
  if (body.action === "reset") {
    resetUsage();
    audit({ actor: { kind: "system" }, action: "usage.reset" });
    return NextResponse.json({ ok: true });
  }
  if (body.action === "set-credit") {
    const usd = Number(String(body.usd ?? "").replace(/[$,\s]/g, ""));
    if (!Number.isFinite(usd) || usd < 0 || usd > 1_000_000) return NextResponse.json({ error: "Enter the balance in US dollars, e.g. 18.42" }, { status: 400 });
    setCredit(Math.round(usd * 100) / 100);
    audit({ actor: { kind: "system" }, action: "usage.credit_set" });
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}
