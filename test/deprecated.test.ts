// The old names renamed in 0.30.0 (accepted only by earlier major versions). Work for 1.0.0 (RELEASING.md):
// this file is replaced by a test that the old names are invalid-option
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  type CalendarOptions,
  type ScheduleOptions,
} from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { getHoliday, holidayOn, jp } from "../src/jp/index.ts";
import {
  daysInMonth,
  lengthOfMonth,
  substituteDays,
  withSubstituteDays,
} from "../src/provider/index.ts";

const FROM = "2026-01-01";

// Options written with old names only (the types do not accept some of the old names, so they are passed as
// run-time input)
const oldCalendar = {
  holidays: jp,
  outOfRange: "throw",
  unconfirmedHolidays: "accept",
  closedWeekdays: [0],
  closedAnnual: [{ date: "12-31" }],
  closedRecurring: [
    { day: 25, onHolidayRule: "after-holiday" },
    { holiday: true, kinds: ["national"] },
  ],
  openRecurring: [{ weekday: 6, nth: 1 }],
  maxSearchDays: 100,
} as unknown as CalendarOptions;

const newCalendar: CalendarOptions = {
  holidayProvider: jp,
  outOfRangePolicy: "throw",
  unconfirmedHolidayPolicy: "accept",
  closedWeekdays: [0],
  closedAnnualDates: [{ date: "12-31" }],
  closedRecurringRules: [
    { dayOfMonth: 25, holidayOverlapPolicy: "after-holiday" },
    { holiday: true, kinds: ["regular"] },
  ],
  openRecurringRules: [{ weekday: 6, nth: 1 }],
  searchDayLimit: 100,
};

// That the old names of the options of business calendars and schedules give the same results as the new names
// is checked by transformation 1 (old names) of the metamorphic tests (test/metamorphic.test.ts) with the
// catalog options. Here the old names transformation 1 does not try are checked (methods, returned properties,
// functions, and the options of combinations, calendars from schedules, due dates and substitution), plus the
// positions in diagnostics and what happens when both names are written

