import { describe, it, test } from "node:test";
import assert from "node:assert/strict";
import { keepCorrectedWaste, mergeUploadedRaw, withUploadedOrderNumber, withUnpricedMidweighCost, rowNeedsWrite } from "./upload-diff";

describe("rowNeedsWrite", () => {
  const stored = {
    id: "x",
    job_number: "51399",
    source: "skiptrak",
    weight_t: 3.22,
    customer: "Papilo",
    site: null,
    raw: { Ticket: "51399", Price: "120.00", Customer: "Papilo" },
    updated_at: "2026-10-23T10:00:00Z",
  };

  it("skips a re-uploaded row that has not changed", () => {
    assert.equal(
      rowNeedsWrite(
        { job_number: "51399", source: "skiptrak", weight_t: 3.22, customer: "Papilo", site: undefined, raw: { Customer: "Papilo", Ticket: "51399", Price: "120.00" } },
        stored,
      ),
      false,
    );
  });

  it("writes a row whose weight changed", () => {
    assert.equal(rowNeedsWrite({ job_number: "51399", source: "skiptrak", weight_t: 3.5, raw: stored.raw }, stored), true);
  });

  it("writes a row whose spreadsheet values changed", () => {
    assert.equal(rowNeedsWrite({ job_number: "51399", raw: { ...stored.raw, Price: "150.00" } }, stored), true);
  });

  it("writes a brand new row", () => {
    assert.equal(rowNeedsWrite({ job_number: "60000", source: "skiptrak", raw: {} }, undefined), true);
  });
});

test("a portal-corrected EWC survives re-uploading the old export", () => {
  const incoming = { job_number: "44484", ewc: "17 01 06", waste_description: "Cement Bonded Asbestos", weight_t: 1.2 };
  const existing = { job_number: "44484", ewc: "17 06 05*", waste_description: "Asbestos (Cement-Bonded)", weight_t: 1.2, waste_corrected_at: "2026-11-13T10:30:00Z" };
  const merged = keepCorrectedWaste(incoming, existing);
  assert.equal(merged.ewc, "17 06 05*");
  assert.equal(merged.waste_description, "Asbestos (Cement-Bonded)");
  assert.equal(rowNeedsWrite(merged, existing), false);
});

test("uncorrected jobs still take the export's EWC", () => {
  const merged = keepCorrectedWaste({ ewc: "20 03 01", waste_description: "Mixed Municipal Waste" }, { ewc: "17 09 04", waste_description: "x", waste_corrected_at: null });
  assert.equal(merged.ewc, "20 03 01");
});

describe("mergeUploadedRaw", () => {
  const stored = { Ticket: 52642, Cost: 462.05, "Order No": "COV392220", "Haulage Cost": 110 };

  it("keeps charges and order numbers when the uploaded file has no such columns", () => {
    const merged = mergeUploadedRaw(stored, { Ticket: 52642, "Haulage Cost": 110, Area: "RUG" });
    assert.equal(merged.Cost, 462.05);
    assert.equal(merged["Order No"], "COV392220");
    assert.equal(merged.Area, "RUG");
  });
  it("takes the file's value, blank included, for columns the file carries", () => {
    const merged = mergeUploadedRaw(stored, { Ticket: 52642, Cost: 500, "Order No": null });
    assert.equal(merged.Cost, 500);
    assert.equal(merged["Order No"], null);
  });
  it("uses the uploaded row for a new job", () => {
    assert.deepEqual(mergeUploadedRaw(undefined, { Ticket: 1 }), { Ticket: 1 });
  });
});

describe("withUploadedOrderNumber", () => {
  it("stores Midweigh's Order/PO column as the order number", () => {
    const row = withUploadedOrderNumber({ Ticket: 88034, "Order/PO": "285/U06072" });
    assert.equal(row["Order No"], "285/U06072");
    assert.equal(row["Order/PO"], "285/U06072");
  });
  it("keeps number-only orders as text and blanks as no order number", () => {
    assert.equal(withUploadedOrderNumber({ Ticket: 88039, "Order/PO": 13767 })["Order No"], "13767");
    assert.equal(withUploadedOrderNumber({ Ticket: 88036, "Order/PO": "  " })["Order No"], null);
    assert.equal(withUploadedOrderNumber({ Ticket: 88036, "Order/PO": null })["Order No"], null);
  });
  it("leaves rows without the column, or with their own order number, alone", () => {
    assert.deepEqual(withUploadedOrderNumber({ Ticket: 1, Cost: 5 }), { Ticket: 1, Cost: 5 });
    assert.equal(withUploadedOrderNumber({ Ticket: 1, "Order No": "A1", "Order/PO": "B2" })["Order No"], "A1");
  });
  it("stores Skiptrak's Order mo column as the order number, replacing an older stored one", () => {
    const row = withUploadedOrderNumber({ Ticket: 53175, "Order mo": "COV393222" });
    assert.equal(row["Order No"], "COV393222");
    assert.equal(mergeUploadedRaw({ Ticket: 52343, "Order No": "TBC" }, withUploadedOrderNumber({ Ticket: 52343, "Order mo": "PO100268202" }))["Order No"], "PO100268202");
  });
  it("a file without the column keeps the order number already stored", () => {
    const stored = withUploadedOrderNumber({ Ticket: 88034, "Order/PO": "285/U06072" });
    assert.equal(mergeUploadedRaw(stored, withUploadedOrderNumber({ Ticket: 88034, Cost: 198.9 }))["Order No"], "285/U06072");
  });
});

describe("withUnpricedMidweighCost", () => {
  it("keeps an unpriced ticket blank when the export writes 0", () => {
    assert.equal(withUnpricedMidweighCost({ Ticket: 88037, Cost: 0 }).Cost, null);
    assert.equal(withUnpricedMidweighCost({ Ticket: 88037, Cost: "0.00" }).Cost, null);
    assert.equal(rowNeedsWrite({ raw: withUnpricedMidweighCost({ Ticket: 88037, Cost: 0 }) }, { raw: { Ticket: 88037, Cost: null } }), false);
  });
  it("leaves real charges alone", () => {
    assert.equal(withUnpricedMidweighCost({ Ticket: 88034, Cost: 198.9 }).Cost, 198.9);
  });
});
