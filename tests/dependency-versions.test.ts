import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("direct dependencies use exact versions", () => {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  for (const group of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [name, version] of Object.entries<string>(manifest[group] ?? {})) {
      assert.match(version, /^(?:npm:typescript@)?\d+\.\d+\.\d+$/, name);
    }
  }
});
