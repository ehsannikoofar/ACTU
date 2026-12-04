// Shared: create or update the Tavus PAL for Agent 3 (custom LLM = our Claude endpoint).
// Used by scripts/start-avatar.mjs (npm run avatar) and scripts/tavus-setup.mjs (npm run tavus:setup).
const API = "https://tavusapi.com/v2";

export const DEFAULT_FACE_ID = "rc6fedbe63ea"; // Option A, chosen by the project owner (2026-11-29)

export async function upsertPal({ apiKey, publicBaseUrl, secret, palId, faceId = DEFAULT_FACE_ID }) {
  const llm = { model: "actu-claude", base_url: `${publicBaseUrl.replace(/\/$/, "")}/api/avatar/llm`, api_key: secret, speculative_inference: false };
  const pal = {
    pal_name: "ACTU Virtual Assistant (Maya)",
    system_prompt:
      "Conversation logic is provided by the ACTU backend through a custom LLM. The assistant is an AI, not a nurse or a doctor, and only collects pre-visit questionnaire answers.",
    pipeline_mode: "full",
    default_face_id: faceId,
    languages: ["en", "fr"],
    layers: { llm },
  };
  const call = async (method, path, body) => {
    const res = await fetch(`${API}${path}`, { method, headers: { "Content-Type": "application/json", "x-api-key": apiKey }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    if (res.status === 304) return {}; // PATCH with no changes = already up to date
    if (!res.ok) throw new Error(`Tavus ${method} ${path} → HTTP ${res.status}: ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  };
  // Reuse the account's existing ACTU avatar (by name) so repeated runs never create duplicates.
  if (!palId) {
    const list = await call("GET", "/pals?limit=100");
    // The assistant was renamed Alex (V2) → Kory → Maya: reuse (and rename) whichever ACTU avatar exists.
    const names = [pal.pal_name, "ACTU Virtual Assistant Maya", "ACTU Virtual Assistant (Kory)", "ACTU Virtual Assistant (Alex)"];
    palId = (list.data ?? []).find((p) => names.includes(p.pal_name))?.pal_id;
  }
  if (palId) {
    await call("PATCH", `/pals/${palId}`, [
      { op: "replace", path: "/pal_name", value: pal.pal_name },
      { op: "replace", path: "/system_prompt", value: pal.system_prompt },
      { op: "replace", path: "/default_face_id", value: faceId },
      { op: "replace", path: "/languages", value: pal.languages },
      { op: "replace", path: "/layers/llm", value: llm },
    ]);
    return { palId, created: false, llmUrl: llm.base_url };
  }
  const r = await call("POST", "/pals", pal);
  return { palId: r.pal_id, created: true, llmUrl: llm.base_url };
}
