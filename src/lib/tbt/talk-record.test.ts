import { describe, it } from "node:test";
import { expect } from "./test-expect";
import { EARLIER_PAGE_GROUP, canPresentTalk, isLiveTalk, sessionKindLabel, signatureMethodLabel, standingSignoffs, stillToSign, talkTimeline } from "./talk-record";

describe("talk record: history brought over from the earlier page", () => {
  const copied = { id: "s1", source: "legacy_paper" as const, group_label: EARLIER_PAGE_GROUP, date_time: "2026-01-06T09:00:00Z", site: null };
  it("names copied sign-offs as the earlier page, not a paper sheet", () => {
    expect(sessionKindLabel(copied)).toBe("Earlier Toolbox Talks page");
    expect(sessionKindLabel({ source: "legacy_paper", group_label: "Paper sign-off sheet" })).toBe("Paper sheet");
    expect(signatureMethodLabel({ method: "paper_entry", signature_svg: "<svg/>" })).toBe("Signed on screen on the earlier page");
    expect(signatureMethodLabel({ method: "paper_entry", signature_svg: null })).toBe("Paper sheet");
  });
  it("shows the original dates and leaves out the copy-day created and published rows", () => {
    const day = "2026-12-02T14:21:19Z";
    const timeline = talkTimeline(
      [
        { event: "created", from_status: null, to_status: "drafting", note: null, created_at: day },
        { event: "version_created", from_status: null, to_status: null, note: "v1 — Copied from the earlier Toolbox Talks page, where it was already published", created_at: day },
        { event: "status_changed", from_status: "drafting", to_status: "published", note: null, created_at: day },
        { event: "translation_status", from_status: null, to_status: "draft", note: "pl", created_at: day },
        { event: "legacy_created", from_status: null, to_status: null, note: null, created_at: "2025-12-03T10:00:00Z" },
      ],
      [copied],
      [{ session_id: "s1", signed_at: "2026-01-06T09:00:00Z" }, { session_id: "s1", signed_at: "2026-01-21T15:53:00Z" }],
    );
    expect(timeline.map(e => e.title)).toEqual(["Added on the earlier Toolbox Talks page", "Signed on the earlier Toolbox Talks page", "Copied into the new section"]);
    expect(timeline[1].detail).toBe("2 sign-offs, 6 Jan 2026 to 21 Jan 2026");
  });
  it("leaves out a sign-off that a later signature replaced", () => {
    const rows = standingSignoffs([
      { id: "a", replaces_signature_id: null, signed_at: "2026-01-01T00:00:00Z" },
      { id: "b", replaces_signature_id: "a", signed_at: "2026-02-01T00:00:00Z" },
    ]);
    expect(rows.map(r => r.id)).toEqual(["b"]);
  });
  it("lists only people in the talk's teams who have not signed the current version", () => {
    const people = [{ id: "d1", user_types: ["driver"] }, { id: "d2", user_types: ["driver"] }, { id: "o1", user_types: ["office"] }];
    const left = stillToSign(people, ["driver", "yard"], [{ user_id: "d1", version_id: "v1" }, { user_id: "d2", version_id: "v0" }], "v1");
    expect(left.map(p => p.id)).toEqual(["d2"]);
  });
});

describe("live talks", () => {
  it("adds a talk as soon as it is approved, and not before", () => {
    expect(isLiveTalk("approved", 0)).toBe(true);
    expect(isLiveTalk("published", 0)).toBe(true);
    expect(isLiveTalk("in_review", 0)).toBe(false);
    expect(isLiveTalk("drafting", 0)).toBe(false);
    expect(isLiveTalk("retired", 3)).toBe(true);
    expect(canPresentTalk("retired")).toBe(false);
  });
});
