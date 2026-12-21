import { it } from "node:test";
import assert from "node:assert/strict";
import { describePasswordError, validatePasswordChange } from "./customer-password";

it("the current password is required", () => {
  assert.equal(validatePasswordChange("", "NewPassword1", "NewPassword1")?.field, "current");
});
it("a new password shorter than 8 characters is refused", () => {
  assert.equal(validatePasswordChange("old-pass", "1234567", "1234567")?.field, "next");
  assert.equal(validatePasswordChange("old-pass", "12345678", "12345678"), null);
});
it("the new password cannot repeat the current one", () => {
  assert.equal(validatePasswordChange("same-pass-1", "same-pass-1", "same-pass-1")?.field, "next");
});
it("the two new passwords must match", () => {
  assert.equal(validatePasswordChange("old-pass", "NewPassword1", "NewPassword2")?.field, "confirm");
});
it("a wrong current password is reported against the current password box", () => {
  const p = describePasswordError({ code: "invalid_credentials", status: 400, message: "Invalid login credentials" }, "verify");
  assert.equal(p.field, "current");
  assert.match(p.message, /isn't your current password/);
});
it("a leaked or weak password is reported against the new password box", () => {
  assert.equal(describePasswordError({ code: "weak_password", status: 422, message: "Password is known to be weak and easy to guess, please choose a different one." }, "update").field, "next");
  assert.equal(describePasswordError({ code: "same_password", status: 422, message: "New password should be different from the old password." }, "update").field, "next");
});
it("a dropped connection while checking says nothing was changed", () => {
  assert.match(describePasswordError({ message: "Password check timed out" }, "verify").message, /has not been changed/);
});
