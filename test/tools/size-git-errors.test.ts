// scripts/check-size.ts does not read a failure of git as "no release tag" (0.36.0; until 0.35.1 every failure of git
// was read so, and a repository git refused to read skipped the comparison of the size limits without a word).
// Without a release tag it still skips (no-release-tag; in CI it fails). The temporary directory may lie inside a
// repository git refuses to read (a home directory that is one, owned by another user: "dubious ownership"), which is
// such a failure, so each fixture is a repository of its own.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { gitEnv } from "../../scripts/git-work-tree.ts";

const CHECK_SIZE = fileURLToPath(new URL("../../scripts/check-size.ts", import.meta.url));

/** A directory with the files check-size reads before it reads git (no entries to measure) */
const fixture = (): string => {
  const outer = realpathSync.native(mkdtempSync(join(tmpdir(), "size-git-")));
  const dir = join(outer, "repo");
  mkdirSync(join(dir, "docs"), { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ version: "0.0.2", exports: {} }));
  writeFileSync(join(dir, "size-limits.json"), "{}");
  writeFileSync(
    join(dir, "CHANGELOG.md"),
    "# Changelog\n\n## [Unreleased]\n\n## [0.0.1] - 2026-01-01\n",
  );
  writeFileSync(join(dir, "docs/development-log.md"), "# 開発の記録\n\n## [Unreleased]\n");
  return dir;
};
const run = (dir: string) =>
  spawnSync(process.execPath, [CHECK_SIZE], {
    cwd: dir,
    encoding: "utf8",
    // Outside CI (the skip is allowed) and with git kept out of the repositories above the fixture
    env: { ...gitEnv(join(dir, "..")), CI: "" },
  });

test("check-size: git が読めないリポジトリ（設定の誤り）は、タグがないことにせず、git の文を出して失敗する", () => {
  const dir = fixture();
  try {
    execFileSync("git", ["init", "-q"], {
      cwd: dir,
      stdio: "ignore",
      env: gitEnv(join(dir, "..")),
    });
    writeFileSync(join(dir, ".git/config"), "[core\nbroken\n");
    const r = run(dir);
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, /git rev-parse .* failed: .*bad config/i);
    assert.doesNotMatch(r.stdout, /SKIP limit changes/);
  } finally {
    rmSync(join(dir, ".."), { recursive: true, force: true });
  }
});

test("check-size: タグのないリポジトリでは、今までどおり前のバージョンのタグとの比べを飛ばす（no-release-tag）", () => {
  const dir = fixture();
  try {
    execFileSync("git", ["init", "-q"], {
      cwd: dir,
      stdio: "ignore",
      env: gitEnv(join(dir, "..")),
    });
    const r = run(dir);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /SKIP limit changes/);
  } finally {
    rmSync(join(dir, ".."), { recursive: true, force: true });
  }
});
