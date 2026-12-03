// One command for the live video avatar (Agent 3):   npm run avatar
//  1. opens a free Cloudflare quick tunnel to this laptop (Tavus must reach our Claude endpoint from its cloud),
//  2. points the Tavus PAL (face rc6fedbe63ea) at that public address with a fresh shared secret,
//  3. starts the app with video enabled, and checks the public path end to end.
// Needs in .env: ANTHROPIC_API_KEY and TAVUS_API_KEY. Optional: PUBLIC_BASE_URL (use your own tunnel),
// TAVUS_PAL_ID (reuse a PAL), TAVUS_FACE_ID, TAVUS_LLM_SHARED_SECRET.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_FACE_ID, upsertPal } from "./tavus-pal.mjs";

const real = (v) => (v && !v.startsWith("replace-with") ? v : "");
const fail = (m) => {
  console.error(`\n✗ ${m}\n`);
  process.exit(1);
};
const PORT = 3000;
const STATE = path.join(process.cwd(), "data", "tavus.json");

if (!real(process.env.ANTHROPIC_API_KEY)) fail("Add ANTHROPIC_API_KEY to .env (the avatar's brain is Claude).");
const apiKey = real(process.env.TAVUS_API_KEY);
if (!apiKey) fail("Add TAVUS_API_KEY to .env (Tavus developer portal → API keys).");

let saved = {};
try {
  saved = JSON.parse(fs.readFileSync(STATE, "utf8"));
} catch {
  /* first run */
}

// 1. Public address
let publicUrl = real(process.env.PUBLIC_BASE_URL).replace(/\/$/, "");
let tunnel = null;
if (!publicUrl) {
  console.log("• Opening a Cloudflare quick tunnel…");
  let mod;
  try {
    mod = await import("cloudflared");
  } catch {
    fail("The optional 'cloudflared' package is not installed. Run `npm install`, or start your own tunnel and set PUBLIC_BASE_URL in .env.");
  }
  if (!fs.existsSync(mod.bin)) {
    console.log("  (first run: downloading the Cloudflare tunnel program…)");
    await mod.install(mod.bin).catch((e) =>
      fail(`Could not download the Cloudflare tunnel program (${e.message}). Check the internet connection (a phone hotspot is a good test).`),
    );
  }
  // Try the default connection first, then HTTP/2 over port 443, which restrictive networks
  // (hospital, university, hotel Wi-Fi) block less often than the default QUIC/UDP.
  const log = [];
  const attempt = (options, seconds) =>
    new Promise((resolve, reject) => {
      const t = mod.Tunnel.quick(`http://localhost:${PORT}`, options);
      const keep = (d) => log.push(...String(d).split("\n").filter((l) => l.trim()));
      t.on("stdout", keep);
      t.on("stderr", keep);
      const timer = setTimeout(() => {
        t.stop();
        reject(new Error(`no tunnel address within ${seconds} s`));
      }, seconds * 1000);
      // The first "url" event can be Cloudflare's API address; only accept a real quick-tunnel host.
      t.on("url", (u) => {
        if (/^https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com$/.test(u)) {
          clearTimeout(timer);
          resolve({ t, u });
        }
      });
      t.on("error", (e) => {
        clearTimeout(timer);
        reject(e);
      });
    });
  let opened = null;
  for (const [label, options] of [["default", {}], ["HTTP/2 (port 443)", { "--protocol": "http2" }]]) {
    try {
      opened = await attempt(options, 45);
      if (label !== "default") console.log(`  (connected using ${label})`);
      break;
    } catch (e) {
      console.log(`  Tunnel attempt (${label}) failed: ${e.message}`);
    }
  }
  if (!opened) {
    console.error("\n  Last messages from the Cloudflare tunnel program:");
    for (const l of log.slice(-12)) console.error(`    ${l.slice(0, 200)}`);
    fail(
      "Could not open the tunnel. Cloudflare's own messages above show why (send a screenshot of them).\n" +
        "  Common causes: a VPN or firewall app, a network that blocks Cloudflare (try a phone hotspot),\n" +
        "  or a tunnel program built for the wrong chip (\"bad CPU type\" above). You can also set PUBLIC_BASE_URL.\n" +
        "  Text chat with Kory still works without a tunnel: run  npm run dev",
    );
  }
  tunnel = opened.t;
  publicUrl = opened.u;
  var connected = new Promise((resolve) => {
    tunnel.once("connected", resolve);
    setTimeout(resolve, 60_000); // do not hang forever; the DNS check below still applies
  });
  console.log(`• Public address: ${publicUrl}`);
  // Cloudflare prints the address before it is live. Tavus rejects an address that does not resolve yet,
  // so wait until the tunnel is connected and the name resolves on public DNS (what Tavus sees).
  console.log("• Waiting for the address to go live on the internet (usually 5–30 s)…");
  await connected;
  const host = new URL(publicUrl).hostname;
  const resolver = new dns.Resolver();
  resolver.setServers(["1.1.1.1", "8.8.8.8"]);
  let live = false;
  for (let i = 0; i < 45 && !live; i++) {
    try {
      live = (await resolver.resolve4(host)).length > 0;
    } catch {
      /* not yet */
    }
    if (!live) await new Promise((r) => setTimeout(r, 2000));
  }
  if (!live) console.log("  (still not visible on public DNS after 90 s; trying anyway)");
} else {
  console.log(`• Public address: ${publicUrl}`);
}

