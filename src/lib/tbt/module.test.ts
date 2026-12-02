import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { bankReady, csvCell, isoWeekOf, isoWeekStart, monthKey, nextIdeaCode, nextMonths, presentSlides, seasonOfMonth, talkContent } from "./data";
import { enqueue, flushQueue, readQueue, type QueuedSignature } from "./offline-queue";
import { parseSignature, signatureSrc, strokesLongEnough, strokesToSvg } from "./signature";
import { anonymise, cleanChanges, cleanSources, cleanTitle, draftRows, modelFor } from "../../../supabase/functions/tbt-claude/logic";

const memory = () => {
  const data: Record<string, string> = {};
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v; } };
};
const sig = (id: string): QueuedSignature => ({
  id, session_id: "s", talk_id: "t", version_id: "v", user_id: id, guest_name: null, guest_company: null,
  language: "en", signature_svg: "<svg/>", signed_at: "2026-12-02T06:15:00Z", method: "tablet",
});

describe("signatures taken while offline", () => {
  it("stay on the tablet until the portal has them, then leave the queue", async () => {
    const store = memory();
    enqueue(sig("a"), store); enqueue(sig("b"), store);
    const offline = await flushQueue(async () => { throw new Error("Failed to fetch"); }, store);
    expect(offline.sent).toEqual([]);
    expect(readQueue(store)).toHaveLength(2);
    const online = await flushQueue(async () => ({ ok: true }), store);
    expect(online.sent).toEqual(["a", "b"]);
    expect(readQueue(store)).toHaveLength(0);
  });
  it("treats a repeat of an already saved signature as saved, and keeps a refused one", async () => {
    const store = memory();
    enqueue(sig("a"), store); enqueue(sig("b"), store);
    const result = await flushQueue(async item => item.id === "a" ? { ok: false, code: "23505", message: "duplicate" } : { ok: false, message: "This session is closed" }, store);
    expect(result.sent).toEqual(["a"]);
    expect(result.problems).toEqual([{ id: "b", name: "", message: "This session is closed" }]);
    expect(readQueue(store).map(q => q.id)).toEqual(["b"]);
  });
});

describe("signature drawings", () => {
  it("round-trips pen strokes and rejects a single tap", () => {
    const strokes = [[{ x: 10, y: 10 }, { x: 80, y: 40 }], [{ x: 20, y: 60 }, { x: 90, y: 20 }]];
    const parsed = parseSignature(strokesToSvg(strokes, 300, 120));
    expect(parsed).toEqual({ kind: "paths", width: 300, height: 120, strokes });
    expect(strokesLongEnough(strokes)).toBe(true);
    expect(strokesLongEnough([[{ x: 5, y: 5 }]])).toBe(false);
  });
  it("never passes unknown markup through as an image", () => {
    expect(signatureSrc('<svg onload="alert(1)"><script>x</script></svg>')).toBeNull();
  });
});

describe("plan and bank rules", () => {
  it("uses meteorological seasons and first-of-month keys", () => {
    expect([11, 0, 2, 5, 8].map(seasonOfMonth)).toEqual(["winter", "winter", "spring", "summer", "autumn"]);
    expect(monthKey(2026, 11)).toBe("2026-12-01");
    expect(nextMonths(3, "2026-12-01")).toEqual(["2026-12-01", "2027-01-01", "2027-02-01"]);
  });
  it("puts 2 December 2026 in week 49, starting Monday 30 November", () => {
    expect(isoWeekOf(new Date(2026, 11, 2))).toEqual({ year: 2026, week: 49 });
    expect(isoWeekStart(2026, 49).toISOString().slice(0, 10)).toBe("2026-11-30");
  });
  it("numbers new ideas after the highest code for that audience", () => {
    expect(nextIdeaCode("drivers", ["D01", "D25", "Y14", "A03"])).toBe("D26");
    expect(nextIdeaCode("all_staff", [])).toBe("A01");
  });
  it("counts a talk as ready only when approved in English and in every needed language", () => {
    const row = { status: "banked", english_approved: true, approved_languages: ["pl"] };
    expect(bankReady(row, [])).toBe(true);
    expect(bankReady(row, ["pl", "uk"])).toBe(false);
    expect(bankReady({ ...row, status: "in_review" }, [])).toBe(false);
    expect(bankReady({ ...row, english_approved: false }, [])).toBe(false);
  });
  it("neutralises spreadsheet formulas in exports", () => {
    expect(csvCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvCell('He said "stop", twice')).toBe('"He said ""stop"", twice"');
  });
  it("presents only the sections that have wording", () => {
    const slides = presentSlides(talkContent({ why: "Because", key_hazards: ["a"], expectations: { drivers: ["b"] }, key_messages: ["c"] }));
    expect(slides.map(s => s.title)).toEqual(["Why we are talking about this", "Key hazards", "What we expect · Drivers", "Key messages"]);
  });
});

describe("Claude guardrails", () => {
  it("never gives a drafted talk a status, so it can only start as a draft", () => {
    const rows = draftRows({ title: "TBT-40 Load security", audience_format: "drivers_only", duration_minutes: 12, status: "published", why: "x" }, { ownerId: "u" });
    expect(rows.talk).not.toHaveProperty("status");
    expect(rows.version).not.toHaveProperty("approved_at");
    expect(rows.talk.title).toBe("Load security");
    expect(rows.talk.audience_groups).toEqual(["driver"]);
    expect(rows.version.author_type).toBe("claude");
  });
  it("keeps the TBT number out of titles", () => {
    expect(cleanTitle("TBT 9 Battery Safety & Fires")).toBe("Battery Safety & Fires");
  });
  it("cannot mark a claim verified without a web address", () => {
    expect(cleanSources([{ claim: "Fines up to £20,000", label: "HSE", url: null, verified: true }])[0].verified).toBe(false);
    expect(cleanSources([{ claim: "x", label: "HSE", url: "https://www.hse.gov.uk/", verified: true }])[0].verified).toBe(true);
  });
  it("strips emails, phone numbers, registrations and names from incident text", () => {
    const out = anonymise("Driver John Smith in KX21 ABC called 07700 900123 and emailed john@example.com about Mr Patel.");
    expect(out).not.toMatch(/John|Smith|Patel|KX21|07700|example\.com/);
  });
  it("returns only the section that was asked to be rewritten", () => {
    expect(cleanChanges({ key_messages: ["a"], why: "changed too" }, "key_messages")).toEqual({ key_messages: ["a"] });
  });
  it("uses the drafting model for first drafts and the checking model for checks", () => {
    const models = { draft: "draft-model", check: "check-model" };
    expect(modelFor("write_from_idea", models)).toBe("draft-model");
    expect(modelFor("translate", models)).toBe("check-model");
  });
});
