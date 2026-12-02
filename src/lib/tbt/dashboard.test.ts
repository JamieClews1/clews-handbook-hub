import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { lawSuggestion, thisWeeksTalk } from "./dashboard";

const idea = (code: string, talk_id: string | null) => ({ id: code, code, topic: code, talk_id, audience: "drivers" });
const law = (title: string, verification: string, codes: string[]) => ({ id: title, title, effective: null, verification, linked_idea_codes: codes, last_checked: null });

describe("Claude suggestion on the dashboard", () => {
  it("shows only for a law item marked check with an unwritten linked idea", () => {
    expect(lawSuggestion([law("Tracking", "check", ["Y14"])], [idea("Y14", null)])?.law.title).toBe("Tracking");
  });
  it("is hidden when the item is confirmed or its ideas are written", () => {
    expect(lawSuggestion([law("Tracking", "confirmed", ["Y14"])], [idea("Y14", null)])).toBeNull();
    expect(lawSuggestion([law("Tracking", "check", ["Y14"])], [idea("Y14", "talk-1")])).toBeNull();
    expect(lawSuggestion([law("Tracking", "check", [])], [idea("Y14", null)])).toBeNull();
  });
});

describe("Run this week's talk", () => {
  const talks = [{ id: "a", current_version_id: "v" }, { id: "b", current_version_id: "v" }, { id: "c", current_version_id: null }];
  it("picks the talk planned for the current week", () => {
    expect(thisWeeksTalk([{ week: 49, talk_id: "a" }, { week: 50, talk_id: "b" }], talks, 50)?.id).toBe("b");
  });
  it("never offers an unwritten talk", () => {
    expect(thisWeeksTalk([{ week: 50, talk_id: "c" }, { week: 50, talk_id: null }], talks, 50)).toBeNull();
  });
});
