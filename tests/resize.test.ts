import assert from "node:assert/strict";
import * as fc from "fast-check";
import { test } from "node:test";
import { clampFrameHeight, messageSource, parseHostMessage } from "../src/protocol.ts";

test("protocol 1 accepts only whole pixel heights from 1 to 4096 and no extra fields", async () => {
  const heights = fc.oneof(fc.integer({ min: -100, max: 4200 }), fc.double(), fc.jsonValue());
  await fc.assert(
    fc.property(heights, (height) => {
      const payload = { source: messageSource, protocol: 1, type: "resize", height };
      const parsed = parseHostMessage(payload);
      if (typeof height === "number" && Number.isInteger(height) && height >= 1 && height <= 4096) {
        assert.deepEqual(parsed, { kind: "resize", height });
        assert.equal(clampFrameHeight(height), Math.max(100, height));
        assert.equal(parseHostMessage({ ...payload, extra: true }), null);
      } else {
        assert.equal(parsed, null);
      }
    }),
    {
      seed: 20261226,
      numRuns: 500,
      examples: [[0], [1], [99], [100], [4096], [4097], [1.5], ["1"]],
    },
  );
});
