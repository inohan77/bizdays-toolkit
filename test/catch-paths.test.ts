// Paths that reach the catch clauses of the diagnostics (docs/development-log.md, 0.30.6;
// scripts/check-catch-coverage.ts checks that the catch clauses of src/core are taken by the tests).
// A provider that starts throwing part-way (throwingAfter of test/support/faulty.ts) is outside the provider
// contract (the same result for the same year), so the content of the diagnostics is undefined (the section of
// docs/providers.ja.md on the provider contract and the handling of mistakes). Here it is only checked that the
// diagnostics return a list without throwing. Since 0.36.0 one diagnosis reads each year of a provider once
// (decisions.md #24), so such a provider answers every read of one diagnosis; an error thrown during the diagnostics
// between rules is checked by the unit tests of run (test/unit/core/diagnose-removal.test.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { throwingAfter, throwingInYear } from "./support/faulty.ts";

/**
 * Options with rules that depend on holidays, nth-business-day rules, moves, specific dates and rules compared by
 * removal (candidates for redundant)
 */
const CONFIGS: readonly Record<string, unknown>[] = [
  { closedRecurringRules: [{ holiday: true, months: [5] }, { holiday: true }] },
  { closedRecurringRules: [{ dayAfterHoliday: true }, { dayAfterHoliday: true, months: [1] }] },
  {
    closedRecurringRules: [{ businessDayOfMonth: 1 }, { weekday: 3 }],
    closedDates: ["2026-02-02"],
  },
  {
    closedRecurringRules: [
      { weekday: 1, holidayOverlapPolicy: "after-holiday" },
      { weekday: 1, months: [2] },
    ],
  },
  {
    holidayPolicy: "open",
    closedRecurringRules: [
      { dayOfMonth: 5 },
      { dayOfMonth: 5, months: [3] },
      { holiday: true, kinds: ["regular"] },
    ],
    openDates: ["2026-05-04"],
  },
  {
    closedRecurringRules: [
      { dayBeforeHoliday: true, skipWeekdays: [0, 6] },
      { cycle: 3, anchor: "2026-01-01", positions: [1] },
    ],
    closedDates: ["2026-05-01"],
  },
];

test("診断の catch 節: 途中から例外を投げる提供元でも、診断は例外を投げずに一覧を返す", () => {
  let reported = 0;
  // The combinations that reach them (the number of calls after which it throws, the year in which it throws).
  // Throwing in every year reaches the catch clauses of the judgement of holiday rules and of the whole of the
  // diagnostics between rules; throwing in 2026 only reaches the catch clause for the value of each day (checked
  // with scripts/check-catch-coverage.ts)
  for (const [calls, year] of [
    [1, undefined],
    [2, undefined],
    [1, 2026],
  ] as const)
    for (const options of CONFIGS) {
      const provider = throwingAfter(calls, year === undefined ? {} : { year });
      const list = diagnoseCalendar({ holidayProvider: provider, ...options });
      assert.ok(Array.isArray(list));
      if (list.some((d) => d.severity === "error" && d.path === "holidayProvider")) reported++;
      const schedule = diagnoseSchedule({
        holidayProvider: throwingAfter(calls, year === undefined ? {} : { year }),
        weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
        holidayPolicy: { value: "h" },
        recurringRules: ((options["closedRecurringRules"] as Record<string, unknown>[]) ?? []).map(
          (r) => ({
            ...r,
            value: "x",
          }),
        ),
      });
      assert.ok(Array.isArray(schedule));
    }
  // One diagnosis reads each year once (0.36.0): the provider never reaches the read from which it throws
  assert.equal(reported, 0);
});

test("診断の catch 節: 提供元が投げた例外は、code が out-of-range でも提供元の誤り（invalid-provider-data）として報告する（0.34.0。0.33.5 までは out-of-range）", () => {
  // Whatever a provider's code throws is the provider's error, whatever its code (a provider that calls another
  // provider passes on that provider's out-of-range; decisions.md #30). Since 0.36.0 the check of the provider data
  // meets it (one diagnosis reads each year once; until 0.35.1 this used a provider that throws from its second read
  // of a year, met during the diagnostics between rules)
  const list = diagnoseCalendar({
    holidayProvider: throwingInYear(2026, "out-of-range"),
    closedRecurringRules: [{ holiday: true }],
  });
  assert.ok(
    list.some(
      (d) =>
        d.severity === "error" &&
        d.code === "invalid-provider-data" &&
        d.path === "holidayProvider",
    ),
    JSON.stringify(list),
  );
  assert.ok(!list.some((d) => d.code === "out-of-range"), JSON.stringify(list));
});

test('診断の catch 節: asOf つきの expired で、"after-holiday" の規則の祝日の続きを引く提供元が投げても、診断は例外を投げない', () => {
  // checkExpired runs before the other checks and outside their catch clause; for an "after-holiday" rule that
  // ended more than 31 days before asOf it looks up the block of holidays before asOf (moveBlockStart). A provider
  // that throws in that year makes the block unknown: expired is not reported (on the safe side), and the error
  // of the provider is reported by the data check
  const rule = {
    dayOfMonth: 1,
    months: [3],
    holidayOverlapPolicy: "after-holiday",
    effectiveTo: "2026-03-01",
  };
  const expected = [["error", "invalid-provider-data", "holidayProvider"]];
  const calendar = diagnoseCalendar(
    { holidayProvider: throwingInYear(2026), closedRecurringRules: [rule] },
    { asOf: "2026-06-01" },
  );
  assert.deepEqual(
    calendar.map((d) => [d.severity, d.code, d.path]),
    expected,
  );
  const schedule = diagnoseSchedule(
    {
      holidayProvider: throwingInYear(2026),
      weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
      holidayPolicy: { value: "h" },
      recurringRules: [{ ...rule, value: "x" }],
    },
    { asOf: "2026-06-01" },
  );
  assert.deepEqual(
    schedule.map((d) => [d.severity, d.code, d.path]),
    expected,
  );
});
