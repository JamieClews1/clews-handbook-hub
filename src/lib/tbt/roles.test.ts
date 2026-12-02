import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tbtCan } from "./roles";

describe("Toolbox Talks permissions", () => {
  it("only an approver or the admin can approve", () => {
    assert.equal(tbtCan(["tbt_author", "tbt_deliverer"], "approve"), false);
    assert.equal(tbtCan(["tbt_approver"], "approve"), true);
    assert.equal(tbtCan(["tbt_admin"], "approve"), true);
  });
  it("only the admin can retire talks or change the writing standard, settings and law watch", () => {
    for (const action of ["retire", "manage_standard", "manage_settings", "manage_law_watch"] as const) {
      assert.equal(tbtCan(["tbt_author", "tbt_approver", "tbt_deliverer", "tbt_translation_reviewer"], action), false);
      assert.equal(tbtCan(["tbt_admin"], action), true);
    }
  });
  it("deliverers run sessions but cannot write talks; authors write but cannot run sessions", () => {
    assert.equal(tbtCan(["tbt_deliverer"], "run_sessions"), true);
    assert.equal(tbtCan(["tbt_deliverer"], "write_talks"), false);
    assert.equal(tbtCan(["tbt_author"], "write_talks"), true);
    assert.equal(tbtCan(["tbt_author"], "run_sessions"), false);
  });
  it("someone with no Toolbox Talks permission cannot open the module", () => {
    assert.equal(tbtCan([], "view_module"), false);
    assert.equal(tbtCan(["tbt_translation_reviewer"], "view_module"), true);
  });
});
