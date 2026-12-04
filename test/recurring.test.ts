import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createCalendar,
  createSchedule,
  isBizdaysError,
  type RecurringRule,
} from "../src/index.ts";
import { jp } from "../src/jp/index.ts";
import { IssueCollector } from "../src/core/errors.ts";
import { compileCalendarOptions } from "../src/core/calendar.ts";

const closedOn = (rules: RecurringRule[], extra: Parameters<typeof createCalendar>[0] = {}) =>
  createCalendar({ holidayProvider: jp, closedRecurringRules: rules, ...extra });

test("パターン: 毎週・第 n 曜日・最終・複数の nth", () => {
  const every = closedOn([{ weekday: 3 }]);
  assert.equal(every.isBusinessDay("2026-10-14"), false);
  assert.equal(every.isBusinessDay("2026-10-15"), true);

  const third = closedOn([{ weekday: 3, nth: 3 }]);
  assert.equal(third.isBusinessDay("2026-10-21"), false, "2026 年 10 月の第 3 水曜日");
  assert.equal(third.isBusinessDay("2026-10-14"), true);

  const last = closedOn([{ weekday: 5, nth: -1 }]);
  assert.equal(last.isBusinessDay("2026-10-30"), false, "10 月の最終金曜日");
  assert.equal(last.isBusinessDay("2026-10-23"), true);

  const fifth = closedOn([{ weekday: 4, nth: 5 }]);
  assert.equal(fifth.isBusinessDay("2026-10-29"), false, "10 月には第 5 木曜日がある");
  assert.deepEqual(
    fifth.businessDatesBetween("2026-11-01", "2026-11-30").filter((d) => d.endsWith("26")),
    ["2026-11-26"],
    "11 月には第 5 木曜日がない（第 4 の 26 日は営業）",
  );

  const twoFour = closedOn([{ weekday: 6, nth: [2, 4] }]);
  assert.deepEqual(
    ["2026-10-03", "2026-10-10", "2026-10-17", "2026-10-24", "2026-10-31"].map((d) =>
      twoFour.isBusinessDay(d),
    ),
    [true, false, true, false, true],
  );
});

test("パターン: 毎月の日・末日・その月にない日・月の絞り込み", () => {
  const day20 = closedOn([{ dayOfMonth: 20 }]);
  assert.equal(day20.isBusinessDay("2026-10-20"), false);

  const lastDay = closedOn([{ dayOfMonth: -1 }]);
  assert.equal(lastDay.isBusinessDay("2027-02-28"), false);
  assert.equal(lastDay.isBusinessDay("2028-02-29"), false, "うるう年の 2 月の末日");
  assert.equal(lastDay.isBusinessDay("2028-02-28"), true);

  const day31 = closedOn([{ dayOfMonth: 31 }]);
  assert.equal(day31.isBusinessDay("2026-10-31"), false);
  assert.equal(
    day31.isBusinessDay("2026-09-30"),
    true,
    "31 日がない月は当てはまらない（末日に読み替えない）",
  );

  const months = closedOn([{ weekday: 6, nth: 2, months: [8, 12] }]);
  assert.equal(months.isBusinessDay("2026-08-08"), false);
  assert.equal(months.isBusinessDay("2026-12-12"), false);
  assert.equal(months.isBusinessDay("2026-09-12"), true, "9 月は絞り込みの対象外");
});

test("祝日の下（under-holiday・既定）は、祝日の扱いに従う", () => {
  const rule: RecurringRule = { weekday: 1, nth: 2, name: "第 2 月曜定休" }; // 2026-01-12: Coming of Age Day
  assert.equal(
    closedOn([rule], { holidayPolicy: "open" }).isBusinessDay("2026-01-12"),
    true,
    "祝日は営業",
  );
  assert.equal(
    closedOn([rule], { holidayPolicy: "closed" }).dayInfoOn("2026-01-12").reason,
    "holiday",
  );
  const ignore = closedOn([rule], { holidayPolicy: "ignore" }).dayInfoOn("2026-01-12");
  assert.equal(ignore.open, false, "祝日を判定に使わないなら、規則が当てはまる");
  assert.equal(ignore.reason, "closed-recurring");
  assert.equal(
    closedOn([rule], { holidayPolicy: "open" }).dayInfoOn("2026-02-09").reason,
    "closed-recurring",
  );
});

