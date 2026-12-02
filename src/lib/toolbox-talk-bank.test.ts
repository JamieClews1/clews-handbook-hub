import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  audienceText, filterBank, parseBankJson, parseTalkMarkdown, recentDeliveryWarning, signOffCount,
  suggestedTalks, usageLabel, withSiteNotes, type BankTalk,
} from "./toolbox-talk-bank";

const SAMPLE = `---
title: Early Morning Starts in the Dark – Drivers
category: Weather & Seasonal
audience: Drivers
duration: 15
season: Winter
mandatory: true
source_ref: (optional)
summary: One or two lines
---
## Why we are talking about this
Dark mornings.
## Key points
- Lights on
## Discussion questions
Any near misses?
## Actions / what we expect
Check your lights.`;

const bank = (id: string, extra: Partial<BankTalk> = {}): BankTalk => ({
  id, title: id, summary: "", body: "<p>x</p>", category: "Other", suggested_audience: ["driver"], duration_minutes: 10,
  season: "All year", default_mandatory: false, source: null, source_ref: null, status: "ready", times_used: 0,
  last_used_at: null, created_at: "2026-11-01T00:00:00Z", ...extra,
});
const noFilter = { q: "", category: "", audience: "", season: "", duration: "", usage: "", showArchived: false };

describe("toolbox talk bank", () => {
  it("reads a talk written in the agreed layout", () => {
    const t = parseTalkMarkdown(SAMPLE);
    assert.equal(t.title, "Early Morning Starts in the Dark – Drivers");
    assert.equal(t.category, "Weather & Seasonal");
    assert.deepEqual(t.suggested_audience, ["driver"]);
    assert.equal(t.duration_minutes, 15);
    assert.equal(t.season, "Winter");
    assert.equal(t.default_mandatory, true);
    assert.equal(t.source_ref, "");
    assert.equal(t.sections.length, 4);
    assert.deepEqual(t.errors, []);
    assert.deepEqual(t.warnings, []);
    assert.match(t.body, /<h2>Key points<\/h2>/);
  });

  it("treats a missing title or audience as an error", () => {
    const t = parseTalkMarkdown("---\ncategory: PPE\n---\n## Key points\nWear it.");
    assert.equal(t.errors.length, 2);
    const rows = parseBankJson(JSON.stringify([{ title: "A", audience: ["Drivers", "Yard"], body: "## Key points\nx" }, { body: "x" }]));
    assert.deepEqual(rows[0].errors, []);
    assert.deepEqual(rows[0].suggested_audience, ["driver", "yard"]);
    assert.equal(rows[1].errors.length, 2);
  });

  it("suggests up to four talks for the season not used in the last 12 months", () => {
    const talks = [
      bank("w1", { season: "Winter" }), bank("w2", { season: "Winter", last_used_at: "2026-11-18", times_used: 1 }),
      bank("w3", { season: "Winter", last_used_at: "2025-11-18", times_used: 1 }), bank("s1", { season: "Summer" }),
      bank("w4", { season: "Winter", status: "archived" }), bank("w5", { season: "Winter" }), bank("w6", { season: "Winter" }), bank("w7", { season: "Winter" }),
    ];
    const out = suggestedTalks(talks, "2026-12-02").map((t) => t.id);
    assert.equal(out.length, 4);
    assert.ok(!out.includes("w2") && !out.includes("s1") && !out.includes("w4"));
  });

  it("hides archived talks unless asked and filters by usage", () => {
    const talks = [bank("a"), bank("b", { status: "archived" }), bank("c", { times_used: 2, last_used_at: "2026-11-18" })];
    assert.deepEqual(filterBank(talks, noFilter, "2026-12-02").map((t) => t.id), ["a", "c"]);
    assert.deepEqual(filterBank(talks, { ...noFilter, showArchived: true }, "2026-12-02").length, 3);
    assert.deepEqual(filterBank(talks, { ...noFilter, usage: "never" }, "2026-12-02").map((t) => t.id), ["a"]);
    assert.deepEqual(filterBank(talks, { ...noFilter, usage: "recent" }, "2026-12-02").map((t) => t.id), ["c"]);
    assert.equal(usageLabel(talks[0]), "Never used");
    assert.equal(usageLabel(talks[2]), "Used 2× · last 18/11/2026");
  });

  it("warns when the same talk was published in the last 90 days", () => {
    const t = bank("x", { times_used: 1, last_used_at: "2026-11-18" });
    const uses = [{ id: "l", reference_code: "TBT-11", template_id: "x", created_date: "2026-11-18" }];
    assert.equal(recentDeliveryWarning(t, uses, "2026-12-02"), "This talk was delivered as TBT-11 on 18/11/2026. Publish again?");
    assert.equal(recentDeliveryWarning(t, uses, "2027-03-01"), null);
    assert.equal(recentDeliveryWarning(bank("y"), uses, "2026-12-02"), null);
    assert.match(recentDeliveryWarning(t, uses, "2026-11-01") ?? "", /already scheduled as TBT-11 for 18\/11\/2026/);
  });

  it("counts each person asked to sign once", () => {
    const staff = [
      { id: "1", user_types: ["driver"] }, { id: "2", user_types: ["driver", "yard"] },
      { id: "3", user_types: ["yard"] }, { id: "4", user_types: ["office"] },
    ];
    assert.equal(signOffCount(staff, ["driver", "yard"]), 3);
    assert.equal(signOffCount(staff, ["yard"], ["4"]), 3);
    assert.equal(audienceText(["driver", "yard"]), "Drivers & Yard");
  });

  it("adds site notes to the live copy only when given", () => {
    assert.equal(withSiteNotes("<p>a</p>", "  "), "<p>a</p>");
    assert.equal(withSiteNotes("<p>a</p>", "Bay 3 <closed>"), "<p>a</p><h2>Site notes</h2><p>Bay 3 &lt;closed&gt;</p>");
  });
});
