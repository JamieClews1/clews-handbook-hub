import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { CUSTOMER_SHARED_FILE_MAX_BYTES, formatSharedFileSize, sharedFilePath, validateSharedFile } from "./customer-shared-files";

describe("customer shared files", () => {
  it("accepts a named, non-empty file within the storage limit", () => {
    assert.equal(validateSharedFile({ name: "report.pdf", size: 1024 }), null);
  });

  it("rejects empty and oversized files", () => {
    assert.equal(validateSharedFile({ name: "empty.pdf", size: 0 }), "That file is empty.");
    assert.equal(validateSharedFile({ name: "large.pdf", size: CUSTOMER_SHARED_FILE_MAX_BYTES + 1 }), "Please choose a file smaller than 50 MB.");
  });

  it("keeps each stored file inside its customer's folder", () => {
    const customerId = "a630ddca-a616-4ae7-9747-234994a09a87";
    const path = sharedFilePath(customerId, "Suez report / final.pdf");
    assert.equal(path.startsWith(`${customerId}/`), true);
    assert.equal(path.endsWith("-Suez_report_final.pdf"), true);
    assert.equal(path.slice(customerId.length + 1).includes("/"), false);
  });

  it("shows file sizes in readable units", () => {
    assert.equal(formatSharedFileSize(512), "512 B");
    assert.equal(formatSharedFileSize(1536), "1.5 KB");
    assert.equal(formatSharedFileSize(22 * 1024 * 1024), "22.0 MB");
  });
});
