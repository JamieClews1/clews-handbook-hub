import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  linkActivity, nameSimilarity, normaliseName, parseCsv, parseSageList, previewSageUpload, sharedSageRefs,
  suggestSageAccount, validateChargeMapping, validateSageRef, type SageAccount,
} from "./sage-matching";

const accounts: SageAccount[] = [
  { account_ref: "REXB001", name: "Rex Brown Ltd", is_active: true },
  { account_ref: "BIFFA01", name: "Biffa Waste Services Limited", is_active: true },
  { account_ref: "COLAS", name: "Colas Rail", is_active: true },
  { account_ref: "GONE", name: "Papilo Recycling", is_active: false },
];

describe("Sage customer matching", () => {
  it("compares names without company suffixes or punctuation", () => {
    assert.equal(normaliseName("Rex Brown Limited"), normaliseName("REX BROWN LTD."));
    assert.equal(normaliseName("J.E. Cox & Sons"), "j e cox and sons");
    assert.equal(nameSimilarity("rex brown", "rex brown"), 1);
    assert.ok(nameSimilarity("rex brown", "colas rail") < 0.3);
  });
  it("suggests by exact code first, then same name, then similar name", () => {
    assert.deepEqual(suggestSageAccount({ id: "1", customer_name: "Something Else", customer_code: "colas" }, accounts)?.reason, "code");
    const byName = suggestSageAccount({ id: "2", customer_name: "Rex Brown", customer_code: "RB" }, accounts);
    assert.equal(byName?.account.account_ref, "REXB001");
    assert.equal(byName?.reason, "name");
    const similar = suggestSageAccount({ id: "3", customer_name: "Biffa Waste Service", customer_code: "X1" }, accounts);
    assert.equal(similar?.account.account_ref, "BIFFA01");
    assert.equal(similar?.reason, "similar");
  });
  it("suggests nothing rather than a weak or inactive match", () => {
    assert.equal(suggestSageAccount({ id: "4", customer_name: "Forward Waste Management", customer_code: "FWM" }, accounts), null);
    assert.equal(suggestSageAccount({ id: "5", customer_name: "Papilo Recycling", customer_code: "GONE" }, accounts), null);
  });
  it("accepts only 1 to 8 characters that match an active Sage account", () => {
    assert.deepEqual(validateSageRef(" rexb001 ", accounts), { ok: true, ref: "REXB001", error: null });
    assert.equal(validateSageRef("", accounts).ok, false);
    assert.match(validateSageRef("REXBROWN1", accounts).error!, /at most 8/);
    assert.match(validateSageRef("NOPE", accounts).error!, /not in the Sage account list/);
    assert.match(validateSageRef("GONE", accounts).error!, /inactive/);
  });
  it("finds a reference shared by two customers", () => {
    const shared = sharedSageRefs([
      { customer_id: "a", accounting_customer_ref: "REXB001" }, { customer_id: "b", accounting_customer_ref: " rexb001" },
      { customer_id: "c", accounting_customer_ref: "COLAS" }, { customer_id: "d", accounting_customer_ref: null },
    ]);
    assert.deepEqual([...shared], [["REXB001", ["a", "b"]]]);
  });
  it("links job names like invoicing does and lists unlinked names with the nearest billing customer", () => {
    const customers = [
      { id: "rex", customer_name: "Rex Brown", customer_code: "REX", is_active: true },
      { id: "col", customer_name: "Colas Rail Ltd", customer_code: "COL", data_hub_customer: "COLAS RAIL", is_active: true },
    ];
    const { byCustomer, unlinked } = linkActivity([
      { source: "routeone", customer_name: "Rex Brown Limited", account_code: null, customer_id: null, jobs: 9, last_date: "2026-12-20" },
      { source: "skiptrak", customer_name: "Colas Rail", account_code: null, customer_id: null, jobs: 40, last_date: "2026-12-01" },
      { source: "weighone", customer_name: "Unknown Tipper", account_code: null, customer_id: null, jobs: 2, last_date: "2026-11-01" },
      { source: "invoice", customer_name: null, account_code: null, customer_id: "rex", jobs: 1, last_date: "2026-12-22" },
    ], customers);
    assert.deepEqual(byCustomer.get("col"), { jobs: 40, invoices: 0, lastDate: "2026-12-01" });
    assert.deepEqual(byCustomer.get("rex"), { jobs: 0, invoices: 1, lastDate: "2026-12-22" });
    assert.deepEqual(unlinked.map((u) => u.name), ["Rex Brown Limited", "Unknown Tipper"]);
    assert.equal(unlinked[0].nearest?.customer.id, "rex");
    assert.equal(unlinked[1].nearest, null);
  });
});

describe("Sage list uploads", () => {
  it("reads quoted CSV cells", () => {
    assert.deepEqual(parseCsv('A/C,Name\r\n"REX1","Brown, Rex ""Ltd"""\n\n'), [["A/C", "Name"], ["REX1", 'Brown, Rex "Ltd"']]);
  });
  it("reads a Sage account list by its headers and flags bad rows", () => {
    const { rows, usedHeader } = parseSageList("Name,Balance,A/C\nRex Brown Ltd,10,rexb001\nToo Long,0,ABCDEFGHI\nBlank,0,\nDup,0,REXB001\n", "accounts");
    assert.equal(usedHeader, true);
    assert.deepEqual(rows.map((r) => [r.key, r.name, r.error]), [
      ["REXB001", "Rex Brown Ltd", null],
      ["ABCDEFGHI", "Too Long", "Account reference is longer than 8 characters"],
      ["", "Blank", "Account reference is blank"],
      ["REXB001", "Dup", "Account reference appears more than once in the file"],
    ]);
  });
  it("falls back to the first two columns for a nominal list without headers", () => {
    const { rows, usedHeader } = parseSageList("4000,Sales Haulage\n4010,Sales Disposal\n", "nominals");
    assert.equal(usedHeader, false);
    assert.deepEqual(rows.map((r) => r.key), ["4000", "4010"]);
  });
  it("previews new, changed, unchanged and invalid rows, and accounts missing from the file", () => {
    const { rows } = parseSageList("A/C,Name\nREXB001,Rex Brown Ltd\nCOLAS,Colas Rail Limited\nNEW1,New Co\nABCDEFGHI,Bad\n", "accounts");
    const p = previewSageUpload(rows, accounts.map((a) => ({ key: a.account_ref, name: a.name, is_active: a.is_active })));
    assert.deepEqual(p.counts, { new: 1, changed: 1, unchanged: 1, invalid: 1 });
    assert.deepEqual(p.notInFile, ["BIFFA01"]);
    assert.equal(p.preview[1].previousName, "Colas Rail");
  });
  it("validates a charge mapping without requiring any code", () => {
    const nominals = [{ code: "4000", is_active: true }, { code: "4999", is_active: false }];
    assert.equal(validateChargeMapping({ nominal_code: null, department: null, tax_code: null }, nominals), null);
    assert.equal(validateChargeMapping({ nominal_code: "4000", department: 999, tax_code: "T99" }, nominals), null);
    assert.match(validateChargeMapping({ nominal_code: "5000", department: null, tax_code: null }, nominals)!, /not in the Sage nominal code list/);
    assert.match(validateChargeMapping({ nominal_code: "4999", department: null, tax_code: null }, nominals)!, /inactive/);
    assert.match(validateChargeMapping({ nominal_code: null, department: 1000, tax_code: null }, nominals)!, /0 to 999/);
    assert.match(validateChargeMapping({ nominal_code: null, department: null, tax_code: "T100" }, nominals)!, /T0 to T99/);
  });
});
