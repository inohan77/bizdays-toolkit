import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCalendar,
  createSchedule,
  isBizdaysError,
  type CalendarOptions,
  type HolidayProvider,
} from "../src/index.ts";
import { SHORT_PROVIDER, testProvider } from "./support/provider.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { sg } from "../src/sg/index.ts";

const brief = (list: readonly { severity: string; code: string; path: string }[]) =>
  list.map((d) => [d.severity, d.code, d.path]);

// expired follows from comparing day numbers (holidays are looked up only to withhold it after a block of holidays
// longer than 31 days. decisions.md #30), so it is checked with the short provider (2025-2027)
const options = {
  holidayProvider: SHORT_PROVIDER,
  closedWeekdays: [0, 6],
  closedRecurringRules: [
    { weekday: 1, name: "月曜定休", effectiveTo: "2027-03-31" },
    { weekday: 2, name: "火曜定休", effectiveFrom: "2027-04-01" },
  ],
  closedAnnualDates: [
    { from: "08-13", to: "08-16", effectiveTo: "2026-12-31" },
    { from: "12-29", to: "01-03" },
  ],
  closedDates: [
    "2025-11-28",
    { from: "2026-07-13", to: "2026-07-16", name: "臨時休業" },
    "2027-11-29",
  ],
  openDates: ["2026-07-15"],
};

test("asOf: 基準日より前に終わった規則・日付が info の expired になる。省略時の結果は変わらない", () => {
  assert.deepEqual(brief(diagnoseCalendar(options)), [], "asOf なし");
  assert.deepEqual(brief(diagnoseCalendar(options, {})), [], "空のオプション");
  // The order is the priority of the judgement (openDates → closedDates → closedAnnualDates →
  // closedRecurringRules)
  assert.deepEqual(brief(diagnoseCalendar(options, { asOf: "2027-10-23" })), [
    ["info", "expired", "openDates[0]"],
    ["info", "expired", "closedDates[0]"],
    ["info", "expired", "closedDates[1]"],
    ["info", "expired", "closedAnnualDates[0]"],
    ["info", "expired", "closedRecurringRules[0]"],
  ]);
  // A last day equal to the reference date is not expired (effective through that day). The summer closing of
  // 2026 (August 13-16) has passed by then, so it matches no day to its end: no-more-matches (0.33.0)
  assert.deepEqual(brief(diagnoseCalendar(options, { asOf: "2026-12-31" })), [
    ["info", "expired", "openDates[0]"],
    ["info", "expired", "closedDates[0]"],
    ["info", "expired", "closedDates[1]"],
    ["info", "no-more-matches", "closedAnnualDates[0]"],
  ]);
  const d = diagnoseCalendar(options, { asOf: "2027-10-23" }).find(
    (x) => x.path === "closedRecurringRules[0]",
  )!;
  assert.match(d.message, /2027-03-31/);
  assert.match(d.message, /2027-10-23/);
});

test("asOf: スケジュールでも同じ。redundant などとは独立に返す", () => {
  // holidayPolicy "ignore": holidays change no value, which holidays-ignored would report otherwise (0.33.0)
  const schedule = {
    holidayProvider: SHORT_PROVIDER,
    holidayPolicy: "ignore" as const,
    weekdayValues: [0, 1, 1, 1, 1, 1, 0],
    dates: [{ date: "2026-01-02", value: 0 }],
    annualDates: [{ from: "08-13", to: "08-16", value: 0, effectiveTo: "2026-12-31" }],
    recurringRules: [{ weekday: 1, value: 2, effectiveTo: "2026-06-30" }],
  };
  assert.deepEqual(brief(diagnoseSchedule(schedule, { asOf: "2027-01-01" })), [
    ["info", "expired", "dates[0]"],
    ["info", "expired", "annualDates[0]"],
    ["info", "expired", "recurringRules[0]"],
  ]);
  assert.deepEqual(brief(diagnoseSchedule(schedule, { asOf: "2026-01-01" })), []);
});

