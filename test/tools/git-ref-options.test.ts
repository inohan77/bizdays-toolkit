// A git ref given to a tool is passed after --end-of-options, so a value that starts with "-" is read as a ref
// (and rejected by git), not as an option of git. Without it, "--output=<file>" made git diff write a file
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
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
