import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { groupPortalInvoices, portalInvoiceJob, withInvoicePayments } from "./portal-invoices";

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

  it("shows job 52642's weighbridge ticket and exact charge split", () => {
    const job = portalInvoiceJob({
      id: "52642",
      source: "skiptrak",
      job_number: "52642",
      raw: { Cost: 462.05, "Haulage Cost": 110, "Added cost": 4.95, Weighbridge: "87517" },
    });
    assert.equal(job.net, 462.05);
    assert.equal(job.haulage, 110);
    assert.equal(job.waste, 347.1);
    assert.equal(job.added, 4.95);
    assert.deepEqual(job.weighbridge_tickets, ["87517"]);
  });

  it("treats a Midweigh charge as waste and uses its own ticket number", () => {
    const job = portalInvoiceJob({ id: "87553", source: "midweigh", job_number: "87553", raw: { Cost: 100 } });
    assert.equal(job.haulage, 0);
    assert.equal(job.waste, 100);
    assert.equal(job.added, 0);
    assert.deepEqual(job.weighbridge_tickets, ["87553"]);
  });

  it("puts skip jobs and weighbridge tickets with the same number on one invoice", () => {
    const invoices = groupPortalInvoices([row("1600000", "53000", "2026-12-01", 100), row("1600000", "88000", "2026-12-02", 50, "midweigh")]);
    assert.equal(invoices.length, 1);
    assert.equal(invoices[0].totals.net, 150);
    assert.equal(invoices[0].from, "2026-12-01");
    assert.equal(invoices[0].to, "2026-12-02");
  });

  it("shows only invoices with a recorded payment as paid", () => {
    const invoices = withInvoicePayments(
      groupPortalInvoices([row("1538085", "50001", "2026-09-01", 100), row("1538925", "50002", "2026-09-02", 50)]),
      new Map([["1538085", { paid_on: "2026-12-18" }]]),
    );
    assert.equal(invoices.find((i) => i.invoice === "1538085")?.paidOn, "2026-12-18");
    assert.equal(invoices.find((i) => i.invoice === "1538925")?.paidOn, null);
  });
});
