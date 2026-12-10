import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { RENTAL_CHASE_EMAIL_CC } from "../../supabase/functions/_shared/rental-email-recipients";

describe("Rental email recipients", () => {
  it("copies Sharon and Orders on every rental chase email", () => {
    assert.deepEqual(RENTAL_CHASE_EMAIL_CC, [
      "orders@clewsrecycling.co.uk",
      "sharon@clewsrecycling.co.uk",
    ]);
  });
});
