import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildHsDashboard, signOffTotals, type HsInput } from "./hs-dashboard";

const staff = [
  { id: "d1", user_types: ["driver"] }, { id: "y1", user_types: ["yard"] }, { id: "o1", user_types: ["office"] },
  { id: "left", user_types: ["yard"], left_at: "2026-01-01" }, { id: "customer", user_types: [] },
];
const empty = (over: Partial<HsInput> = {}): HsInput => ({
  today: "2026-12-02", team: "all", staff,
  fire: { lastTest: "2026-12-01", lastDrill: "2026-10-01", checks: [], actions: [], responsible: ["Richard Clews"] },
  nearMisses: [], talks: [], talkSignatures: [], documents: [], documentSignatures: [], visitorSignatures: [],
  rams: [], ramsSignatures: [], walkJobs: [], lastWalkAround: "2026-11-26", coshh: [], coshhSignatures: [], ...over,
});

describe("Health & Safety overview", () => {
  it("counts sign-offs only for the people a document applies to", () => {
    const t = signOffTotals([{ id: "t1", label: "Talk", user_types: ["driver", "yard"] }], staff.slice(0, 3), [{ doc_id: "t1", user_id: "d1" }, { doc_id: "t1", user_id: "o1" }]);
    assert.deepEqual([t.required, t.done, t.owed, t.percent], [2, 1, 1, 50]);
  });
  it("treats an induction with no named teams as for every current member of staff", () => {
    const d = buildHsDashboard(empty({ documents: [{ id: "i1", label: "Unit 17 Induction", category: "site_induction", user_types: [], everyone: true }], documentSignatures: [{ doc_id: "i1", user_id: "d1" }] }));
    assert.equal(d.signaturesOwed, 2);
    assert.equal(d.signOff[0].cells.all, 33);
    assert.equal(d.signOff[0].cells.driver, 100);
    assert.equal(d.signOff[0].cells.management, null);
  });
  it("is 100% with everything on time and flags nothing", () => {
    const d = buildHsDashboard(empty());
    assert.equal(d.score, 100);
    assert.equal(d.overdue, 0);
    assert.equal(d.modules.find(m => m.key === "fire")?.rag, "green");
  });
  it("puts a never-logged alarm test and missing drill at the top of Act now", () => {
    const d = buildHsDashboard(empty({ fire: { lastTest: null, lastDrill: null, checks: [{ last_checked_on: null, frequency_days: 30 }], actions: [], responsible: [] } }));
    assert.equal(d.act[0].label, "Weekly fire alarm test — never logged");
    assert.equal(d.modules.find(m => m.key === "fire")?.headline, "3 overdue");
    assert.equal(d.score, 0);
  });
  it("counts a near miss as late once it has waited more than 14 days", () => {
    const d = buildHsDashboard(empty({ nearMisses: [{ report_date: "2026-11-25", status: "pending" }, { report_date: "2026-02-02", status: "pending" }] }));
    assert.equal(d.nearMiss.pending, 2);
    assert.equal(d.nearMiss.oldestDays, 303);
    assert.equal(d.modules.find(m => m.key === "near-miss")?.rag, "red");
    assert.equal(d.nearMiss.byMonth[10].count, 1);
    // 2 fire items on time + 1 of 2 near misses on time
    assert.equal(d.score, 75);
  });
  it("splits walk around jobs into overdue, due within 7 days and unassigned", () => {
    const d = buildHsDashboard(empty({ walkJobs: [
      { item_label: "First aid box", status: "open", due_date: "2026-11-14", assigned_name: null },
      { item_label: "Fences", status: "open", due_date: "2026-12-03", assigned_name: "Bartek" },
      { item_label: "Signage", status: "done", due_date: "2026-11-01", assigned_name: null },
    ] }));
    assert.equal(d.dueSoon, 1);
    assert.equal(d.unassigned, 1);
    assert.equal(d.act[0].due, "18 days late");
    assert.equal(d.modules.find(m => m.key === "walk")?.headline, "2 open jobs");
  });
});

it("overdue RAMS appear in Needs attention and link to their record", () => {
  const d = buildHsDashboard(empty({ rams: [{ id: "ra2", label: "RA 02 Office", review_date: "2026-11-11" }] }));
  assert.ok(d.act.some(a => a.module === "RAMS" && a.href === "/rams/ra2" && a.tone === "overdue"));
});
