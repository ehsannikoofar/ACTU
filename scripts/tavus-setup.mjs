// Creates or updates the Tavus PAL for Agent 3 when you manage your own public address.
// Usage:  npm run tavus:setup   (reads .env: TAVUS_API_KEY, PUBLIC_BASE_URL, TAVUS_LLM_SHARED_SECRET; optional TAVUS_PAL_ID, TAVUS_FACE_ID)
// Most people should use `npm run avatar` instead, which does this automatically with a free tunnel.
import crypto from "node:crypto";
import { DEFAULT_FACE_ID, upsertPal } from "./tavus-pal.mjs";

const real = (v) => (v && !v.startsWith("replace-with") ? v : "");
const fail = (m) => { console.error(`✗ ${m}`); process.exit(1); };
const apiKey = real(process.env.TAVUS_API_KEY);
const base = real(process.env.PUBLIC_BASE_URL);
const secret = real(process.env.TAVUS_LLM_SHARED_SECRET);
if (!apiKey) fail("Set TAVUS_API_KEY in .env");
if (!/^https:\/\//.test(base)) fail("Set PUBLIC_BASE_URL in .env to your public https address");
if (!secret) fail(`Set TAVUS_LLM_SHARED_SECRET in .env, e.g.\n  TAVUS_LLM_SHARED_SECRET=${crypto.randomBytes(24).toString("base64url")}`);
try {
  const r = await upsertPal({ apiKey, publicBaseUrl: base, secret, palId: real(process.env.TAVUS_PAL_ID), faceId: real(process.env.TAVUS_FACE_ID) || DEFAULT_FACE_ID });
  console.log(`✓ ${r.created ? "Created" : "Updated"} PAL ${r.palId} → ${r.llmUrl}`);
  if (r.created) console.log(`  Add to .env:  TAVUS_PAL_ID=${r.palId}`);
} catch (e) {
  fail(e.message);
}
