import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { reconcile, talkNumberOf } from "./reconcile";

describe("sign-off reconciliation", () => {
  const talks = [{ number: 1, title: "Walking Behind Vehicles" }, { number: 2, title: "Winter Driving" }, { number: 3, title: "Icy Roads" }];
  it("matches when every talk has the same total before and after", () => {
    const r = reconcile(talks, new Map([[1, 8], [2, 9]]), new Map([[1, 8], [2, 9]]));
    expect(r.allMatch).toBe(true);
    expect(r.before).toBe(17);
    expect(r.rows).toHaveLength(2);
  });
  it("flags a talk whose totals differ", () => {
    const r = reconcile(talks, new Map([[1, 8]]), new Map([[1, 7]]));
    expect(r.allMatch).toBe(false);
    expect(r.rows[0].match).toBe(false);
  });
  it("reads the talk number from the earlier reference", () => {
    expect(talkNumberOf("TBT-13")).toBe(13);
  });
});
