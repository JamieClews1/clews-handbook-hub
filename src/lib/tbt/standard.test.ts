import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { closestTalks, standardRows, validStandard } from "./standard";

describe("writing standard versions", () => {
  it("refuses a version with no section rules or with a blank row", () => {
    expect(validStandard([], [])).toMatch(/at least one/);
    expect(validStandard([{ name: "Key messages", rule: "" }], [])).toMatch(/name and a rule/);
    expect(validStandard([{ name: "Key messages", rule: "Exactly 5" }], [{ name: "No repeats", rule: "Check first" }])).toBeNull();
  });
  it("reads rows saved with either name or section", () => {
    expect(standardRows([{ order: 1, name: "Title", rule: "x" }, { section: "Footer", rule: "y" }, null])).toEqual([
      { name: "Title", rule: "x" }, { name: "Footer", rule: "y" },
    ]);
  });
});

describe("no repeats", () => {
  it("lists the closest existing talks and ignores unrelated ones", () => {
    const others = [
      { id: "a", title: "Winter Driving & Reduced Visibility" },
      { id: "b", title: "Daily Tyre Checks" },
      { id: "c", title: "Icy Roads, Black Ice & Skidding" },
    ];
    expect(closestTalks("Winter driving on icy roads", others).map(t => t.id)).toEqual(["a", "c"]);
    expect(closestTalks("Asbestos awareness", others)).toEqual([]);
  });
});
