// The holiday providers of 0.36.0 (decisions.md #24, #26, #31): every bundled provider is made by
// createHolidayProvider, the holidays the library returns have the six properties of Holiday as their own, the errors
// of createHolidayProvider, the kind "national" with the Japanese provider, and the years the diagnostics check.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { DIAGNOSTIC_YEARS } from "../src/core/diagnose.ts";
import { createCalendar, type HolidayProvider, isBizdaysError } from "../src/index.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { alsaceMoselle, metropole } from "../src/fr/index.ts";
import { jp } from "../src/jp/index.ts";
import { createHolidayProvider } from "../src/provider/index.ts";
import { sg } from "../src/sg/index.ts";
import { england, northernIreland, scotland, wales } from "../src/uk/index.ts";

const BUNDLED: readonly [string, HolidayProvider][] = [
  ["jp", jp],
  ["england", england],
  ["wales", wales],
  ["scotland", scotland],
  ["northernIreland", northernIreland],
  ["sg", sg],
  ["metropole", metropole],
  ["alsaceMoselle", alsaceMoselle],
];
const HOLIDAY_KEYS = ["date", "name", "names", "kind", "confirmed", "key"];
const PROVIDER_KEYS = [
  "id",
  "timeZone",
  "language",
  "supportedYears",
  "dataVersion",
  "confirmedThrough",
  "holidaysInYear",
];

/** The code of what a call throws, or "ok" */
const codeOf = (f: () => unknown): string => {
  try {
    f();
    return "ok";
  } catch (error) {
    return isBizdaysError(error) ? error.code : String(error);
  }
};

/** A definition of a provider with one holiday a year (the members given replace the defaults) */
const definition = (members: Record<string, unknown> = {}): HolidayProvider =>
  ({
    id: "XX",
    timeZone: "UTC",
    language: "en",
    supportedYears: { from: 2020, to: 2030 },
    dataVersion: "1",
    holidaysInYear: (year: number) => [
      { date: `${year}-01-01`, name: "New Year", kind: "regular", confirmed: true },
    ],
    ...members,
  }) as HolidayProvider;

test("提供元: 同梱の 8 つは、どれも createHolidayProvider で作ったもの（7 つの項目を自分のキーとして持ち、凍っている）", () => {
  for (const [name, p] of BUNDLED) {
    assert.deepEqual(Object.keys(p), PROVIDER_KEYS, name);
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.supportedYears), name);
  }
});

test("提供元: 国のファイルに、年ごとの Map と、欠けうる項目の読みと、普通のオブジェクトの表がない", () => {
  const problems: string[] = [];
  for (const country of ["jp", "uk", "sg", "fr"]) {
    const dir = new URL(`../src/${country}/`, import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
      const text = readFileSync(new URL(file, dir), "utf8");
      const where = `src/${country}/${file}`;
      // A cache of computed years (createHolidayProvider keeps it)
      if (/new Map<number,\s*readonly\s+\w*Holiday/.test(text))
        problems.push(`${where}: a cache per year`);
      // A table looked up by a name or a year must be a Map (an index of a plain object reads Object.prototype)
      if (/:\s*(?:Readonly<)?Record<(?:string|number),/.test(text))
        problems.push(`${where}: a plain-object table`);
      // A property that may be missing: copied only when present, or read with another property as the fallback
      // (every entry has every property)
      if (
        /\.\.\.\(\s*[\w.]+ === undefined \? \{\}/.test(text) ||
        /\b\w+\.\w+\s*\?\?\s*\w+\.\w+/.test(text)
      )
        problems.push(`${where}: a property that may be missing`);
    }
  }
  assert.deepEqual(problems, []);
});

test('提供元: src で提供元の id を "JP" と比べるのは migrate.ts だけ', () => {
  const found: string[] = [];
  const walk = (dir: URL, path: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(new URL(`${entry.name}/`, dir), `${path}${entry.name}/`);
      else if (entry.name.endsWith(".ts")) {
        const text = readFileSync(new URL(entry.name, dir), "utf8");
        if (/===?\s*"JP"|"JP"\s*===?/.test(text)) found.push(`${path}${entry.name}`);
      }
    }
  };
  walk(new URL("../src/", import.meta.url), "src/");
  assert.deepEqual(found, ["src/core/migrate.ts"]);
});

test('kinds の "national": 日本の提供元の設定でも作成でき、診断は never-matches', () => {
  const options = {
    holidayProvider: jp,
    holidayPolicy: "open",
    closedRecurringRules: [{ holiday: true, kinds: ["national"] }],
  } as const;
  assert.equal(
    codeOf(() => createCalendar(options).isBusinessDay("2026-11-23")),
    "ok",
  );
  assert.equal(createCalendar(options).isBusinessDay("2026-11-23"), true);
  assert.deepEqual(
    diagnoseCalendar(options).map((d) => `${d.code} ${d.path}`),
    ["never-matches closedRecurringRules[0]"],
  );
});

