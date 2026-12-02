// The three reference books provided by the project owner (V3 · A1). Text is extracted locally on the
// owner's Mac (npm run refs:extract) into references/text/, which is gitignored: the books are never committed.
// Self-contained (no imports) so the command-line checks can load it too.

export const BOOKS = [
  {
    id: "harrison",
    filePrefix: "HARRISON-2025-PART-06",
    short: "Harrison's 2025, Part 6",
    title: "Harrison's Principles of Internal Medicine (2025), Part 6: Disorders of the Cardiovascular System",
  },
  {
    id: "braunwald",
    filePrefix: "Heart-Disease2022",
    short: "Braunwald's Heart Disease, 12th ed.",
    title: "Braunwald's Heart Disease: A Textbook of Cardiovascular Medicine, 12th ed. (2022)",
  },
  {
    id: "toronto",
    filePrefix: "Toronto-Notes-2023",
    short: "Toronto Notes 2023",
    title: "Toronto Notes 2023",
  },
] as const;

export type BookId = (typeof BOOKS)[number]["id"];

export function bookById(id: string) {
  return BOOKS.find((b) => b.id === id);
}
