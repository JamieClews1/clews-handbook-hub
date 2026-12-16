import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  detectInvoiceFileSource,
  historicalInvoiceTotals,
  historicalJobTonnes,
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
