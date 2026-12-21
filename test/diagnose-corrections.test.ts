/**
 * The diagnostics corrected in 0.32.10 (decisions.md #31): C1 the sequential removal of a specific date across the
 * start of the diagnostic range with a counting rule, C2 the relatedPath of redundant, C3 the years named by
 * redundant and never-matches, C4 rules outside the supported years with outOfRangePolicy "throw".
 * Every test checks the items of the diagnostics and, with the judgement, what they claim
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, type CalendarOptions, type HolidayProvider } from "../src/index.ts";
import { SHORT_PROVIDER, testProvider } from "./support/provider.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { sg } from "../src/sg/index.ts";

type Obj = Record<string, unknown>;
type Item = { severity: string; code: string; path: string; relatedPath?: string; message: string };

const diagnosed = (o: Obj): Item[] => diagnoseCalendar(o as CalendarOptions) as Item[];
/** severity, code, path and relatedPath of each item */
const items = (o: Obj): string[] =>
  diagnosed(o).map(
    (d) => `${d.severity} ${d.code} ${d.path}${d.relatedPath ? ` <- ${d.relatedPath}` : ""}`,
  );
/** The judgement of every day from `from` to `to` (the error code when it throws) */
const results = (o: Obj, from: string, to: string): string[] => {
  const c = createCalendar(o as CalendarOptions);
  const out: string[] = [];
  for (
    let t = Date.parse(`${from}T00:00:00Z`);
    t <= Date.parse(`${to}T00:00:00Z`);
    t += 86_400_000
  ) {
    const date = new Date(t).toISOString().slice(0, 10);
    try {
      out.push(`${date} ${c.isBusinessDay(date)}`);
    } catch (e) {
      out.push(`${date} throws ${(e as { code?: string }).code}`);
    }
  }
  return out;
};
/** The options without the elements at the reported paths */
const withoutReported = (o: Obj, paths: readonly string[]): Obj => {
  const out: Obj = { ...o };
  for (const key of Object.keys(o)) {
    if (!Array.isArray(o[key])) continue;
    out[key] = (o[key] as unknown[]).filter((_, i) => !paths.includes(`${key}[${i}]`));
  }
  return out;
};
const reportedPaths = (o: Obj): string[] =>
  diagnosed(o)
    .filter((d) => d.code === "redundant")
    .map((d) => d.path);

/** Closed on Monday and Thursday; open on the 2nd to 5th; the 6th business day of a week from Sunday */
const COUNTING = {
  closedWeekdays: [1, 4],
  openRecurringRules: [{ dayOfMonth: [2, 3, 4, 5] }, { businessDayOfWeek: 6, weekStart: 0 }],
};

test("0.32.10 C1: 数える規則がある設定で、診断の範囲の始まりをまたぐ個別の日付は、1 回目の診断で redundant に出る", () => {
  const options = { ...COUNTING, openDates: [{ from: "1954-12-25", to: "1955-01-05" }] };
  assert.deepEqual(items(options), [
    "info redundant openDates[0]",
    "info redundant openRecurringRules[1]",
  ]);
  // Removing the reported items together changes no result in the diagnostic range, and the options after the
  // removal have no redundant item left (the sequential removal is complete)
  const after = withoutReported(options, reportedPaths(options));
  assert.deepEqual(
    results(after, "1955-01-01", "1955-03-31"),
    results(options, "1955-01-01", "1955-03-31"),
  );
  assert.deepEqual(
    results(after, "2026-01-01", "2026-12-31"),
    results(options, "2026-01-01", "2026-12-31"),
  );
  assert.deepEqual(items(after), []);
  // The week of 1955-01-01 starts on 1954-12-26, outside the range: there removing the date does change the result,
  // and the diagnostics do not compare it (the promise covers the days of the range only)
  assert.notDeepEqual(
    results(after, "1954-12-26", "1954-12-31"),
    results(options, "1954-12-26", "1954-12-31"),
  );
});

