// A git ref given to a tool is passed after --end-of-options, so a value that starts with "-" is read as a ref
// (and rejected by git), not as an option of git. Without it, "--output=<file>" made git diff write a file
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { inGitWorkTree } from "../../scripts/git-work-tree.ts";
import { skipWhen } from "../support/skip.ts";

test(
  "mutate-changed: --base の値が - で始まっても git のオプションにならない（ファイルを書かずに止まる）",
  { skip: skipWhen("no-git", !inGitWorkTree()) },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "git-ref-"));
    try {
      const out = join(dir, "written-by-git.txt");
      const run = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../scripts/mutate-changed.ts", import.meta.url)),
          "--base",
          `--output=${out}`,
        ],
        { encoding: "utf8" },
      );
      assert.notEqual(run.status, 0, run.stdout);
      assert.match(run.stderr, /bad revision '--output=/);
      assert.equal(existsSync(out), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test(
  "check-record-lists: --base の値が - で始まっても git のオプションにならない（ファイルを書かずに失敗する。0.36.0）",
  { skip: skipWhen("no-git", !inGitWorkTree()) },
  () => {
    const dir = mkdtempSync(join(tmpdir(), "git-ref-"));
    try {
      const out = join(dir, "written-by-git.txt");
      const run = spawnSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../scripts/check-record-lists.ts", import.meta.url)),
          "--base",
          `--output=${out}`,
        ],
        { encoding: "utf8" },
      );
      assert.equal(run.status, 1, run.stdout);
      assert.match(run.stderr, /cannot be read/);
      assert.equal(existsSync(out), false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("check-record-lists・record-generator-features: git に渡す参照は --end-of-options の後に置き、git は決まった環境で動かす（0.36.0）", () => {
  for (const file of ["check-record-lists.ts", "record-generator-features.ts"]) {
    const text = readFileSync(new URL(`../../scripts/${file}`, import.meta.url), "utf8");
    // Every git call that takes a ref (ls-tree, show) puts --end-of-options before it
    for (const m of text.matchAll(/\[?\s*"(ls-tree|show)",([^\]\n]*)/g))
      assert.match(m[2]!, /"--end-of-options"/, `${file}: ${m[0]}`);
    assert.match(text, /env: gitEnv\(\)/, file);
  }
  // record-generator-features refuses a path git lists that leaves the work directory
  const features = readFileSync(
    new URL("../../scripts/record-generator-features.ts", import.meta.url),
    "utf8",
  );
  assert.match(features, /\.map\(listedPath\)/);
});
