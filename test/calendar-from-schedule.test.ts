import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  isBizdaysError,
} from "../src/index.ts";
import { jp } from "../src/jp/index.ts";

type Hours = { readonly open: string; readonly close: string } | null;
const weekday: Hours = { open: "10:00", close: "18:00" };
const hours = createSchedule<Hours>({
  holidayProvider: jp,
  weekdayValues: [
    null,
    weekday,
    weekday,
    weekday,
    weekday,
    weekday,
    { open: "10:00", close: "17:00" },
  ],
  holidayPolicy: { sameAs: 0 },
  annualDates: [
    { from: "12-31", to: "01-03", value: null, name: "年末年始" },
    { date: "01-04", value: { open: "11:00", close: "15:00" }, name: "仕事始め" },
  ],
  recurringRules: [
    {
      holiday: true,
      kinds: ["substitute"],
      value: { open: "10:00", close: "17:00" },
      name: "振替休日は営業",
    },
    { weekday: 3, nth: 3, value: null, name: "第 3 水曜休業" },
  ],
  dates: [{ date: "2026-10-20", value: null, name: "臨時休業" }],
});
const calendar = createCalendarFromSchedule(hours, (v) => v !== null);

test("スケジュールからのカレンダー: isOpen の結果で営業日が決まり、通常のカレンダーとして使える", () => {
  assert.deepEqual(
    [
      "2026-10-19",
      "2026-10-18",
      "2026-10-21",
      "2026-11-23",
      "2026-05-06",
      "2027-01-01",
      "2027-01-04",
    ].map((d) => calendar.isBusinessDay(d)),
    [true, false, false, false, true, false, true],
  );
  assert.equal(calendar.addBusinessDays("2026-12-29", 2), "2027-01-04", "年末年始をまたぐ");
  assert.equal(calendar.nextBusinessDay("2026-12-31"), "2027-01-04");
  assert.equal(calendar.diffBusinessDays("2026-12-28", "2027-01-11"), 9);
  assert.equal(calendar.adjust("2027-01-02", { convention: "following" }), "2027-01-04");
  assert.equal(calendar.lastBusinessDayOfMonth("2026-12"), "2026-12-30");
  assert.equal(
    calendar.dueDate("2027-01", { dayOfMonth: 1, convention: "following" }),
    "2027-01-04",
  );
  // Holidays, time zone and outOfRangePolicy are the schedule's
  assert.equal(calendar.timeZone, "Asia/Tokyo");
  assert.equal(calendar.outOfRangePolicy, "throw");
  assert.equal(calendar.providers[0], jp);
  assert.equal(calendar.isHoliday("2027-01-01"), true);
  assert.ok(Object.isFrozen(calendar));
});

test("スケジュールからのカレンダー: reason の対応（annual で営業になる日は open-annual）", () => {
  assert.deepEqual(calendar.dayInfoOn("2027-01-04"), {
    date: "2027-01-04",
    weekday: 1,
    open: true,
    businessDay: true,
    reason: "open-annual",
    name: "仕事始め",
    optionPath: "annualDates[1]",
    rulePath: "annualDates[1]",
  });
  assert.equal(calendar.dayInfoOn("2027-01-02").reason, "closed-annual");
  assert.equal(calendar.dayInfoOn("2026-10-20").reason, "closed-date");
  assert.equal(calendar.dayInfoOn("2026-10-20").optionPath, "dates[0]");
  assert.equal(
    calendar.dayInfoOn("2026-05-06").reason,
    "open-recurring",
    "振替休日は営業（祝日の規則）",
  );
  assert.equal(calendar.dayInfoOn("2026-05-06").holiday?.kind, "substitute");
  assert.equal(calendar.dayInfoOn("2026-10-21").reason, "closed-recurring");
  assert.equal(calendar.dayInfoOn("2026-11-23").reason, "holiday", "祝日の扱いで休業");
  assert.equal(calendar.dayInfoOn("2026-10-19").reason, "open-weekday");
  assert.equal(calendar.dayInfoOn("2026-10-18").reason, "closed-weekday");
  assert.equal(
    calendar.dayInfoOn("2026-10-18").name,
    undefined,
    "曜日で決まった日には名前を付けない",
  );
  // A holiday that is open through the holiday handling also has the reason "holiday" (as holidayPolicy: "open"
  // of createCalendar)
  const openOnHolidays = createCalendarFromSchedule(
    createSchedule<Hours>({
      holidayProvider: jp,
      weekdayValues: [null, weekday, weekday, weekday, weekday, weekday, weekday],
      holidayPolicy: { value: weekday },
    }),
    (v) => v !== null,
  );
  assert.equal(openOnHolidays.dayInfoOn("2026-11-23").reason, "holiday");
  assert.equal(openOnHolidays.dayInfoOn("2026-11-23").open, true);
  // When holidays follow the weekday ("weekday"), it is open-weekday / closed-weekday
  const ignore = createCalendarFromSchedule(
    createSchedule<Hours>({
      holidayProvider: jp,
      weekdayValues: [null, weekday, weekday, weekday, weekday, weekday, weekday],
      holidayPolicy: "ignore",
    }),
    (v) => v !== null,
  );
  assert.equal(ignore.dayInfoOn("2026-11-23").reason, "open-weekday");
  assert.equal(ignore.dayInfoOn("2026-11-23").holiday?.name, "勤労感謝の日");
});

