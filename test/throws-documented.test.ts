// The codes a public function or method throws for a wrong argument are listed in the @throws of its TSDoc (T-1 of
// RELEASING.md, "品質の確認"; docs/development-log.md, 0.35.0).
// Observed codes: the sample with one wrong value of WRONG at one position (as test/argument-errors.test.ts), and
// the sample with a wrong date or date-time value at the positions of a date.
// Listed codes: scripts/throws-parts.ts (the codes in backquotes, following "as {@link X}" and "errors of
// {@link X}"). A code observed but not listed must be a row of etc/throws-gaps.json (0.34.2 lists them; 0.35.0 fixes
// the descriptions and removes the rows). Listed but not observed codes are printed only (a wrong value cannot make
// every listed code).
// The deprecated entries are left out (they are on their way out); the providers made by the caller are out of the scope.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { isBizdaysError } from "../src/index.ts";
import { documentedCodes, knownCodes, readDocs, slashPath } from "../scripts/throws-parts.ts";
import { type Entry, publicEntries, SAMPLES, WRONG } from "./support/public-calls.ts";
import { listDifference, markProblems, type Marked } from "./support/record-lists.ts";

const LIST = "etc/throws-gaps.json";
interface Row extends Marked {
  readonly entry: string;
  readonly code: string;
}
const list = JSON.parse(readFileSync(new URL(`../${LIST}`, import.meta.url), "utf8")) as {
  rows: Row[];
};

/** The providers of this library are made by createHolidayProvider: their holidaysInYear is documented on CreatedHolidayProvider */
const PROVIDER_DOC: Readonly<Record<string, string>> = {
  "jp.provider": "CreatedHolidayProvider.holidaysInYear",
  england: "CreatedHolidayProvider.holidaysInYear",
  sg: "CreatedHolidayProvider.holidaysInYear",
  metropole: "CreatedHolidayProvider.holidaysInYear",
};

/** Functions that throw nothing (documented without @throws), with the reason */
const NOT_THROWING: Readonly<Record<string, string>> = {
  isBizdaysError: "どんな値にも真偽値を返す（このライブラリの例外かを確かめる関数）",
  isValidDate: "日付の文字列でない値にも false を返す（確かめる関数）",
};

/** Wrong values of a date or a date-time, for the positions of a date (E-d) */
const DATE_VALUES: readonly [string, () => unknown][] = [
  ["実在しない日付", () => "2026-02-30"],
  ["範囲の外の年", () => "0999-12-31"],
  ["誤った時刻", () => "2026-11-20T25:00"],
  ["誤った月の年月日", () => ({ year: 2026, month: 13, day: 1 })],
  ["誤った時の年月日と時刻", () => ({ year: 2026, month: 11, day: 20, hour: 25, minute: 0 })],
  ["範囲の外の瞬間", () => ({ epochMilliseconds: 1e20 })],
  ["無効な Date", () => new Date(NaN)],
];
const DATE_STRING = /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/;

const docNameOf = (e: Entry): string => PROVIDER_DOC[e.owner] ?? e.docName;

/**
 * The codes a call of an entry throws, each with the first input that threw it.
 * @param entry - The entry.
 * @returns code -> input.
 */
function observedCodes(entry: Entry): Map<string, string> {
  const sample = SAMPLES[entry.sample]!;
  const out = new Map<string, string>();
  const run = (args: unknown[], how: string): void => {
    try {
      entry.fn(...args);
    } catch (e) {
      if (isBizdaysError(e) && !out.has(e.code)) out.set(e.code, how);
    }
  };
  sample().forEach((arg, at) => {
    for (const [kind, wrong] of WRONG) {
      const args = sample();
      args[at] = wrong();
      run(args, `引数 ${at + 1} に${kind}`);
    }
    if (typeof arg === "string" && DATE_STRING.test(arg))
      for (const [kind, wrong] of DATE_VALUES) {
        const args = sample();
        args[at] = wrong();
        run(args, `引数 ${at + 1} に${kind}`);
      }
  });
  return out;
}

const root = slashPath(fileURLToPath(new URL("..", import.meta.url)));
const docs = readDocs(root);
const known = knownCodes(readFileSync(`${root}/src/core/errors.ts`, "utf8"));
const { entries } = publicEntries();
const targets = entries.filter((e) => !e.deprecated);

/** The gaps (entry -> code -> input), the listed but not observed codes, and the problems */
function examine(): { gaps: Map<string, string>; unobserved: string[]; problems: string[] } {
  const gaps = new Map<string, string>();
  const unobserved: string[] = [];
  const problems: string[] = [];
  for (const entry of targets) {
    const name = docNameOf(entry);
    const doc = docs.get(name);
    if (doc === undefined) {
      problems.push(`${entry.label}: no documentation named ${name}`);
      continue;
    }
    const observed = observedCodes(entry);
    if (NOT_THROWING[entry.member] !== undefined && entry.owner === "root") {
      if (observed.size > 0)
        problems.push(`${entry.label} threw ${[...observed.keys()].join(", ")}`);
      continue;
    }
    const { codes, unresolved } = documentedCodes(docs, name, known);
    for (const u of unresolved) problems.push(`${entry.label}: the link ${u} has no @throws`);
    for (const [code, how] of observed)
      if (!codes.has(code) && !gaps.has(`${name}\t${code}`))
        gaps.set(`${name}\t${code}`, `${entry.label}: ${how}`);
    for (const code of codes) if (!observed.has(code)) unobserved.push(`${entry.label} ${code}`);
  }
  return { gaps, unobserved, problems };
}

const { gaps, unobserved, problems } = examine();

test("@throws: 公開の関数・メソッドのすべてに説明があり、{@link} の先にも @throws がある", () => {
  console.log(`対象 ${targets.length}（説明の名前 ${new Set(targets.map(docNameOf)).size}）`);
  assert.deepEqual(problems, []);
});

test(`@throws: 誤った値で投げた code は、説明の @throws にあるか、${LIST} の行にある`, () => {
  console.log(`説明にあるが、誤った値では起きなかった code: ${unobserved.length}`);
  const { added, stale } = listDifference(
    new Map([...gaps.keys()].map((k) => [k, ""])),
    new Map(list.rows.map((r) => [`${r.entry}\t${r.code}`, ""])),
  );
  for (const [k, how] of gaps) console.log(`説明にない: ${k.replace("\t", " ")}（${how}）`);
  assert.deepEqual({ added, stale }, { added: [], stale: [] });
});

test(`@throws: ${LIST} の行には、原因の印と 0.35.0 での扱いがある`, () => {
  assert.deepEqual(
    markProblems(LIST, list.rows, (r) => `${r.entry} ${r.code}`),
    [],
  );
});
