// Pure, dependency-free core for the textbook knowledge base (V3 · A1).
// Used by the app (lib/knowledge/corpus.ts) and by the command-line checks (scripts/refs-check.mjs),
// so it must stay self-contained: no imports, only erasable TypeScript syntax.

export interface Page {
  page: number;
  ocr: boolean;
  text: string;
}
export interface Chunk {
  page: number;
  text: string;
}

const PAGE_MARK = /^\[p\. (\d+)( · OCR)?\]\s*$/;

/** Split an extracted book (scripts/extract-references.mjs format) into pages. */
export function parsePages(raw: string): Page[] {
  const pages: Page[] = [];
  let current: Page | null = null;
  const lines: string[] = [];
  const flush = () => {
    if (current) pages.push({ ...current, text: cleanText(lines.join("\n")) });
    lines.length = 0;
  };
  for (const line of raw.split("\n")) {
    const m = PAGE_MARK.exec(line);
    if (m) {
      flush();
      current = { page: Number(m[1]), ocr: Boolean(m[2]), text: "" };
    } else if (current) lines.push(line);
  }
  flush();
  return pages;
}

/** Re-join words split across lines ("cardio-\nvascular") and tidy whitespace, keeping line breaks. */
export function cleanText(s: string): string {
  return s
    .replace(/(\p{Ll})-\n(\p{Ll})/gu, "$1$2")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** ~size-character passages that never cross a page (so every hit has one page to cite). */
export function chunkPages(pages: Page[], size = 900): Chunk[] {
  const out: Chunk[] = [];
  for (const p of pages) {
    let buf = "";
    for (const line of p.text.split("\n")) {
      if (buf.length + line.length > size && buf.length > size / 3) {
        out.push({ page: p.page, text: buf.trim() });
        // small overlap so a sentence cut at the boundary is still findable
        buf = buf.slice(-150) + "\n";
      }
      buf += line + "\n";
    }
    if (buf.trim().length > 40) out.push({ page: p.page, text: buf.trim() });
  }
  return out;
}

const STOP = new Set(
  "a an and are as at be been but by can do does for from had has have he her his how i if in into is it its may more most no not of on or our she should so such than that the their them then there these they this those to was we were what when where which who will with would you your after before also all any each other over under up out about between during per".split(
    " ",
  ),
);

/** Lower-case word tokens with a light plural stem; good enough for clinical keyword search. */
export function tokenize(s: string): string[] {
  const out: string[] = [];
  for (const raw of s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/)) {
    if (raw.length < 2 || STOP.has(raw)) continue;
    let t = raw;
    if (t.length > 4 && t.endsWith("ies")) t = t.slice(0, -3) + "y";
    else if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss") && !t.endsWith("us") && !t.endsWith("is")) t = t.slice(0, -1);
    out.push(t);
  }
  return out;
}

/** Okapi BM25 over passages. */
export class Bm25 {
  private postings = new Map<string, Array<[number, number]>>(); // term -> [doc, tf]
  private lengths: number[] = [];
  private avg = 0;
  private k1 = 1.2;
  private b = 0.75;
  constructor(docs: string[]) {
    docs.forEach((d, i) => {
      const tf = new Map<string, number>();
      const toks = tokenize(d);
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const [t, n] of tf) {
        let list = this.postings.get(t);
        if (!list) this.postings.set(t, (list = []));
        list.push([i, n]);
      }
      this.lengths.push(toks.length);
    });
    this.avg = this.lengths.reduce((s, n) => s + n, 0) / Math.max(1, this.lengths.length);
  }
  search(query: string, k = 8): Array<{ doc: number; score: number }> {
    const N = this.lengths.length;
    const scores = new Map<number, number>();
    for (const t of new Set(tokenize(query))) {
      const list = this.postings.get(t);
      if (!list) continue;
      const idf = Math.log(1 + (N - list.length + 0.5) / (list.length + 0.5));
      for (const [doc, tf] of list) {
        const norm = tf + this.k1 * (1 - this.b + (this.b * this.lengths[doc]) / this.avg);
        scores.set(doc, (scores.get(doc) ?? 0) + (idf * tf * (this.k1 + 1)) / norm);
      }
    }
    return [...scores.entries()]
      .map(([doc, score]) => ({ doc, score }))
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  }
}

/** Letters and digits only, single-spaced: robust to line breaks, hyphenation and punctuation. */
export function normalizeForMatch(s: string): string {
  return cleanText(s)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** True when `quote` appears word for word on `page` (or straddles into the next page). */
export function quoteOnPage(pages: Map<number, string>, page: number, quote: string): boolean {
  const q = normalizeForMatch(quote);
  if (q.length < 12) return false;
  const here = normalizeForMatch(pages.get(page) ?? "");
  if (here.includes(q)) return true;
  const joined = here + " " + normalizeForMatch(pages.get(page + 1) ?? "");
  return joined.includes(q);
}

export interface PageQuality {
  page: number;
  chars: number;
  ocr: boolean;
  /** 0..1: share of tokens that look like OCR noise (single letters, mixed digit-letter junk). */
  noise: number;
}

export function pageQuality(p: Page): PageQuality {
  const toks = p.text.split(/\s+/).filter(Boolean);
  const noisy = toks.filter((t) => /^[^\p{L}\p{N}]+$/u.test(t) || (t.length === 1 && !/^[aAI0-9]$/.test(t)) || /\p{L}\d\p{L}|\d\p{L}\d/u.test(t)).length;
  return { page: p.page, chars: p.text.length, ocr: p.ocr, noise: toks.length ? noisy / toks.length : 1 };
}

/** Pages with far less text than their neighbours (possible lost content), excluding natural blanks. */
export function suspiciousShortPages(q: PageQuality[], window = 5): number[] {
  const out: number[] = [];
  q.forEach((p, i) => {
    const around = q.slice(Math.max(0, i - window), i + window + 1).filter((x) => x !== p).map((x) => x.chars).sort((a, b) => a - b);
    const median = around[Math.floor(around.length / 2)] ?? 0;
    if (median > 1500 && p.chars < median * 0.25) out.push(p.page);
  });
  return out;
}
