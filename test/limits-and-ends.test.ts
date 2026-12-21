/**
 * Limits and ends of the calculations (docs/development-log.md, 0.32.10): each test fixes a behaviour that
 * a one-character change of src was found to change without any test failing in 0.32.9.
 */

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  type CalendarOptions,
  type HolidayProvider,
} from "../src/index.ts";
import { easterSunday } from "../src/provider/index.ts";
import { testProvider } from "./support/provider.ts";

const DAY = 86_400_000;
const addDays = (d: string, n: number): string =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const codeOf = (f: () => unknown): string => {
  try {
    f();
    return "no error";
  } catch (e) {
    return String((e as { code?: unknown }).code);
  }
};

test("nextClosedDay・previousClosedDay は 1 日ずつ探し、最初の営業日でない日を返す（平日が続く週の途中から）", () => {
  const c = createCalendar({ closedWeekdays: [0, 6] });
  // 2026-11-23 is a Monday
  for (const [from, next] of [
    ["2026-11-23", "2026-11-28"],
    ["2026-11-24", "2026-11-28"],
    ["2026-11-26", "2026-11-28"],
  ])
    assert.equal(c.nextClosedDay(from!), next, String(from));
  for (const [from, previous] of [
    ["2026-11-27", "2026-11-22"],
    ["2026-11-26", "2026-11-22"],
    ["2026-11-24", "2026-11-22"],
  ])
    assert.equal(c.previousClosedDay(from!), previous, String(from));
  // A closed date in the middle of the week is found from the day before and the day after
  const withDate = createCalendar({ closedWeekdays: [0, 6], closedDates: ["2026-11-25"] });
  assert.equal(withDate.nextClosedDay("2026-11-23"), "2026-11-25");
  assert.equal(withDate.previousClosedDay("2026-11-27"), "2026-11-25");
});

test("modified の調整は、反対の向きの月の中で見つけた営業日も searchDayLimit 日目まで（それより遠ければ in its month の no-business-day）", () => {
  const messageOf = (f: () => unknown): string => {
    try {
      return `value ${JSON.stringify(f())}`;
    } catch (e) {
      return `${String((e as { code?: unknown }).code)}: ${(e as Error).message}`;
    }
  };
  // Closed from 2026-10-11 to 2026-10-31: the only business days of the month are before
  const lateClosed = (searchDayLimit: number) =>
    createCalendar({
      closedWeekdays: [],
      closedDates: [{ from: "2026-10-11", to: "2026-10-31" }],
      searchDayLimit,
    });
  const four = (c: ReturnType<typeof createCalendar>) => [
    messageOf(() => c.adjust("2026-10-31", { convention: "modified-following" })),
    messageOf(() => c.dueDate("2026-10", { dayOfMonth: -1, convention: "modified-following" })),
    messageOf(() => c.closingMonth("2026-10-15", 31, { convention: "modified-following" })),
    messageOf(() => c.closingPeriod("2026-10", 31, { convention: "modified-following" })),
  ];
  // 2026-10-10 is the 22nd day counting 2026-10-31 as the first
  for (const limit of [3, 21]) {
    const thrown = `no-business-day: No business day found within ${limit} days from 2026-10-31 in its month`;
    assert.deepEqual(four(lateClosed(limit)), [thrown, thrown, thrown, thrown], `limit ${limit}`);
  }
  assert.deepEqual(four(lateClosed(22)), [
    'value "2026-10-10"',
    'value "2026-10-10"',
    'value "2026-11"',
    'value {"from":"2026-10-01","to":"2026-10-10"}',
  ]);
  // The search across the month (preceding) is not "in its month"
  assert.equal(
    messageOf(() => lateClosed(3).adjust("2026-10-31", { convention: "preceding" })),
    "no-business-day: No business day found within 3 days from 2026-10-31",
  );
  // A month closed entirely: the search crosses the month in the convention's direction, as before
  const august = createCalendar({
    closedWeekdays: [],
    closedDates: [{ from: "2026-08-01", to: "2026-08-31" }],
    searchDayLimit: 14,
  });
  assert.equal(august.adjust("2026-08-31", { convention: "modified-following" }), "2026-09-01");
  assert.equal(august.adjust("2026-08-01", { convention: "modified-preceding" }), "2026-07-31");
  // The mirror: closed from 2026-10-01 to 2026-10-21
  const early = createCalendar({
    closedWeekdays: [],
    closedDates: [{ from: "2026-10-01", to: "2026-10-21" }],
    searchDayLimit: 3,
  });
  assert.equal(
    messageOf(() => early.adjust("2026-10-01", { convention: "modified-preceding" })),
    "no-business-day: No business day found within 3 days from 2026-10-01 in its month",
  );
  // The search in the convention's direction stops after 3 days (as before), now also "in its month"
  assert.equal(
    messageOf(() => early.adjust("2026-10-01", { convention: "modified-following" })),
    "no-business-day: No business day found within 3 days from 2026-10-01 in its month",
  );
});

