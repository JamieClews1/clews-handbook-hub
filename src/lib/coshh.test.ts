import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { addMonths, briefing, coshhStats, missingFields, nextReference, nextReviewDate, parseCoshhRows, registerBadge, reviewState, type CoshhAssessment } from "./coshh";

const base: CoshhAssessment = {
  id: "a", reference_code: "COSHH-03", substance: "Diesel", status: "assessed", sort_order: 1, manufacturer: null, description: null, emergency_phone: null,
  location: null, activity: null, process_description: null, persons_at_risk: [], hazard_classes: ["Flammable"], routes_of_exposure: "Skin", exposure_limits: null,
  risks_to_health: null, control_measures: null, ppe: [], first_aid: null, storage_handling: null, disposal: null, fire_fighting: null, exposure_controlled: true,
  risk_rating: "low", assessed_on: "2026-01-10", review_due: "2027-01-10", assessor: "Jamie Clews", version: null, linked_rams: null, review_note: null,
  source_substance: null, implied_by: null, user_types: ["driver", "yard"], sds_path: null, sds_name: null,
};

describe("COSHH register rules", () => {
  it("sets the next review 12 months after the assessment", () => {
    assert.equal(nextReviewDate("2026-12-02"), "2027-12-02");
    assert.equal(addMonths("2024-02-29", 12), "2025-02-28");
  });
  it("is overdue the day after the review date, and due soon within 30 days", () => {
    assert.equal(reviewState({ status: "assessed", review_due: "2021-09-07" }, "2026-12-02"), "overdue");
    assert.equal(reviewState({ status: "assessed", review_due: "2026-12-02" }, "2026-12-02"), "due_soon");
    assert.equal(reviewState({ status: "assessed", review_due: "2027-01-01" }, "2026-12-02"), "due_soon");
    assert.equal(reviewState({ status: "assessed", review_due: "2027-01-02" }, "2026-12-02"), "current");
    assert.equal(reviewState({ status: "assessed", review_due: null }, "2026-12-02"), "overdue");
    assert.equal(reviewState({ status: "not_assessed", review_due: null }, "2026-12-02"), "none");
  });
  it("lists the blanks that make an assessment incomplete", () => {
    assert.deepEqual(missingFields(base), []);
    assert.deepEqual(missingFields({ ...base, hazard_classes: [], routes_of_exposure: null, exposure_controlled: null, risk_rating: null, assessor: null }),
      ["classification", "route of exposure", "“adequately controlled” answer", "risk rating after controls", "assessor"]);
    assert.deepEqual(missingFields({ ...base, exposure_controlled: false }), []);
  });
  it("badges duplicates and not-assessed substances separately from overdue reviews", () => {
    assert.equal(registerBadge({ ...base, status: "duplicate", review_due: "2020-07-08" }, "2026-12-02").label, "Duplicate");
    assert.equal(registerBadge({ ...base, status: "not_assessed" }, "2026-12-02").label, "Not assessed");
    assert.equal(registerBadge({ ...base, review_due: "2020-07-08" }, "2026-12-02").label, "Overdue");
  });
  it("counts overdue and incomplete only among real assessments", () => {
    const list = [
      { ...base, id: "1", review_due: "2020-07-08", risk_rating: null },
      { ...base, id: "2", review_due: "2021-09-07" },
      { ...base, id: "3", status: "duplicate", review_due: "2020-07-08", risk_rating: null },
      { ...base, id: "4", status: "not_assessed", review_due: null },
    ];
    const s = coshhStats(list, "2026-12-02");
    assert.deepEqual([s.assessed, s.overdue, s.incomplete, s.notAssessed, s.duplicates], [2, 2, 1, 1, 1]);
    assert.equal(s.oldestReview, "2020-07-08");
    assert.equal(s.newestReview, "2021-09-07");
  });
  it("numbers the next assessment after the highest reference", () => {
    assert.equal(nextReference([{ reference_code: "COSHH-05" }, { reference_code: null }, { reference_code: "COSHH-02" }]), "COSHH-06");
  });
  it("only counts sign-offs from current staff in the assigned teams made since the last assessment", () => {
    const staff = [
      { id: "d1", full_name: "Driver", user_types: ["driver"] },
      { id: "y1", full_name: "Yard", user_types: ["yard"] },
      { id: "o1", full_name: "Office", user_types: ["office"] },
      { id: "gone", full_name: "Left", user_types: ["yard"], left_at: "2026-03-01" },
    ];
    const b = briefing(base, staff, [
      { assessment_id: "a", user_id: "d1", signed_at: "2026-02-01T09:00:00Z" },
      { assessment_id: "a", user_id: "y1", signed_at: "2025-06-01T09:00:00Z" },
      { assessment_id: "a", user_id: "o1", signed_at: "2026-02-01T09:00:00Z" },
    ]);
    assert.deepEqual([b.required, b.signed, b.percent], [2, 1, 50]);
  });
  it("reads a Word COSHH form into fields", () => {
    const f = parseCoshhRows([
      ["logo", "COSHH Assessment", "Date:", "07/09/20"], ["logo", "COSHH Assessment", "Review Date:", "07/09/21"],
      ["Substance used:", "Diesel"], ["Workplace Exposure Limits (WELs) please indicate n/a where not applicable"], ["n/a"],
      ["Personal Protective Equipment"], ["Chemical resistant Visor.", "Nitrile gloves"], ["Ventilation"], ["First Aid Measures"], ["Rinse with water."],
    ]);
    assert.equal(f.substance, "Diesel");
    assert.equal(f.assessed_on, "2020-09-07");
    assert.equal(f.review_due, "2021-09-07");
    assert.equal(f.exposure_limits, null);
    assert.deepEqual(f.ppe, ["Chemical resistant Visor", "Nitrile gloves"]);
    assert.equal(f.first_aid, "Rinse with water.");
  });
});
