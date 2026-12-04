// The rule for reading environment variables in the tests (0.33.1): a flag of "1" or "0" goes through flagEnv
// (test/support/env.ts), which throws for any other value, so that a wrong value cannot silently run a smaller
// check. Every other occurrence of process.env under test/ must be process.env["NAME"] with a NAME listed below,
// so that no other way of writing it (process.env.NAME, process . env, destructuring, spreading) slips through.
// Reaching the environment without the text process.env also fails: importing the module "process" or
// "node:process" (as in import { env } from "node:process"), and any use of process in code that is not a property
// access process.NAME (const { env } = process, const p = process, Reflect.get(process, "env"), process["env"],
// process?.env). Comments count for process.env (a comment that mentions process.env fails; this keeps the check
// simple); a comment that only says "process" in prose is not code and passes. test/tools is outside the check:
// its tests handle the environment itself (they pass process.env as a whole to child processes, as in
// old-build.test.ts, and change CI to check the rule for skipping). test/support/env.ts is flagEnv itself.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/** Names read directly, with the reason (each reader checks the form of the value itself) */
const ALLOWED: Readonly<Record<string, string>> = {
  CI: "test/support/skip.ts: the rule for skipping decides by whether it runs in CI",
  ORACLE_TARGET:
    "test/diagnose-oracle.test.ts: the directory of another build to check (its dist is imported; a wrong path fails to import)",
  ORACLE_SHARD: "test/diagnose-oracle.test.ts: k/n, checked by its form and range",
  GITHUB_STEP_SUMMARY:
    "test/diagnose-oracle.test.ts: the path of the Job Summary file, written only when set",
  SMALL_OVERLAP_PART: "test/removal-edges.test.ts: k/m, checked by its form and range",
};

const OUTSIDE = new Set(["test/tools", "test/support/env.ts"]);

/** The module "process" by name (import, dynamic import, require, globalThis["process"]) */
const MODULE_NAME = /["'`](?:node:)?process["'`]/;

/** process in code that is not followed by a dot: it can pass process on and reach env without the text process.env */
const NOT_PROPERTY_ACCESS = /\bprocess\b(?!\s*\.(?!\.))/;

/** process.env, also with spaces around the dot; each must be exactly process.env["NAME"] */
const ENV_ACCESS = /\bprocess\s*\.\s*env\b/g;

/** The code of a line, without a line comment or a line inside a block comment (prose may say "process") */
const codeOf = (line: string): string =>
  /^\s*(?:\*|\/\*)/.test(line) ? "" : line.replace(/\/\/.*$/, "");

/** Whether a line reaches the environment in a way the rule does not allow */
const breaksRule = (line: string): boolean => {
  if (MODULE_NAME.test(line) || NOT_PROPERTY_ACCESS.test(codeOf(line))) return true;
  for (const m of line.matchAll(ENV_ACCESS)) {
    const name = /^process\.env\["([A-Z0-9_]+)"\]/.exec(line.slice(m.index))?.[1];
    if (name === undefined || !(name in ALLOWED)) return true;
  }
  return false;
};

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name).replaceAll("\\", "/");
    if (OUTSIDE.has(path)) return [];
    if (statSync(path).isDirectory()) return filesUnder(path);
    return /\.(ts|mts|mjs|js)$/.test(name) ? [path] : [];
  });

test('環境変数の読み方: test/ の中の process.env は、一覧の名前の process.env["名前"] だけ（0 か 1 の旗は flagEnv を通す）', () => {
  const problems: string[] = [];
  const files = filesUnder("test");
  for (const file of files) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (breaksRule(line)) problems.push(`${file}:${i + 1}: ${line.trim()}`);
    });
  }
  assert.deepEqual(problems, []);
  // The check reads the files it should (the oracle test reads three names directly)
  assert.ok(
    files.includes("test/diagnose-oracle.test.ts"),
    "test/diagnose-oracle.test.ts is checked",
  );
  assert.ok(files.includes("test/support/skip.ts"), "test/support/skip.ts is checked");
});

test("環境変数の読み方: 0 か 1 の旗（名前が _FULL で終わるもの）は、直接読む名前の一覧に入れない", () => {
  assert.deepEqual(
    Object.keys(ALLOWED).filter((name) => name.endsWith("_FULL")),
    [],
  );
});

test("環境変数の読み方: process.env と書かずに環境へ届く形も見つける", () => {
  const caught = [
    'import { env } from "node:process";',
    "import process from 'process';",
    'const { env } = await import("node:process");',
    'const e = globalThis["process"].env;',
    'const e = process["env"];',
    "const e = process?.env;",
    'const e = process [ "env" ];',
    "const { env } = process;",
    "const p = process; const e = p.env;",
    'const e = Reflect.get(process, "env");',
    "const e = { ...process }.env;",
    'const e = process . env["CI"];',
    "const e = globalThis.process.env.CI;",
    'const e = process.env["NOT_LISTED"];',
    "// process.env is mentioned in this comment",
  ];
  assert.deepEqual(
    caught.filter((line) => !breaksRule(line)),
    [],
  );
  // Property accesses other than env, a listed name, other words and prose in comments are not caught
  const passed = [
    "process.exitCode = 1;",
    'const ci = process.env["CI"];',
    "const processes = 2;",
    'const s = "processing";',
    'import { spawnSync } from "node:child_process";',
    "// It is called first in a new process",
    "  // process",
    " * run in a separate process",
  ];
  assert.deepEqual(
    passed.filter((line) => breaksRule(line)),
    [],
  );
});
