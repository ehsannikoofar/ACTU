// Search the extracted reference books from the command line:  npm run refs:search -- "sternal wound infection"
// Local only. Prints book, page and the matching passage.
import fs from "node:fs";
import path from "node:path";
import { Bm25, chunkPages, parsePages } from "../lib/knowledge/core.ts";
import { BOOKS } from "../lib/knowledge/books.ts";

const args = process.argv.slice(2);
const k = Number(args.find((a) => a.startsWith("--k="))?.slice(4) ?? 6);
const only = args.find((a) => a.startsWith("--book="))?.slice(7);
const width = Number(args.find((a) => a.startsWith("--chars="))?.slice(8) ?? 700);
const query = args.filter((a) => !a.startsWith("--")).join(" ");
if (!query) {
  console.log('Usage: npm run refs:search -- "your question" [--k=6] [--book=toronto|braunwald|harrison] [--chars=700]');
  process.exit(0);
}
const dir = path.join(process.cwd(), "references", "text");
const chunks = [];
for (const b of BOOKS) {
  if (only && b.id !== only) continue;
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith(b.filePrefix) && f.endsWith(".txt")).sort() : [];
  for (const f of files) for (const c of chunkPages(parsePages(fs.readFileSync(path.join(dir, f), "utf8")))) chunks.push({ book: b.short, ...c });
}
if (!chunks.length) {
  console.log("No extracted books in references/text/. Run npm run refs:extract first.");
  process.exit(0);
}
const index = new Bm25(chunks.map((c) => c.text));
for (const { doc, score } of index.search(query, k)) {
  const c = chunks[doc];
  console.log(`\n── ${c.book} · p. ${c.page} · score ${score.toFixed(1)}\n${c.text.slice(0, width)}`);
}
