import assert from "node:assert/strict";

/** Small expect() over node:assert, so these tests run with the project's `bun test` runner. */
export function expect(actual: unknown) {
  const matchers = (negate: boolean) => ({
    toBe: (expected: unknown) => (negate ? assert.notStrictEqual(actual, expected) : assert.strictEqual(actual, expected)),
    toEqual: (expected: unknown) => (negate ? assert.notDeepEqual(actual, expected) : assert.deepEqual(actual, expected)),
    toBeNull: () => (negate ? assert.notStrictEqual(actual, null) : assert.strictEqual(actual, null)),
    toHaveLength: (n: number) => assert.strictEqual((actual as { length: number }).length === n, !negate),
    toMatch: (re: RegExp) => assert.strictEqual(re.test(String(actual)), !negate),
    toHaveProperty: (key: string) => assert.strictEqual(key in (actual as object), !negate),
  });
  return { ...matchers(false), not: matchers(true) };
}