test("締めの期間が 1 日だけの月の closingPeriod は、その 1 日を返す", () => {
  // The closing day 30 of November moves to 2026-12-29 (closed until 2026-12-28), that of December is 2026-12-30
  const c = createCalendar({
    closedWeekdays: [],
    closedDates: [{ from: "2026-11-30", to: "2026-12-28" }],
  });
  assert.deepEqual(c.closingPeriod("2026-12", 30, { convention: "following" }), {
    from: "2026-12-30",
    to: "2026-12-30",
  });
  // One more closed day: December has no period of its own
  const none = createCalendar({
    closedWeekdays: [],
    closedDates: [{ from: "2026-11-30", to: "2026-12-29" }],
  });
  assert.equal(
    codeOf(() => none.closingPeriod("2026-12", 30, { convention: "following" })),
    "no-business-day",
  );
});

/** Open on one day only: 1 day after 2026-01-01, `days` days after it */
const openAfter = (days: number): CalendarOptions => ({
  closedWeekdays: [0, 1, 2, 3, 4, 5, 6],
  openDates: [addDays("2026-01-01", days)],
});

test("searchDayLimit は 1 を受け付け、0 は受け付けない（createCalendar・combineCalendars・createCalendarFromSchedule）", () => {
  const base = createCalendar(openAfter(1));
  assert.equal(
    createCalendar({ ...openAfter(1), searchDayLimit: 1 }).nextBusinessDay("2026-01-01"),
    "2026-01-02",
  );
  assert.equal(
    combineCalendars([base, createCalendar(openAfter(1))], {
      open: "all",
      searchDayLimit: 1,
    }).nextBusinessDay("2026-01-01"),
    "2026-01-02",
  );
  const schedule = createSchedule({
    timeZone: "UTC",
    weekdayValues: [false, false, false, false, false, false, false],
    dates: [{ date: "2026-01-02", value: true }],
  });
  assert.equal(
    createCalendarFromSchedule(schedule, (v) => v === true, { searchDayLimit: 1 }).nextBusinessDay(
      "2026-01-01",
    ),
    "2026-01-02",
  );
  // A limit of 1 examines the first day only
  assert.equal(
    codeOf(() =>
      createCalendar({ ...openAfter(2), searchDayLimit: 1 }).nextBusinessDay("2026-01-01"),
    ),
    "no-business-day",
  );
  assert.equal(
    codeOf(() =>
      combineCalendars([createCalendar(openAfter(2)), createCalendar(openAfter(2))], {
        open: "all",
        searchDayLimit: 1,
      }).nextBusinessDay("2026-01-01"),
    ),
    "no-business-day",
  );
  for (const make of [
    () => createCalendar({ searchDayLimit: 0 }),
    () =>
      combineCalendars([base, createCalendar(openAfter(1))], { open: "all", searchDayLimit: 0 }),
    () => createCalendarFromSchedule(schedule, (v) => v === true, { searchDayLimit: 0 }),
  ])
    assert.equal(codeOf(make), "invalid-option");
});

