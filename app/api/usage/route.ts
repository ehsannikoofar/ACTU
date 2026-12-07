import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { config } from "@/lib/config";
import { sameOrigin } from "@/lib/guards";
import { budgetView } from "@/lib/usage/budget";
import { AGENTS, resetUsage, usageTotals } from "@/lib/usage/claude-usage";

// V3.1 item 7: the presenter's token counter. Claude tokens this app has used since the last reset (summed
// from each response's `usage`, per agent) against CLAUDE_TOKEN_BUDGET. Tavus minutes are in /api/status.
// Totals only: no keys, no patient data.
export async function GET() {
  const u = usageTotals();
  return NextResponse.json(
    {
      claude: {
        since: u.since,
        ...budgetView(u.total, config.claude.tokenBudget),
        agents: AGENTS.map((id) => ({ id, ...(u.agents[id] ?? { calls: 0, input: 0, output: 0 }) })),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Reset the Claude token counter. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "cross-origin" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { action?: string };
  if (body.action !== "reset") return NextResponse.json({ error: "unknown action" }, { status: 400 });
  resetUsage();
  audit({ actor: { kind: "system" }, action: "usage.reset" });
  return NextResponse.json({ ok: true });
}