test("createHolidayProvider: 決めた code で止める", () => {
  // (a) An unknown key of the definition
  assert.equal(
    codeOf(() => createHolidayProvider(definition({ nameEn: "x" }))),
    "invalid-argument",
  );
  // (b) A language that is not a BCP 47 tag in canonical form
  for (const language of ["EN", "not a tag", "", 1, undefined])
    assert.equal(
      codeOf(() => createHolidayProvider(definition({ language }))),
      "invalid-provider",
      String(language),
    );
  // (c) names with the provider's language; (d) a holiday with nameEn
  for (const holiday of [
    { date: "2026-01-01", name: "N", names: { en: "N" }, kind: "k", confirmed: true },
    { date: "2026-01-01", name: "N", nameEn: "N", kind: "k", confirmed: true },
  ]) {
    const p = createHolidayProvider(definition({ holidaysInYear: () => [holiday] }));
    assert.equal(
      codeOf(() => p.holidaysInYear(2026)),
      "invalid-provider-data",
    );
  }
  // (e) A year outside the supported years, and a year that is not an integer
  const p = createHolidayProvider(definition());
  for (const year of [2019, 2031, 1000, 9999])
    assert.equal(
      codeOf(() => p.holidaysInYear(year)),
      "out-of-range",
      String(year),
    );
  for (const year of [2026.5, "2026", Number.NaN])
    assert.equal(
      codeOf(() => p.holidaysInYear(year as never)),
      "invalid-argument",
      String(year),
    );
});

test("createHolidayProvider: 同じ年を 2 回求めても、計算の関数は 1 回しか呼ばれない", () => {
  const calls: number[] = [];
  const p = createHolidayProvider(
    definition({
      holidaysInYear: (year: number) => (
        calls.push(year),
        [{ date: `${year}-01-01`, name: "New Year", kind: "regular", confirmed: true }]
      ),
    }),
  );
  const first = p.holidaysInYear(2026);
  assert.equal(p.holidaysInYear(2026), first);
  const calendar = createCalendar({ holidayProvider: p });
  calendar.isBusinessDay("2026-01-01");
  calendar.holidaysInYear(2026);
  assert.deepEqual(calls, [2026]);
});

test("祝日の形: ライブラリが返す祝日は、6 つの項目を自分のキーとしてこの順に持ち、凍っている", () => {
  const problems: string[] = [];
  const check = (where: string, h: unknown): void => {
    if (h === undefined) return;
    if (Object.keys(h as object).join() !== HOLIDAY_KEYS.join() || !Object.isFrozen(h))
      problems.push(`${where}: ${JSON.stringify(h)}`);
  };
  let count = 0;
  for (const [name, p] of BUNDLED) {
    const calendar = createCalendar({ holidayProvider: p });
    const { from, to } = p.supportedYears;
    for (let year = from; year <= to; year++) {
      const list = p.holidaysInYear(year);
      for (const h of list) check(`${name}.holidaysInYear(${year})`, h);
      for (const h of calendar.holidaysInYear(year)) check(`calendar.holidaysInYear(${year})`, h);
      count += list.length;
      // The other methods on every holiday of the year
      for (const h of list) {
        check(`${name} holidayOn(${h.date})`, calendar.holidayOn(h.date));
        check(`${name} dayInfoOn(${h.date})`, calendar.dayInfoOn(h.date).holiday);
      }
    }
    for (const h of calendar.holidaysBetween(`${from}-01-01`, `${to}-12-31`))
      check(`${name} holidaysBetween`, h);
  }
  assert.deepEqual(problems, []);
  assert.ok(count > 9000, String(count));
});

test("診断の年の範囲: 同梱の 8 つの提供元の対応年はどれも DIAGNOSTIC_YEARS の中にあり、DIAGNOSTIC_YEARS は 1901〜2099 の中にある（decisions.md の 31 番）", () => {
  for (const [name, p] of BUNDLED) {
    assert.ok(p.supportedYears.from >= DIAGNOSTIC_YEARS.from, name);
    assert.ok(p.supportedYears.to <= DIAGNOSTIC_YEARS.to, name);
  }
  // No year divisible by 100 but not by 400 (1900, 2100): the leap years inside follow the rule of four
  assert.ok(DIAGNOSTIC_YEARS.from >= 1901);
  assert.ok(DIAGNOSTIC_YEARS.to <= 2099);
});