test("3 つの作成関数の searchDayLimit の既定は 3,660 日（3,660 日先の営業日は見つかり、3,661 日先は no-business-day）", () => {
  const scheduleOpenAfter = (days: number) =>
    createSchedule({
      timeZone: "UTC",
      weekdayValues: [false, false, false, false, false, false, false],
      dates: [{ date: addDays("2026-01-01", days), value: true }],
    });
  for (const [days, expected] of [
    [3660, addDays("2026-01-01", 3660)],
    [3661, "no-business-day"],
  ] as const) {
    const made = [
      createCalendar(openAfter(days)),
      combineCalendars(
        [
          createCalendar({ ...openAfter(days), searchDayLimit: 9999 }),
          createCalendar(openAfter(days)),
        ],
        {
          open: "all",
        },
      ),
      createCalendarFromSchedule(scheduleOpenAfter(days), (v) => v === true),
    ];
    for (const c of made)
      assert.equal(
        (() => {
          try {
            return c.nextBusinessDay("2026-01-01");
          } catch (e) {
            return String((e as { code?: unknown }).code);
          }
        })(),
        expected,
        String(days),
      );
  }
});

test("年・月・日のオブジェクトの入力は、1000 年と 9999 年を受け付け、999 年と 10000 年は受け付けない", () => {
  const c = createCalendar({ closedWeekdays: [] });
  assert.equal(c.dayInfoOn({ year: 1000, month: 1, day: 1 }).date, "1000-01-01");
  assert.equal(c.dayInfoOn({ year: 9999, month: 12, day: 31 }).date, "9999-12-31");
  for (const year of [999, 10000])
    assert.equal(
      codeOf(() => c.dayInfoOn({ year, month: 1, day: 1 })),
      "invalid-date",
    );
});

test("日時の文字列の小数の秒は 1〜9 桁を受け付け、10 桁は受け付けない。時刻は分に切り捨てる", () => {
  const c = createCalendar({ timeZone: "UTC", closedWeekdays: [0, 6] });
  // 2026-11-27 is a Friday
  for (const digits of [1, 3, 9]) {
    const input = `2026-11-27T23:59:59.${"9".repeat(digits)}Z`;
    assert.equal(c.dayInfoOn(input as never).date, "2026-11-27", input);
  }
  assert.equal(
    codeOf(() => c.dayInfoOn("2026-11-27T23:59:59.9999999999Z" as never)),
    "invalid-time",
  );
  // 59.9995 seconds stay in the same minute (and on the same day)
  assert.equal(c.dayInfoOn("2026-11-27T23:59:59.9995Z" as never).date, "2026-11-27");
  assert.equal(c.isBusinessDay("2026-11-27T23:59:59.9995Z" as never), true);
});

/**
 * Easter Sunday by the epacts of the Gregorian calendar (Clavius; the method of Knuth, The Art of Computer
 * Programming, 1.3.2, exercise 14): the golden number, the solar and the lunar corrections, the epact, the Paschal
 * full moon and the Sunday after it. Independent of the arithmetic of src/core/date.ts.
 */
const easterByEpact = (year: number): string => {
  const golden = (year % 19) + 1;
  const century = Math.floor(year / 100) + 1;
  const solar = Math.floor((3 * century) / 4) - 12;
  const lunar = Math.floor((8 * century + 5) / 25) - 5;
  const sunday = Math.floor((5 * year) / 4) - solar - 10;
  let epact = (((11 * golden + 20 + lunar - solar) % 30) + 30) % 30;
  if ((epact === 25 && golden > 11) || epact === 24) epact++;
  let moon = 44 - epact;
  if (moon < 21) moon += 30;
  moon = moon + 7 - ((sunday + moon) % 7);
  const [month, day] = moon > 31 ? [4, moon - 31] : [3, moon];
  return `${String(year).padStart(4, "0")}-0${month}-${String(day).padStart(2, "0")}`;
};

test("easterSunday は、1000〜9999 年のすべての年で、エパクトから求めた日と同じ", () => {
  const differ: string[] = [];
  for (let year = 1000; year <= 9999; year++)
    if (easterSunday(year) !== easterByEpact(year))
      differ.push(`${year}: ${easterSunday(year)} / ${easterByEpact(year)}`);
  assert.deepEqual(differ.slice(0, 5), []);
  // Known dates
  assert.equal(easterSunday(2026), "2026-04-05");
  assert.equal(easterSunday(2285), "2285-03-22");
  assert.equal(easterSunday(2038), "2038-04-25");
});

