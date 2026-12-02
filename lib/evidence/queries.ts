// Generic literature queries for the APN's "Latest evidence" panel (V3 · A2).
// Privacy by design: queries come ONLY from this fixed list, chosen by which pathway concerns are
// present. No names, IDs, dates, free text or chart content ever leave the app.
// Pure module (unit-tested).
import type { ItemId } from "@/lib/pathway/questionnaire";

export interface EvidenceQuery {
  id: string;
  query: string;
  /** Why this query was chosen, shown to the APN. */
  reason: string;
}

export const QUERIES: Record<string, EvidenceQuery> = {
  infection: { id: "infection", query: "sternal wound infection after median sternotomy diagnosis and management", reason: "wound or fever concern" },
  dehiscence: { id: "dehiscence", query: "sternal wound dehiscence after cardiac surgery management", reason: "incision opening" },
  instability: { id: "instability", query: "sternal instability after sternotomy diagnosis", reason: "breastbone clicking or movement" },
  pericardial: { id: "pericardial", query: "postpericardiotomy syndrome after cardiac surgery", reason: "chest pain different from the incision" },
  effusion: { id: "effusion", query: "pleural effusion after cardiac surgery symptoms", reason: "new breathlessness" },
  pain: { id: "pain", query: "chronic post-sternotomy pain and sternal wire removal outcomes", reason: "incision pain" },
  sutures: { id: "sutures", query: "suture removal after sternotomy in the community or primary care", reason: "sutures to remove" },
  photos: { id: "photos", query: "smartphone wound photographs for surgical site infection surveillance after cardiac surgery", reason: "remote wound review" },
  virtual: { id: "virtual", query: "telemedicine virtual follow-up after cardiac surgery outcomes", reason: "virtual follow-up" },
};

const BY_CONCERN: Partial<Record<ItemId, keyof typeof QUERIES>> = {
  wound_open: "dehiscence",
  wound_fluid: "infection",
  wound_redness: "infection",
  fever: "infection",
  sternum_click: "instability",
  chest_pain: "pericardial",
  breathless: "effusion",
  pain_worse: "pain",
  pain_controlled: "pain",
};

/** At most `max` queries, most relevant first; always ends with a pathway-level query if room. */
export function evidenceQueries(params: { concerns: ItemId[]; sutures: "yes" | "no" | "unknown"; max?: number }): EvidenceQuery[] {
  const max = params.max ?? 2;
  const ids: string[] = [];
  for (const c of params.concerns) {
    const q = BY_CONCERN[c];
    if (q && !ids.includes(q)) ids.push(q);
  }
  if (params.sutures === "yes" && !ids.includes("sutures")) ids.push("sutures");
  if (!ids.length) ids.push("virtual", "photos");
  return ids.slice(0, max).map((id) => QUERIES[id]);
}