test("祝日の上（over-holiday）は、祝日でも当てはめる", () => {
  const cal = closedOn(
    [{ weekday: 1, nth: 2, name: "第 2 月曜定休", holidayOverlapPolicy: "over-holiday" }],
    {
      holidayPolicy: "open",
    },
  );
  const day = cal.dayInfoOn("2026-01-12");
  assert.equal(day.open, false);
  assert.equal(day.reason, "closed-recurring");
  assert.equal(day.name, "第 2 月曜定休");
  assert.equal(day.holiday?.name, "成人の日", "祝日の情報は付く");
});

// The levels 4 and 6 of the guide's priority list (decisions.md #11; written in the documents from 0.33.1): on a
// holiday of the providers (whatever the holidayPolicy) an "over-holiday" rule comes first; on a day that is not a
// holiday every recurring rule is one level (open rules first in a calendar, the array order in a schedule)
test("順位の 4 は提供元の祝日の日だけ: 祝日でない日は、開く既定の規則が閉じる over-holiday の規則より先（0.33.1 で文書に書いた）", () => {
  for (const holidayPolicy of ["closed", "open", "ignore"] as const) {
    const cal = closedOn([{ weekday: 1, holidayOverlapPolicy: "over-holiday" }], {
      holidayPolicy,
      openRecurringRules: [{ dayOfMonth: 12 }],
    });
    // 2026-10-12: Sports Day (a Monday holiday); 2027-04-12: a Monday that is not a holiday
    const onHoliday = cal.dayInfoOn("2026-10-12");
    assert.equal(onHoliday.open, false, `${holidayPolicy}: a holiday`);
    assert.equal(onHoliday.optionPath, "closedRecurringRules[0]", `${holidayPolicy}: a holiday`);
    const onWeekday = cal.dayInfoOn("2027-04-12");
    assert.equal(onWeekday.open, true, `${holidayPolicy}: not a holiday`);
    assert.equal(onWeekday.optionPath, "openRecurringRules[0]", `${holidayPolicy}: not a holiday`);
  }
});

test("順位の 4 は提供元の祝日の日だけ: スケジュールで既定の規則を over-holiday の規則より前に書くと、祝日でない日は前の規則（0.33.1 で文書に書いた）", () => {
  for (const holidayPolicy of [{ value: "holiday" }, "ignore"] as const) {
    const schedule = createSchedule({
      holidayProvider: jp,
      holidayPolicy,
      weekdayValues: ["w", "w", "w", "w", "w", "w", "w"],
      recurringRules: [
        { dayOfMonth: 12, value: "under" },
        { weekday: 1, holidayOverlapPolicy: "over-holiday", value: "over" },
      ],
    });
    const label = JSON.stringify(holidayPolicy);
    assert.equal(schedule.valueOn("2026-10-12"), "over", `${label}: a holiday`);
    assert.equal(schedule.valueOn("2027-04-12"), "under", `${label}: not a holiday`);
  }
});

