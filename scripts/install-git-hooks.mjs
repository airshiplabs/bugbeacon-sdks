#!/usr/bin/env node

// Installs the file-token-limit pre-commit hook into this clone.
// pnpm runs this from the prepare script. If a pre-commit hook already
// exists, the managed block is inserted or replaced and the rest is kept.

import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const BEGIN = "# BEGIN file-token-limit";
const END = "# END file-token-limit";

const BLOCK = `${BEGIN}
node scripts/file-token-limit.mjs || exit $?
sh scripts/check-zizmor.sh --staged || exit $?
${END}
`;

// Install into this clone's hooks directory. `git rev-parse --git-path hooks`
// follows core.hooksPath, which may point at a shared dispatcher. The hook
// for this repo belongs next to its git dir so a normal clone runs it.
function hooksDir() {
  try {
    const [gitDir, common] = execFileSync("git", ["rev-parse", "--git-dir", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    })
      .trim()
      .split("\n");
    if (path.resolve(gitDir) !== path.resolve(common)) return null;
    return path.resolve(common, "hooks");
  } catch {
    return null;
  }
}

export function upsertHook(existing) {
  const pattern = new RegExp(`${BEGIN}[\\s\\S]*?${END}\\n?`);
  const other = existing.replace(pattern, "");
  const header = other.match(/^#!.*\n/)?.[0] ?? "";
  return (header || "#!/bin/sh\n") + BLOCK + other.slice(header.length);
}

function main() {
  const dir = hooksDir();
  if (!dir) return;

  mkdirSync(dir, { recursive: true });
  const hookPath = path.join(dir, "pre-commit");
  let existing = "";
  try {
    const current = readFileSync(hookPath);
    if (current.includes(0)) {
      console.error(`left ${hookPath} unchanged because it is not a text hook`);
      return;
    }
    existing = current.toString("utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }

  if (
    existing.startsWith("#!") &&
    !/^#![ \t]*(?:\/[^\s]+\/)?(?:env[ \t]+)?(?:sh|bash|dash|zsh|ksh|ash)(?:\s|$)/.test(existing)
  ) {
    console.warn(
      "Keeping non-shell pre-commit hook. Run sh scripts/check-zizmor.sh --staged manually.",
    );
    return;
  }
  writeFileSync(hookPath, upsertHook(existing));
  chmodSync(hookPath, 0o755);
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith("install-git-hooks.mjs")) {
  main();
}
