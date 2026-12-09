// inGitWorkTree decides the intended skip no-git (check-doc-names, git-ref-options): true in a work tree, false
// outside a repository and inside .git. A check that never says false would pass the skip silently, so the places
// are made here. The temporary directory may itself lie inside a repository of the machine (a home directory that is
// one, owned by another user, made git stop with "dubious ownership" on the machine of an import), so the test makes
// its own outer repository and keeps git out of it and above it with a ceiling (GIT_CEILING_DIRECTORIES)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gitEnv, inGitWorkTree } from "../../scripts/git-work-tree.ts";

test("inGitWorkTree: リポジトリの外は偽、git init した中とその下は真、.git の中は偽（git が上を探さない境を置く）", () => {
  // The real path: a ceiling written with a short name (C:\Users\ABCDEF~1) might not match the path git walks
  const outer = realpathSync.native(mkdtempSync(join(tmpdir(), "git-work-tree-")));
  const dir = join(outer, "inner");
  mkdirSync(join(dir, "sub"), { recursive: true });
  try {
    execFileSync("git", ["init", "-q"], { cwd: outer, stdio: "ignore", env: gitEnv() });
    // Inside the outer repository without a ceiling; outside a repository when git does not look into the outer one
    assert.equal(inGitWorkTree(dir), true, "in the outer work tree");
    assert.equal(inGitWorkTree(dir, outer), false, "outside a repository (ceiling)");
    execFileSync("git", ["init", "-q"], { cwd: dir, stdio: "ignore", env: gitEnv(outer) });
    assert.equal(inGitWorkTree(dir, outer), true, "in the work tree");
    assert.equal(inGitWorkTree(join(dir, "sub"), outer), true, "in a subdirectory");
    assert.equal(inGitWorkTree(join(dir, ".git"), outer), false, "inside .git");
  } finally {
    rmSync(outer, { recursive: true, force: true });
  }
});
