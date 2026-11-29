/**
 * scripts/old-build.ts (19-2 item 7 (e) of the plan, 0.32.10): a run in which no import of an entry module of src was
 * resolved to the old package fails, also when the imports happen in the test files that --test starts.
 */

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "old-build-test-"));
after(() => rmSync(dir, { recursive: true, force: true }));
// A package whose dist/index.js exports a value the work tree does not have
mkdirSync(join(dir, "pkg", "dist"), { recursive: true });
writeFileSync(join(dir, "pkg", "dist", "index.js"), "export const oldBuildMark = 1;\n");
const entry = pathToFileURL(join(root, "src", "index.ts")).href;
writeFileSync(
  join(dir, "uses.ts"),
  `import { oldBuildMark } from ${JSON.stringify(entry)};\nconsole.log(oldBuildMark);\n`,
);
writeFileSync(join(dir, "none.ts"), 'console.log("none");\n');
writeFileSync(
  join(dir, "uses.test.ts"),
  `import { test } from "node:test";\nimport { oldBuildMark } from ${JSON.stringify(entry)};\ntest("old", () => { if (oldBuildMark !== 1) throw new Error("x"); });\n`,
);
writeFileSync(
  join(dir, "none.test.ts"),
  'import { test } from "node:test";\ntest("none", () => {});\n',
);

// Without the variables of the test runner that runs this file (NODE_TEST_CONTEXT would make --test a child) and
// of an old-build run around it
const env: NodeJS.ProcessEnv = { ...process.env, OLD_PACKAGE: join(dir, "pkg") };
delete env["NODE_TEST_CONTEXT"];
delete env["OLD_BUILD_RESOLVED_FILE"];
const run = (...args: string[]) =>
  spawnSync(process.execPath, ["--import", "./scripts/old-build.ts", ...args], {
    cwd: root,
    env,
    encoding: "utf8",
  });

test("old-build: 読み替えた import があれば終了コード 0（そのプロセスでも、--test が始めるテストのファイルでも）", () => {
  const script = run(join(dir, "uses.ts"));
  assert.equal(script.status, 0, script.stderr);
  assert.equal(script.stdout.trim(), "1");
  const tests = run("--test", join(dir, "uses.test.ts"));
  assert.equal(tests.status, 0, tests.stdout + tests.stderr);
});

test("old-build: 1 つも読み替えなかった実行は、終了コード 1 と理由の 1 行", () => {
  const script = run(join(dir, "none.ts"));
  assert.equal(script.status, 1);
  assert.match(script.stderr, /no import of an entry module of src was resolved/);
  const tests = run("--test", join(dir, "none.test.ts"));
  assert.equal(tests.status, 1);
  // Under --test the line is written by the test runner among its diagnostics (standard output)
  assert.match(tests.stdout + tests.stderr, /no import of an entry module of src was resolved/);
});