test("asOf: 対応年の外の基準日でも例外にならず（祝日を引かない）、知らないキーと誤りは例外", () => {
  assert.deepEqual(
    brief(
      diagnoseCalendar(
        { holidayProvider: SHORT_PROVIDER, closedDates: ["2026-01-02"] },
        { asOf: "2200-01-01" },
      ),
    ),
    [["info", "expired", "closedDates[0]"]],
  );
  const cases: [unknown, string][] = [
    // An unknown key is invalid-argument (0.35.0; 0.34.x ignored it)
    [{ asOf: "2026-10-23", future: true }, "invalid-argument"],
    [{ future: undefined }, "invalid-argument"],
    ["2026-10-23", "invalid-argument"],
    [null, "invalid-argument"],
    [[1], "invalid-argument"],
    [{ asOf: 20261023 }, "invalid-date"],
    [{ asOf: "2026-13-01" }, "invalid-date"],
    [{ asOf: new Date() }, "invalid-date"],
    [{ asOf: "2026-10-23T10:00" }, "invalid-date"],
  ];
  for (const [arg, code] of cases) {
    assert.throws(
      () => diagnoseCalendar({}, arg as never),
      (e: unknown) => isBizdaysError(e) && e.code === code,
      JSON.stringify(arg),
    );
  }
  // A mistake in the options is a diagnostic result, not an error (the handling differs)
  assert.equal(diagnoseCalendar("not an object" as never)[0]?.code, "invalid-option");
});

test('asOf: "after-holiday" の規則は、振替先が終わりの日の後に残るので、終わりから 31 日を過ぎるまで expired にしない', () => {
  // Mondays closed, ending on July 20 (Marine Day), moves to the 21st (the effective period is judged on the
  // original day. decisions.md #13)
  const shifted = {
    holidayProvider: SHORT_PROVIDER,
    closedRecurringRules: [
      {
        weekday: 1 as const,
        holidayOverlapPolicy: "after-holiday" as const,
        effectiveTo: "2026-07-20",
        name: "Mon",
      },
    ],
  };
  const info = createCalendar(shifted).dayInfoOn("2026-07-21");
  assert.equal(info.open, false);
  assert.equal(info.shiftedFrom, "2026-07-20");
  for (const asOf of ["2026-07-21", "2026-08-20"])
    assert.deepEqual(brief(diagnoseCalendar(shifted, { asOf })), [], asOf);
  // expired once 31 days (the farthest a move can reach) have passed. The last day in the message stays
  // effectiveTo
  const d = diagnoseCalendar(shifted, { asOf: "2026-08-21" });
  assert.deepEqual(brief(d), [["info", "expired", "closedRecurringRules[0]"]]);
  assert.match(d[0]!.message, /ended on 2026-07-20/);
  // A rule without a move is expired from the day after its last day, as before
  const plain = {
    ...shifted,
    closedRecurringRules: [{ weekday: 1 as const, effectiveTo: "2026-07-20", name: "Mon" }],
  };
  assert.deepEqual(brief(diagnoseCalendar(plain, { asOf: "2026-07-21" })), [
    ["info", "expired", "closedRecurringRules[0]"],
  ]);
  // The same for a rule of a schedule
  const schedule = {
    holidayProvider: SHORT_PROVIDER,
    weekdayValues: [0, 1, 1, 1, 1, 1, 0],
    recurringRules: [
      {
        weekday: 1 as const,
        holidayOverlapPolicy: "after-holiday" as const,
        effectiveTo: "2026-07-20",
        value: 0,
      },
    ],
  };
  assert.deepEqual(brief(diagnoseSchedule(schedule, { asOf: "2026-07-21" })), []);
  assert.deepEqual(brief(diagnoseSchedule(schedule, { asOf: "2026-08-21" })), [
    ["info", "expired", "recurringRules[0]"],
  ]);
});

test("asOf: 終わりのない設定には、どの基準日でも expired を出さない", () => {
  // The expired test of the oracle skips the diagnostics of options without an item ending before the reference
  // date, so it is checked here
  const endless = {
    holidayProvider: SHORT_PROVIDER,
    closedWeekdays: [0, 6],
    closedRecurringRules: [
      { weekday: 1 as const, holidayOverlapPolicy: "after-holiday" as const },
      { dayOfMonth: 15, effectiveFrom: "2026-01-01" },
    ],
    closedAnnualDates: ["12-31", { from: "08-13", to: "08-16" }],
  };
  for (const asOf of ["1955-01-01", "2026-07-21", "2099-12-31", "2200-01-01"])
    assert.deepEqual(
      brief(diagnoseCalendar(endless, { asOf })).filter(([, code]) => code === "expired"),
      [],
      asOf,
    );
});

