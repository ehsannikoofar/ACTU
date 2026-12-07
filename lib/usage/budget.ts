// V3.1 item 7: used / budget / remaining for the presenter's Claude token counter. Pure (no I/O) so it
// is unit-tested and safe on the client. Amber from 80 % of the budget, red from 95 %.
export const AMBER_AT = 0.8;
export const RED_AT = 0.95;

export type BudgetLevel = "ok" | "amber" | "red" | "no_budget";

export interface BudgetView {
  used: number;
  budget: number | null;
  remaining: number | null;
  /** 0–1 (capped at 1), or null without a budget. */
  fraction: number | null;
  level: BudgetLevel;
}

export function budgetView(used: number, budget: number | null | undefined): BudgetView {
  if (!budget || !Number.isFinite(budget) || budget <= 0) return { used, budget: null, remaining: null, fraction: null, level: "no_budget" };
  const fraction = Math.min(1, used / budget);
  const level: BudgetLevel = used >= budget * RED_AT ? "red" : used >= budget * AMBER_AT ? "amber" : "ok";
  return { used, budget, remaining: Math.max(0, budget - used), fraction, level };
}

/** Parse CLAUDE_TOKEN_BUDGET ("2000000", "2_000_000", "2,000,000"); null when unset or invalid. */
export function parseBudget(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/[,_\s]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}
