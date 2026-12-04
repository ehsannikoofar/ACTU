// Arca Life Sciences MCP (V3 · A2): free, read-only literature search (PubMed, guidelines, Cochrane,
// FDA, CDC). Verified on 2026-12-02: endpoint https://app.arca.inc/api/public/mcp, streamable HTTP,
// no authentication, 4 tools (search_papers, search_medical, fetch_source_record, list_datasets).
// Used only for the APN brief's "Latest evidence" panel, never for Maya. Only generic queries from
// lib/evidence/queries.ts are sent. Results are cached on disk (they contain no patient data) so the
// demo works without the network once warmed (npm run check:arca).
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { audit } from "@/lib/audit";
import { config } from "@/lib/config";
import type { EvidenceQuery } from "./queries";

const CACHE_FILE = path.join(process.cwd(), "data", "evidence-cache.json");
const CACHE_DAYS = 30;
const TIMEOUT_MS = 10_000;

export interface Paper {
  title: string;
  journal: string;
  year: number | null;
  url: string;
  pmid: string | null;
  citedBy: number | null;
  types: string[];
  openAccess: boolean;
}

export interface EvidenceResult {
  status: "ok" | "cached" | "unavailable" | "disabled";
  queries: Array<EvidenceQuery & { papers: Paper[] }>;
  note?: string;
}

type Cache = Record<string, { at: string; papers: Paper[] }>;
function readCache(): Cache {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, "utf8")) as Cache;
  } catch {
    return {};
  }
}
function writeCache(c: Cache) {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(c, null, 2));
}

function toPapers(text: string): Paper[] {
  try {
    const j = JSON.parse(text) as { papers?: Array<Record<string, unknown>> };
    return (j.papers ?? []).map((p) => ({
      title: String(p.title ?? "").replace(/\.$/, ""),
      journal: String(p.journal ?? ""),
      year: typeof p.year === "number" ? p.year : null,
      url: String(p.url ?? (p.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${p.pmid}/` : "")),
      pmid: p.pmid ? String(p.pmid) : null,
      citedBy: typeof p.citedByCount === "number" ? p.citedByCount : null,
      types: Array.isArray(p.publicationTypes) ? (p.publicationTypes as string[]).filter((t) => t !== "Journal Article") : [],
      openAccess: Boolean(p.isOpenAccess),
    })).filter((p) => p.title && p.url);
  } catch {
    return [];
  }
}

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([p, new Promise<T>((_, reject) => (timer = setTimeout(() => reject(new Error(`timed out after ${ms / 1000} s`)), ms)))]);
  } finally {
    clearTimeout(timer);
  }
}

/** Search Arca for each query (cache first). Never throws: the brief works without evidence. */
export async function latestEvidence(queries: EvidenceQuery[], opts: { enrollmentId?: string; force?: boolean } = {}): Promise<EvidenceResult> {
  if (!config.arca.enabled) return { status: "disabled", queries: queries.map((q) => ({ ...q, papers: [] })) };
  const cache = readCache();
  const fresh = (k: string) => cache[k] && Date.now() - Date.parse(cache[k].at) < CACHE_DAYS * 86_400_000;
  const out: EvidenceResult["queries"] = [];
  let client: Client | null = null;
  let usedNetwork = false;
  let failure: string | null = null;
  try {
    for (const q of queries) {
      if (!opts.force && fresh(q.query)) {
        out.push({ ...q, papers: cache[q.query].papers });
        continue;
      }
      try {
        if (!client) {
          client = new Client({ name: "actu-poc", version: "0.3.0" });
          await withTimeout(client.connect(new StreamableHTTPClientTransport(new URL(config.arca.url))), TIMEOUT_MS);
        }
        const r = await withTimeout(
          client.callTool({ name: "search_papers", arguments: { query: q.query, numResults: 3, minYear: 2015 } }),
          TIMEOUT_MS,
        );
        const text = (r.content as Array<{ type: string; text?: string }>).map((c) => c.text ?? "").join("\n");
        const papers = toPapers(text);
        usedNetwork = true;
        cache[q.query] = { at: new Date().toISOString(), papers };
        out.push({ ...q, papers });
        audit({ actor: { kind: "agent", name: "decision-assistant" }, action: "evidence.search", enrollmentId: opts.enrollmentId, detail: { query: q.id, results: papers.length } });
      } catch (e) {
        failure = e instanceof Error ? e.message : String(e);
        out.push({ ...q, papers: cache[q.query]?.papers ?? [] }); // stale cache is better than nothing
      }
    }
  } finally {
    await client?.close().catch(() => undefined);
  }
  if (usedNetwork) writeCache(cache);
  if (failure && out.every((q) => q.papers.length === 0)) return { status: "unavailable", queries: out, note: failure };
  return { status: usedNetwork ? "ok" : "cached", queries: out, ...(failure ? { note: failure } : {}) };
}
