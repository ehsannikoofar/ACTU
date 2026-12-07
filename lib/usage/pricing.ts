// V3.1: Claude API list prices, to turn this app's token counts into an ESTIMATED dollar cost. Pure module.
// Source: Anthropic model reference (Claude API skill, models.md and prompt-caching.md), checked 2026-12-07.
// Prices change: check the Claude Console's pricing page before relying on them, and update this table.
// Cache writes cost 1.25x the input price (5-minute TTL) or 2x (1-hour TTL); cache reads are listed per model.
// The Console balance itself is NOT available from any Anthropic API, so the app can only estimate it.

export interface ModelPrice {
  /** USD per million tokens */
  input: number;
  output: number;
  cacheRead: number;
  /** Haiku 5.5 is cheaper when the prompt is 100K tokens or fewer. */
  above100k?: { input: number; output: number; cacheRead: number };
}

export const PRICES_CHECKED = "2026-12-07";

const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  // Haiku 5.5 cache reads are not listed separately: the general rule (0.1x the input price) is assumed.
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, above100k: { input: 0.5, output: 2.5, cacheRead: 0.05 } },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
};

/** Price for a model id, also matching dated or suffixed ids (e.g. "claude-sonnet-5-5-20261001"). Null if unknown. */
export function priceFor(model: string | null | undefined): ModelPrice | null {
  if (!model) return null;
  const id = model.toLowerCase().replace(/\[.*\]$/, "");
  const key = Object.keys(PRICES)
    .filter((k) => id === k || id.startsWith(`${k}-`) || id.startsWith(`${k}@`))
    .sort((a, b) => b.length - a.length)[0];
  return key ? PRICES[key] : null;
}

export interface UsageForCost {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
}

/** Estimated list-price cost in USD of one response, or null when the model's price is unknown. */
export function costUsd(model: string | null | undefined, u: UsageForCost): number | null {
  const base = priceFor(model);
  if (!base) return null;
  const input = u.input_tokens ?? 0;
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const write1h = Math.min(write, u.cache_creation?.ephemeral_1h_input_tokens ?? 0);
  const write5m = write - write1h;
  const p = base.above100k && input + read + write > 100_000 ? base.above100k : base;
  const usd = input * p.input + write5m * p.input * 1.25 + write1h * p.input * 2 + read * p.cacheRead + (u.output_tokens ?? 0) * p.output;
  return usd / 1_000_000;
}