// 2. Point the PAL at it (new secret each run unless one is set)
const secret = real(process.env.TAVUS_LLM_SHARED_SECRET) || crypto.randomBytes(24).toString("base64url");
const faceId = real(process.env.TAVUS_FACE_ID) || DEFAULT_FACE_ID;
let pal;
for (let attempt = 1; !pal; attempt++) {
  try {
    pal = await upsertPal({ apiKey, publicBaseUrl: publicUrl, secret, palId: real(process.env.TAVUS_PAL_ID) || saved.palId, faceId });
  } catch (e) {
    // Tavus's own DNS can lag a little behind public DNS for a brand-new tunnel: retry that one error.
    if (attempt < 8 && /resolves? to a public IP/i.test(e.message)) {
      console.log(`  Tavus cannot see the address yet; retrying in 10 s (${attempt}/7)…`);
      await new Promise((r) => setTimeout(r, 10_000));
      continue;
    }
    tunnel?.stop();
    fail(e.message);
  }
}
fs.mkdirSync(path.dirname(STATE), { recursive: true });
fs.writeFileSync(STATE, JSON.stringify({ palId: pal.palId, faceId, updatedAt: new Date().toISOString() }, null, 2));
console.log(`• Avatar ${pal.created ? "created" : "updated"}: PAL ${pal.palId}, face ${faceId}`);

// 3. Start the app with video enabled
const app = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["next", "dev", "-p", String(PORT)], {
  stdio: "inherit",
  env: { ...process.env, PUBLIC_BASE_URL: publicUrl, TAVUS_LLM_SHARED_SECRET: secret, TAVUS_PAL_ID: pal.palId, TAVUS_FACE_ID: faceId },
});
const stop = () => {
  app.kill("SIGINT");
  tunnel?.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", () => {
  tunnel?.stop();
  process.exit(0);
});

// Wait for the app, then check that Tavus will reach our endpoint through the tunnel (expect 401 without the secret).
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(`http://localhost:${PORT}/`)).ok) break;
  } catch {
    /* starting */
  }
  await new Promise((r) => setTimeout(r, 1000));
}
let reachable = false;
for (let i = 0; i < 20 && !reachable; i++) {
  try {
    const r = await fetch(`${publicUrl}/api/avatar/llm/chat/completions`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
    reachable = r.status === 401;
  } catch {
    /* DNS for a new tunnel can take a few seconds */
  }
  if (!reachable) await new Promise((r) => setTimeout(r, 2000));
}
console.log(
  reachable
    ? `\n✓ Live avatar ready. Open http://localhost:${PORT} → Demo controls → Reset → Jump to V−72 h → Patient phones → assistant link → "Talk with Kory".\n  (Keep this window open. Ctrl+C stops the app and the tunnel.)\n`
    : `\n⚠ The app is running, but ${publicUrl} did not reach it yet. Wait a minute and retry; if it persists, use your own tunnel (PUBLIC_BASE_URL).\n`,
);
