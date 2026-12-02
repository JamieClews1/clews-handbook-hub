import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { approvalBlockedByFacts, changedSections, sourceList } from "./suggestions";

describe("fact checks before approval", () => {
  const unverified = [{ claim: "Fine was £2.5m", label: "HSE press release", url: null, verified: false }];
  it("blocks approval while a fact is unverified, unless the approver adds a note", () => {
    expect(approvalBlockedByFacts(unverified, "")).toBe(true);
    expect(approvalBlockedByFacts(unverified, "  ")).toBe(true);
    expect(approvalBlockedByFacts(unverified, "Accepted: checked with our adviser")).toBe(false);
  });
  it("allows approval when every fact has a source", () => {
    expect(approvalBlockedByFacts([{ claim: "x", label: "HSE", url: "https://www.hse.gov.uk/x", verified: true }], "")).toBe(false);
  });
  it("never counts a claim without a web address as verified", () => {
    expect(sourceList([{ claim: "x", label: "y", url: null, verified: true }])[0].verified).toBe(false);
  });
});

describe("Claude suggestions", () => {
  it("shows only the sections that would change", () => {
    const current = { why: "Old intro", key_messages: ["a", "b"] };
    const diff = changedSections(current, { why: "New intro", key_messages: ["a", "b"] });
    expect(diff).toEqual([{ key: "why", label: "Why we are talking about this", before: "Old intro", after: "New intro" }]);
  });
});
