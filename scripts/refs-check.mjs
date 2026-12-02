// Knowledge-base checks (V3 · A1):   npm run refs:check
//  1. Extraction quality per book: OCR pages, empty pages, pages much shorter than their neighbours,
//     noisy (garbled) pages.                                            → docs/knowledge-qa.md
//  2. Citation check: every quote in lib/knowledge/cards.ts must appear word for word on its cited page.
//  3. Coverage: every Table 9 questionnaire item → the cards that explain it, or the named gap.
//                                                                       → docs/knowledge-coverage.md
// The reports contain page numbers and our own wording only, never book text, so they can be committed.
// Exits with code 1 if any citation fails.
import fs from "node:fs";
import path from "node:path";
import { pageQuality, parsePages, quoteOnPage, suspiciousShortPages } from "../lib/knowledge/core.ts";
import { BOOKS } from "../lib/knowledge/books.ts";
import { CARDS, GAPS } from "../lib/knowledge/cards.ts";
import { ITEMS, SECTION_TITLES } from "../lib/pathway/questionnaire.ts";

const dir = path.join(process.cwd(), "references", "text");
const docs = path.join(process.cwd(), "docs");
const today = new Date().toISOString().slice(0, 10);

const books = new Map();
for (const b of BOOKS) {
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(b.filePrefix) && f.endsWith(".txt")).sort() : [];
  const pages = files.flatMap((f) => parsePages(fs.readFileSync(path.join(dir, f), "utf8")));
  books.set(b.id, { meta: b, pages, byPage: new Map(pages.map((p) => [p.page, p.text])) });
}
const missing = [...books.values()].filter((b) => b.pages.length === 0).map((b) => b.meta.short);
if (missing.length === BOOKS.length) {
  console.log("No extracted books in references/text/. Run npm run refs:extract first.");
  process.exit(0);
}

// 1. Quality
const qa = [`# Reference extraction quality`, ``, `Generated ${today} by \`npm run refs:check\` from the text extracted on the owner's Mac. Page numbers are PDF page numbers.`, ``];
qa.push(`| Book | Pages | Read by OCR | No text | Much shorter than neighbours | Noisy (>35% junk tokens) |`, `|---|---|---|---|---|---|`);
const detail = [];
for (const { meta, pages } of books.values()) {
  if (!pages.length) {
    qa.push(`| ${meta.short} | not extracted | | | | |`);
    continue;
  }
  const q = pages.map(pageQuality);
  const empty = q.filter((p) => p.chars < 40).map((p) => p.page);
  const short = suspiciousShortPages(q);
  const noisy = q.filter((p) => p.chars > 200 && p.noise > 0.35).map((p) => p.page);
  qa.push(`| ${meta.short} | ${pages.length} | ${q.filter((p) => p.ocr).length} | ${empty.length} | ${short.length} | ${noisy.length} |`);
  const list = (xs) => (xs.length ? xs.slice(0, 60).join(", ") + (xs.length > 60 ? ` … (+${xs.length - 60})` : "") : "none");
  detail.push(`### ${meta.short}`, ``, `- No text: ${list(empty)}`, `- Much shorter than neighbours: ${list(short)}`, `- Noisy: ${list(noisy)}`, ``);
}
qa.push(``, `"Much shorter than neighbours" pages are worth a look in the PDF: they are usually full-page figures or tables, which text extraction cannot capture.`, ``, `## Pages to look at`, ``, ...detail);
fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(path.join(docs, "knowledge-qa.md"), qa.join("\n") + "\n");

// 2. Citations
let failures = 0;
const citeRows = [];
for (const card of CARDS) {
  for (const s of card.sources) {
    const book = books.get(s.book);
    const ok = book?.pages.length ? quoteOnPage(book.byPage, s.page, s.quote) : null;
    if (ok === false) failures++;
    citeRows.push(`| ${card.id} | ${book?.meta.short ?? s.book} p. ${s.page} | ${ok === null ? "not checked (book not extracted)" : ok ? "✓ found" : "✗ NOT FOUND"} |`);
  }
}

// 3. Coverage
const cov = [
  `# Knowledge coverage of the pre-visit questionnaire`,
  ``,
  `Generated ${today} by \`npm run refs:check\`. For each Table 9 item: the knowledge cards (lib/knowledge/cards.ts) that explain it, or the gap the three books leave.`,
  ``,
  `| Section | Questionnaire item | Knowledge cards | Gap (books silent) |`,
  `|---|---|---|---|`,
];
for (const item of ITEMS) {
  if (!item.topics.length) continue;
  const cards = CARDS.filter((c) => c.topics.some((t) => item.topics.includes(t))).map((c) => c.id);
  const gaps = GAPS.filter((g) => g.topics.some((t) => item.topics.includes(t))).map((g) => g.topic);
  cov.push(`| ${SECTION_TITLES[item.section].en} | ${item.text.en} | ${cards.join(", ") || "—"} | ${gaps.join("; ") || "—"} |`);
}
cov.push(
  ``,
  `Items about technology, visit preference and blood pressure/oxygen readings are process or measurement items and need no textbook knowledge.`,
  ``,
  `## Citation check`,
  ``,
  `Every quote must appear word for word (ignoring punctuation and line breaks) on the cited PDF page.`,
  ``,
  `| Card | Source | Result |`,
  `|---|---|---|`,
  ...citeRows,
  ``,
  `## Gaps: where the books are silent`,
  ``,
  ...GAPS.map((g) => `- **${g.topic}**: ${g.why}`),
  ``,
);
fs.writeFileSync(path.join(docs, "knowledge-coverage.md"), cov.join("\n") + "\n");

console.log(qa.slice(4, 4 + BOOKS.length + 2).join("\n"));
console.log(`\nCitations: ${citeRows.length - failures}/${citeRows.length} found on their cited page.`);
if (missing.length) console.log(`Not extracted: ${missing.join(", ")}`);
console.log("Reports: docs/knowledge-qa.md, docs/knowledge-coverage.md");
if (failures) {
  console.log(citeRows.filter((r) => r.includes("NOT FOUND")).join("\n"));
  process.exit(1);
}
