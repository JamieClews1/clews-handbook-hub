import { test } from "node:test";
import assert from "node:assert/strict";
import { jobsWithWeightInTonnes } from "./weighbridge-source";

test("Midweigh weights are kilograms and are shown as tonnes; Skiptrak weights are already tonnes", () => {
  const rows = jobsWithWeightInTonnes([
    { job_number: "87553", source: "midweigh", weight_t: 1940 },
    { job_number: "87560", source: "midweigh", weight_t: 1340 },
    { job_number: "52641", source: "skiptrak", weight_t: 4.42 },
    { job_number: "x", source: "midweigh", weight_t: null },
  ]);
  assert.deepEqual(rows.map((r) => r.weight_t), [1.94, 1.34, 4.42, null]);
});
