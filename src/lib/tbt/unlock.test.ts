import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  canUnlockLiveTalk,
  draftFromApprovedVersion,
  nextVersionNumber,
} from "./unlock";
import { expectations, type TbtVersion } from "./studio";

const approvedVersion: TbtVersion = {
  id: "version-1",
  talk_id: "talk-1",
  version_no: 2,
  why: "Keep pedestrians clear of reversing vehicles.",
  key_hazards: ["Reversing", "Blind spots", "Pedestrians", "Noise", "Poor visibility"],
  expectations: {
    shared: ["Use a banksman"],
    drivers: ["Stop if you lose sight of the banksman"],
    yard: ["Wear hi-vis"],
    emergency_steps: ["Stop the vehicle"],
  },
  key_messages: ["One", "Two", "Three", "Four", "Five"],
  discussion_questions: ["One?", "Two?", "Three?", "Four?", "Five?"],
  sources: [],
  standard_check: null,
  author_type: "human",
  ai_run_id: null,
  approved_at: "2026-12-03T12:00:00Z",
  approved_by: "manager-1",
  unverified_accepted_note: null,
  change_note: "Original approved wording",
  created_at: "2026-12-01T12:00:00Z",
  created_by: "author-1",
  updated_at: "2026-12-03T12:00:00Z",
  updated_by: "manager-1",
};

describe("Unlocking a live Toolbox Talk", () => {
  it("allows only the current approved version of a live talk to unlock", () => {
    assert.equal(
      canUnlockLiveTalk(
        { status: "published", current_version_id: "version-1" },
        approvedVersion,
      ),
      true,
    );
    assert.equal(
      canUnlockLiveTalk(
        { status: "drafting", current_version_id: "version-1" },
        approvedVersion,
      ),
      false,
    );
    assert.equal(
      canUnlockLiveTalk(
        { status: "published", current_version_id: "version-1" },
        { ...approvedVersion, approved_at: null },
      ),
      false,
    );
    assert.equal(
      canUnlockLiveTalk(
        { status: "published", current_version_id: "version-2" },
        approvedVersion,
      ),
      false,
    );
  });

  it("creates the next draft version without changing the approved version", () => {
    const originalExpectations = structuredClone(approvedVersion.expectations);
    const draft = draftFromApprovedVersion(approvedVersion, 3);

    assert.equal(draft.version_no, 3);
    assert.equal(draft.talk_id, "talk-1");
    assert.equal(draft.why, approvedVersion.why);
    assert.deepEqual(expectations(draft.expectations ?? null), expectations(originalExpectations));
    assert.equal("approved_at" in draft, false);
    assert.equal("approved_by" in draft, false);
    assert.equal(approvedVersion.approved_at, "2026-12-03T12:00:00Z");
    assert.equal(approvedVersion.change_note, "Original approved wording");
    assert.match(draft.change_note ?? "", /approved v2/);
    assert.match(draft.change_note ?? "", /signatures preserved/);
  });

  it("uses the highest existing version number, not the current version number", () => {
    assert.equal(nextVersionNumber([{ version_no: 1 }, { version_no: 4 }, { version_no: 2 }]), 5);
  });
});