test("祝日の後（after-holiday）: 月曜休館・祝日の場合は次の祝日でない日", () => {
  const museum = closedOn(
    [{ weekday: 1, name: "月曜休館", holidayOverlapPolicy: "after-holiday" }],
    {
      holidayPolicy: "open",
    },
  );
  // An ordinary Monday
  assert.deepEqual(
    { ...museum.dayInfoOn("2026-10-19"), holiday: undefined },
    {
      date: "2026-10-19",
      weekday: 1,
      open: false,
      businessDay: false,
      reason: "closed-recurring",
      name: "月曜休館",
      holiday: undefined,
      optionPath: "closedRecurringRules[0]",
      rulePath: "closedRecurringRules[0]",
    },
  );
  // Open on Sports Day (Mon) and closed on the Tuesday after it
  assert.equal(museum.isBusinessDay("2026-10-12"), true);
  const tue = museum.dayInfoOn("2026-10-13");
  assert.equal(tue.open, false);
  assert.equal(tue.reason, "closed-recurring");
  assert.equal(tue.shiftedFrom, "2026-10-12");
  // Respect for the Aged Day (Mon) → citizens' holiday (Tue) → Autumnal Equinox Day (Wed) in a row, so it moves
  // to Thursday
  assert.deepEqual(
    ["2026-09-21", "2026-09-22", "2026-09-23", "2026-09-24", "2026-09-25"].map((d) =>
      museum.isBusinessDay(d),
    ),
    [true, true, true, false, true],
  );
  assert.equal(museum.dayInfoOn("2026-09-24").shiftedFrom, "2026-09-21");
  // Golden Week: Greenery Day (Mon) → Children's Day (Tue) → substitute holiday (Wed) → moves to Thursday
  assert.equal(museum.dayInfoOn("2026-05-07").shiftedFrom, "2026-05-04");
  // With holidays "closed" too, the move happens whatever the holiday handling
  const closedHolidays = closedOn([{ weekday: 1, holidayOverlapPolicy: "after-holiday" }], {
    holidayPolicy: "closed",
  });
  assert.equal(closedHolidays.dayInfoOn("2026-10-12").reason, "holiday");
  assert.equal(closedHolidays.dayInfoOn("2026-10-13").shiftedFrom, "2026-10-12");
});

test("振替先の日に、より上位の規則があればそちらが優先", () => {
  const cal = closedOn(
    [
      {
        weekday: 1,
        nth: 4,
        months: [11],
        name: "11 月第 4 月曜",
        holidayOverlapPolicy: "after-holiday",
      },
    ],
    {
      holidayPolicy: "open",
      closedDates: [{ date: "2026-11-24", name: "臨時休業" }],
    },
  );
  const day = cal.dayInfoOn("2026-11-24"); // where Labor Thanksgiving Day (11/23, Mon) moves the rule to
  assert.equal(day.reason, "closed-date");
  assert.equal(day.name, "臨時休業");
  assert.equal(day.shiftedFrom, undefined);
  const open = closedOn(
    [{ weekday: 1, nth: 4, months: [11], holidayOverlapPolicy: "after-holiday" }],
    {
      holidayPolicy: "open",
      openDates: ["2026-11-24"],
    },
  );
  assert.equal(open.isBusinessDay("2026-11-24"), true, "臨時営業日が振替より優先");
});

test("openRecurringRules は closedRecurringRules・定休日の曜日より優先", () => {
  const cal = createCalendar({
    holidayProvider: jp,
    closedWeekdays: [0],
    openRecurringRules: [{ weekday: 0, nth: 1, name: "第 1 日曜は営業" }],
    closedRecurringRules: [{ weekday: 0, nth: 1 }],
  });
  const first = cal.dayInfoOn("2026-10-04");
  assert.equal(first.open, true);
  assert.equal(first.reason, "open-recurring");
  assert.equal(first.name, "第 1 日曜は営業");
  assert.equal(cal.dayInfoOn("2026-10-11").reason, "closed-weekday");
});

test("スケジュール: 繰り返しの値、先に書いた規則の優先、振替", () => {
  type Hours = string | null;
  const s = createSchedule<Hours>({
    holidayProvider: jp,
    weekdayValues: ["10-19", "10-21", "10-21", "10-21", "10-21", "10-21", "10-21"],
    holidayPolicy: { sameAs: 0 },
    recurringRules: [
      { dayOfMonth: -1, value: "10-17", name: "月末は短縮" },
      { weekday: 1, value: null, name: "月曜休業", holidayOverlapPolicy: "after-holiday" },
      { weekday: 1, nth: 3, value: "never", name: "先の規則に隠れる" },
    ],
  });
  assert.equal(s.valueOn("2026-10-19"), null, "第 3 月曜は、先に書いた月曜休業が優先");
  assert.equal(s.dayInfoOn("2026-10-12").reason, "holiday", "祝日の月曜は日曜の営業時間");
  assert.equal(s.valueOn("2026-10-12"), "10-19");
  const shifted = s.dayInfoOn("2026-10-13");
  assert.equal(shifted.value, null);
  assert.equal(shifted.reason, "recurring");
  assert.equal(shifted.shiftedFrom, "2026-10-12");
  assert.equal(s.valueOn("2026-10-31"), "10-17");
});

