import { describe, it } from "node:test";
import { strict as assert } from "node:assert";
import { massSignOffBackPath, TBT_DASHBOARD_PATH } from "./routes";

describe("Toolbox Talk return navigation", () => {
  it("returns Toolbox Talk mass sign-off to the Toolbox Talk Dashboard", () => {
    assert.equal(massSignOffBackPath("toolbox"), "/toolbox-talks/dashboard");
    assert.equal(TBT_DASHBOARD_PATH, "/toolbox-talks/dashboard");
  });
  it("preserves other documents' portal return destination", () => {
    assert.equal(massSignOffBackPath("rams"), "/portal");
    assert.equal(massSignOffBackPath("induction"), "/portal");
  });
});