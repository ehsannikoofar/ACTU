// V3.1 item 7: app-side count of Claude tokens. Every Claude response carries `usage` (input, output and
// prompt-cache token counts); we add them up per agent and persist the totals in data/claude-usage.json.
// This is what THIS app has used since the last reset. It is not the Anthropic account balance: no
// Anthropic API returns the credit balance (see docs/v3.1-changelog.md).
import "server-only";
import fs from "node:fs";
import path from "node:path";

export const AGENTS = ["maya", "maya-photo", "cds", "outreach"] as const;
export type UsageAgent = (typeof AGENTS)[number];

export interface UsageLike {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export interface AgentTotals {
  calls: number;
  input: number; // input_tokens + cache_creation_input_tokens + cache_read_input_tokens
  output: number;
}

export interface UsageFile {
  since: string;
  agents: Partial<Record<UsageAgent, AgentTotals>>;
}

const FILE = path.join(process.cwd(), "data", "claude-usage.json");
const g = globalThis as unknown as { __actuUsage?: UsageFile };

function fresh(): UsageFile {
  return { since: new Date().toISOString(), agents: {} };
}

function load(): UsageFile {
  if (!g.__actuUsage) {
    try {
      const raw = JSON.parse(fs.readFileSync(FILE, "utf8")) as UsageFile;
      // Keep only the token counts: older files may hold credit fields from an earlier version.
      const agents: UsageFile["agents"] = {};
      for (const a of AGENTS) {
        const t = raw.agents?.[a];
        if (t) agents[a] = { calls: Number(t.calls) || 0, input: Number(t.input) || 0, output: Number(t.output) || 0 };
      }
      g.__actuUsage = { since: raw.since ?? new Date().toISOString(), agents };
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

/** Add one response's usage. Never throws: counting must not break a patient conversation. */
export function recordUsage(agent: UsageAgent, usage: UsageLike | null | undefined): void {
  if (!usage) return;
  try {
    const u = load();
    const t = (u.agents[agent] ??= { calls: 0, input: 0, output: 0 });
    t.calls += 1;
    t.input += (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    t.output += usage.output_tokens ?? 0;
    save(u);
  } catch (e) {
    console.warn("[usage] could not record Claude usage:", e instanceof Error ? e.message : e);
  }
}

export function usageTotals(): UsageFile & { total: number } {
  const u = load();
  const total = Object.values(u.agents).reduce((n, t) => n + (t ? t.input + t.output : 0), 0);
  return { ...u, total };
}

export function resetUsage(): void {
  g.__actuUsage = fresh();
  save(g.__actuUsage);
}
