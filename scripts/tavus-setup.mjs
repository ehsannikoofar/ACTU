// Creates or updates the Tavus PAL for Agent 3 so Tavus uses OUR endpoint (Claude) as a custom LLM.
// Usage:  npm run tavus:setup        (reads .env)
// Needs: TAVUS_API_KEY, PUBLIC_BASE_URL (public https, e.g. a Cloudflare quick tunnel), TAVUS_LLM_SHARED_SECRET.
// Optional: TAVUS_PAL_ID (update instead of create), TAVUS_FACE_ID (default rc6fedbe63ea).
import crypto from "node:crypto";

const API = "https://tavusapi.com/v2";
const key = process.env.TAVUS_API_KEY;
const base = (process.env.PUBLIC_BASE_URL || "").replace(/\/$/, "");
const secret = process.env.TAVUS_LLM_SHARED_SECRET;
const palId = process.env.TAVUS_PAL_ID;
const faceId = process.env.TAVUS_FACE_ID || "rc6fedbe63ea";

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}
if (!key || key.startsWith("replace-with")) fail("Set TAVUS_API_KEY in .env");
if (!/^https:\/\//.test(base)) fail("Set PUBLIC_BASE_URL in .env to your public https address (e.g. https://xyz.trycloudflare.com)");
if (!secret || secret.startsWith("replace-with"))
  fail(`Set TAVUS_LLM_SHARED_SECRET in .env. Here is a fresh random value you can paste:\n  TAVUS_LLM_SHARED_SECRET=${crypto.randomBytes(24).toString("base64url")}`);

const llm = { model: "actu-claude", base_url: `${base}/api/avatar/llm`, api_key: secret, speculative_inference: false };
const pal = {
  pal_name: "ACTU Virtual Assistant (Alex)",
  system_prompt:
    "Conversation logic is provided by the ACTU backend through a custom LLM. The assistant is an AI, not a nurse or a doctor, and only collects pre-visit questionnaire answers.",
  pipeline_mode: "full",
  default_face_id: faceId,
  languages: ["en", "fr"],
  layers: { llm },
};

async function call(method, path, body) {
  const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json", "x-api-key": key }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  if (!res.ok) fail(`Tavus ${method} ${path} → HTTP ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

if (palId) {
  await call("PATCH", `/pals/${palId}`, [
    { op: "replace", path: "/pal_name", value: pal.pal_name },
    { op: "replace", path: "/system_prompt", value: pal.system_prompt },
    { op: "replace", path: "/default_face_id", value: faceId },
    { op: "replace", path: "/languages", value: pal.languages },
    { op: "replace", path: "/layers/llm", value: llm },
  ]);
  console.log(`✓ Updated PAL ${palId}: custom LLM → ${llm.base_url}, face ${faceId}`);
} else {
  const r = await call("POST", "/pals", pal);
  console.log(`✓ Created PAL ${r.pal_id}: custom LLM → ${llm.base_url}, face ${faceId}`);
  console.log(`  Add to .env:  TAVUS_PAL_ID=${r.pal_id}`);
}
// Quick reachability check of our endpoint through the public address (expects 401 without the secret).
try {
  const probe = await fetch(`${base}/api/avatar/llm/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  console.log(probe.status === 401 ? "✓ Public endpoint reachable (401 without the secret, as expected)" : `⚠ Public endpoint answered HTTP ${probe.status} — check PUBLIC_BASE_URL and that the app is running`);
} catch {
  console.log("⚠ Could not reach PUBLIC_BASE_URL — is the tunnel running and the app started?");
}
