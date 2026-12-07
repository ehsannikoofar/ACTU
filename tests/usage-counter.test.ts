// V3.1 item 7: the presenter's Claude token counter equals the sum of the `usage` blocks Claude returned.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "actu-usage-"));
vi.spyOn(process, "cwd").mockReturnValue(TMP);
vi.mock("server-only", () => ({}));
const usage = await import("@/lib/usage/claude-usage");

afterAll(() => {
  vi.restoreAllMocks();
  fs.rmSync(TMP, { recursive: true, force: true });
});

// Shaped like real Messages API `usage` blocks (cache fields present, absent or null).
const RESPONSES: { agent: (typeof usage.AGENTS)[number]; usage: Record<string, number | null> }[] = [
  { agent: "maya", usage: { input_tokens: 2140, output_tokens: 188, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } },
  { agent: "maya", usage: { input_tokens: 412, output_tokens: 95, cache_creation_input_tokens: 1803, cache_read_input_tokens: null } },
  { agent: "maya", usage: { input_tokens: 398, output_tokens: 120, cache_read_input_tokens: 1803 } },
  { agent: "maya-photo", usage: { input_tokens: 1622, output_tokens: 210 } },
  { agent: "cds", usage: { input_tokens: 9120, output_tokens: 2450, cache_creation_input_tokens: 5000, cache_read_input_tokens: 0 } },
  { agent: "cds", usage: { input_tokens: 3311, output_tokens: 1802, cache_creation_input_tokens: 0, cache_read_input_tokens: 5000 } },
  { agent: "outreach", usage: { input_tokens: 1500, output_tokens: 300 } },
];
const sum = (rows: typeof RESPONSES) =>
  rows.reduce((n, r) => n + (r.usage.input_tokens ?? 0) + (r.usage.output_tokens ?? 0) + (r.usage.cache_creation_input_tokens ?? 0) + (r.usage.cache_read_input_tokens ?? 0), 0);

describe("Claude token counter (V3.1 item 7)", () => {
  it("total and per-agent counts equal the summed usage of every response", () => {
    usage.resetUsage();
    for (const r of RESPONSES) usage.recordUsage(r.agent, r.usage);
    const u = usage.usageTotals();
    expect(u.total).toBe(sum(RESPONSES));
    for (const a of usage.AGENTS) {
      const rows = RESPONSES.filter((r) => r.agent === a);
      const t = u.agents[a]!;
      expect(t.calls).toBe(rows.length);
      expect(t.input + t.output).toBe(sum(rows));
      expect(t.output).toBe(rows.reduce((n, r) => n + (r.usage.output_tokens ?? 0), 0));
    }
  });

  it("persists across a reload (file on disk) and resets to zero", () => {
    const before = usage.usageTotals().total;
    const disk = JSON.parse(fs.readFileSync(path.join(TMP, "data", "claude-usage.json"), "utf8"));
    const fromDisk = Object.values(disk.agents as Record<string, { input: number; output: number }>).reduce((n, t) => n + t.input + t.output, 0);
    expect(fromDisk).toBe(before);
    usage.resetUsage();
    expect(usage.usageTotals().total).toBe(0);
  });

  it("a missing usage block never throws and adds nothing", () => {
    expect(() => usage.recordUsage("maya", null)).not.toThrow();
    expect(usage.usageTotals().total).toBe(0);
  });
});
