// Server-side configuration read from environment variables (.env, gitignored).
// Never import this from client components.
import "server-only";
import { parseBudget } from "@/lib/usage/budget";

function env(name: string, fallback = ""): string {
  const v = process.env[name];
  return v === undefined || v === "" ? fallback : v;
}

/**
 * A positive number from .env, or the default when the value is missing or not a number (for example two
 * lines glued together). Warns with the variable's name only, never its value.
 */
function num(name: string, fallback: number): number {
  const raw = env(name);
  if (raw === "") return fallback;
  const n = Number(raw.trim());
  if (Number.isFinite(n) && n > 0) return n;
  console.warn(`[config] ${name} in .env is not a valid number; using the default (${fallback}).`);
  return fallback;
}

function budgetFromEnv(): number | null {
  const raw = env("CLAUDE_TOKEN_BUDGET");
  const n = parseBudget(raw);
  if (raw !== "" && n === null) console.warn("[config] CLAUDE_TOKEN_BUDGET in .env is not a valid number; no budget is shown.");
  return n;
}

function looksConfigured(v: string): boolean {
  return v !== "" && !v.startsWith("replace-with");
}

/** Env value, or "" when it is still the .env.example placeholder. */
function real(name: string): string {
  const v = env(name);
  return looksConfigured(v) ? v : "";
}

export const config = {
  appBaseUrl: env("APP_BASE_URL", "http://localhost:3000").replace(/\/$/, ""),
  epic: {
    fhirBaseUrl: env(
      "EPIC_FHIR_BASE_URL",
      "https://fhir.epic.com/interconnect-fhir-oauth/api/FHIR/R4",
    ).replace(/\/$/, ""),
    clinicianClientId: env("EPIC_CLINICIAN_CLIENT_ID"),
    patientClientId: env("EPIC_PATIENT_CLIENT_ID"),
    mcpUrl: env("EPIC_MCP_URL"),
  },
  dataSource: (env("DATA_SOURCE", "epic") === "offline" ? "offline" : "epic") as
    | "epic"
    | "offline",
  /** Shown on expired-link pages and spoken by the avatar. ⚠ Placeholder until the owner provides the real number. */
  actuContactPhone: real("ACTU_CONTACT_PHONE") || "the ACTU (number to be confirmed)",
  publicBaseUrl: real("PUBLIC_BASE_URL").replace(/\/$/, ""),
  tavus: {
    apiKey: real("TAVUS_API_KEY"),
    palId: real("TAVUS_PAL_ID"),
    faceId: env("TAVUS_FACE_ID", "rc6fedbe63ea"),
    llmSharedSecret: real("TAVUS_LLM_SHARED_SECRET"),
    maxCallSeconds: num("AVATAR_MAX_CALL_SECONDS", 480),
    /** Longest call the Tavus plan allows (Free plan: 5 min, per tavus.io/pricing, checked 2026-12-03). */
    planMaxSeconds: num("TAVUS_PLAN_MAX_SECONDS", 300),
    /** Video minutes included per month (Free plan: 20, per the owner's Tavus billing page, 2026-12-03). */
    planMinutes: num("TAVUS_PLAN_MINUTES", 20),
    /** Rehearsal: Tavus creates the conversation but the avatar does not join and no minutes are used. */
    testMode: env("AVATAR_TAVUS_TEST_MODE") === "true",
  },
  /** V3 · A2: Arca Life Sciences MCP (free, no key) for the APN's "Latest evidence" panel. */
  arca: {
    enabled: env("ARCA_ENABLED", "true") !== "false",
    url: env("ARCA_MCP_URL", "https://app.arca.inc/api/public/mcp"),
  },
  claude: {
    model: env("CLAUDE_MODEL", "claude-opus-5-5"),
    configured: looksConfigured(env("ANTHROPIC_API_KEY")),
    /** V3.1 item 7: token budget for the presenter's counter (input + output, all agents). Not a billing limit. */
    tokenBudget: budgetFromEnv(),
  },
};

export function epicClientId(role: "clinician" | "patient"): string | null {
  const id = role === "clinician" ? config.epic.clinicianClientId : config.epic.patientClientId;
  return looksConfigured(id) ? id : null;
}

export function redirectUri(role: "clinician" | "patient"): string {
  return `${config.appBaseUrl}/api/auth/callback/${role}`;
}

/** The call length actually requested from Tavus: never above the plan's limit (Tavus would cut the call there anyway). */
export function videoCallSeconds(): number {
  return Math.max(60, Math.min(config.tavus.maxCallSeconds, config.tavus.planMaxSeconds));
}
