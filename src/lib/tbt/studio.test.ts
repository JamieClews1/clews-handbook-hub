import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { studioChecks, validTalkTitle } from "./studio";
const version = {
  why: "Protect people in the yard.",
  key_hazards: Array.from({ length: 5 }, (_, i) => `Hazard ${i}`),
  expectations: { shared: ["Stop before reversing"] },
  key_messages: ["1", "2", "3", "4", "5"],
  discussion_questions: ["1", "2", "3", "4", "5"],
};
describe("Talk studio house rules", () => {
  it("requires exactly five non-empty key messages", () => {
    assert.equal(
      studioChecks(version).find((c) => c.key === "key_messages")?.pass,
      true,
    );
    assert.equal(
      studioChecks({ ...version, key_messages: ["1", "2", "3", "4", ""] }).find(
        (c) => c.key === "key_messages",
      )?.pass,
      false,
    );
    assert.equal(
      studioChecks({
        ...version,
        key_messages: ["1", "2", "3", "4", "5", "6"],
      }).find((c) => c.key === "key_messages")?.pass,
      false,
    );
  });
  it("requires exactly five discussion questions", () => {
    assert.equal(
      studioChecks({
        ...version,
        discussion_questions: ["1", "2", "3", "4"],
      }).find((c) => c.key === "discussion_questions")?.pass,
      false,
    );
    assert.equal(
      studioChecks(version).find((c) => c.key === "discussion_questions")?.pass,
      true,
    );
  });
  it("allows five to seven hazards", () => {
    assert.equal(studioChecks(version)[1].pass, true);
    assert.equal(
      studioChecks({ ...version, key_hazards: ["1", "2", "3", "4"] })[1].pass,
      false,
    );
    assert.equal(
      studioChecks({ ...version, key_hazards: Array(8).fill("hazard") })[1]
        .pass,
      false,
    );
  });
  it("keeps TBT numbers out of titles", () => {
    assert.equal(validTalkTitle("TBT-38 Load security"), false);
    assert.equal(validTalkTitle("Load security"), true);
    assert.equal(validTalkTitle(" "), false);
  });
});
