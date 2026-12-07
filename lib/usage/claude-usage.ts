// V3.1 item 7: app-side count of Claude tokens and their estimated cost. Every Claude response carries
// `usage` (input, output and prompt-cache token counts) and the model that served it; we add them up per
// agent and persist the totals in data/claude-usage.json.
// Credit: no Anthropic API returns the Console credit balance. The presenter types in the balance shown in
// the Console; the app then subtracts the list-price cost of every response since (an ESTIMATE: it can't
// see other apps or keys on the same account, discounts, or tax). See docs/v3.1-changelog.md.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { config } from "@/lib/config";
import { type UsageForCost, costUsd } from "./pricing";

export const AGENTS = ["maya", "maya-photo", "cds", "outreach"] as const;
export type UsageAgent = (typeof AGENTS)[number];

export type UsageLike = UsageForCost;

export interface AgentTotals {
  calls: number;
  input: number; // input_tokens + cache_creation_input_tokens + cache_read_input_tokens
  output: number;
  costUsd?: number; // estimated list price
  unpriced?: number; // calls whose model has no price in lib/usage/pricing.ts
}

export interface CreditState {
  /** Balance the presenter read in the Claude Console, in USD. */
  balanceUsd: number;
  setAt: string;
  /** Estimated cost of this app's Claude calls since the balance was entered. */
  spentUsd: number;
  unpriced: number;
}

export interface UsageFile {
  since: string;
  agents: Partial<Record<UsageAgent, AgentTotals>>;
  credit?: CreditState | null;
}

const FILE = path.join(process.cwd(), "data", "claude-usage.json");
const g = globalThis as unknown as { __actuUsage?: UsageFile };

function fresh(credit: CreditState | null = null): UsageFile {
  return { since: new Date().toISOString(), agents: {}, credit };
}

function load(): UsageFile {
  if (!g.__actuUsage) {
    try {
      g.__actuUsage = JSON.parse(fs.readFileSync(FILE, "utf8")) as UsageFile;
    } catch {
      g.__actuUsage = fresh();
    }
  }
  return g.__actuUsage;
}

function save(u: UsageFile): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(u, null, 2));
  fs.renameSync(tmp, FILE);
}

/**
 * Add one response's usage (and its estimated cost, from the model that actually served it).
 * Never throws: counting must not break a patient conversation.
 */
export function recordUsage(agent: UsageAgent, usage: UsageLike | null | undefined, model?: string | null): void {
  if (!usage) return;
  try {
    const u = load();
    const t = (u.agents[agent] ??= { calls: 0, input: 0, output: 0 });
    t.calls += 1;
    t.input += (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    t.output += usage.output_tokens ?? 0;
    const cost = costUsd(model || config.claude.model, usage);
    if (cost === null) t.unpriced = (t.unpriced ?? 0) + 1;
    else t.costUsd = (t.costUsd ?? 0) + cost;
    if (u.credit) {
      if (cost === null) u.credit.unpriced += 1;
      else u.credit.spentUsd += cost;
    }
    save(u);
  } catch (e) {
    console.warn("[usage] could not record Claude usage:", e instanceof Error ? e.message : e);
  }
}

export function usageTotals(): UsageFile & { total: number; costUsd: number; unpriced: number } {
  const u = load();
  const rows = Object.values(u.agents).filter((t): t is AgentTotals => Boolean(t));
  return {
    ...u,
    total: rows.reduce((n, t) => n + t.input + t.output, 0),
    costUsd: rows.reduce((n, t) => n + (t.costUsd ?? 0), 0),
    unpriced: rows.reduce((n, t) => n + (t.unpriced ?? 0), 0),
  };
}

/** Reset the token counter. The credit estimate keeps running (it has its own starting point). */
export function resetUsage(): void {
  g.__actuUsage = fresh(load().credit ?? null);
  save(g.__actuUsage);
}

/** Start the credit estimate from the balance shown in the Claude Console now. */
export function setCredit(balanceUsd: number): void {
  const u = load();
  u.credit = { balanceUsd, setAt: new Date().toISOString(), spentUsd: 0, unpriced: 0 };
  save(u);
}

/** Estimated credit left, or null if no balance has been entered. */
export function creditView(): (CreditState & { remainingUsd: number }) | null {
  const c = load().credit;
  return c ? { ...c, remainingUsd: c.balanceUsd - c.spentUsd } : null;
}