test("スケジュールからのカレンダー: isOpen は値だけを受け取る。合成にも渡せる", () => {
  const received: unknown[] = [];
  const probe = createCalendarFromSchedule(hours, (...args) => {
    received.push(args);
    return args[0] !== null;
  });
  // At creation it is called once each with the weekday values and the holiday value (holidayPolicy: { value })
  // (to check that it returns a boolean)
  const atCreation = received.length;
  assert.ok(atCreation > 0, "作成時に呼ばない");
  probe.isBusinessDay("2026-10-19");
  assert.deepEqual(received.slice(atCreation), [[weekday]], "引数は値 1 つだけ");
  assert.ok(
    received.every((args) => (args as unknown[]).length === 1),
    "作成時の呼び出しも引数は値 1 つだけ",
  );
  // A condition on the value can be written too, such as "only days open until 18:00 are business days"
  const until18 = createCalendarFromSchedule(hours, (v) => v !== null && v.close === "18:00");
  assert.equal(until18.isBusinessDay("2026-10-17"), false, "土曜は 17:00 まで");
  assert.equal(until18.isBusinessDay("2026-10-19"), true);
  const combined = combineCalendars(
    [calendar, createCalendar({ holidayProvider: jp, closedWeekdays: [3] })],
    {
      open: "all",
    },
  );
  assert.deepEqual(combined.dayInfoOn("2027-01-04"), {
    date: "2027-01-04",
    weekday: 1,
    open: true,
    businessDay: true,
    reason: "open-annual",
    name: "仕事始め",
    optionPath: "annualDates[1]",
    rulePath: "annualDates[1]",
    decidedBy: 0,
    decidedByPath: [0],
  });
  assert.equal(combined.dayInfoOn("2026-10-14").decidedBy, 1);
});

test("スケジュールからのカレンダー: 入力の誤り・searchDayLimit", () => {
  const cases: [() => unknown, string, RegExp][] = [
    [
      () => createCalendarFromSchedule({} as never, () => true),
      "invalid-argument",
      /^schedule must be a schedule made by createSchedule of this copy of bizdays-toolkit$/,
    ],
    [
      () => createCalendarFromSchedule(calendar as never, () => true),
      "invalid-argument",
      /schedule must be/,
    ],
    // A copy of a schedule (it held the internal mark until 0.33.5) is stopped too (0.34.0)
    [
      () => createCalendarFromSchedule({ ...hours } as never, () => true),
      "invalid-argument",
      /schedule must be/,
    ],
    [
      () => createCalendarFromSchedule(hours, "open" as never),
      "invalid-argument",
      /isOpen must be a function/,
    ],
    [
      () => createCalendarFromSchedule(hours, () => true, { searchDayLimit: 0 }),
      "invalid-option",
      /searchDayLimit/,
    ],
  ];
  for (const [fn, code, message] of cases) {
    assert.throws(
      fn,
      (e: unknown) => isBizdaysError(e) && e.code === code && message.test(e.message),
      code,
    );
  }
  const never = createCalendarFromSchedule(hours, () => false, { searchDayLimit: 10 });
  assert.throws(
    () => never.nextBusinessDay("2026-10-19"),
    (e: unknown) => isBizdaysError(e) && e.code === "no-business-day" && /10 days/.test(e.message),
  );
  // isOpen returning a value that is not a boolean is a RangeError with invalid-argument (checked at creation
  // with the weekday values and the holiday value)
  assert.throws(
    () => createCalendarFromSchedule(hours, (v) => (v === null ? 0 : 1) as unknown as boolean),
    (e: unknown) =>
      e instanceof RangeError &&
      isBizdaysError(e) &&
      e.code === "invalid-argument" &&
      /boolean/.test(e.message),
  );
  // Returning a non-boolean for a value that is not called at creation (a rule's value) throws when that day is
  // judged (the value { open: "11:00", close: "15:00" } of the first working day (01-04) is a rule's value and
  // not among the weekday values or the holiday value)
  const lazy = createCalendarFromSchedule(hours, (v) =>
    v !== null && v.close === "15:00" ? ("yes" as unknown as boolean) : v !== null,
  );
  assert.equal(lazy.isBusinessDay("2026-10-19"), true);
  assert.throws(
    () => lazy.isBusinessDay("2027-01-04"),
    (e: unknown) => e instanceof RangeError && isBizdaysError(e) && e.code === "invalid-argument",
  );
});
