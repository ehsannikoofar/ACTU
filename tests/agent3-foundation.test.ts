import { describe, expect, it } from "vitest";
import { answersFromResponse, fhirQuestionnaire, fhirQuestionnaireResponse, QUESTIONNAIRE_CANONICAL } from "@/lib/fhir/questionnaire";
import { checkToken, hashToken, linkExpiry, looksLikeToken, mintRecord } from "@/lib/avatar/link-core";
import { ITEMS, type Answers } from "@/lib/pathway/questionnaire";

const answers: Answers = {
  wound_open: "no", wound_fluid: "yes", wound_fluid_type: ["clear", "bloody"], wound_redness: "no", sternum_click: "yes",
  pain_worse: "no", pain_controlled: "yes", fever: "no", breathless: "no", chest_pain: "no", nausea: "no", meds_taken: "yes", weight_gain: "no",
  has_device: "yes", has_internet: "yes", can_video: "yes", preference: "video",
  photo_sent: "no", photo_missing_reason: "My phone has no camera.", other: "Itchy scar.",
};

describe("FHIR Questionnaire (one definition for all channels)", () => {
  const q = fhirQuestionnaire();
  it("has the 911 banner, the 5 V3.1 sections and every item, with FR translations", () => {
    expect(q.resourceType).toBe("Questionnaire");
    expect(q.version).toBe("3.1.0");
    expect(q.item[0]).toMatchObject({ linkId: "emergency", type: "display" });
    const groups = q.item.slice(1) as Array<{ item: Array<{ linkId: string; type: string; text: string; _text: unknown; enableWhen?: unknown }> }>;
    expect(groups).toHaveLength(5);
    const leaves = groups.flatMap((g) => g.item);
    expect(leaves.map((l) => l.linkId)).toEqual(ITEMS.map((i) => i.id));
    for (const l of leaves) {
      expect(l.text.length).toBeGreaterThan(3);
      expect(JSON.stringify(l._text)).toContain('"lang","valueCode":"fr-CA"');
    }
    expect(leaves.find((l) => l.linkId === "photo_missing_reason")!.enableWhen).toEqual([{ question: "photo_sent", operator: "=", answerBoolean: false }]);
    expect(leaves.find((l) => l.linkId === "wound_fluid_type")!.enableWhen).toEqual([{ question: "wound_fluid", operator: "=", answerBoolean: true }]);
  });

  it("QuestionnaireResponse is identical across form, call and avatar except the channel tag", () => {
    const mk = (channel: "form" | "call" | "avatar") => fhirQuestionnaireResponse({ patientId: "p1", answers, authored: "2026-11-29T10:00:00Z", channel });
    const strip = (r: ReturnType<typeof mk>) => ({ ...r, meta: undefined });
    expect(strip(mk("avatar"))).toEqual(strip(mk("form")));
    expect(strip(mk("call"))).toEqual(strip(mk("form")));
    expect(mk("avatar").meta.tag[0].code).toBe("avatar");
    expect(mk("form").questionnaire).toBe(QUESTIONNAIRE_CANONICAL);
    expect(mk("form").status).toBe("completed");
  });

  it("round-trips to the same answers and marks partial responses in-progress", () => {
    expect(answersFromResponse(fhirQuestionnaireResponse({ patientId: "p", answers, authored: "x", channel: "avatar" }))).toEqual(answers);
    expect(fhirQuestionnaireResponse({ patientId: "p", answers: { fever: "no" }, authored: "x", channel: "avatar" }).status).toBe("in-progress");
  });
});

describe("single-use, short-lived avatar links", () => {
  const now = new Date("2026-11-27T10:00:00Z");
  const visit = "2026-11-30T10:00:00Z";

  it("tokens are random, 43 base64url chars, and only their hash is stored", () => {
    const a = mintRecord({ enrollmentId: "enr-01", questionnaire: "q", now, visitAt: visit });
    const b = mintRecord({ enrollmentId: "enr-01", questionnaire: "q", now, visitAt: visit });
    expect(a.token).not.toBe(b.token);
    expect(looksLikeToken(a.token)).toBe(true);
    expect(a.record.tokenHash).toBe(hashToken(a.token));
    expect(JSON.stringify(a.record)).not.toContain(a.token);
  });

  it("expires at the earlier of the visit and 72 h", () => {
    expect(linkExpiry(now, visit)).toBe("2026-11-30T10:00:00.000Z");
    expect(linkExpiry(now, "2026-12-31T00:00:00Z")).toBe("2026-11-30T10:00:00.000Z");
    expect(linkExpiry(now, "2026-11-28T00:00:00Z")).toBe("2026-11-28T00:00:00.000Z");
  });

  it("accepts a fresh token once; rejects used, expired, unknown and malformed tokens", () => {
    const { token, record } = mintRecord({ enrollmentId: "enr-01", questionnaire: "q", now, visitAt: visit });
    const links = { [record.tokenHash]: record };
    expect(checkToken(token, links, now)).toMatchObject({ ok: true });
    expect(checkToken(token, { [record.tokenHash]: { ...record, usedAt: now.toISOString() } }, now)).toEqual({ ok: false, reason: "used" });
    expect(checkToken(token, links, new Date("2026-11-30T10:00:00Z"))).toEqual({ ok: false, reason: "expired" });
    expect(checkToken(mintRecord({ enrollmentId: "x", questionnaire: "q", now, visitAt: visit }).token, links, now)).toEqual({ ok: false, reason: "unknown" });
    expect(checkToken("../../etc/passwd", links, now)).toEqual({ ok: false, reason: "invalid" });
  });
});
