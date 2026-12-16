import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildHistoricalInvoicePdf, companyLetterheadLines, invoiceCustomerDetails } from "./historical-invoice-pdf";

const company = {
  company_name: "Clews Recycling Ltd",
  operational_address: "Unit 17, Hunters Lane, Rugby, Warwickshire, CV21 1EA",
  registered_address: "10 Ashleigh Close, Barby, Rugby, CV23 8UG",
  telephone: "01788 541549",
  email: "Accounts@clewsrecycling.co.uk",
  vat_number: "747-3166-19",
  company_registration_number: "3856771",
  bank_account_number: "12345678",
};
const job = (job_number: string, order_no: string | null, site = "Evri limited") =>
  ({
    id: job_number,
    source: "skiptrak",
    job_number,
    job_date: "2026-11-16",
    customer: "SUEZ RECYCLING",
    account_code: "SUE01",
    site,
    order_no,
    net: 100,
    weight_t: 1.78,
    haulage: 20,
    waste: 75,
    added: 5,
    weighbridge_tickets: [job_number === "52642" ? "87517" : "87521"],
  }) as any;

describe("invoice company and customer details", () => {
  it("prints the company's usual details and never its bank details", () => {
    const lines = companyLetterheadLines(company, true);
    assert.deepEqual(lines, [
      "Clews Recycling Ltd",
      "Unit 17, Hunters Lane, Rugby, Warwickshire, CV21 1EA",
      "Registered office: 10 Ashleigh Close, Barby, Rugby, CV23 8UG",
      "Tel: 01788 541549",
      "Accounts@clewsrecycling.co.uk",
      "VAT No: 747-3166-19",
      "Company No: 3856771",
    ]);
    assert.ok(!lines.join(" ").includes("12345678"));
  });

  it("names the customer account first, then the name, account and sites recorded on the jobs", () => {
    const d = invoiceCustomerDetails([job("1", "PO1"), job("2", "PO2", "Yard B")], "Suez Recycling & Recovery UK");
    assert.deepEqual(d.customers, ["Suez Recycling & Recovery UK", "SUEZ RECYCLING"]);
    assert.deepEqual(d.accounts, ["SUE01"]);
    assert.deepEqual(d.sites, ["Evri limited", "Yard B"]);
    assert.deepEqual(invoiceCustomerDetails([job("1", "PO1")], "suez recycling").customers, ["suez recycling"]);
  });

  it("shows every customer order number and the customer on the invoice", () => {
    const doc = buildHistoricalInvoicePdf("1540508", [job("52642", "COV392220"), job("52643", "COV392417")], company, null, "customer", "Suez UK");
    const text = JSON.stringify((doc as any).internal.pages);
    for (const expected of ["Customer order numbers", "COV392220, COV392417", "Suez UK", "Site: Evri limited", "Registered office"]) {
      assert.ok(text.includes(expected), expected);
    }
  });

  it("uses JOB, WB and PO/Order columns and prints each charge value", () => {
    const doc = buildHistoricalInvoicePdf("1540508", [job("52642", "COV392220")], company, null, "customer", "Suez UK");
    const text = JSON.stringify((doc as any).internal.pages);
    for (const expected of ["JOB 52642", "PO/Order", "COV392220", "1.780 t", "WB 87517 · £42.13/t", "Haulage", "Cost of waste", "Added items", "£20.00", "£75.00", "£5.00"]) {
      assert.ok(text.includes(expected), expected);
    }
    assert.ok(!text.includes("ST 52642"));
    assert.ok(!text.includes("Weighbridge ticket 87517"));
    assert.ok(!text.includes("Order: COV392220"));
  });
});
