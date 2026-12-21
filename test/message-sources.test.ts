// Texts of the caller in messages (decisions.md #3, 0.36.0): every part of the message of an error or a diagnostic
// made in src is followed back (test/support/message-sources.ts) until it is a fixed text, a number, a value of a
// type of fixed strings, or a call of escapeText, describeValue or didYouMean. The parts that end elsewhere are the
// ones listed below, each with the reason it is not a text of the caller that could break a message. A new part
// that is not escaped fails this test (0.36.0 found four: JSON.stringify of an unknown key in three messages and the
// text a provider threw, in the diagnostics).
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { messageSources } from "./support/message-sources.ts";

/** The results of these functions, and the values declared with these types, are taken as safe */
const TRUSTED = {
  functions: [
    // Intl's name of a time zone (ASCII letters, digits, "/", "_", "+", "-")
    "validateTimeZone",
    // YYYY-MM-DD made from numbers
    "formatDate",
  ],
  // The library's checked dates and months: a value is declared with these types only after it was checked as
  // YYYY-MM-DD or YYYY-MM (the check does not follow the value back: it trusts the declaration)
  types: ["DateString", "MonthString"],
};

/**
 * The parts allowed, as "file|text of the part": the number of places, with the reason. Every entry must still be
 * found (a stale entry fails), and no other part may be found.
 */
const ALLOWED: readonly {
  readonly reason: string;
  readonly parts: Readonly<Record<string, number>>;
}[] = [
  {
    reason:
      "a date of the caller written after it was checked as YYYY-MM-DD: isValidDate threw or failed before (provider.ts, " +
      "checks.ts), or checkDate gave a value (schedule.ts: the message is made only when both dates were valid; " +
      "text.effectiveFrom is set only then)",
    parts: {
      "src/core/provider.ts|item[key]": 1,
      'src/core/schedule.ts|entry["from"]': 1,
      'src/core/schedule.ts|entry["to"]': 1,
      'src/core/schedule.ts|entry["anchor"]': 1,
      "src/core/schedule.ts|text.effectiveFrom": 1,
      "src/core/schedule.ts|text.effectiveTo": 1,
      "src/provider/checks.ts|date": 6,
    },
  },
  {
    reason:
      "the path of a rule, made by the library from an option name and an index (closedDates[2], recurring[0]): a " +
      "key of the caller is never in it (the rule is written through Object.freeze, which the finder does not follow)",
    parts: {
      "src/core/diagnose.ts|recurring[k]!.path": 1,
      "src/core/diagnose.ts|weekly.path": 2,
      "src/core/schedule.ts|rule.path": 1,
    },
  },
  {
    reason:
      "the time zone of a calendar made by this library (checked before: Calendar.timeZone is Intl's name from " +
      "validateTimeZone)",
    parts: { "src/core/schedule.ts|rule.calendarTimeZone": 1 },
  },
  {
    reason:
      "a text made by this library: the message of validateTimeZone's error (after isBizdaysError; the value in it " +
      "went through describeValue), the message a check of provider data made and remembered (checked where it is " +
      "made: the `message` of the record), the message of lostShiftMessage kept in a Map (from two DateString), and " +
      "the code of an error of this library",
    parts: {
      "src/core/schedule.ts|error.message": 1,
      "src/core/schedule.ts|memo[i]!.get(year)": 1,
      "src/core/schedule.ts|read(provider, year)": 1,
      "src/core/diagnose.ts|message": 1,
      "src/core/diagnose.ts|error.code": 1,
    },
  },
  {
    reason: "a key read by readKeys with WEEKDAY_KEYS: only the library's weekday names",
    parts: { "src/provider/checks.ts|weekday": 1 },
  },
];

const root = fileURLToPath(new URL("..", import.meta.url));

/** The parts found, as "file|text" with the number of places */
const counted = (found: readonly { at: string; text: string }[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const f of found) {
    const key = `${f.at.replace(/:\d+$/, "")}|${f.text}`;
    out[key] = (out[key] ?? 0) + 1;
  }
  return out;
};

test("message sources: the finder follows the message argument of each kind of call and stops at the escaping functions", () => {
  const dir = mkdtempSync(join(tmpdir(), "message-sources-"));
  try {
    writeFileSync(
      join(dir, "x.ts"),
      `
export function rangeError(code: string, message: string): Error { return new Error(code + message); }
export function escapeText(text: string): string { return text; }
export function describeValue(value: unknown): string { return String(value); }
export class IssueCollector {
  error(code: string, path: string, message: string): void { void code; void path; void message; }
  warning(code: string, path: string, message: string, related?: string): void { void code; void path; void message; void related; }
}
const info = (code: string, text: string): string => code + text;
export function f(key: string, id: string, c: IssueCollector, n: number, kind: "a" | "b"): void {
  const raw = "unknown " + JSON.stringify(key);
  if (n > 1) throw rangeError("x", raw);
  if (n > 2) throw rangeError("x", \`\${escapeText(id)} \${describeValue(key)} \${n} \${kind}\`);
  c.warning("w", key, \`fixed\`, id);
  c.error("e", "p", \`id \${id}\`);
  info("i", id);
}
`,
    );
    assert.deepEqual(
      messageSources(dir, dir, { functions: [], types: [] }).map((s) => `${s.at}|${s.text}`),
      ["x.ts:11|JSON.stringify(key)", "x.ts:15|id"],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("message sources: every part of a message in src is escaped or listed with a reason", () => {
  const found = counted(messageSources(root, join(root, "src"), TRUSTED));
  const allowed: Record<string, number> = {};
  for (const group of ALLOWED) Object.assign(allowed, group.parts);
  assert.deepEqual(found, allowed);
});
