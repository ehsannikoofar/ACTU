// Extract the text of the medical reference PDFs so the agents can be grounded in them.
//   1. Put the PDFs in  references/  (this folder is gitignored: the PDFs never go to GitHub).
//   2. Optional: references/pages.json limits a big book to the chapters needed, e.g.
//        { "Textbook.pdf": "120-185, 410-432" }
//   3. Run:             npm run refs:extract          (add  -- --no-ocr  to skip OCR)
//   4. Output:          references/text/<name>.txt with [p. N] page markers ([p. N · OCR] for scanned pages),
//                       split into parts of at most ~8 MB so each part can be uploaded to the chat.
// Scanned pages (no text layer) are read with macOS's built-in text recognition (scripts/ocr-pages.swift).
// Runs locally only; nothing is sent anywhere.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";

const DIR = path.join(process.cwd(), "references");
const OUT = path.join(DIR, "text");
const MAX_PART_BYTES = 8 * 1024 * 1024;
const MIN_CHARS = 40; // fewer characters than this = treat the page as scanned
const OCR_SCRIPT = path.join(process.cwd(), "scripts", "ocr-pages.swift");
const wantOcr = !process.argv.includes("--no-ocr");

if (!fs.existsSync(DIR)) {
  fs.mkdirSync(DIR, { recursive: true });
  console.log("Created the references/ folder. Put the PDFs in it and run this again.");
  process.exit(0);
}
const pdfs = fs.readdirSync(DIR).filter((f) => f.toLowerCase().endsWith(".pdf"));
if (pdfs.length === 0) {
  console.log("No PDFs found in references/. Copy the PDFs there and run this again.");
  process.exit(0);
}
fs.mkdirSync(OUT, { recursive: true });

let ranges = {};
const rangesFile = path.join(DIR, "pages.json");
if (fs.existsSync(rangesFile)) {
  try {
    ranges = JSON.parse(fs.readFileSync(rangesFile, "utf8"));
  } catch (e) {
    console.error(`✗ references/pages.json is not valid JSON (${e.message}).`);
    process.exit(1);
  }
}
/** "120-185, 410" → Set{120..185, 410}; null when the whole book is wanted. */
function parseRanges(spec, total) {
  if (!spec) return null;
  const set = new Set();
  for (const part of String(spec).split(",")) {
    const m = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Math.min(Number(m[2] ?? m[1]), total);
    for (let p = a; p <= b; p++) if (p >= 1) set.add(p);
  }
  return set.size ? set : null;
}

const ocrAvailable =
  wantOcr && process.platform === "darwin" && spawnSync("swift", ["--version"], { stdio: "ignore" }).status === 0;
if (wantOcr && process.platform === "darwin" && !ocrAvailable)
  console.log("⚠ OCR needs Apple's command line tools. Run `xcode-select --install`, then run this again.\n");

/** OCR the given pages with macOS Vision; returns { pageNumber: text }. */
function ocr(file, pageNumbers) {
  const out = path.join(os.tmpdir(), `actu-ocr-${process.pid}.json`);
  const r = spawnSync("swift", [OCR_SCRIPT, file, pageNumbers.join(","), out], { stdio: ["ignore", "inherit", "inherit"] });
  if (r.status !== 0) throw new Error("OCR failed (see the messages above)");
  const data = JSON.parse(fs.readFileSync(out, "utf8"));
  fs.rmSync(out, { force: true });
  return data;
}

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const summary = [];

for (const file of pdfs) {
  const src = path.join(DIR, file);
  const base = path.basename(file, path.extname(file)).replace(/[^A-Za-z0-9._-]+/g, "_");
  console.log(`• ${file} (${mb(fs.statSync(src).size)})`);
  try {
    const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(src)));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    const wanted = parseRanges(ranges[file], totalPages);
    const pageNumbers = [...Array(totalPages).keys()].map((i) => i + 1).filter((p) => !wanted || wanted.has(p));
    const clean = (t) => t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();

    const texts = new Map(pageNumbers.map((p) => [p, clean(text[p - 1] ?? "")]));
    const scanned = pageNumbers.filter((p) => texts.get(p).length < MIN_CHARS);
    const ocrDone = new Set();
    console.log(`    ${pageNumbers.length} of ${totalPages} pages selected; ${scanned.length} have no text layer`);
    if (scanned.length && ocrAvailable) {
      console.log(`    Reading ${scanned.length} scanned pages with macOS text recognition (about 1 s per page)…`);
      const found = ocr(src, scanned);
      for (const [p, t] of Object.entries(found)) {
        const c = clean(t);
        if (c.length >= MIN_CHARS) {
          texts.set(Number(p), c);
          ocrDone.add(Number(p));
        }
      }
    }
    const stillEmpty = scanned.filter((p) => !ocrDone.has(p)).length;

    // Write parts of at most MAX_PART_BYTES, always splitting on a page boundary.
    for (const old of fs.readdirSync(OUT).filter((f) => f.startsWith(`${base}.`))) fs.rmSync(path.join(OUT, old));
    const parts = [];
    let current = `SOURCE: ${file}\n\n`;
    for (const p of pageNumbers) {
      const block = `[p. ${p}${ocrDone.has(p) ? " · OCR" : ""}]\n${texts.get(p)}\n\n`;
      if (Buffer.byteLength(current + block) > MAX_PART_BYTES && current.length > 100) {
        parts.push(current);
        current = `SOURCE: ${file} (continued)\n\n`;
      }
      current += block;
    }
    parts.push(current);
    const names = parts.map((content, i) => {
      const name = parts.length === 1 ? `${base}.txt` : `${base}.part${i + 1}.txt`;
      fs.writeFileSync(path.join(OUT, name), content);
      return name;
    });
    const totalBytes = parts.reduce((s, c) => s + Buffer.byteLength(c), 0);
    console.log(`    → ${mb(totalBytes)} of text in ${names.length} file(s)`);
    summary.push({ file, pages: pageNumbers.length, ocr: ocrDone.size, stillEmpty, names });
  } catch (e) {
    console.log(`    FAILED (${e.message})`);
    summary.push({ file, error: e.message });
  }
}

console.log(`\nDone. Text files are in: ${OUT}`);
for (const s of summary) {
  if (s.error) {
    console.log(`  ✗ ${s.file}: ${s.error}`);
    continue;
  }
  console.log(`  ✓ ${s.file}: ${s.names.join(", ")}${s.ocr ? ` (${s.ocr} pages via OCR)` : ""}`);
  if (s.stillEmpty / Math.max(1, s.pages) > 0.1)
    console.log(`    ⚠ ${s.stillEmpty} of ${s.pages} pages still have no text (pure images, or OCR unavailable).`);
}
console.log("\nNext: upload the .txt files from references/text/ to the chat.");
