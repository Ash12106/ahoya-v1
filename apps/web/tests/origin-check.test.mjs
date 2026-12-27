import assert from "node:assert/strict";
import test from "node:test";

import { originCheckDisabled } from "../lib/origin-check.mjs";

test("origin check stays on by default", () => {
  assert.equal(originCheckDisabled({}), false);
  assert.equal(originCheckDisabled({ ORIGIN_CHECK_DISABLED: "false" }), false);
  assert.equal(originCheckDisabled({ ORIGIN_CHECK_DISABLED: "1" }), false);
  assert.equal(originCheckDisabled({ ORIGIN_CHECK_DISABLED: "TRUE" }), false);
});

test("origin check is skipped only when explicitly disabled for staging", () => {
  assert.equal(originCheckDisabled({ ORIGIN_CHECK_DISABLED: "true" }), true);
});
