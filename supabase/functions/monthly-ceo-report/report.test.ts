import { test } from "node:test";
import assert from "node:assert/strict";
import { previousMonth, buildSnapshot } from "./report.ts";
test("first of November covers October", () => assert.equal(previousMonth(new Date("2026-11-01T08:00:00Z")), "2026-10-01"));
test("January reports previous December", () => assert.equal(previousMonth(new Date("2027-01-01T08:00:00Z")), "2026-12-01"));
const rows = (year: number) => [["", ...["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(m => `${m}-${String(year).slice(-2)}`)], ...["Sales", "Gross profit", "Overheads", "Net profit"].map(name => [name, ...Array.from({ length: 12 }, (_, i) => i < 9 ? "100" : "")])];
test("missing October accounting remains forecast and missing waste remains unknown", () => {
  const s = buildSnapshot([{ sheets: { "Full set": rows(2026) }, file_name: "2026", imported_at: "2026-10-22" }, { sheets: { "Full set": rows(2025) }, file_name: "2025", imported_at: "2026-10-20" }], "2026-10-01", []);
  assert.equal(s.accountingMonths, 9); assert.equal(s.forecasts.length, 3); assert.equal(s.forecasts[0].label, "Oct-26"); assert.equal(s.wasteTotals.in, null);
});
const yearRows = (year: number, months: number, sales: string) => [["", ...["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"].map(m => `${m}-${String(year).slice(-2)}`)], ...["Sales", "Gross profit", "Overheads", "Net profit"].map(name => [name, ...Array.from({ length: 12 }, (_, i) => i < months ? (name === "Sales" ? sales : "100") : "")])];
const books = (novemberSales = "1000") => [{ sheets: { "Full set": yearRows(2026, 11, novemberSales) }, file_name: "2026", imported_at: "2026-12-22" }, { sheets: { "Full set": yearRows(2025, 12, "1000") }, file_name: "2025", imported_at: "2026-10-20" }];
// Portal sales: level with last year for January to November, 20% up in December.
const portal = (cutoff = "2026-12-31", december = 120) => ({ cutoff, customers: [], months: [2025, 2026].flatMap(yr => ["skiptrak", "midweigh"].flatMap(source => Array.from({ length: 12 }, (_, i) => ({ source, yr, mo: i + 1, jobs: 1, tonnes: 1, value: yr === 2026 && i === 11 ? december : 100, unpriced: 0 })))) });
test("a December report treats uploaded November as actual and forecasts December only", () => {
  const s = buildSnapshot(books(), "2026-12-01", []);
  assert.equal(s.accountingMonths, 11); assert.equal(s.actual.sales, 11000); assert.deepEqual(s.forecasts.map(f => f.label), ["Dec-26"]);
});
test("December's projection follows Skiptrak and Midweigh sales recorded in the portal", () => {
  const plain = buildSnapshot(books(), "2026-12-01", []), s = buildSnapshot(books(), "2026-12-01", [], portal());
  assert.equal(plain.forecasts[0].sales, 1000); assert.equal(Math.round(s.forecasts[0].sales), 1200);
  assert.equal(s.forecasts[0].overheads, plain.forecasts[0].overheads);
  assert.equal(s.portalSales.cutoff, "2026-12-31"); assert.equal(s.portalSales.months[0].complete, true);
  assert.match(s.portalSales.note, /December's forecast uses the Skiptrak and Midweigh sales recorded in the portal for the whole month: £240 against £200/);
  assert.equal(plain.portalSales.cutoff, null); assert.ok(plain.warnings.some(w => /could not be matched/.test(w)));
});
test("a saved report is rebuilt only when its figures change", async () => {
  const { snapshotFingerprint } = await import("./report.ts");
  const first = await snapshotFingerprint(buildSnapshot(books(), "2026-12-01", [], portal()));
  assert.equal(first, await snapshotFingerprint(buildSnapshot(books(), "2026-12-01", [], portal())));
  assert.notEqual(first, await snapshotFingerprint(buildSnapshot(books("1100"), "2026-12-01", [], portal())));
  assert.notEqual(first, await snapshotFingerprint(buildSnapshot(books(), "2026-12-01", [], portal("2026-12-31", 130))));
});
