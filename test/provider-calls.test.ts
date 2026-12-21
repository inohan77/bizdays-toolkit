// How many times a diagnosis calls a holiday provider (decisions.md #24): once per year of each provider, however many
// rules there are. 0.35.1 called a provider without confirmedThrough once per rule for each year a rule with asOf
// looked at (the fourth security audit, candidate U-1: 3, 12 and 42 calls with 1, 10 and 40 rules). Counted with a
// provider that has no memo of its own (a provider made by createHolidayProvider remembers its years, which would hide
// the calls); the compute function of such a provider is counted separately.
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { createCalendar } from "../src/index.ts";
import { createHolidayProvider } from "../src/provider/index.ts";
import { testProvider } from "./support/provider.ts";

/** A provider without a memo and without confirmedThrough; its holidays from 2030 are predictions */
const countedProvider = () => {
  const calls = new Map<number, number>();
  const provider = testProvider({
    supportedYears: { from: 2000, to: 2099 },
    holidaysInYear: (year: number) => {
      calls.set(year, (calls.get(year) ?? 0) + 1);
      return [{ date: `${year}-05-05`, name: "h", kind: "regular", confirmed: year < 2030 }];
    },
  });
  return { calls, provider };
};
/** n nth-business-day rules ending in 2050 (they depend on holidays: no-more-matches checks the years confirmed) */
const rules = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    businessDayOfMonth: i < 20 ? i + 1 : -(i - 19),
    effectiveTo: "2050-12-31",
  }));

for (const n of [1, 10, 40]) {
  test(`provider calls: a diagnosis with asOf and ${n} rule(s) calls the provider once per year`, () => {
    const { calls, provider } = countedProvider();
    diagnoseCalendar(
      { holidayProvider: provider, closedWeekdays: [0, 6], closedRecurringRules: rules(n) },
      { asOf: "2026-01-01" },
    );
    assert.equal(calls.get(2050), 1);
    assert.deepEqual(
      [...calls].filter(([, count]) => count !== 1),
      [],
    );
  });
}

/** The day `dayOfYear` days after January 1 of `year` (YYYY-MM-DD) */
const dateOf = (year: number, dayOfYear: number): string => {
  const d = new Date(Date.UTC(2000, 0, 1));
  d.setUTCFullYear(year, 0, 1 + dayOfYear);
  return d.toISOString().slice(0, 10);
};

// The input of the audit's candidate U-1 as it was (given with the reply to the third report of 0.36.0, made for the
// 0.36.0 form: language instead of nameEn): n holidays a year with keys, and n day-after-holiday rules each choosing one
// key. 0.35.1 called the provider 3, 12 and 42 times for 2050, and 274, 940 and 3,160 times in all
for (const n of [1, 10, 40]) {
  test(`provider calls: the input of the audit's candidate U-1 with ${n} rule(s) calls the provider once per year`, () => {
    const calls = new Map<number, number>();
    const provider = testProvider({
      id: "X",
      supportedYears: { from: 2000, to: 2099 },
      holidaysInYear: (year: number) => {
        calls.set(year, (calls.get(year) ?? 0) + 1);
        return Array.from({ length: n }, (_, i) => ({
          date: dateOf(year, 3 * i),
          name: `H${i}`,
          kind: "regular",
          confirmed: true,
          key: `k${i}`,
        }));
      },
    });
    const found = diagnoseCalendar(
      {
        holidayProvider: provider,
        closedRecurringRules: Array.from({ length: n }, (_, i) => ({
          dayAfterHoliday: true,
          keys: [`k${i}`],
          effectiveTo: "2099-12-31",
        })),
      },
      { asOf: "2026-01-01" },
    );
    assert.deepEqual(found, []);
    assert.equal(calls.get(2050), 1);
    assert.equal(calls.size, 100);
    assert.deepEqual(
      [...calls].filter(([, count]) => count !== 1),
      [],
    );
  });
}

// The provider of a basis calendar (calendar of a rule) is read by the calendar itself, through its own memo, and by
// the diagnosis once: at most twice a year, whatever the number of rules (decisions.md #24)
for (const n of [1, 10, 40]) {
  test(`provider calls: the provider of a basis calendar is called at most twice a year with ${n} rule(s)`, () => {
    const { calls, provider } = countedProvider();
    const basis = createCalendar({ holidayProvider: provider, closedWeekdays: [0, 6] });
    diagnoseSchedule(
      {
        weekdayValues: ["F", "W", "W", "W", "W", "W", "F"],
        recurringRules: rules(n).map((r) => ({ ...r, calendar: basis, value: "X" })),
      },
      { asOf: "2026-01-01" },
    );
    assert.ok(calls.size > 0);
    assert.deepEqual(
      [...calls].filter(([, count]) => count > 2),
      [],
    );
  });
}

test("provider calls: a schedule diagnosis with asOf calls the provider once per year too", () => {
  const { calls, provider } = countedProvider();
  diagnoseSchedule(
    {
      holidayProvider: provider,
      weekdayValues: ["F", "W", "W", "W", "W", "W", "F"],
      holidayPolicy: { value: "F" },
      recurringRules: rules(10).map((r) => ({ ...r, value: "X" })),
    },
    { asOf: "2026-01-01" },
  );
  assert.deepEqual(
    [...calls].filter(([, count]) => count !== 1),
    [],
  );
});

test("provider calls: a provider made by createHolidayProvider computes each year once", () => {
  const calls = new Map<number, number>();
  const provider = createHolidayProvider({
    id: "XX",
    timeZone: "UTC",
    language: "en",
    supportedYears: { from: 2000, to: 2099 },
    dataVersion: "test",
    holidaysInYear: (year: number) => {
      calls.set(year, (calls.get(year) ?? 0) + 1);
      return [
        {
          date: `${year}-05-05`,
          name: "h",
          names: undefined,
          kind: "regular",
          confirmed: year < 2030,
          key: undefined,
        },
      ];
    },
  });
  for (let i = 0; i < 2; i++)
    diagnoseCalendar(
      { holidayProvider: provider, closedWeekdays: [0, 6], closedRecurringRules: rules(40) },
      { asOf: "2026-01-01" },
    );
  assert.equal(calls.get(2050), 1);
  assert.deepEqual(
    [...calls].filter(([, count]) => count !== 1),
    [],
  );
});