test("0.32.10 C1: 数える規則が残る設定でも、範囲の始まりをまたぐ個別の日付は、範囲の外の日を比べずに redundant に出る", () => {
  // The rule of June does not change in January: the specific date is removable on the days of the range; the
  // days of its week before 1955 change but are outside the range
  const options = {
    ...COUNTING,
    closedRecurringRules: [{ businessDayOfMonth: 25, months: [6] }],
    openDates: [{ from: "1954-12-25", to: "1955-01-05" }],
  };
  assert.ok(items(options).includes("info redundant openDates[0]"), items(options).join());
  const after = withoutReported(options, reportedPaths(options));
  for (const [from, to] of [
    ["1955-01-01", "1955-12-31"],
    ["2026-01-01", "2026-12-31"],
  ])
    assert.deepEqual(results(after, from!, to!), results(options, from!, to!));
  assert.notDeepEqual(
    results(after, "1954-12-26", "1954-12-31"),
    results(options, "1954-12-26", "1954-12-31"),
  );
});

test("0.32.10 C2: redundant の relatedPath は、その規則が決めていた日（個別の日付を残した設定で）で求める", () => {
  // A rule whose days are all decided by a specific date decided no day: no relatedPath
  const covered = {
    closedRecurringRules: [{ weekday: 3, months: [1] }, { weekday: 3 }],
    closedDates: [{ from: "1955-01-01", to: "2099-12-31" }],
  };
  // The date closes every day of the diagnostic range, so no-business-day is reported too (0.33.0: closed dates
  // that run to the edges of the judgeable days are part of that check)
  assert.deepEqual(items(covered), [
    "warning no-business-day ",
    "info redundant closedRecurringRules[0]",
  ]);
  // A specific date covers only some of its days: the days it decided are decided by the later rule
  const partly = { ...covered, closedDates: [{ from: "2001-01-01", to: "2001-01-31" }] };
  assert.deepEqual(items(partly), [
    "info redundant closedRecurringRules[0] <- closedRecurringRules[1]",
  ]);
  // After the removal the later rule is closedRecurringRules[0]
  const c = createCalendar(withoutReported(partly, ["closedRecurringRules[0]"]) as CalendarOptions);
  assert.equal(c.dayInfoOn("2002-01-02").optionPath, "closedRecurringRules[0]");
  assert.equal(c.dayInfoOn("2001-01-03").optionPath, "closedDates[0]");
  // With a rule counting the own business days, the scan range is judged without specific dates (the proviso of
  // decisions.md #31): the rule points to the rule that decides the same days outside the long date
  const countingCovered = {
    ...covered,
    closedRecurringRules: [
      ...covered.closedRecurringRules,
      { businessDayOfMonth: 25, months: [6] },
    ],
  };
  assert.ok(
    items(countingCovered).includes(
      "info redundant closedRecurringRules[0] <- closedRecurringRules[1]",
    ),
    items(countingCovered).join(),
  );
  // With a counting rule, a long specific date: every day it decided is decided by the later date
  const counting = {
    closedRecurringRules: [{ businessDayOfMonth: 25 }],
    closedDates: [
      { from: "2030-01-01", to: "2040-12-31" },
      { from: "2029-01-01", to: "2041-12-31" },
    ],
  };
  assert.deepEqual(items(counting), ["info redundant closedDates[0] <- closedDates[1]"]);
  const d = createCalendar(withoutReported(counting, ["closedDates[0]"]) as CalendarOptions);
  // After the removal the later date is closedDates[0]
  for (const date of ["2030-01-01", "2035-06-15", "2040-12-31"])
    assert.equal(d.dayInfoOn(date).optionPath, "closedDates[0]");
});