test("毎年の月日は、どの月も、その月にない日を設定の作成で拒む（その月の最後の日は受け付ける）", () => {
  const last = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  last.forEach((days, i) => {
    const mm = String(i + 1).padStart(2, "0");
    assert.equal(
      codeOf(() => createCalendar({ closedAnnualDates: [`${mm}-${days}`] })),
      "no error",
      mm,
    );
    assert.equal(
      codeOf(() => createCalendar({ closedAnnualDates: [`${mm}-${days + 1}`] })),
      "invalid-annual-date",
      mm,
    );
  });
});

test("対応年が 1000 年からの提供元で、1000-01-01 から始まる 32 日以上の祝日の連続の後の日は、届かない振替なら holiday-run-too-long", () => {
  // Holidays from 1000-01-01 to 1000-02-10 (41 days)
  const provider: HolidayProvider<string> = testProvider({
    id: "EARLY",
    timeZone: "UTC",
    supportedYears: { from: 1000, to: 1001 },
    dataVersion: "1",
    holidaysInYear: (year) =>
      year !== 1000
        ? []
        : Array.from({ length: 41 }, (_, i) => {
            const date = addDays("2000-01-01", i).replace(/^2000/, "1000");
            return { date, name: "H", kind: "regular", confirmed: true };
          }),
  });
  const c = createCalendar({
    holidayProvider: provider,
    closedWeekdays: [],
    closedRecurringRules: [{ dayOfMonth: 1, months: [1], holidayOverlapPolicy: "after-holiday" }],
  });
  // 1000-02-11 is the first day after the run; the rule's day 1000-01-01 is 41 days before it
  assert.equal(
    codeOf(() => c.isBusinessDay("1000-02-11")),
    "holiday-run-too-long",
  );
  assert.equal(
    codeOf(() => c.isBusinessDay("1000-02-12")),
    "no error",
  );
});

test("どの入口も、新しいプロセスで最初に読む日付が 2000-01-01 でも、結果が正しい", () => {
  const src = (p: string): string => new URL(`../src/${p}`, import.meta.url).href;
  // The first call of each entry reads "2000-01-01" (a Saturday). The entries other than /provider read dates
  // when they are loaded, so the date read last is no longer the initial one when the call comes
  const calls: [string, string, string][] = [
    ["index.ts", `[m.addDays("2000-01-01", 1), m.weekdayOf("2000-01-01")]`, `["2000-01-02",6]`],
    [
      "provider/index.ts",
      `m.withSubstituteDays([{ date: "2000-01-01", name: "N", kind: "k", confirmed: true }], { directions: { 6: "next" }, kind: "s" }).map((h) => h.date)`,
      `["2000-01-01","2000-01-02"]`,
    ],
    [
      "jp/index.ts",
      `m.jp.holidaysInYear(2000).slice(0, 2).map((h) => [h.date, h.name])`,
      `[["2000-01-01","元日"],["2000-01-10","成人の日"]]`,
    ],
    [
      "uk/index.ts",
      `m.england.holidaysInYear(2000).map((h) => h.date).slice(0, 2)`,
      `["2000-01-03","2000-04-21"]`,
    ],
    ["sg/index.ts", `m.sg.holidaysInYear(2020)[0].date`, `"2020-01-01"`],
    ["fr/index.ts", `m.metropole.holidaysInYear(2000)[0].date`, `"2000-01-01"`],
    [
      "diagnose/index.ts",
      `m.diagnoseCalendar({ closedDates: ["2000-01-01"], closedWeekdays: [6] }).map((d) => d.code)`,
      `["redundant"]`,
    ],
  ];
  for (const [entry, call, expected] of calls) {
    const code = `const m = await import(${JSON.stringify(src(entry))}); console.log(JSON.stringify(${call}));`;
    const out = execFileSync(process.execPath, ["--input-type=module", "-e", code], {
      encoding: "utf8",
    }).trim();
    assert.equal(out, expected, entry);
  }
});
