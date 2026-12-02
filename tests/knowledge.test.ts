import { describe, expect, it } from "vitest";
import { Bm25, chunkPages, parsePages, quoteOnPage, tokenize } from "@/lib/knowledge/core";
import { CARDS, GAPS } from "@/lib/knowledge/cards";
import { BOOKS } from "@/lib/knowledge/books";
import { ITEMS } from "@/lib/pathway/questionnaire";

const SAMPLE = `SOURCE: sample.pdf

[p. 1]
Wound care after surgery. Skin sutures and staples can be removed POD # 7-10.

[p. 2 · OCR]
Signs of infection: redness, swel-
ling, pain, clinically unwell.
`;

describe("knowledge core", () => {
  it("parses page markers, OCR flags and re-joins hyphenated words", () => {
    const pages = parsePages(SAMPLE);
    expect(pages.map((p) => [p.page, p.ocr])).toEqual([[1, false], [2, true]]);
    expect(pages[1].text).toContain("swelling");
  });

  it("finds quotes on the cited page regardless of punctuation and line breaks", () => {
    const byPage = new Map(parsePages(SAMPLE).map((p) => [p.page, p.text]));
    expect(quoteOnPage(byPage, 2, "signs of infection: redness, swelling, pain")).toBe(true);
    expect(quoteOnPage(byPage, 1, "signs of infection: redness, swelling, pain")).toBe(true); // straddles into p. 2
    expect(quoteOnPage(byPage, 2, "sutures and staples can be removed")).toBe(false); // wrong page
    expect(quoteOnPage(byPage, 1, "short")).toBe(false); // too short to be meaningful
  });

  it("ranks the relevant passage first", () => {
    const chunks = chunkPages(parsePages(SAMPLE));
    const hits = new Bm25(chunks.map((c) => c.text)).search("infection redness", 2);
    expect(chunks[hits[0].doc].page).toBe(2);
  });

  it("tokenizes with light plural stemming and no stop words", () => {
    expect(tokenize("The sutures and Staples")).toEqual(["suture", "staple"]);
  });
});

describe("knowledge cards", () => {
  it("cite only known books, with short quotes", () => {
    const ids = BOOKS.map((b) => b.id as string);
    for (const c of CARDS) {
      expect(c.sources.length).toBeGreaterThan(0);
      for (const s of c.sources) {
        expect(ids).toContain(s.book);
        expect(s.quote.split(/\s+/).length).toBeLessThanOrEqual(30);
      }
      if (c.patient) expect(c.patient.fr.length).toBeGreaterThan(20);
    }
  });

  it("every questionnaire topic is explained by a card or named as a gap", () => {
    const covered = new Set([...CARDS.flatMap((c) => c.topics), ...GAPS.flatMap((g) => g.topics)]);
    for (const item of ITEMS) for (const t of item.topics) expect(covered, `${item.id} → ${t}`).toContain(t);
  });
});

import { QUERIES, evidenceQueries } from "@/lib/evidence/queries";

describe("Arca evidence queries (privacy by design)", () => {
  it("only ever sends queries from the fixed, generic list", () => {
    const fixed = new Set(Object.values(QUERIES).map((q) => q.query));
    const cases = [
      evidenceQueries({ concerns: [], sutures: "no" }),
      evidenceQueries({ concerns: ["fever", "wound_redness", "chest_pain"], sutures: "yes", max: 5 }),
      evidenceQueries({ concerns: ["sternum_click"], sutures: "unknown" }),
    ];
    for (const qs of cases) for (const q of qs) expect(fixed.has(q.query)).toBe(true);
  });

  it("picks the patient's concerns first, at most 2 by default, de-duplicated", () => {
    expect(evidenceQueries({ concerns: ["fever", "wound_redness"], sutures: "no" }).map((q) => q.id)).toEqual(["infection"]);
    expect(evidenceQueries({ concerns: ["wound_open", "fever"], sutures: "yes" }).map((q) => q.id)).toEqual(["dehiscence", "infection"]);
    expect(evidenceQueries({ concerns: [], sutures: "no" }).map((q) => q.id)).toEqual(["virtual", "photos"]);
  });
});
