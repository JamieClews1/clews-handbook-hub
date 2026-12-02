import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { bankRowFromDraft, draftFromAssistant } from "./bank-draft";

const base = { title: "Winter Driving", audience: ["Drivers"], body_markdown: "## Key points\n\n- Slow down" };

describe("talks saved by a connected assistant", () => {
  it("are stored as drafts, never ready or live", () => {
    const row = bankRowFromDraft(draftFromAssistant(base), "u1");
    assert.equal(row.status, "draft");
    assert.deepEqual(row.suggested_audience, ["driver"]);
    assert.equal(row.created_by, "u1");
  });

  it("are refused without a title or audience", () => {
    assert.ok(draftFromAssistant({ ...base, title: " " }).errors.includes("Title is missing"));
    assert.equal(draftFromAssistant({ ...base, audience: [] }).errors.length, 1);
  });

  it("cannot carry scripts or script links into the bank", () => {
    const talk = draftFromAssistant({ ...base, body_markdown: "<script>alert(1)</script>\n\n[x](javascript:alert(1)) [ok](https://hse.gov.uk)" });
    assert.ok(!talk.body.includes("<script"));
    assert.ok(!talk.body.includes("javascript:"));
    assert.ok(talk.body.includes('href="https://hse.gov.uk"'));
  });
});