test("0.32.10 C3: redundant の調べた年は実際に比べた日を含み、数える規則の never-matches は範囲の外に続くとき調べた年を添える", () => {
  const messageOf = (o: Obj, path: string): string =>
    diagnosed(o).find((d) => d.path === path)!.message;
  // The 6th business day of a week is decided on 1955-01-08 (a month around the specific date): 1955 is named
  const early = { ...COUNTING, openDates: [{ from: "1955-01-02", to: "1955-01-05" }] };
  assert.equal(
    createCalendar(early as CalendarOptions).dayInfoOn("1955-01-08").optionPath,
    "openRecurringRules[1]",
  );
  assert.equal(
    messageOf(early, "openRecurringRules[1]"),
    "Removing this rule does not change any result (checked 1955, 2001-2028)",
  );
  assert.equal(
    messageOf(
      { ...COUNTING, openDates: [{ from: "2030-01-02", to: "2030-01-05" }] },
      "openRecurringRules[1]",
    ),
    "This rule is never used: other rules decide every day it matches (checked 2001-2030)",
  );
  // The rule decides 2100-01-09 (the week of the specific date has six business days), outside the range: the
  // years are named
  const late = { ...COUNTING, openDates: [{ from: "2099-12-30", to: "2100-01-05" }] };
  assert.equal(
    createCalendar(late as CalendarOptions).dayInfoOn("2100-01-09").optionPath,
    "openRecurringRules[1]",
  );
  assert.deepEqual(items(late), ["warning never-matches openRecurringRules[1]"]);
  assert.equal(
    messageOf(late, "openRecurringRules[1]"),
    "This rule matches no day: no week has that many business days of the counting basis in the selected months within its effective period (checked 1955-2099 only)",
  );
  // An effective period inside the range: nothing is added
  const inside = {
    ...COUNTING,
    openRecurringRules: [
      COUNTING.openRecurringRules[0],
      { ...COUNTING.openRecurringRules[1], effectiveFrom: "2000-01-01", effectiveTo: "2050-12-31" },
    ],
  };
  assert.equal(
    messageOf(inside, "openRecurringRules[1]"),
    "This rule matches no day: no week has that many business days of the counting basis in the selected months within its effective period",
  );
});

/** A provider whose supported years reach beyond the diagnostic range, with New Year's Day only */
const WIDE_PROVIDER: HolidayProvider<string> = testProvider({
  id: "WIDE",
  timeZone: "UTC",
  supportedYears: { from: 1950, to: 2110 },
  dataVersion: "2026-11",
  holidaysInYear: (year) => [
    {
      date: `${year}-01-01`,
      name: "New Year",
      kind: "regular",
      key: "new-year",
      confirmed: true,
    },
  ],
});

test("0.32.10 C3: 祝日に従う規則の never-matches は、提供元の対応年が診断の範囲の外にもあるとき、調べた年を添える", () => {
  const rule = { holiday: true, months: [2] };
  const wide = diagnosed({ holidayProvider: WIDE_PROVIDER, closedRecurringRules: [rule] });
  assert.deepEqual(
    wide.map((d) => `${d.code} ${d.message}`),
    [
      "never-matches This rule matches no day: no holiday of the selected kinds, keys, weekdays and months within its effective period (checked 1955-2099 only)",
    ],
  );
  // Supported years inside the range: no holiday can be found outside it, so nothing is added
  const short = diagnosed({
    holidayProvider: SHORT_PROVIDER,
    outOfRangePolicy: "ignore",
    closedRecurringRules: [rule],
  });
  assert.deepEqual(
    short.map((d) => `${d.code} ${d.message}`),
    [
      "never-matches This rule matches no day: no holiday of the selected kinds, keys, weekdays and months within its effective period",
    ],
  );
  // Without a provider there is no holiday on any day
  assert.deepEqual(
    diagnosed({ closedRecurringRules: [rule] }).map((d) => d.message),
    ["This rule matches no day: there are no holidays without a holiday provider"],
  );
});

