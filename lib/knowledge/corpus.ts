// Server-side access to the reference books (V3 · A1) for the agents.
// The full-text search runs over references/text/ when it exists (the owner's Mac, after
// `npm run refs:extract`). The reviewed knowledge cards are committed and always available, so the
// agents keep working, with cards only, when the books are not present.
import "server-only";
import fs from "node:fs";
import path from "node:path";
import { BOOKS, bookById, type BookId } from "./books";
import { CARDS, GAPS, type KnowledgeCard } from "./cards";
import { Bm25, chunkPages, parsePages, quoteOnPage, type Chunk } from "./core";

const DIR = path.join(process.cwd(), "references", "text");

interface Corpus {
  chunks: Array<Chunk & { book: BookId }>;
  index: Bm25 | null;
}
let cached: Corpus | null = null;

function load(): Corpus {
  if (cached) return cached;
  const chunks: Corpus["chunks"] = [];
  if (fs.existsSync(DIR)) {
    for (const b of BOOKS) {
      for (const f of fs.readdirSync(DIR).filter((x) => x.startsWith(b.filePrefix) && x.endsWith(".txt")).sort()) {
        for (const c of chunkPages(parsePages(fs.readFileSync(path.join(DIR, f), "utf8")))) chunks.push({ ...c, book: b.id });
      }
    }
  }
  cached = { chunks, index: chunks.length ? new Bm25(chunks.map((c) => c.text)) : null };
  return cached;
}

export function booksAvailable(): boolean {
  return load().chunks.length > 0;
}

export interface Passage {
  book: BookId;
  bookTitle: string;
  page: number;
  text: string;
  score: number;
}

/** Full-text search across the three books. Returns [] when the books are not on this machine. */
export function searchBooks(query: string, k = 5): Passage[] {
  const { chunks, index } = load();
  if (!index) return [];
  return index.search(query, k).map(({ doc, score }) => ({
    book: chunks[doc].book,
    bookTitle: bookById(chunks[doc].book)?.short ?? chunks[doc].book,
    page: chunks[doc].page,
    text: chunks[doc].text.slice(0, 1200),
    score: Math.round(score * 10) / 10,
  }));
}

/** Reviewed cards for the given questionnaire topics, most specific first. */
export function cardsForTopics(topics: string[]): KnowledgeCard[] {
  return CARDS.filter((c) => c.topics.some((t) => topics.includes(t)));
}

export function gapsForTopics(topics: string[]) {
  return GAPS.filter((g) => g.topics.some((t) => topics.includes(t)));
}

/** Short citation label, e.g. "Toronto Notes 2023, p. 496". */
export function citeLabel(book: BookId, page: number): string {
  return `${bookById(book)?.short ?? book}, p. ${page}`;
}

export { CARDS, GAPS };

/** Live check that every card quote appears on its cited page (null when the books are not on this machine). */
export function verifyCitations(): { checked: number; found: number } | null {
  if (!booksAvailable()) return null;
  const byBook = new Map<string, Map<number, string>>();
  for (const b of BOOKS) {
    const pages = new Map<number, string>();
    if (fs.existsSync(DIR))
      for (const f of fs.readdirSync(DIR).filter((x) => x.startsWith(b.filePrefix) && x.endsWith(".txt")))
        for (const p of parsePages(fs.readFileSync(path.join(DIR, f), "utf8"))) pages.set(p.page, p.text);
    byBook.set(b.id, pages);
  }
  let checked = 0;
  let found = 0;
  for (const c of CARDS)
    for (const s of c.sources) {
      checked++;
      if (quoteOnPage(byBook.get(s.book) ?? new Map(), s.page, s.quote)) found++;
    }
  return { checked, found };
}
