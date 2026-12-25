import assert from "node:assert/strict";
import { test } from "node:test";
import { splitOf } from "../lib/viva.ts";

const base = { line: 2, before: "if a > b:", mutantSource: "def f(a, b):\n    if a >= b:\n        return a\n    return b" };
const split = (why) => splitOf({ ...base, why: { line: null, vars: [], ...why } });

test("draws the split from the recorded runs, and nothing when there is none", () => {
  assert.deepEqual(split({ step: 3, text: "The runs match until step 3. Then the original goes to line 4 but the changed version goes to line 3." }), { step: 3, original: { line: 4, code: "return b" }, changed: { line: 3, code: "return a" } });
  assert.deepEqual(split({ step: 5, vars: [{ name: "x", original: "3", mutant: "-1" }], text: "" }), { step: 5, original: { code: "x = 3" }, changed: { code: "x = -1" } });
  assert.equal(split({ step: 2, text: "original goes to line 2 but the changed version goes to line 4" }).original.code, "if a > b:", "the original's own version of the changed line");
  assert.equal(split({ step: null, text: "same path" }), null);
  assert.equal(split({ step: 4, text: "The runs match right up to the last line, where the change alters the result." }), null);
});
