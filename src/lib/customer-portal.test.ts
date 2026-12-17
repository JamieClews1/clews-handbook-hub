import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { customerBookingStatus, poChargeSummary, portalDateRange, portalHasMissingPo, portalMoney, portalTotalTonnes, portalWaste } from "./customer-portal";

describe("customer portal presentation rules", () => {
  it("never shows a PO total when any job lacks its recorded net total", () => {
    const summary = poChargeSummary([{ raw: { "Haulage Cost": 110 } }, { raw: { Cost: 241.8 } }]);
    assert.equal(summary.net, null);
    assert.equal(summary.missing, 1);
    assert.match(summary.label ?? "", /net value confirmed/);
  });

  it("totals the recorded net charges when every job has one", () => {
    assert.equal(poChargeSummary([{ raw: { Cost: 241.8 } }, { raw: { Cost: "514.80" } }]).net, 756.6);
  });

  it("treats blank or TBC order numbers as missing, and an override as given", () => {
    assert.equal(portalHasMissingPo({ order_number_override: null, raw: {} }), true);
    assert.equal(portalHasMissingPo({ order_number_override: null, raw: { "Order No": "TBC" } }), true);
    assert.equal(portalHasMissingPo({ order_number_override: "COV392690", raw: { "Order No": "TBC" } }), false);
  });

  it("names waste in sentence case with its EWC and never says Unknown", () => {
    assert.equal(portalWaste({ waste_description: "Mixed Municipal Waste", ewc: "20 03 01", source: "skiptrak", raw: {} }).label, "Mixed municipal waste (20 03 01)");
    assert.equal(portalWaste({ waste_description: "Unknown", ewc: null, source: "skiptrak", raw: {} }).label, "Waste type to confirm");
  });

  it("formats money with commas, totals to 1 dp and compact date ranges", () => {
    assert.equal(portalMoney(20593.15), "£20,593.15");
    assert.equal(portalTotalTonnes(135.64), "135.6 t");
    assert.equal(portalDateRange("2026-11-16", "2026-12-16"), "16 Nov – 16 Dec 2026");
    assert.equal(portalDateRange("2026-11-30", "2026-11-30"), "30 Nov 2026");
  });

  it("maps booking states to the four customer statuses", () => {
    assert.equal(customerBookingStatus("pending"), "Booked");
    assert.equal(customerBookingStatus("confirmed"), "Date confirmed");
    assert.equal(customerBookingStatus("in_progress"), "On the way");
    assert.equal(customerBookingStatus("completed"), "Done");
  });
});
