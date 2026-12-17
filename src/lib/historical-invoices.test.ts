import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectInvoiceFileSource,
  historicalInvoiceChargeBreakdown,
  historicalInvoiceTotals,
  historicalJobTonnes,
  historicalJobWasteCostPerTonne,
  historicalJobWeighbridgeTickets,
  invoicePairsFromRows,
  jobBelongsToPortalSites,
  parseInvoiceRef,
  realignShiftedMidweighRow,
} from "./historical-invoices";

describe("invoice numbers on uploads", () => {
  it("reads a plain invoice number", () => {
    assert.deepEqual(parseInvoiceRef(1508753), { invoice_number: "1508753", invoice_ref: "1508753" });
  });

  it("groups by the first number and keeps the recorded reference", () => {
    assert.deepEqual(parseInvoiceRef("1537258/cr11916"), { invoice_number: "1537258", invoice_ref: "1537258/cr11916" });
    assert.equal(parseInvoiceRef("pro forma 9654")?.invoice_number, "PRO 9654");
    assert.equal(parseInvoiceRef("Pro - 11408")?.invoice_number, "PRO 11408");
  });

  it("ignores names, blanks and times in the invoice column", () => {
    assert.equal(parseInvoiceRef("Shaw Haul"), null);
    assert.equal(parseInvoiceRef(""), null);
    assert.equal(parseInvoiceRef(null), null);
    assert.equal(parseInvoiceRef("02/01/2024 11:14:03"), null);
  });

  it("puts a shifted Midweigh row back under its headings", () => {
    const row = realignShiftedMidweighRow({
      Ticket: 51726, "EWC Desc": "WASTEIN", "Job Type": "04/01/2024 08:42:24", Time: 1521948,
      INV: "Shaw Haul", Haulier: "INWARD", "In / Out": "Bulk", Container: null, "Skip job": null,
    });
    assert.equal(row["In / Out"], "INWARD");
    assert.equal(row.Haulier, "Shaw Haul");
    assert.equal(row.INV, 1521948);
    assert.equal(row["Job Type"], "WASTEIN");
    assert.equal(row.Container, "Bulk");
  });

  it("puts the order number back on a shifted row in the Order/PO layout", () => {
    const row = realignShiftedMidweighRow({
      Ticket: 88100, "EWC Desc": "SKIP", "Job Type": "02/12/2026 08:42:24", Time: null,
      INV: "Biffa", Haulier: "INWARD", "In / Out": "40 yd Ro Ro", Container: 52140, "Skip job": "285/U06072", "Order/PO": null,
    });
    assert.equal(row.Container, "40 yd Ro Ro");
    assert.equal(row["Skip job"], 52140);
    assert.equal(row["Order/PO"], "285/U06072");
  });

  it("finds the invoice on shifted rows and skips voided Skiptrak jobs", () => {
    const mw = invoicePairsFromRows([
      { Ticket: 51646, "EWC Desc": "WASTEIN", "Job Type": "02/01/2024 11:14:03", Time: 1521948, INV: "Shaw Haul", Haulier: "INWARD", "In / Out": null },
      { Ticket: 51625, INV: null, Haulier: "Clews Recycling Ltd", "In / Out": "OUTWARD" },
    ], "midweigh");
    assert.deepEqual(mw, [{ job_number: "51646", invoice_number: "1521948", invoice_ref: "1521948" }]);
    const st = invoicePairsFromRows([
      { Ticket: 1, Status: "V", INV: 1500001 },
      { Ticket: 2, Status: "Y", INV: 1500002 },
    ], "skiptrak");
    assert.deepEqual(st.map((p) => p.job_number), ["2"]);
  });

  it("recognises which system a file came from", () => {
    assert.equal(detectInvoiceFileSource(["Ticket", "Company /Surname", "INV"]), "midweigh");
    assert.equal(detectInvoiceFileSource(["Ticket", "Movement Type", "INV"]), "skiptrak");
    assert.equal(detectInvoiceFileSource(["Ticket"]), null);
  });
});

