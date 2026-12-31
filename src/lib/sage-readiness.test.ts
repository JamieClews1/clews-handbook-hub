import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkInvoice, sageDate, sageDetails, type SageContext, type SageFinanceDetails, type SageInvoice, type SageInvoiceLine } from "../../supabase/functions/_shared/sage-readiness";
import { sageCsvFromRows, splitReadiness, sageExportedLogMessage, SAGE_CSV_HEADER } from "./sage-export";

const ctx: SageContext = {
  accounts: [{ account_ref: "REXB001", is_active: true }, { account_ref: "OLD001", is_active: false }],
  nominals: [{ code: "4000", is_active: true }, { code: "4010", is_active: true }, { code: "4999", is_active: false }],
  chargeMappings: [
    { charge_type: "haulage", label: "Haulage", nominal_code: "4010", department: 3, tax_code: null },
    { charge_type: "permits", label: "Permits", nominal_code: null, department: null, tax_code: null },
    { charge_type: "sale_of_recyclables", label: "Sale of recyclables", nominal_code: "4000", department: 0, tax_code: "T9" },
  ],
  vatMappings: [{ vat_treatment: "standard", vat_rate: 20, tax_code: "T1", is_active: true }],
};
const invoice: SageInvoice = { id: "inv-1", invoice_number: "INV-90001", customer_id: "cust-1", status: "unpaid", issue_date: "2027-01-04", purchase_order: "PO7", net_total: 300, vat_total: 60, gross_total: 360, zero_price_reason: null };
const finance: SageFinanceDetails = { customer_id: "cust-1", finance_contact_name: "Pat", finance_contact_email: "pat@example.com", billing_address_line1: "1 Yard Road", billing_postcode: "CV21 1AA", po_required: true, accounting_customer_ref: "REXB001" };
const lines: SageInvoiceLine[] = [
  { sort_order: 0, description: "8 yd skip – haulage", net_amount: 200, vat_rate: 20, vat_amount: 40, charge_type: "haulage" },
  { sort_order: 1, description: "Disposal 1.2 t", net_amount: 100, vat_rate: 20, vat_amount: 20, nominal_code: "4000" },
];
const codes = (i: Partial<SageInvoice> = {}, l = lines, f: SageFinanceDetails | null = finance, c = ctx) => checkInvoice({ ...invoice, ...i }, l, f, c).problems.map((p) => p.code);

