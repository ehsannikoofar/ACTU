// Live connection status for the presenter dashboard: Epic, Claude, Tavus, Arca.
//  green = connected · amber = connected but low balance (or needs attention) · red = not connected.
// Each check is quick (timeouts) and cached for a minute so the dashboard can poll cheaply.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { claude } from "@/lib/agents/claude";
import { config } from "@/lib/config";
import { accountUsage } from "@/lib/tavus/client";

export type Light = "green" | "amber" | "red";
export interface ServiceStatus {
  id: "epic" | "claude" | "tavus" | "arca";
  light: Light;
  /** Short state, e.g. "Connected", "Sign-in needed". */
  state: string;
  /** One line of detail, e.g. minutes left. */
  detail: string;
}

const TIMEOUT = 5000;
const CACHE_MS = 60_000;
const cache = new Map<string, { at: number; value: ServiceStatus }>();

function withTimeout<T>(p: Promise<T>, ms = TIMEOUT): Promise<T> {
  let t: NodeJS.Timeout | undefined;
  return Promise.race([p, new Promise<T>((_, reject) => (t = setTimeout(() => reject(new Error("timed out")), ms)))]).finally(() => clearTimeout(t));
}

async function cached(key: string, fn: () => Promise<ServiceStatus>, force: boolean): Promise<ServiceStatus> {
  const hit = cache.get(key);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Epic: the sandbox answers, and the clinician is signed in (the agents cannot read the chart otherwise). */
async function epic(signedIn: boolean): Promise<ServiceStatus> {
  if (config.dataSource === "offline") return { id: "epic", light: "amber", state: "Offline mode", detail: "Sample data, no Epic connection" };
  try {
    const r = await withTimeout(fetch(`${config.epic.fhirBaseUrl}/metadata`, { headers: { Accept: "application/fhir+json" }, cache: "no-store" }));
    if (!r.ok) return { id: "epic", light: "red", state: "Unreachable", detail: `Epic sandbox answered ${r.status}` };
  } catch {
    return { id: "epic", light: "red", state: "Unreachable", detail: "Epic sandbox did not answer" };
  }
  return signedIn
    ? { id: "epic", light: "green", state: "Connected", detail: "Sandbox · clinician signed in" }
    : { id: "epic", light: "red", state: "Sign-in needed", detail: "Sign in through Epic LaunchPad" };
}

/** Claude: the API key works (a free models lookup). The API exposes no credit balance for a normal key. */
async function claudeStatus(): Promise<ServiceStatus> {
  if (!config.claude.configured) return { id: "claude", light: "red", state: "No API key", detail: "Add ANTHROPIC_API_KEY to .env" };
  try {
    await withTimeout(claude().models.retrieve(config.claude.model));
    return { id: "claude", light: "green", state: "Connected", detail: `Model ${config.claude.model}` };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { id: "claude", light: "red", state: "Key rejected", detail: "Check ANTHROPIC_API_KEY" };
    if (e instanceof Anthropic.RateLimitError) return { id: "claude", light: "amber", state: "Rate limited", detail: "Busy; try again shortly" };
    if (e instanceof Anthropic.APIError) return { id: "claude", light: "amber", state: "API error", detail: `Status ${e.status ?? "unknown"}` };
    return { id: "claude", light: "red", state: "Unreachable", detail: "No answer from the Claude API" };
  }
}

/** Tavus: the key works; amber when the plan's minutes run low or the video tunnel is not running. */
async function tavus(): Promise<ServiceStatus> {
  if (!config.tavus.apiKey) return { id: "tavus", light: "red", state: "No API key", detail: "Add TAVUS_API_KEY to .env" };
  let used: Awaited<ReturnType<typeof accountUsage>>;
  try {
    used = await withTimeout(accountUsage(), 8000);
  } catch {
    return { id: "tavus", light: "red", state: "Unreachable", detail: "Tavus did not answer, or the key was rejected" };
  }
  const plan = config.tavus.planMinutes;
  const left = Math.max(0, Math.round((plan - (used?.minutes ?? 0)) * 10) / 10);
  const videoReady = Boolean(config.tavus.palId && config.publicBaseUrl && config.tavus.llmSharedSecret);
  const minutes = `≈ ${left} of ${plan} min left`;
  if (left <= 0) return { id: "tavus", light: "red", state: "No minutes left", detail: minutes };
  if (!videoReady) return { id: "tavus", light: "amber", state: "Video not started", detail: `Run npm run avatar · ${minutes}` };
  if (left <= Math.max(5, plan * 0.2)) return { id: "tavus", light: "amber", state: "Minutes low", detail: minutes };
  return { id: "tavus", light: "green", state: "Connected", detail: minutes };
}

/** Arca: the MCP server answers and lists its tools (free, no key). */
async function arca(): Promise<ServiceStatus> {
  if (!config.arca.enabled) return { id: "arca", light: "amber", state: "Turned off", detail: "ARCA_ENABLED=false" };
  const client = new Client({ name: "actu-poc-status", version: "0.3.0" });
  try {
    await withTimeout(client.connect(new StreamableHTTPClientTransport(new URL(config.arca.url))));
    const { tools } = await withTimeout(client.listTools());
    return { id: "arca", light: "green", state: "Connected", detail: `${tools.length} tools · PubMed, Cochrane, guidelines` };
  } catch {
    return { id: "arca", light: "red", state: "Unreachable", detail: "Saved evidence is used instead" };
  } finally {
    await client.close().catch(() => undefined);
  }
}

export async function serviceStatus(opts: { clinicianSignedIn: boolean; force?: boolean }): Promise<ServiceStatus[]> {
  const force = Boolean(opts.force);
  return Promise.all([
    epic(opts.clinicianSignedIn), // not cached: sign-in changes often during setup
    cached("claude", claudeStatus, force),
    cached("tavus", tavus, force),
    cached("arca", arca, force),
  ]);
}