test("asOf: 第 n 営業日を数える規則があれば、日付は数え方を変えるので、その月・週を過ぎるまで expired にしない", () => {
  // Closing July 20 (a Monday) moves the first business day of that week to the 21st (the counting basis is the
  // options without recurring rules. decisions.md #16)
  const week: CalendarOptions = {
    closedWeekdays: [0, 6],
    closedRecurringRules: [{ businessDayOfWeek: [1], weekStart: 1 }],
    closedDates: ["2026-07-20"],
  };
  assert.equal(createCalendar(week).isBusinessDay("2026-07-21"), false);
  assert.equal(createCalendar({ ...week, closedDates: [] }).isBusinessDay("2026-07-21"), true);
  for (const asOf of ["2026-07-21", "2026-07-26"])
    assert.deepEqual(brief(diagnoseCalendar(week, { asOf })), [], asOf);
  const d = diagnoseCalendar(week, { asOf: "2026-07-27" });
  assert.deepEqual(brief(d), [["info", "expired", "closedDates[0]"]]);
  assert.match(d[0]!.message, /ended on 2026-07-20 \(it could affect results until 2026-07-26/);
  // For a month rule, until the end of that month. The same for the effective period of an annual date
  const month: CalendarOptions = {
    closedWeekdays: [0, 6],
    closedRecurringRules: [{ businessDayOfMonth: -1 }],
    closedAnnualDates: [{ from: "07-20", to: "07-20", effectiveTo: "2026-07-20" }],
  };
  assert.deepEqual(brief(diagnoseCalendar(month, { asOf: "2026-07-31" })), []);
  assert.deepEqual(brief(diagnoseCalendar(month, { asOf: "2026-08-01" })), [
    ["info", "expired", "closedAnnualDates[0]"],
  ]);
  // When the counting rule uses another calendar as its basis (`calendar` of a schedule), the schedule's dates
  // do not change the count
  const schedule = {
    weekdayValues: [0, 1, 1, 1, 1, 1, 0],
    dates: [{ date: "2026-07-20", value: 0 }],
    recurringRules: [
      {
        businessDayOfWeek: [1],
        weekStart: 1 as const,
        calendar: createCalendar({ closedWeekdays: [0, 6] }),
        value: 2,
      },
    ],
  };
  assert.deepEqual(brief(diagnoseSchedule(schedule, { asOf: "2026-07-21" })), [
    ["info", "expired", "dates[0]"],
  ]);
});

// ------------------------------------------------------------
// no-more-matches (0.33.0. decisions.md #30): a rule whose effective period ends within the diagnostic range but
// that matches no day from asOf to that end
// ------------------------------------------------------------

/** A provider of the given holidays (all confirmed unless confirmedThrough says otherwise) */
const holidaysOf = (
  dates: readonly string[],
  extra: Record<string, unknown> = {},
): HolidayProvider<string> =>
  testProvider({
    id: "H",
    timeZone: "UTC",
    supportedYears: { from: 1955, to: 2099 },
    dataVersion: "1",
    holidaysInYear: (y: number) =>
      dates
        .filter((d) => d.startsWith(`${y}-`))
        .map((date) => ({ date, name: "h", kind: "regular", confirmed: true })),
    ...extra,
  }) as never;
/** Consecutive days from `from` */
const run = (from: string, length: number): string[] =>
  Array.from({ length }, (_, i) =>
    new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10),
  );
const MORE = "no-more-matches";
const codesAt = (list: readonly { code: string; path: string }[], path: string) =>
  list.filter((d) => d.path === path).map((d) => d.code);
const afterHoliday = (dayOfMonth: number, months: number[], effectiveTo: string) => ({
  dayOfMonth,
  months,
  holidayOverlapPolicy: "after-holiday" as const,
  value: "X",
  effectiveTo,
});
const scheduleOf = (provider: HolidayProvider<string>, rule: object) => ({
  holidayProvider: provider,
  holidayPolicy: { value: "H" },
  weekdayValues: ["A", "A", "A", "A", "A", "A", "A"],
  recurringRules: [rule],
});

