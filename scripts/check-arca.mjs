// Check the Arca evidence connection and warm the demo cache:   npm run check:arca
// Connects to the Arca Life Sciences MCP (free, no key), lists its tools, then runs every fixed,
// generic pathway query (lib/evidence/queries.ts) and saves the results to data/evidence-cache.json,
// so the APN brief's "Latest evidence" works during the demo even without internet.
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { QUERIES } from "../lib/evidence/queries.ts";

const url = process.env.ARCA_MCP_URL || "https://app.arca.inc/api/public/mcp";
const CACHE = path.join(process.cwd(), "data", "evidence-cache.json");
const client = new Client({ name: "actu-poc-check", version: "0.3.0" });
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
} catch (e) {
  console.error(`✗ Could not reach Arca at ${url} (${e.message}). Check your internet connection.`);
  process.exit(1);
}
const { tools } = await client.listTools();
console.log(`✓ Connected to Arca: ${tools.map((t) => t.name).join(", ")}`);
let cache = {};
try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch { /* first run */ }
for (const q of Object.values(QUERIES)) {
  const t0 = Date.now();
  const r = await client.callTool({ name: "search_papers", arguments: { query: q.query, numResults: 3, minYear: 2015 } });
  const text = r.content.map((c) => c.text ?? "").join("\n");
  let papers = [];
  try {
    papers = (JSON.parse(text).papers ?? []).map((p) => ({
      title: String(p.title ?? "").replace(/\.$/, ""), journal: String(p.journal ?? ""), year: p.year ?? null,
      url: String(p.url ?? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/`), pmid: p.pmid ? String(p.pmid) : null,
      citedBy: p.citedByCount ?? null, types: (p.publicationTypes ?? []).filter((x) => x !== "Journal Article"), openAccess: Boolean(p.isOpenAccess),
    }));
  } catch { /* keep empty */ }
  cache[q.query] = { at: new Date().toISOString(), papers };
  console.log(`  ${papers.length ? "✓" : "⚠"} ${q.id.padEnd(12)} ${papers.length} papers (${Date.now() - t0} ms)${papers[0] ? ` · e.g. ${papers[0].title.slice(0, 70)}… (${papers[0].year})` : ""}`);
}
await client.close();
fs.mkdirSync(path.dirname(CACHE), { recursive: true });
fs.writeFileSync(CACHE, JSON.stringify(cache, null, 2));
console.log(`\nSaved ${Object.keys(cache).length} topic searches to data/evidence-cache.json (no patient data).`);