test("旧名: 診断は deprecated-option で旧名の位置（利用者が書いた位置）と新しい名前を返す", () => {
  // The diagnostics are deterministic (decisions.md #30), so they are computed once and reused
  const diagnosed = diagnoseCalendar(oldCalendar);
  const list = diagnosed.filter((d) => d.code === "deprecated-option");
  assert.ok(list.every((d) => d.severity === "warning"));
  assert.deepEqual(
    list.map((d) => d.path).filter((path) => !/[.[]/.test(path)),
    [
      "holidays",
      "outOfRange",
      "unconfirmedHolidays",
      "closedAnnual",
      "closedRecurring",
      "openRecurring",
      "maxSearchDays",
    ],
    "設定の直下",
  );
  // optionPath of dayInfoOn of a calendar created from old-name options uses the new names (transformation 1
  // translates the positions of old-name results with pathToNew before comparing, so it cannot check this)
  assert.equal(
    createCalendar(oldCalendar).dayInfoOn("2026-12-31").optionPath,
    "closedAnnualDates[0]",
  );
  const all = diagnosed.map((d) => d.path);
  for (const path of [
    "closedRecurring[0].day",
    "closedRecurring[0].onHolidayRule",
    "closedRecurring[1].kinds[0]",
  ]) {
    assert.ok(all.includes(path), path);
  }
  assert.match(
    diagnosed.find((d) => d.path === "closedRecurring[0].day")!.message,
    /"day" was renamed to "dayOfMonth" in 0\.30\.0/,
  );
  const schedule = diagnoseSchedule({
    weekly: [1, 1, 1, 1, 1, 1, 1],
    holiday: "weekday",
  } as unknown as ScheduleOptions<number>).map((d) => [d.code, d.path]);
  assert.deepEqual(schedule, [
    ["deprecated-option", "weekly"],
    ["deprecated-option", "holiday"],
    ["deprecated-option", "holiday"],
  ]);
});

test('旧名: kinds の "national" は、日本の祝日の提供元を使う設定でだけ知らせる', () => {
  const other = { ...jp, id: "XX" };
  const list = diagnoseCalendar({
    holidayProvider: other,
    closedRecurringRules: [{ holiday: true, kinds: ["national"] }],
  }).map((d) => d.code);
  assert.ok(!list.includes("deprecated-option"));
});

test("旧名と新しい名前の両方を書くと invalid-option（位置は旧名）", () => {
  assert.throws(
    () => createCalendar({ ...newCalendar, closedAnnual: [] } as unknown as CalendarOptions),
    (e: Error & { code?: string }) =>
      e.code === "invalid-option" &&
      e.message.startsWith(
        'closedAnnual: use only "closedAnnualDates" ("closedAnnual" was renamed in 0.30.0)',
      ),
  );
  assert.throws(
    () =>
      createCalendar({
        closedRecurringRules: [{ dayOfMonth: 1, day: 1 }],
      } as unknown as CalendarOptions),
    /closedRecurringRules\[0\]\.day: use only "dayOfMonth"/,
  );
  assert.throws(
    () =>
      combineCalendars([createCalendar({}), createCalendar({})], {
        open: "all",
        businessDay: "all",
      } as never),
    /businessDay: use only "open"/,
  );
  // The public method, not only the internal dueDateOf: the same code wherever the two names are written
  assert.throws(
    () =>
      createCalendar({}).dueDate("2026-10", {
        day: 10,
        dayOfMonth: 10,
        convention: "following",
      } as never),
    (e: Error & { code?: string }) =>
      e.code === "invalid-option" && /day: use only "dayOfMonth"/.test(e.message),
  );
});

test("旧名: 変形 1 が試さない旧名（メソッド・返す項目・関数、合成・スケジュールからのカレンダー・期日・振替の設定）は、新しい名前と同じ結果を返す", () => {
  const calendar = createCalendar(newCalendar);
  assert.deepEqual(calendar.dayInfo("2026-05-25"), calendar.dayInfoOn("2026-05-25"));
  assert.equal(
    calendar.businessDaysBetween("2026-05-01", "2026-06-01"),
    calendar.diffBusinessDays("2026-05-01", "2026-06-01"),
  );
  assert.deepEqual(
    calendar.listBusinessDays("2026-05-01", "2026-05-10"),
    calendar.businessDatesBetween("2026-05-01", "2026-05-10"),
  );
  assert.deepEqual(calendar.getHoliday("2026-05-05"), calendar.holidayOn("2026-05-05"));
  assert.equal(calendar.outOfRange, calendar.outOfRangePolicy);
  // The property outOfRangePolicy of a calendar created with the old name outOfRange has the value
  // (transformation 1 compares judgement results only, not the calendar's properties, so it cannot check this)
  assert.equal(createCalendar(oldCalendar).outOfRangePolicy, "throw");
  assert.equal(calendar.unconfirmedHolidays, calendar.unconfirmedHolidayPolicy);
  const day = calendar.dayInfoOn("2026-12-31");
  assert.equal(day.businessDay, day.open);
  assert.equal(day.rulePath, day.optionPath);
  assert.deepEqual(getHoliday("2026-05-05"), holidayOn("2026-05-05"));
  assert.equal(daysInMonth, lengthOfMonth);
  assert.equal(substituteDays, withSubstituteDays);
  const a = createCalendar({ closedWeekdays: [0] });
  const b = createCalendar({ closedWeekdays: [6] });
  const before = combineCalendars([a, b], { businessDay: "all", maxSearchDays: 30 } as never);
  const after = combineCalendars([a, b], { open: "all", searchDayLimit: 30 });
  assert.deepEqual(before.daysBetween(FROM, "2026-02-28"), after.daysBetween(FROM, "2026-02-28"));
  assert.equal(
    a.dueDate("2026-05", { day: 31, convention: "preceding" } as never),
    a.dueDate("2026-05", { dayOfMonth: 31, convention: "preceding" }),
  );
  const schedule = createSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0] });
  assert.equal(
    createCalendarFromSchedule(schedule, (v) => v === 1, { maxSearchDays: 7 }).nextBusinessDay(
      "2026-05-01",
    ),
    createCalendarFromSchedule(schedule, (v) => v === 1, { searchDayLimit: 7 }).nextBusinessDay(
      "2026-05-01",
    ),
  );
  const holidays = [
    { date: "2026-01-04", name: "X", nameEn: "X", kind: "regular", confirmed: true },
  ] as const;
  const rename = () => ({ name: "振替", nameEn: "Substitute" });
  assert.deepEqual(
    withSubstituteDays([...holidays], {
      rules: { 0: "next" },
      kind: "substitute",
      name: rename,
      original: "drop",
    } as never),
    withSubstituteDays([...holidays], {
      directions: { 0: "next" },
      kind: "substitute",
      renameSubstitute: rename,
      originalPolicy: "drop",
    }),
  );
});
