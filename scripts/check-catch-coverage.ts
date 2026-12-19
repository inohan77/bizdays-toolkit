import "./strict-warnings.ts";
/**
 * Checks that every catch clause of src is taken at least once by the tests (docs/development-log.md, 0.30.6;
 * the catch-coverage job of CI).
 *
 * 1. Runs the tests with the built-in coverage of Node.js and produces an lcov (with --lcov <file>, that lcov
 *    is used)
 * 2. Finds the catch clauses of the .ts files under src with the TypeScript compiler API and checks in the lcov whether
 *    the lines of the statements in each clause were executed at least once
 * 3. A catch clause that is not taken fails unless it is in the list of exclusions with a reason (EXCLUDED,
 *    keyed by "file, function, first statement of the clause", which survives shifted lines). An exclusion that
 *    is not found, or whose clause is taken, also fails as a stale exclusion
 *
 * 4. Fails when a key (file, function, first statement) matches two or more catch clauses (so that excluding or
 *    classifying one does not cover both; checked with the kinds, step 5). When a statement of a catch clause is on
 *    the same line as the try, lcov counts by line and cannot tell whether it was reached, so that fails too
 *
 * 5. Every catch clause has a kind in etc/catch-kinds.json (what its try calls, which decides what the clause may
 *    take; decisions.md #30 and catch-kinds-parts.ts). A clause without a kind, a stale entry, and a clause of the
 *    kind "expected" or "decision" without its statements fail. With --kinds-only, only this is checked (fast; part
 *    of pnpm check)
 *
 * The overall coverage rate is not a goal and is not printed. The result is a table on standard output (the Job
 * Summary in CI).
 * --lcov <file> is for testing the check itself (pass a made-up lcov to test the judgement without running the
 * tests); CI does not use it.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { checkKinds, findCatches, keyOf } from "./catch-kinds-parts.ts";

/**
 * Catch clauses that need not be taken, with the reason ("file|function|first statement of the clause" →
 * reason). Ask for a decision before adding one
 */
export const EXCLUDED: Readonly<Record<string, string>> = {};

const root = resolve(".");
const args = process.argv.slice(2);
const lcovArg = args.indexOf("--lcov") >= 0 ? args[args.indexOf("--lcov") + 1] : undefined;
const kindsOnly = args.includes("--kinds-only");
const kinds = JSON.parse(readFileSync(join(root, "etc/catch-kinds.json"), "utf8")) as Record<
  string,
  { kind: string; why: string }
>;

/** Execution counts per line of an lcov (relative file path → line → count) */
function readLcov(text: string): Map<string, Map<number, number>> {
  const out = new Map<string, Map<number, number>>();
  let current: Map<number, number> | undefined;
  for (const line of text.split("\n")) {
    if (line.startsWith("SF:")) {
      current = new Map();
      out.set(relative(root, line.slice(3).trim()).replaceAll("\\", "/"), current);
    } else if (line.startsWith("DA:") && current) {
      const [n, count] = line.slice(3).split(",");
      current.set(Number(n), Number(count));
    }
  }
  return out;
}

if (kindsOnly) {
  const catches = findCatches(root);
  const problems = checkKinds(catches, kinds);
  console.log(
    problems.length > 0
      ? `**失敗**（catch 節の種類）\n\n- ${problems.join("\n- ")}`
      : `**合格**（catch 節 ${catches.length} か所の種類）`,
  );
  process.exit(problems.length > 0 ? 1 : 0);
}

const work = mkdtempSync(join(tmpdir(), "catch-coverage-"));
try {
  let lcovText: string;
  if (lcovArg !== undefined) lcovText = readFileSync(lcovArg, "utf8");
  else {
    const lcovPath = join(work, "lcov.info");
    const tests = readdirSync(join(root, "test"))
      .filter((f) => f.endsWith(".test.ts"))
      .map((f) => `test/${f}`);
    const r = spawnSync(
      process.execPath,
      [
        "--experimental-test-coverage",
        "--test-reporter=lcov",
        `--test-reporter-destination=${lcovPath}`,
        "--test",
        ...tests,
      ],
      { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 },
    );
    if (r.status !== 0) {
      console.error(r.stdout.slice(-3000), r.stderr.slice(-3000));
      throw new Error(`the tests failed under coverage (exit ${r.status})`);
    }
    lcovText = readFileSync(lcovPath, "utf8");
  }
  const lcov = readLcov(lcovText);
  const catches = findCatches(root);
  if (catches.length === 0) throw new Error("no catch clause found in src (the parser is broken?)");
  const rows: string[] = [];
  const problems: string[] = checkKinds(catches, kinds);
  const seen = new Set<string>();
  for (const c of catches) {
    const key = keyOf(c);
    seen.add(key);
    if (c.sameLineAsTry)
      problems.push(
        `1 行の catch 節は判定できない（文を try と別の行に書く）: ${c.file}:${c.line}`,
      );
    const hits = lcov.get(c.file);
    if (hits === undefined)
      problems.push(`${c.file}: not in the coverage (the file was not loaded by the tests)`);
    const reached = c.lines.some((n) => (hits?.get(n) ?? 0) > 0);
    const excluded = EXCLUDED[key];
    if (!reached && excluded === undefined)
      problems.push(`通らない: ${c.file}:${c.line} ${c.fn}() catch { ${c.first} }`);
    if (reached && excluded !== undefined)
      problems.push(`通るのに除外している（古い除外）: ${key}`);
    rows.push(
      `| ${c.file}:${c.line} | ${c.fn} | ${kinds[key]?.kind ?? "（なし）"} | \`${c.first.replaceAll("|", "\\|")}\` | ${reached ? "通る" : `通らない（除外: ${excluded ?? "なし"}）`} |`,
    );
  }
  for (const key of Object.keys(EXCLUDED))
    if (!seen.has(key)) problems.push(`除外しているのに見つからない（古い除外）: ${key}`);
  console.log(`## src の catch 節の到達（${catches.length} か所）\n`);
  console.log("| 場所 | 関数 | 種類 | 節の中の最初の文 | 結果 |\n| --- | --- | --- | --- | --- |");
  console.log(rows.join("\n"));
  console.log(
    problems.length > 0 ? `\n**失敗**\n\n- ${problems.join("\n- ")}` : "\n**合格**（すべて通る）",
  );
  process.exitCode = problems.length > 0 ? 1 : 0;
} finally {
  rmSync(work, { recursive: true, force: true });
}
