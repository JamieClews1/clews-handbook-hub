import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  driverContainerLabel,
  driverJobType,
  driverPalette,
  driverStatusLabel,
  driverStopState,
  formatDriverWeight,
  groupDriverStops,
} from "./driver-jobs";

describe("Driver job presentation", () => {
  it("uses the schedule palette for each movement", () => {
    assert.equal(driverPalette({ job_type: "delivery" }), "delivery");
    assert.equal(driverPalette({ job_type: "exchange" }), "exchange");
    assert.equal(driverPalette({ job_type: "collection" }), "collect");
    assert.equal(driverPalette({ movement_type: "Collect" }), "collect");
  });

  it("groups jobs at the same site and keeps separate sites apart", () => {
    const stops = groupDriverStops([
      { source: "routeone", job: { id: "1", site_name: "Evri", site_postcode: "CV23 0XE", job_type: "exchange", status: "assigned" } },
      { source: "routeone", job: { id: "2", site_name: "Evri", site_postcode: "CV230XE", job_type: "exchange", status: "assigned" } },
      { source: "routeone", job: { id: "3", site_name: "Other", site_postcode: "CV23 0XE", job_type: "collection", status: "assigned" } },
    ]);
    assert.equal(stops.length, 2);
    assert.equal(stops[0].entries.length, 2);
    assert.equal(stops[0].summary, "2 exchanges");
    assert.equal(stops[1].site, "Other");
  });

  it("puts completed stops after active stops", () => {
    const stops = groupDriverStops([
      { source: "routeone", job: { id: "done", site_name: "Done", job_type: "delivery", status: "completed" } },
      { source: "routeone", job: { id: "next", site_name: "Next", job_type: "collection", status: "assigned" } },
    ]);
    assert.deepEqual(stops.map((stop) => stop.site), ["Next", "Done"]);
    assert.equal(driverStopState(stops[1]), "done");
    assert.equal(driverStatusLabel(driverStopState(stops[0])), "To do");
  });

  it("uses the recorded movement for imported jobs", () => {
    assert.equal(driverJobType({ movement_type: "Swap" }), "exchange");
    assert.equal(driverJobType({ movement_type: "Removal" }), "collection");
  });

  it("does not repeat a container size already present in its name", () => {
    assert.equal(driverContainerLabel({ container_type: "35 yd RoRo", container_size: "35 yd" }), "35 yd RoRo");
    assert.equal(driverContainerLabel({ container_type: "RoRo", container_size: "35 yd" }), "RoRo · 35 yd");
  });

  it("keeps the ticket weight exact and adds a space before tonnes", () => {
    assert.equal(formatDriverWeight(0.74), "0.74 t");
    assert.equal(formatDriverWeight("4.70"), "4.70 t");
    assert.equal(formatDriverWeight(null), "");
  });
});
