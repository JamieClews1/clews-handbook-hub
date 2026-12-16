import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupPortalInvoices, portalInvoiceJob } from "./portal-invoices";

const row = (invoice: string, job_number: string, job_date: string, cost: number, source = "skiptrak") => ({
  invoice_number: invoice,
  job: portalInvoiceJob({ id: job_number, source, job_number, job_date, site: "Yard A", raw: { Cost: cost, "Order No": "PO1" } }),
});

describe("customer portal invoices", () => {
  it("shows one entry per invoice, newest first, with net, 20% VAT and total", () => {
    const invoices = groupPortalInvoices([
      row("1540508", "52642", "2026-11-16", 462.05),
      row("1540894", "51709", "2026-11-19", 162),
      row("1540508", "52643", "2026-11-16", 309.95),
    ]);
    assert.deepEqual(invoices.map((i) => i.invoice), ["1540894", "1540508"]);
    const inv = invoices[1];
    assert.equal(inv.jobs.length, 2);
    assert.equal(inv.totals.net, 772);
    assert.equal(inv.totals.vat, 154.4);
    assert.equal(inv.totals.gross, 926.4);
    assert.deepEqual(inv.orderNos, ["PO1"]);
  });

  it("puts skip jobs and weighbridge tickets with the same number on one invoice", () => {
    const invoices = groupPortalInvoices([row("1600000", "53000", "2026-12-01", 100), row("1600000", "88000", "2026-12-02", 50, "midweigh")]);
    assert.equal(invoices.length, 1);
    assert.equal(invoices[0].totals.net, 150);
    assert.equal(invoices[0].from, "2026-12-01");
    assert.equal(invoices[0].to, "2026-12-02");
  });
});