describe("Sage 50 readiness check", () => {
  it("passes a complete issued invoice and builds one row per line from mapped codes", () => {
    const r = checkInvoice(invoice, lines, finance, ctx);
    assert.deepEqual(r.problems, []);
    assert.equal(r.ready, true);
    assert.deepEqual(r.rows[0], { type: "SI", account_ref: "REXB001", nominal_code: "4010", department: "3", date: "04/01/2027", reference: "INV-90001", details: "8 yd skip – haulage", net: "200.00", tax_code: "T1", tax: "40.00" });
    assert.equal(r.rows[1].nominal_code, "4000"); // existing line nominal, because it is in the Sage list
    assert.equal(r.rows[1].department, "0");
  });
  it("blocks draft and cancelled invoices", () => {
    assert.deepEqual(codes({ status: "draft" }), ["status_draft"]);
    assert.deepEqual(codes({ status: "cancelled" }), ["status_cancelled"]);
    assert.equal(checkInvoice({ ...invoice, status: "draft" }, lines, finance, ctx).rows.length, 0);
  });
  it("blocks a missing, unknown, inactive or over-long Sage reference and never builds one from the name", () => {
    assert.deepEqual(codes({}, lines, { ...finance, accounting_customer_ref: null }), ["sage_ref_missing"]);
    assert.deepEqual(codes({}, lines, { ...finance, accounting_customer_ref: "REXBROWN" }), ["sage_ref_unknown"]);
    assert.deepEqual(codes({}, lines, { ...finance, accounting_customer_ref: "old001" }), ["sage_ref_inactive"]);
    assert.deepEqual(codes({}, lines, { ...finance, accounting_customer_ref: "REXBROWN1" }), ["sage_ref_too_long"]);
  });
  it("blocks when the customer has no finance details at all", () => {
    assert.deepEqual(codes({}, lines, null), ["sage_ref_missing", "finance_contact_missing", "billing_address_missing"]);
  });
  it("blocks a missing finance contact or billing address", () => {
    assert.deepEqual(codes({}, lines, { ...finance, finance_contact_name: " ", finance_contact_email: null }), ["finance_contact_missing"]);
    assert.deepEqual(codes({}, lines, { ...finance, billing_postcode: "" }), ["billing_address_missing"]);
  });
  it("blocks a line with no nominal code instead of defaulting to 4000", () => {
    const bare = [{ ...lines[0], charge_type: null }, lines[1]];
    assert.deepEqual(codes({}, bare), ["line_no_nominal"]);
    assert.deepEqual(codes({}, [{ ...lines[0], charge_type: "permits" }, lines[1]]), ["line_no_nominal"]);
  });
  it("blocks line nominal codes that are not active in the Sage nominal list or are too long", () => {
    assert.deepEqual(codes({}, [lines[0], { ...lines[1], nominal_code: "5000" }]), ["nominal_unknown"]);
    assert.deepEqual(codes({}, [lines[0], { ...lines[1], nominal_code: "4999" }]), ["nominal_inactive"]);
    assert.deepEqual(codes({}, [lines[0], { ...lines[1], nominal_code: "400000001" }]), ["nominal_too_long"]);
  });
  it("blocks a VAT rate with no mapped tax code instead of assuming T1", () => {
    const five = [{ ...lines[0], vat_rate: 5, vat_amount: 10 }, lines[1]];
    assert.deepEqual(codes({ vat_total: 30, gross_total: 330 }, five), ["line_no_tax_code"]);
    assert.deepEqual(codes({}, lines, finance, { ...ctx, vatMappings: [] }), ["line_no_tax_code", "line_no_tax_code"]);
  });
  it("uses the charge type's tax code only to choose between mapped codes, and blocks a conflict", () => {
    const zeroCtx = { ...ctx, vatMappings: [...ctx.vatMappings, { vat_treatment: "zero", vat_rate: 0, tax_code: "T0" }, { vat_treatment: "outside_scope", vat_rate: 0, tax_code: "T9" }] };
    const zero = [{ sort_order: 0, description: "Cardboard", net_amount: 300, vat_rate: 0, vat_amount: 0, charge_type: "sale_of_recyclables" }];
    const r = checkInvoice({ ...invoice, vat_total: 0, gross_total: 300 }, zero, finance, zeroCtx);
    assert.equal(r.rows[0].tax_code, "T9");
    assert.deepEqual(codes({ vat_total: 0, gross_total: 300 }, [{ ...zero[0], charge_type: null, nominal_code: "4000" }], finance, zeroCtx), ["line_tax_code_ambiguous"]);
    assert.deepEqual(codes({}, [{ ...lines[0], charge_type: "sale_of_recyclables" }, lines[1]]), ["line_tax_code_conflict"]);
    assert.equal(checkInvoice({ ...invoice, vat_total: 0, gross_total: 300 }, [{ ...zero[0], vat_treatment: "zero", charge_type: null, nominal_code: "4000" }], finance, zeroCtx).rows[0].tax_code, "T0");
  });
  it("blocks a missing PO only when the customer requires one", () => {
    assert.deepEqual(codes({ purchase_order: " " }), ["po_missing"]);
    assert.deepEqual(codes({ purchase_order: null }, lines, { ...finance, po_required: false }), []);
  });
  it("blocks totals that do not equal the lines, to the penny", () => {
    assert.deepEqual(codes({ net_total: 300.01, gross_total: 360.01 }), ["totals_net"]);
    assert.deepEqual(codes({ vat_total: 59.99, gross_total: 359.99 }), ["totals_vat"]);
    assert.deepEqual(codes({ gross_total: 361 }), ["totals_gross"]);
    assert.deepEqual(codes({}, []), ["no_lines"]);
    const pennies = [{ ...lines[0], net_amount: 0.1, vat_amount: 0.02 }, { ...lines[1], net_amount: 0.2, vat_amount: 0.04 }];
    assert.deepEqual(codes({ net_total: 0.3, vat_total: 0.06, gross_total: 0.36 }, pennies), []);
  });
  it("blocks a zero-value invoice unless a reason is recorded", () => {
    const free = [{ ...lines[1], net_amount: 0, vat_amount: 0 }];
    assert.deepEqual(codes({ net_total: 0, vat_total: 0, gross_total: 0 }, free), ["zero_value_no_reason"]);
    assert.deepEqual(codes({ net_total: 0, vat_total: 0, gross_total: 0, zero_price_reason: "Goodwill" }, free), []);
  });
  it("blocks a missing issue date and an invoice number longer than Sage's reference", () => {
    assert.deepEqual(codes({ issue_date: null }), ["issue_date_missing"]);
    assert.deepEqual(codes({ invoice_number: "INV-" + "9".repeat(27) }), ["invoice_number_too_long"]);
    assert.deepEqual(codes({ invoice_number: "INV-" + "9".repeat(26) }), []);
  });
  it("lists every problem at once, each in plain English with a link to the fix", () => {
    const r = checkInvoice({ ...invoice, status: "draft", purchase_order: null }, [{ ...lines[0], charge_type: null }], { customer_id: "cust-1", po_required: true }, ctx);
    assert.deepEqual(r.problems.map((p) => p.code), ["status_draft", "sage_ref_missing", "finance_contact_missing", "billing_address_missing", "po_missing", "totals_net", "totals_vat", "line_no_nominal"]);
    for (const p of r.problems) { assert.ok(p.message.length > 10); assert.ok(p.fix.startsWith("/finance?tab=")); assert.ok(p.fixLabel); }
    assert.equal(r.problems[1].fix, "/finance?tab=sage-match&customer=cust-1");
  });
  it("cuts Details to 60 characters and keeps dates free of timezone shifts", () => {
    assert.equal(sageDetails("x".repeat(80)).length, 60);
    assert.equal(sageDetails("Skip\n hire  week 1"), "Skip hire week 1");
    assert.equal(sageDate("2027-01-04"), "04/01/2027");
    assert.equal(sageDate(""), null);
    const long = checkInvoice(invoice, [{ ...lines[0], description: "y".repeat(75) }, lines[1]], finance, ctx);
    assert.equal(long.rows[0].details, "y".repeat(60));
  });
});