test("no-more-matches: 有効期間が診断の範囲の中で終わり、asOf からその終わりまでに当たる日がない規則に info を出す", () => {
  const feb29 = {
    closedRecurringRules: [{ dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" }],
  };
  const list = diagnoseCalendar(feb29 as never, { asOf: "2026-03-01" });
  assert.deepEqual(brief(list), [["info", MORE, "closedRecurringRules[0]"]]);
  assert.equal(
    list[0]!.message,
    "This rule matches no day from 2026-03-01 to the end of its effective period (2027-12-31); it no longer affects results and can be removed if the past need not be reproduced",
  );
  // Not without asOf, nor when a day from asOf matches (2028-02-29)
  assert.deepEqual(brief(diagnoseCalendar(feb29 as never)), []);
  assert.deepEqual(
    brief(
      diagnoseCalendar(
        { closedRecurringRules: [{ dayOfMonth: 29, months: [2], effectiveTo: "2028-12-31" }] },
        { asOf: "2026-03-01" },
      ),
    ),
    [],
  );
});

test("no-more-matches: 終わりのない規則と、診断の範囲の外で終わる規則は調べない（範囲の外で当たるかは分からない）", () => {
  const rows: [string, object, string][] = [
    ["期限なし", { closedRecurringRules: [{ dayOfMonth: 29, months: [2] }] }, "2026-03-01"],
    [
      "期限なし・asOf が範囲の終わりの近く",
      { closedRecurringRules: [{ weekday: 2 }] },
      "2099-12-30",
    ],
    [
      "範囲の外で終わる",
      { closedRecurringRules: [{ weekday: 2, months: [1], effectiveTo: "2100-06-30" }] },
      "2099-02-01",
    ],
  ];
  for (const [label, options, asOf] of rows)
    assert.deepEqual(brief(diagnoseCalendar(options as never, { asOf })), [], label);
  // A rule ending exactly on the last judgeable day is examined (2099-12-31; Singapore with "throw": 2027-12-31)
  const last = (options: object, asOf: string) =>
    codesAt(diagnoseCalendar(options as never, { asOf }), "closedRecurringRules[0]");
  assert.deepEqual(
    last(
      { closedRecurringRules: [{ weekday: 2, months: [1], effectiveTo: "2099-12-31" }] },
      "2099-02-01",
    ),
    [MORE],
  );
  assert.deepEqual(
    last(
      {
        holidayProvider: sg,
        closedRecurringRules: [{ weekday: 2, months: [1], effectiveTo: "2027-12-31" }],
      },
      "2027-02-01",
    ),
    [MORE],
  );
});

test("no-more-matches: 祝日に従う規則は、終わりの年まで祝日が確定しているときだけ（日本の提供元は 2027 年まで確定）", () => {
  const options = (effectiveTo: string) =>
    ({
      holidayProvider: jp,
      holidayPolicy: "open",
      closedRecurringRules: [{ holiday: true, months: [5], effectiveTo }],
    }) as never;
  assert.deepEqual(
    codesAt(
      diagnoseCalendar(options("2027-12-31"), { asOf: "2027-06-01" }),
      "closedRecurringRules[0]",
    ),
    [MORE],
  );
  assert.deepEqual(
    codesAt(
      diagnoseCalendar(options("2027-12-31"), { asOf: "2027-05-01" }),
      "closedRecurringRules[0]",
    ),
    [],
  );
  assert.deepEqual(
    codesAt(
      diagnoseCalendar(options("2028-03-31"), { asOf: "2027-06-01" }),
      "closedRecurringRules[0]",
    ),
    [],
  );
  // Schedules: a rule on holidays and a rule on the day after a holiday
  for (const rule of [
    { holiday: true, months: [5], value: "X", effectiveTo: "2027-12-31" },
    { dayAfterHoliday: true, months: [5], value: "X", effectiveTo: "2027-12-31" },
  ]) {
    const schedule = {
      holidayProvider: jp,
      holidayPolicy: { value: "H" },
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
      recurringRules: [rule],
    };
    assert.deepEqual(
      codesAt(diagnoseSchedule(schedule as never, { asOf: "2027-06-01" }), "recurringRules[0]"),
      [MORE],
      JSON.stringify(rule),
    );
    assert.deepEqual(
      codesAt(diagnoseSchedule(schedule as never, { asOf: "2027-05-01" }), "recurringRules[0]"),
      [],
      JSON.stringify(rule),
    );
  }
});

test("no-more-matches: 第 n 営業日の規則も、関わる提供元の祝日が終わりの年まで確定しているときだけ（基準のカレンダーの提供元を含む）", () => {
  // March 2028 has 23 weekdays; with the holiday of 2028-03-20 the rule decides no day of January to March
  const own = (confirmedThrough: number) =>
    ({
      holidayProvider: holidaysOf(["2028-03-20"], { confirmedThrough }),
      closedWeekdays: [0, 6],
      closedRecurringRules: [{ businessDayOfMonth: 23, effectiveTo: "2028-03-31" }],
    }) as never;
  assert.deepEqual(brief(diagnoseCalendar(own(2027), { asOf: "2028-01-01" })), []);
  assert.deepEqual(brief(diagnoseCalendar(own(2028), { asOf: "2028-01-01" })), [
    ["info", MORE, "closedRecurringRules[0]"],
  ]);
  const withBasis = (confirmedThrough: number) =>
    ({
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
      recurringRules: [
        {
          businessDayOfMonth: 23,
          calendar: createCalendar({
            holidayProvider: holidaysOf(["2028-03-20"], { confirmedThrough }),
            closedWeekdays: [0, 6],
          }),
          value: 9,
          effectiveTo: "2028-03-31",
        },
      ],
    }) as never;
  assert.deepEqual(brief(diagnoseSchedule(withBasis(2027), { asOf: "2028-01-01" })), []);
  assert.deepEqual(brief(diagnoseSchedule(withBasis(2030), { asOf: "2028-01-01" })), [
    ["info", MORE, "recurringRules[0]"],
  ]);
});

/**
 * A provider without confirmedThrough (0.33.1): May 10 is the holiday of key "x" until 2027; from 2028 May 11 is
 * the holiday of key "z" (confirmed). The years in `predicted` return a predicted holiday of key "y" on May 11
 * instead (confirmed: false), and the year `throwsIn` throws
 */
const holidayOf = (y: number, key: string, day: number, confirmed: boolean) => ({
  date: `${y}-05-${day}`,
  name: key,
  kind: "regular",
  confirmed,
  key,
});
const withoutConfirmedThrough = (
  predicted: readonly number[],
  throwsIn?: number,
): HolidayProvider<string> =>
  testProvider({
    id: "P",
    timeZone: "UTC",
    supportedYears: { from: 2020, to: 2035 },
    dataVersion: "1",
    holidaysInYear: (y: number) => {
      if (y === throwsIn) throw new Error(`no data for ${y}`);
      if (predicted.includes(y)) return [holidayOf(y, "y", 11, false)];
      return [y <= 2027 ? holidayOf(y, "x", 10, true) : holidayOf(y, "z", 11, true)];
    },
  }) as never;

test("no-more-matches: confirmedThrough のない提供元は、調べる年の祝日に confirmed: false があれば確定していない（0.33.1。decisions.md #24・#30）", () => {
  const options = (provider: HolidayProvider<string>) =>
    ({
      holidayProvider: provider,
      holidayPolicy: "open",
      closedRecurringRules: [{ holiday: true, keys: ["x"], effectiveTo: "2030-12-31" }],
    }) as never;
  const at = (provider: HolidayProvider<string>) =>
    brief(diagnoseCalendar(options(provider), { asOf: "2028-01-01" }));
  // Predictions from 2028 (0.33.0 reported the rule from them)
  assert.deepEqual(at(withoutConfirmedThrough([2028, 2029, 2030, 2031])), []);
  // A prediction only in the first year checked (the years are checked from the start of the check, asOf)
  assert.deepEqual(at(withoutConfirmedThrough([2028])), []);
  // Every year confirmed (the holiday of "x" ends in 2027): the provider counts as confirmed without confirmedThrough
  assert.deepEqual(at(withoutConfirmedThrough([])), [["info", MORE, "closedRecurringRules[0]"]]);
  // Predictions only after the end of the rule, or only before the start of the check
  assert.deepEqual(at(withoutConfirmedThrough([2031, 2032])), [
    ["info", MORE, "closedRecurringRules[0]"],
  ]);
  assert.deepEqual(at(withoutConfirmedThrough([2026, 2027])), [
    ["info", MORE, "closedRecurringRules[0]"],
  ]);
  // The basis calendar of an nth-business-day rule: its provider decides the same way (March 2028 has 23
  // weekdays; with the holiday of 2028-03-20 the rule decides no day of January to March)
  const march20 = (confirmed: boolean): HolidayProvider<string> =>
    ({
      ...holidaysOf([]),
      holidaysInYear: (y: number) =>
        y === 2028 ? [{ date: "2028-03-20", name: "h", kind: "regular", confirmed }] : [],
    }) as never;
  const withBasis = (confirmed: boolean) =>
    ({
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
      recurringRules: [
        {
          businessDayOfMonth: 23,
          calendar: createCalendar({
            holidayProvider: march20(confirmed),
            closedWeekdays: [0, 6],
          }),
          value: 9,
          effectiveTo: "2028-03-31",
        },
      ],
    }) as never;
  assert.deepEqual(brief(diagnoseSchedule(withBasis(false), { asOf: "2028-01-01" })), []);
  assert.deepEqual(brief(diagnoseSchedule(withBasis(true), { asOf: "2028-01-01" })), [
    ["info", MORE, "recurringRules[0]"],
  ]);
  // A provider that breaks the contract of the same result every time: it would throw from the second read of 2029.
  // Since 0.36.0 one diagnosis reads each year of a provider once (decisions.md #24): the check of the provider data,
  // the holiday lookup and the check of the confirmed years share what was read, so the exception is never met and
  // the confirmed years are those the check of the data read. Until 0.35.1 the check of the confirmed years called
  // the provider again (the third read), met the exception and did not report no-more-matches
  const reads = new Map<number, number>();
  const flaky = {
    ...withoutConfirmedThrough([]),
    holidaysInYear: (y: number) => {
      reads.set(y, (reads.get(y) ?? 0) + 1);
      if (y === 2029 && reads.get(y)! > 1) throw new Error("no data any more");
      return withoutConfirmedThrough([]).holidaysInYear(y);
    },
  } as never;
  assert.deepEqual(at(flaky), [["info", MORE, "closedRecurringRules[0]"]]);
  assert.equal(reads.get(2029), 1);
  // The provider of a basis calendar is read by the basis itself (its own memo) and by the check of the confirmed years
  // (the reader of the diagnosis): one that throws from its second read of 2029 meets only the check of the confirmed
  // years, which counts the year as not confirmed without throwing (decisions.md #30), so no-more-matches is not
  // reported. The rule (the 23rd business day of March) matches March 2028 (23 weekdays) and no March after it
  const onBasis = (flaky: boolean) => {
    const basisReads = new Map<number, number>();
    const basis = createCalendar({
      holidayProvider: {
        ...holidaysOf([]),
        holidaysInYear: (y: number) => {
          basisReads.set(y, (basisReads.get(y) ?? 0) + 1);
          if (flaky && y === 2029 && basisReads.get(y)! > 1) throw new Error("no data any more");
          return [];
        },
      } as never,
      closedWeekdays: [0, 6],
    });
    const options = {
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
      recurringRules: [
        {
          businessDayOfMonth: 23,
          months: [3],
          calendar: basis,
          value: 9,
          effectiveTo: "2030-12-31",
        },
      ],
    } as never;
    return { found: brief(diagnoseSchedule(options, { asOf: "2028-04-01" })), basisReads };
  };
  assert.deepEqual(onBasis(false).found, [["info", MORE, "recurringRules[0]"]]);
  const flakyRun = onBasis(true);
  assert.deepEqual(flakyRun.found, []);
  assert.equal(flakyRun.basisReads.get(2029), 2);
  // A provider that throws in a year: the check of the provider data reports it, and no-more-matches is not
  // reported (the same in 0.33.0)
  assert.deepEqual(
    at(withoutConfirmedThrough([], 2029)).map(([severity, code]) => [severity, code]),
    [["error", "invalid-provider-data"]],
  );
});

test('no-more-matches: "after-holiday" の規則は振り替える前の日で見て、asOf の前日で終わる祝日の続きの初日から調べる', () => {
  // Japan: May 3-5, 2027 are holidays; the rule of May 3 moves to May 6
  const may3 = (effectiveTo: string) => scheduleOf(jp, afterHoliday(3, [5], effectiveTo));
  const at = (effectiveTo: string, asOf: string) =>
    codesAt(diagnoseSchedule(may3(effectiveTo) as never, { asOf }), "recurringRules[0]");
  assert.deepEqual(at("2027-05-31", "2027-05-06"), []);
  assert.deepEqual(at("2027-05-31", "2027-05-07"), [MORE], "the moved day is before asOf");
  assert.deepEqual(at("2027-07-31", "2027-06-15"), [MORE]);
  // effectiveTo before the moved day: the rule still decides May 6 (judged on the original day)
  assert.deepEqual(at("2027-05-04", "2027-05-04"), []);
  assert.equal(createSchedule(may3("2027-05-04") as never).valueOn("2027-05-06"), "X");
  // A block of 46 holidays (longer than 31 days): the judgement of the day after it throws with the rule, so the
  // rule is not reported (it still changes that day)
  const long = holidaysOf(run("2026-03-01", 46));
  for (const options of [scheduleOf(long, afterHoliday(1, [3], "2026-12-31"))]) {
    const list = diagnoseSchedule(options as never, { asOf: "2026-04-05" });
    assert.deepEqual(codesAt(list, "recurringRules[0]"), ["holiday-run-too-long"]);
    assert.throws(() => createSchedule(options as never).valueOn("2026-04-16"));
  }
  const calendar = {
    holidayProvider: long,
    holidayPolicy: "open",
    closedRecurringRules: [
      {
        dayOfMonth: 1,
        months: [3],
        holidayOverlapPolicy: "after-holiday",
        effectiveTo: "2026-12-31",
      },
    ],
  };
  assert.deepEqual(
    codesAt(diagnoseCalendar(calendar as never, { asOf: "2026-04-05" }), "closedRecurringRules[0]"),
    ["holiday-run-too-long"],
  );
});

test("no-more-matches: 毎年の月日は、自分の設定を基準に数える規則があれば、asOf の月の初日（週の規則なら 6 日前）から調べる", () => {
  const options = (rule: object) =>
    ({
      closedWeekdays: [0, 6],
      closedAnnualDates: [{ date: "06-02", effectiveTo: "2027-12-31" }],
      closedRecurringRules: [rule],
    }) as never;
  const at = (rule: object, asOf: string) =>
    codesAt(diagnoseCalendar(options(rule), { asOf }), "closedAnnualDates[0]");
  assert.deepEqual(at({ businessDayOfMonth: 3 }, "2027-06-10"), []);
  assert.deepEqual(at({ businessDayOfMonth: 3 }, "2027-07-10"), [MORE]);
  assert.deepEqual(at({ businessDayOfWeek: 1, weekStart: 1 }, "2027-06-08"), []);
  assert.deepEqual(at({ businessDayOfWeek: 1, weekStart: 1 }, "2027-06-09"), [MORE]);
  // An nth-business-day rule inside a long closed date range: matched also without the specific dates outside
  // the months and weeks around them (as for never-matches), so not reported
  const long = {
    closedWeekdays: [0, 6],
    closedRecurringRules: [{ businessDayOfMonth: 1, months: [9], effectiveTo: "2027-12-31" }],
    closedDates: [{ from: "2027-05-01", to: "2027-12-31" }],
  };
  assert.deepEqual(
    codesAt(diagnoseCalendar(long as never, { asOf: "2027-06-15" }), "closedRecurringRules[0]"),
    [],
  );
  // An annual date on the last day of its effective period still matches
  assert.deepEqual(
    codesAt(
      diagnoseCalendar(
        { closedAnnualDates: [{ date: "06-30", effectiveTo: "2027-06-30" }] } as never,
        {
          asOf: "2027-06-10",
        },
      ),
      "closedAnnualDates[0]",
    ),
    [],
  );
  // A rule that counts no business days does not move the start: from asOf
  assert.deepEqual(at({ weekday: 3 }, "2027-06-10"), [MORE]);
  // Nor does a rule of a schedule that counts on a basis calendar (not on the own options)
  const schedule = {
    weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
    annualDates: [{ date: "06-02", effectiveTo: "2027-12-31", value: "c" }],
    recurringRules: [
      { businessDayOfMonth: 3, calendar: createCalendar({ closedWeekdays: [0, 6] }), value: "x" },
    ],
  };
  assert.deepEqual(
    codesAt(diagnoseSchedule(schedule as never, { asOf: "2027-06-10" }), "annualDates[0]"),
    [MORE],
  );
});

test("no-more-matches: 判定が投げる日は当たるかもしれない日（祝日の検索も同じ）。取り除ける項目の code が出た規則には出さず、ほかの code では止めない", () => {
  // Singapore: the judgement of 2027-12-31 looks up 2028-01-01, outside the supported years
  const before = {
    holidayProvider: sg,
    closedRecurringRules: [{ dayBeforeHoliday: true, months: [12], effectiveTo: "2027-12-31" }],
  };
  assert.deepEqual(brief(diagnoseCalendar(before as never, { asOf: "2027-12-30" })), []);
  assert.throws(() => createCalendar(before as never).isBusinessDay("2027-12-31"));
  // counting-basis on the same rule does not stop it
  const counted = {
    closedWeekdays: [0, 6],
    closedRecurringRules: [{ businessDayOfMonth: 23, effectiveTo: "2026-06-30" }, { weekday: 3 }],
  };
  assert.deepEqual(
    codesAt(diagnoseCalendar(counted as never, { asOf: "2026-04-01" }), "closedRecurringRules[0]"),
    ["counting-basis", MORE],
  );
  // A rule already reported shadowed is not reported again
  const shadowed = {
    closedRecurringRules: [
      { dayOfMonth: 29 },
      { dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" },
    ],
  };
  assert.deepEqual(
    codesAt(diagnoseCalendar(shadowed as never, { asOf: "2026-03-01" }), "closedRecurringRules[1]"),
    ["shadowed"],
  );
});

// ------------------------------------------------------------
// expired of "after-holiday" rules after a block of holidays longer than 31 days (E1 of 0.33.0. decisions.md #30)
// ------------------------------------------------------------

test('expired: "after-holiday" の規則は、31 日より長い祝日の続きが asOf の前日まで届き、その続きが終わり以前に始まるなら出さない', () => {
  const calendar = (dates: readonly string[]) =>
    ({
      holidayProvider: holidaysOf(dates),
      holidayPolicy: "open",
      closedRecurringRules: [
        {
          dayOfMonth: 1,
          months: [3],
          holidayOverlapPolicy: "after-holiday",
          effectiveTo: "2026-03-01",
        },
      ],
    }) as never;
  const at = (dates: readonly string[], asOf: string) =>
    codesAt(diagnoseCalendar(calendar(dates), { asOf }), "closedRecurringRules[0]");
  const long = run("2026-03-01", 46);
  assert.deepEqual(at(long, "2026-04-05"), ["holiday-run-too-long"]);
  assert.deepEqual(at(long, "2026-04-16"), ["holiday-run-too-long"]);
  assert.deepEqual(at(long, "2026-04-17"), ["expired", "holiday-run-too-long"]);
  assert.deepEqual(at(run("2026-03-01", 20), "2026-04-05"), ["expired"]);
  assert.deepEqual(at([], "2026-04-05"), ["expired"]);
  assert.throws(() => createCalendar(calendar(long)).isBusinessDay("2026-04-16"));
  const schedule = scheduleOf(holidaysOf(long), afterHoliday(1, [3], "2026-03-01"));
  assert.deepEqual(
    codesAt(diagnoseSchedule(schedule as never, { asOf: "2026-04-05" }), "recurringRules[0]"),
    ["holiday-run-too-long"],
  );
});

test("expired: 31 日より長い祝日の続きを引くのは、asOf の前日が判定できる日の範囲（提供元の対応年）の中にあるときだけ", () => {
  const expiredAt = (provider: HolidayProvider<string>, rule: object, asOf: string) =>
    codesAt(
      diagnoseCalendar(
        {
          holidayProvider: provider,
          holidayPolicy: "open",
          closedRecurringRules: [{ ...rule, holidayOverlapPolicy: "after-holiday" }],
        } as never,
        { asOf },
      ),
      "closedRecurringRules[0]",
    ).includes("expired");
  // The last judgeable day is 2026-12-31: a block of 46 holidays to it
  const toEnd = holidaysOf(run("2026-11-16", 46), { supportedYears: { from: 1955, to: 2026 } });
  const nov16 = { dayOfMonth: 16, months: [11], effectiveTo: "2026-11-16" };
  assert.equal(expiredAt(toEnd, nov16, "2027-01-01"), false, "the day before asOf is the last day");
  assert.equal(expiredAt(toEnd, nov16, "2027-01-02"), true, "the day before asOf is after it");
  // The first judgeable day is 2026-01-01, a holiday
  const fromStart = holidaysOf(["2026-01-01"], { supportedYears: { from: 2026, to: 2099 } });
  const nov30 = { dayOfMonth: 30, months: [11], effectiveTo: "2025-11-30" };
  assert.equal(
    expiredAt(fromStart, nov30, "2026-01-02"),
    false,
    "the day before asOf is the first day",
  );
  const noHoliday = holidaysOf([], { supportedYears: { from: 2026, to: 2099 } });
  assert.equal(expiredAt(noHoliday, nov30, "2026-01-02"), true, "the first day is not a holiday");
  assert.equal(expiredAt(fromStart, nov30, "2026-01-01"), true, "the day before asOf is before it");
});
