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
import { GIT_LOCATION_VARIABLES, gitEnv, inGitWorkTree } from "../../scripts/git-work-tree.ts";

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

test("gitEnv: git の場所を変える変数（git rev-parse --local-env-vars の一覧のうち設定の GIT_CONFIG* を除くものと、GIT_NAMESPACE・GIT_CEILING_DIRECTORIES）をすべて外し、設定の変数（GIT_CONFIG_*）は残す。外した場所を指していても、inGitWorkTree は聞いた場所で答える（0.34.0）", () => {
  // The list of the git that runs the tests: every variable that is not one of its settings is removed
  const local = execFileSync("git", ["rev-parse", "--local-env-vars"], {
    encoding: "utf8",
    env: gitEnv(),
  })
    .split(/\r?\n/)
    .filter((n) => n !== "" && !n.startsWith("GIT_CONFIG"));
  // An empty list (a git that prints nothing) would make the comparison below pass without checking anything
  assert.ok(
    local.includes("GIT_DIR") && local.length >= 10,
    `git rev-parse --local-env-vars: ${local.join(" ")}`,
  );
  assert.deepEqual(
    local.filter((n) => !GIT_LOCATION_VARIABLES.includes(n)),
    [],
    "variables of git rev-parse --local-env-vars that gitEnv keeps",
  );
  const moving = [...GIT_LOCATION_VARIABLES];
  const outer = realpathSync.native(mkdtempSync(join(tmpdir(), "git-env-")));
  const other = join(outer, "other");
  const plain = join(outer, "plain");
  mkdirSync(other);
  mkdirSync(plain);
  const saved = new Map(
    [...moving, "GIT_CONFIG_COUNT", "GIT_CONFIG_KEY_0", "GIT_CONFIG_VALUE_0"].map((n) => [
      n,
      process.env[n],
    ]),
  );
  try {
    execFileSync("git", ["init", "-q"], { cwd: other, stdio: "ignore", env: gitEnv(outer) });
    // Every variable points at the other repository (as inside a hook or a worktree of it)
    for (const name of moving) process.env[name] = join(other, ".git");
    process.env["GIT_WORK_TREE"] = other;
    process.env["GIT_CEILING_DIRECTORIES"] = "";
    process.env["GIT_CONFIG_COUNT"] = "1";
    process.env["GIT_CONFIG_KEY_0"] = "safe.directory";
    process.env["GIT_CONFIG_VALUE_0"] = "*";
    const env = gitEnv(outer);
    for (const name of moving.filter((n) => n !== "GIT_CEILING_DIRECTORIES"))
      assert.equal(env[name], undefined, name);
    assert.equal(env["GIT_CEILING_DIRECTORIES"], outer);
    assert.equal(gitEnv()["GIT_CEILING_DIRECTORIES"], undefined);
    assert.deepEqual(
      [env["GIT_CONFIG_COUNT"], env["GIT_CONFIG_KEY_0"], env["GIT_CONFIG_VALUE_0"]],
      ["1", "safe.directory", "*"],
    );
    assert.deepEqual([env["LC_ALL"], env["LANGUAGE"]], ["C", "C"]);
    // The plain directory is outside any repository, whatever the variables say
    assert.equal(inGitWorkTree(plain, outer), false);
    assert.equal(inGitWorkTree(other, outer), true);
  } finally {
    for (const [name, value] of saved)
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    rmSync(outer, { recursive: true, force: true });
  }
});
