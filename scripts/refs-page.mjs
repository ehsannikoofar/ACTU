// Print one page of an extracted book:  npm run refs:page -- toronto 496
import fs from "node:fs";
import path from "node:path";
import { parsePages } from "../lib/knowledge/core.ts";
import { BOOKS } from "../lib/knowledge/books.ts";
const [id, ...nums] = process.argv.slice(2);
const b = BOOKS.find((x) => x.id === id);
if (!b || !nums.length) { console.log("Usage: npm run refs:page -- <toronto|braunwald|harrison> <page> [page…]"); process.exit(0); }
const dir = path.join(process.cwd(), "references", "text");
const pages = new Map();
for (const f of fs.readdirSync(dir).filter((f) => f.startsWith(b.filePrefix) && f.endsWith(".txt")))
  for (const p of parsePages(fs.readFileSync(path.join(dir, f), "utf8"))) pages.set(p.page, p);
for (const n of nums.map(Number)) console.log(`\n══════ ${b.short} · p. ${n}${pages.get(n)?.ocr ? " (OCR)" : ""}\n${pages.get(n)?.text ?? "(no such page)"}`);