describe("historical invoice reprint", () => {
  it("adds VAT at 20% to the recorded net charges", () => {
    assert.deepEqual(historicalInvoiceTotals([{ net: 100 }, { net: 58 }, { net: null }]), {
      net: 158, vat: 31.6, gross: 189.6, vatRate: 20, unpriced: 1,
    });
  });

  it("shows Midweigh kilograms as tonnes and leaves Skiptrak tonnes alone", () => {
    assert.equal(historicalJobTonnes({ source: "midweigh", weight_t: 3980 }), 3.98);
    assert.equal(historicalJobTonnes({ source: "skiptrak", weight_t: 10.06 }), 10.06);
  });

  it("shows waste cost per tonne without haulage or added items, normalising Midweigh kilograms", () => {
    assert.equal(historicalJobWasteCostPerTonne({ source: "skiptrak", weight_t: 5.16, waste: 1161 }), 225);
    assert.equal(historicalJobWasteCostPerTonne({ source: "midweigh", weight_t: 5160, waste: 1161 }), 225);
    assert.equal(historicalJobWasteCostPerTonne({ source: "skiptrak", weight_t: 1.78, waste: 75 }), 42.13);
    assert.equal(historicalJobWasteCostPerTonne({ source: "skiptrak", weight_t: 2, waste: 0 }), 0);
  });

  it("leaves the per-tonne cost unknown for missing waste charges or unusable weights", () => {
    for (const weight_t of [null, 0, -1, NaN, Infinity]) {
      assert.equal(historicalJobWasteCostPerTonne({ source: "skiptrak", weight_t, waste: 1161 }), null);
    }
    for (const waste of [null, NaN, Infinity]) {
      assert.equal(historicalJobWasteCostPerTonne({ source: "skiptrak", weight_t: 5.16, waste }), null);
    }
  });

  it("breaks invoice 1540508 into £350 haulage, £1,536.60 waste and £14.85 added items", () => {
    const split = historicalInvoiceChargeBreakdown([
      { net: 1129.45, haulage: 130, waste: 994.5, added: 4.95 },
      { net: 462.05, haulage: 110, waste: 347.1, added: 4.95 },
      { net: 309.95, haulage: 110, waste: 195, added: 4.95 },
    ]);
    assert.deepEqual(split, { haulage: 350, waste: 1536.6, added: 14.85, unsplit: 0 });
  });

  it("keeps a charge without an added-cost column in the unsplit value", () => {
    assert.deepEqual(
      historicalInvoiceChargeBreakdown([{ net: 305, haulage: 110, waste: null, added: null }]),
      { haulage: 110, waste: 0, added: 0, unsplit: 195 },
    );
  });

  it("uses the Skiptrak weighbridge reference and a Midweigh ticket's own number", () => {
    assert.deepEqual(
      historicalJobWeighbridgeTickets({ source: "skiptrak", job_number: "52642" }, { Weighbridge: "87517" }),
      ["87517"],
    );
    assert.deepEqual(historicalJobWeighbridgeTickets({ source: "midweigh", job_number: "87553" }), ["87553"]);
  });
});

describe("customer portal invoice search", () => {
  const site = { data_hub_customer: "Acme Ltd", data_hub_site: "Yard A", data_hub_site_2: null, data_hub_site_3: null, data_hub_site_4: null, data_hub_site_5: null };

  it("only shows invoice jobs for the customer's own sites", () => {
    assert.equal(jobBelongsToPortalSites({ customer: "Acme Ltd", site: "Yard A" }, [site]), true);
    assert.equal(jobBelongsToPortalSites({ customer: "Acme Ltd", site: "Yard B" }, [site]), false);
    assert.equal(jobBelongsToPortalSites({ customer: "Other Ltd", site: "Yard A" }, [site]), false);
    assert.equal(jobBelongsToPortalSites({ customer: "Acme Ltd", site: null }, [site]), true);
    assert.equal(jobBelongsToPortalSites({ customer: "Other Ltd", site: null }, [site]), false);
    assert.equal(jobBelongsToPortalSites({ customer: "Acme Ltd", site: "Yard A" }, []), false);
  });
});
