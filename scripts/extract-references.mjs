// Extract the text of the medical reference PDFs so the agents can be grounded in them.
//   1. Put the PDFs in  references/  (this folder is gitignored: the PDFs never go to GitHub).
//   2. Run:             npm run refs:extract
//   3. Output:          references/text/<name>.txt  with [p. N] page markers for citations,
//                       split into parts of at most ~8 MB so each part can be uploaded to the chat.
// Runs locally only; nothing is sent anywhere.
import fs from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";

const DIR = path.join(process.cwd(), "references");
const OUT = path.join(DIR, "text");
const MAX_PART_BYTES = 8 * 1024 * 1024;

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

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const summary = [];

for (const file of pdfs) {
  const src = path.join(DIR, file);
  const base = path.basename(file, path.extname(file)).replace(/[^A-Za-z0-9._-]+/g, "_");
  process.stdout.write(`• ${file} (${mb(fs.statSync(src).size)}) … `);
  try {
    const pdf = await getDocumentProxy(new Uint8Array(fs.readFileSync(src)));
    const { totalPages, text } = await extractText(pdf, { mergePages: false });
    let emptyPages = 0;
    const pages = text.map((t, i) => {
      const clean = t.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
      if (clean.length < 40) emptyPages++;
      return `[p. ${i + 1}]\n${clean}\n`;
    });

    // Write parts of at most MAX_PART_BYTES, always splitting on a page boundary.
    for (const old of fs.readdirSync(OUT).filter((f) => f.startsWith(`${base}.`))) fs.rmSync(path.join(OUT, old));
    const parts = [];
    let current = `SOURCE: ${file}\n\n`;
    for (const p of pages) {
      if (Buffer.byteLength(current + p) > MAX_PART_BYTES && current.length > 100) {
        parts.push(current);
        current = `SOURCE: ${file} (continued)\n\n`;
      }
      current += p + "\n";
    }
    parts.push(current);
    const names = parts.map((content, i) => {
      const name = parts.length === 1 ? `${base}.txt` : `${base}.part${i + 1}.txt`;
      fs.writeFileSync(path.join(OUT, name), content);
      return name;
    });

    const totalBytes = parts.reduce((s, c) => s + Buffer.byteLength(c), 0);
    console.log(`${totalPages} pages → ${mb(totalBytes)} of text in ${names.length} file(s)`);
    summary.push({ file, totalPages, emptyPages, names });
  } catch (e) {
    console.log(`FAILED (${e.message})`);
    summary.push({ file, error: e.message });
  }
}

console.log(`\nDone. Text files are in: ${OUT}`);
for (const s of summary) {
  if (s.error) {
    console.log(`  ✗ ${s.file}: ${s.error}`);
    continue;
  }
  const scanned = s.emptyPages / Math.max(1, s.totalPages);
  console.log(`  ✓ ${s.file}: ${s.names.join(", ")}`);
  if (scanned > 0.3)
    console.log(
      `    ⚠ ${s.emptyPages} of ${s.totalPages} pages have almost no text (probably scanned images). Tell Claude: those pages need OCR.`,
    );
}
console.log("\nNext: upload the .txt files from references/text/ to the chat.");