test("対応年の始まりでも、振替元をさかのぼって例外にならない", () => {
  const cal = closedOn([{ weekday: 6, holidayOverlapPolicy: "after-holiday" }], {
    holidayPolicy: "open",
  });
  // 1955-01-01 (Sat) is New Year's Day. The day before is outside the supported years of the holidays
  assert.equal(cal.isBusinessDay("1955-01-01"), true);
  assert.equal(cal.dayInfoOn("1955-01-02").shiftedFrom, "1955-01-01");
  assert.equal(cal.isBusinessDay("1955-01-08"), false);
});

test("入力の誤りは、コードと設定の中の位置で分かる", () => {
  const cases: [unknown, string, RegExp][] = [
    [
      { weekday: 1, dayOfMonth: 3 },
      "invalid-option",
      /closedRecurringRules\[0\]: must have exactly one of "weekday", "dayOfMonth", "businessDayOfMonth", "businessDayOfWeek", "dayAfterHoliday", "dayBeforeHoliday", "holiday" or "cycle"/,
    ],
    [
      {},
      "invalid-option",
      /must have exactly one of "weekday", "dayOfMonth", "businessDayOfMonth", "businessDayOfWeek", "dayAfterHoliday", "dayBeforeHoliday", "holiday" or "cycle"/,
    ],
    [{ weekday: 7 }, "invalid-weekday", /closedRecurringRules\[0\]\.weekday/],
    [{ weekday: 1, nth: 6 }, "invalid-option", /closedRecurringRules\[0\]\.nth/],
    [{ weekday: 1, nth: [] }, "invalid-option", /closedRecurringRules\[0\]\.nth/],
    [{ dayOfMonth: 0 }, "invalid-option", /closedRecurringRules\[0\]\.day/],
    [{ dayOfMonth: 3, nth: 1 }, "invalid-option", /closedRecurringRules\[0\]\.nth/],
    [{ dayOfMonth: 3, months: [13] }, "invalid-option", /closedRecurringRules\[0\]\.months/],
    [{ dayOfMonth: 3, months: 8 }, "invalid-option", /closedRecurringRules\[0\]\.months/],
    [
      { dayOfMonth: 3, holidayOverlapPolicy: "rule" },
      "invalid-option",
      /closedRecurringRules\[0\]\.holidayOverlapPolicy/,
    ],
  ];
  for (const [entry, code, message] of cases) {
    assert.throws(
      () => createCalendar({ closedRecurringRules: [entry as RecurringRule] }),
      (e: unknown) => isBizdaysError(e) && e.code === code && message.test(e.message),
      JSON.stringify(entry),
    );
  }
  assert.throws(
    () =>
      createSchedule({
        weekdayValues: [0, 0, 0, 0, 0, 0, 0],
        recurringRules: [{ dayOfMonth: 1 } as never],
      }),
    /recurringRules\[0\]: must have "value"/,
  );
});

test("繰り返しの規則の知らないキーは警告として記録し、作った後の書き換えは効かない", () => {
  const c = new IssueCollector();
  compileCalendarOptions(c, { closedRecurringRules: [{ weekday: 1, onHoliday: "after-holiday" }] });
  assert.deepEqual(
    c.issues.map((i) => [i.severity, i.code, i.path]),
    [["warning", "unknown-option", "closedRecurringRules[0].onHoliday"]],
  );
  const nth: (1 | 2 | 3 | 4 | 5 | -1)[] = [1];
  const cal = closedOn([{ weekday: 3, nth }]);
  nth.push(3);
  assert.equal(cal.isBusinessDay("2026-10-21"), true, "あとから足した第 3 水曜日は効かない");
});
