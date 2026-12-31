import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const env = { ...process.env };
for (const key of execFileSync("git", ["rev-parse", "--local-env-vars"], { encoding: "utf8" })
  .trim()
  .split("\n")) {
  delete env[key];
}

const script = resolve("scripts/check-zizmor.sh");
const clean = `name: Test
on: push
permissions: {}
concurrency:
  group: test-\${{ github.ref }}
  cancel-in-progress: true
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: echo ok
`;

await test("audit repository workflows with zizmor", () => {
  execFileSync(script, { stdio: "inherit" });
});

await test("audit staged workflows even when the working copy is fixed", () => {
  const cwd = mkdtempSync(join(tmpdir(), "zizmor-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd, env, stdio: "pipe" });
  const staged = () => spawnSync(script, ["--staged"], { cwd, env, encoding: "utf8" });
  try {
    // Reuse HEAD for a real deletion without creating a commit or checking out files.
    git("clone", "--quiet", "--shared", "--no-checkout", process.cwd(), ".");
    git("read-tree", "HEAD");
    writeFileSync(join(cwd, "note.txt"), "ok");
    git("add", "note.txt");
    const minimal = { ...env, PATH: "/usr/bin:/bin" };
    execFileSync(script, ["--staged"], { cwd, env: minimal });

    const workflow = ".github/workflows/ci.yml";
    git("rm", "--cached", workflow);
    execFileSync(script, ["--staged"], { cwd, env: minimal });

    mkdirSync(join(cwd, ".github/workflows"), { recursive: true });
    writeFileSync(join(cwd, workflow), clean);
    git("add", workflow);
    const valid = staged();
    if (env.CI === "true" && valid.status === 127) {
      assert.match(valid.stderr, /zizmor not found/);
      return;
    }
    assert.equal(valid.status, 0, valid.stdout + valid.stderr);

    writeFileSync(join(cwd, workflow), clean.replace("run: echo ok", "uses: actions/checkout@v4"));
    git("add", workflow);
    writeFileSync(join(cwd, workflow), clean);
    const invalid = staged();
    assert.equal(invalid.status, 1, invalid.stdout + invalid.stderr);
    assert.match(invalid.stdout + invalid.stderr, /unpinned-uses/);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

await test("hook installation preserves linked worktrees and non-shell hooks", () => {
  const cwd = mkdtempSync(join(tmpdir(), "hook-install-"));
  const linked = join(cwd, "linked");
  const hook = join(cwd, ".git/hooks/pre-commit");
  const installer = "scripts/install-git-hooks.mjs";
  try {
    execFileSync("git", ["clone", "--quiet", "--shared", "--no-checkout", process.cwd(), "."], {
      cwd,
      env,
    });
    execFileSync(
      "git",
      ["worktree", "add", "--quiet", "--no-checkout", "--detach", linked, "HEAD"],
      { cwd, env },
    );
    for (const dir of [cwd, linked]) {
      mkdirSync(join(dir, "scripts"));
      copyFileSync(installer, join(dir, installer));
    }
    const shell = "#!/bin/sh\nexit 0\n";
    writeFileSync(hook, shell);
    execFileSync(process.execPath, [installer], { cwd: linked, env });
    assert.equal(readFileSync(hook, "utf8"), shell);

    const python = "#!/usr/bin/env python3\nprint('ok')\n";
    writeFileSync(hook, python);
    const result = spawnSync(process.execPath, [installer], { cwd, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stderr, /non-shell/);
    assert.equal(readFileSync(hook, "utf8"), python);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
