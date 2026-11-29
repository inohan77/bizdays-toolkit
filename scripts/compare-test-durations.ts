/**
 * Compares the time of each test between two logs of `pnpm test` (TAP, as node --test writes it without a terminal:
 * the logs of the check jobs of CI, with or without the time stamps GitHub puts before each line). Prints the tests
 * of both logs, the largest differences first, and the totals (19-2 item 9 of the plan of 0.32.10: why `pnpm test`
 * took longer with Node.js 22.23.5 than with Node.js 26.13.1 in the same run of CI).
 *
 * Usage: node scripts/compare-test-durations.ts <a.log> <b.log> [--top <n>]
 */

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** A time stamp of a GitHub Actions log line ("2026-11-26T06:42:57.1234567Z ") */
const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z /;

/**
 * The top-level tests of a TAP log and their duration_ms.
 * @param log - The text of the log.
 * @returns Test name → milliseconds (a name that occurs twice keeps the sum).
 */
export function testDurations(log: string): Map<string, number> {
  const out = new Map<string, number>();
  let current: string | null = null;
  for (const raw of log.split(/\r?\n/)) {
    const line = raw.replace(STAMP, "");
    const result = /^(?:not )?ok \d+ - (.*?)(?: # (?:SKIP|TODO)\b.*)?$/.exec(line);
    if (result) {
      current = result[1]!;
      continue;
    }
    const duration = /^ {2}duration_ms: ([\d.]+)$/.exec(line);
    if (duration && current !== null) {
      out.set(current, (out.get(current) ?? 0) + Number(duration[1]));
      current = null;
    }
  }
  return out;
}

/**
 * The tests of both logs with their two times, the largest absolute difference first.
 * @param a - Durations of the first log.
 * @param b - Durations of the second log.
 * @returns Rows [name, a, b, b - a]; the names in only one log are left out.
 */
export function durationRows(
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>,
): [string, number, number, number][] {
  const rows: [string, number, number, number][] = [];
  for (const [name, ms] of a) {
    const other = b.get(name);
    if (other !== undefined) rows.push([name, ms, other, other - ms]);
  }
  return rows.sort((x, y) => Math.abs(y[3]) - Math.abs(x[3]) || x[0].localeCompare(y[0]));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const topAt = args.indexOf("--top");
  const top = topAt >= 0 ? Number(args[topAt + 1]) : 20;
  const files = args.filter((x, i) => !x.startsWith("--") && !(i > 0 && args[i - 1] === "--top"));
  if (files.length !== 2 || !Number.isInteger(top) || top < 1) {
    console.error("usage: node scripts/compare-test-durations.ts <a.log> <b.log> [--top <n>]");
    process.exit(2);
  }
  const a = testDurations(readFileSync(files[0]!, "utf8"));
  const b = testDurations(readFileSync(files[1]!, "utf8"));
  if (a.size === 0 || b.size === 0) {
    console.error(`no test with duration_ms in ${a.size === 0 ? files[0] : files[1]}`);
    process.exit(1);
  }
  const rows = durationRows(a, b);
  const sum = (m: ReadonlyMap<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);
  console.log(`| test | ${files[0]} (s) | ${files[1]} (s) | difference (s) |`);
  console.log("| --- | ---: | ---: | ---: |");
  for (const [name, x, y, d] of rows.slice(0, top))
    console.log(
      `| ${name} | ${(x / 1000).toFixed(1)} | ${(y / 1000).toFixed(1)} | ${(d / 1000).toFixed(1)} |`,
    );
  console.log(
    `tests: ${a.size} and ${b.size} (${rows.length} in both); total ${(sum(a) / 1000).toFixed(1)} s and ${(sum(b) / 1000).toFixed(1)} s`,
  );
}
