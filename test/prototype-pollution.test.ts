// The fourth security audit (2026-12-20), finding 3: properties set on Object.prototype before the library is loaded do
// not change what the bundled providers return, nor what calendars made with them decide (holidays, keys rules,
// diagnostics). Each run is a new process (test/support/pollution-child.ts), so the library is loaded after the
// pollution. 0.35.1 failed this: its tables of names and years were plain objects, and the holidays copied an
// inherited key and names (the audit's candidates U-2, U-3 and U-4).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const child = fileURLToPath(new URL("./support/pollution-child.ts", import.meta.url));
const src = new URL("../src", import.meta.url).href;

/**
 * The lines a child prints.
 * @param mode - "clean", "polluted" or "confirmedThrough".
 * @returns The lines, without the last one (which tells how many properties were set).
 */
function run(mode: string): { lines: string[]; polluted: number } {
  const out = execFileSync(process.execPath, [child, mode, src], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  }).trimEnd();
  const lines = out.split("\n");
  const last = lines.pop()!;
  assert.match(last, /^polluted \d+$/);
  return { lines, polluted: Number(last.slice("polluted ".length)) };
}

/**
 * The first lines that differ, for the message.
 * @param a - Lines.
 * @param b - Lines.
 * @returns Up to three pairs of lines (each cut to 300 characters).
 */
function firstDifferences(a: readonly string[], b: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < 3; i++)
    if (a[i] !== b[i]) out.push(`- ${a[i]?.slice(0, 300)}\n+ ${b[i]?.slice(0, 300)}`);
  return out;
}

const clean = run("clean");

test("汚れた Object.prototype: Object.prototype を汚してから読み込んでも、同梱の 8 つの提供元の全部の年と、それで作ったカレンダーの結果が変わらない", () => {
  assert.equal(clean.polluted, 0);
  // Every provider, its supported years, years outside them, calendars and diagnostics
  assert.ok(clean.lines.length > 1000, String(clean.lines.length));
  const polluted = run("polluted");
  assert.ok(polluted.polluted > 20, "Object.prototype was not polluted");
  assert.deepEqual(firstDifferences(clean.lines, polluted.lines), []);
});

test("汚れた Object.prototype: confirmedThrough を持たない提供元（フランス）は、Object.prototype の confirmedThrough を読まない（診断の結果が同じ）", () => {
  const polluted = run("confirmedThrough");
  assert.equal(polluted.polluted, 1);
  assert.ok(
    clean.lines.some((l) => l.startsWith("metropole diagnose ") && l.includes("no-more-matches")),
    "the diagnostic that depends on confirmedThrough is not in the clean run",
  );
  assert.deepEqual(firstDifferences(clean.lines, polluted.lines), []);
});
