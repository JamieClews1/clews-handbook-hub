import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { certificateFileName, certificateWeightKg, readSavedSignatory, SIGNATORY_STORAGE_KEY } from "./certificate-of-destruction";

describe("certificateWeightKg", () => {
  it("converts tonnes to whole kilograms", () => {
    assert.equal(certificateWeightKg(1.2345), 1235);
    assert.equal(certificateWeightKg(0.35), 350);
  });
  it("keeps a missing weight missing instead of showing 0 kg", () => {
    assert.equal(certificateWeightKg(null), null);
    assert.equal(certificateWeightKg(undefined), null);
    assert.equal(certificateWeightKg(Number.NaN), null);
  });
});

describe("certificateFileName", () => {
  it("uses ticket number and date", () => {
    assert.equal(certificateFileName("51085", "2026-12-18"), "COD-51085-2026-12-18.pdf");
  });
  it("strips unsafe characters", () => {
    assert.equal(certificateFileName(" WB/123 ", "2026-12-18T10:00:00Z"), "COD-WB-123-2026-12-18.pdf");
    assert.equal(certificateFileName(null, null), "COD-ticket.pdf");
  });
});

describe("readSavedSignatory", () => {
  it("ignores anything that is not an image signature", () => {
    const storage = { getItem: (k: string) => (k === SIGNATORY_STORAGE_KEY ? JSON.stringify({ method: "Shredded", name: "A", position: "B", signature: "javascript:x" }) : null) };
    assert.deepEqual(readSavedSignatory(storage), { method: "Shredded", name: "A", position: "B", signature: null });
  });
  it("returns null for broken data", () => {
    assert.equal(readSavedSignatory({ getItem: () => "{" }), null);
  });
});