/** Singapore (2020-2027) with outOfRangePolicy "throw", one closing rule effective 2030-2035 */
const PERIOD = { effectiveFrom: "2030-01-01", effectiveTo: "2035-12-31" };
const RULES: Record<string, Obj> = {
  weekday: { weekday: 1 },
  "day of month": { dayOfMonth: 15 },
  "nth weekday": { weekday: 1, nth: 2 },
  cycle: { cycle: 3, anchor: "2030-01-01", positions: [1] },
  '"after-holiday" weekday': { weekday: 1, holidayOverlapPolicy: "after-holiday" },
  holiday: { holiday: true },
  dayAfterHoliday: { dayAfterHoliday: true },
  dayBeforeHoliday: { dayBeforeHoliday: true },
  "nth business day of a month": { businessDayOfMonth: 1 },
  "nth business day of a week": { businessDayOfWeek: 1, weekStart: 1 },
};
const outside = (policy: string, rule: Obj): Obj => ({
  holidayProvider: sg,
  outOfRangePolicy: policy,
  closedRecurringRules: [{ ...rule, ...PERIOD }],
});

test('0.32.10 C4: outOfRangePolicy: "throw" で有効期間が対応年の外の規則は、種類によらず out-of-range だけで、直し方を言う', () => {
  for (const [name, rule] of Object.entries(RULES)) {
    const list = diagnosed(outside("throw", rule));
    assert.deepEqual(
      list.map((d) => `${d.severity} ${d.code} ${d.path} <- ${d.relatedPath}`),
      ["warning out-of-range closedRecurringRules[0] <- holidayProvider"],
      name,
    );
    assert.equal(
      list[0]!.message,
      'The effective period is outside the years supported by holiday provider SG (2020-2027); looking up these dates throws, so this rule is never used. Move the effective period of the rule into 2020-2027, or set outOfRangePolicy: "ignore" to treat the days outside these years as days without holidays',
      name,
    );
  }
  // The judgement does throw there
  assert.throws(
    () =>
      createCalendar(outside("throw", RULES.weekday!) as CalendarOptions).isBusinessDay(
        "2030-01-07",
      ),
    {
      code: "out-of-range",
    },
  );
});

test('0.32.10 C4: outOfRangePolicy: "throw" で対応年の外の同じ規則 2 つは、どちらも out-of-range だけ（shadowed も出さない）', () => {
  const rule = { weekday: 1, ...PERIOD };
  const list = diagnosed({
    holidayProvider: sg,
    outOfRangePolicy: "throw",
    closedRecurringRules: [rule, rule],
  });
  assert.deepEqual(
    list.map((d) => `${d.code} ${d.path}`),
    ["out-of-range closedRecurringRules[0]", "out-of-range closedRecurringRules[1]"],
  );
});

test('0.32.10 C4: outOfRangePolicy: "ignore" の同じ設定の項目は変わらない（out-of-range と、当たる日がない規則の never-matches）', () => {
  const expected: Record<string, string[]> = {
    holiday: ["out-of-range", "never-matches"],
    dayAfterHoliday: ["out-of-range", "never-matches"],
    dayBeforeHoliday: ["out-of-range", "never-matches"],
  };
  for (const [name, rule] of Object.entries(RULES)) {
    const list = diagnosed(outside("ignore", rule));
    assert.deepEqual(
      list.map((d) => d.code),
      expected[name] ?? ["out-of-range"],
      name,
    );
    assert.equal(
      list[0]!.message,
      "The effective period is outside the years supported by holiday provider SG (2020-2027); holidays are not considered for these dates",
      name,
    );
  }
});

test('0.32.10 C4: outOfRangePolicy: "throw" で対応年の外の個別の日付の out-of-range も、直し方を言う', () => {
  const list = diagnosed({
    holidayProvider: sg,
    outOfRangePolicy: "throw",
    closedDates: ["2030-01-07"],
  });
  assert.deepEqual(
    list.map((d) => `${d.severity} ${d.code} ${d.path}`),
    ["warning out-of-range closedDates[0]"],
  );
  assert.equal(
    list[0]!.message,
    'The date is outside the years supported by holiday provider SG (2020-2027); looking up this date throws. Move the date into 2020-2027, or set outOfRangePolicy: "ignore" to treat the days outside these years as days without holidays',
  );
});
