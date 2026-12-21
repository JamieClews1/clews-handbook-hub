import { it } from "node:test";
import assert from "node:assert/strict";
import { canSign, coverage, filterRams, formatRisk, peopleInScope, ramsStatus, riskBand } from "./rams";

const today = "2026-12-21";

it("a RAMS whose review date has passed is overdue and can't be signed", () => {
  const s = ramsStatus({ review_date: "2026-12-11", status: "published" }, today);
  assert.equal(s, "overdue");
  assert.equal(canSign(s), false);
});

it("a review date within 30 days is due and can still be signed", () => {
  const s = ramsStatus({ review_date: "2027-01-20", status: "published" }, today);
  assert.equal(s, "due");
  assert.equal(canSign(s), true);
});

it("more than 30 days away is in date", () => {
  assert.equal(ramsStatus({ review_date: "2027-01-21", status: "published" }, today), "in_date");
});

it("drafts and archived RAMS can't be signed, whatever their review date", () => {
  assert.equal(canSign(ramsStatus({ review_date: "2027-12-01", status: "draft" }, today)), false);
  assert.equal(canSign(ramsStatus({ review_date: "2027-12-01", status: "published", archived_at: "2026-12-20" }, today)), false);
});

it("risk bands: 1–4 Low, 5–9 Medium, 10–15 High, 16–25 Very high", () => {
  assert.deepEqual([4, 5, 9, 10, 15, 16, 25].map(riskBand), ["low", "medium", "medium", "high", "high", "very_high", "very_high"]);
  assert.equal(formatRisk(4, 3), "4 × 3 = 12 High");
});

const people = [
  { id: "a", full_name: "A", user_types: ["yard", "management", "office"] },
  { id: "b", full_name: "B", user_types: ["driver"] },
  { id: "c", full_name: "Yard Team", user_types: ["yard"], is_shared_login: true },
  { id: "d", full_name: "D", user_types: ["office"], left_at: "2026-01-01" },
];

it("a person in several groups is listed once; shared logins and leavers can't sign", () => {
  const scope = peopleInScope({ user_types: ["Yard", "Office", "Management"] }, people);
  assert.deepEqual(scope.map(p => p.id), ["a"]);
});

it("tags match whatever their case or plural", () => {
  assert.deepEqual(peopleInScope({ user_types: ["Drivers"] }, people).map(p => p.id), ["b"]);
  assert.deepEqual(peopleInScope({ user_types: ["driver"] }, people).map(p => p.id), ["b"]);
});

it("only signatures on the current version count towards coverage", () => {
  const r = { id: "r1", version: 2, user_types: ["Yard", "Drivers"] };
  const c = coverage(r, people, [
    { rams_id: "r1", user_id: "a", version: 1, signed_at: "x" },
    { rams_id: "r1", user_id: "b", version: 2, signed_at: "x" },
  ]);
  assert.deepEqual(c, { signed: 1, total: 2, percent: 50 });
});

it("archived RAMS leave the list and only show under Archived", () => {
  const rows = [
    { id: "1", reference_code: "RA 01", title: "Vehicle movements", review_date: "2027-06-01", status: "published" },
    { id: "2", reference_code: "RA 0X", title: "Example", review_date: "2027-06-01", status: "published", archived_at: "2026-12-21" },
    { id: "3", reference_code: "RA 02", title: "Office", review_date: "2026-12-11", status: "published", user_types: ["Office"] },
  ];
  assert.deepEqual(filterRams(rows, "all", "", today).map(r => r.id), ["1", "3"]);
  assert.deepEqual(filterRams(rows, "attention", "", today).map(r => r.id), ["3"]);
  assert.deepEqual(filterRams(rows, "archived", "", today).map(r => r.id), ["2"]);
  assert.deepEqual(filterRams(rows, "office", "", today).map(r => r.id), ["3"]);
});