describe("Sage 50 CSV export", () => {
  const ok = checkInvoice(invoice, lines, finance, ctx);
  const bad = checkInvoice({ ...invoice, id: "inv-2", invoice_number: "INV-90002", status: "draft" }, lines, finance, ctx);
  it("keeps the Sage column order and writes one row per line", () => {
    const csv = sageCsvFromRows(ok.rows).split("\r\n");
    assert.equal(csv[0], SAGE_CSV_HEADER.map((h) => `"${h}"`).join(","));
    assert.equal(csv.length, 3);
    assert.equal(csv[1], '"SI","REXB001","4010","3","04/01/2027","INV-90001","8 yd skip – haulage","200.00","T1","40.00"');
  });
  it("leaves out invoices that fail the check and keeps their reasons", () => {
    const { ready, blocked, rows } = splitReadiness([ok, bad]);
    assert.deepEqual(ready.map((r) => r.invoice_number), ["INV-90001"]);
    assert.deepEqual(blocked.map((r) => r.invoice_number), ["INV-90002"]);
    assert.equal(rows.length, 2);
    assert.ok(!sageCsvFromRows(rows).includes("INV-90002"));
    assert.match(blocked[0].problems[0].message, /draft/);
  });
  it("escapes quotes in details", () => {
    assert.ok(sageCsvFromRows([{ ...ok.rows[0], details: 'Skip "8 yd"' }]).includes('"Skip ""8 yd"""'));
  });
  it("says in the sync log that the file still needs importing", () => {
    assert.match(sageExportedLogMessage("INV-90001", "sage50-INV-90001.csv"), /still needs importing in Sage 50/);
  });
});
