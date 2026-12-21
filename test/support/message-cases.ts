/**
 * The messages users get (docs/development-log.md, 0.32.10): one case per message of src (the message of an exception or
 * of a diagnostic), with an input that makes it. A message with values in it has two or more cases with different
 * values, so that a value replaced by a fixed text is found. The expected texts are in test/fixtures/messages.json;
 * test/messages.test.ts compares them in full. Holiday names are compared in test/holiday-names.test.ts. Messages
 * users cannot get (internal errors) are listed in etc/message-outside.json.
 */

import {
  combineCalendars as combineTyped,
  createCalendar as createTyped,
  createCalendarFromSchedule as fromScheduleTyped,
  createSchedule as scheduleTyped,
  addDays,
  diffDays,
  monthOf,
  toDateString,
  toDateTimeParts,
  toInstant,
  type HolidayProvider,
} from "../../src/index.ts";
import {
  diagnoseCalendar,
  diagnoseSchedule,
  migrateCalendarOptions,
} from "../../src/diagnose/index.ts";
import {
  createHolidayProvider,
  easterSunday,
  lengthOfMonth,
  nthWeekdayOfMonth,
  withSubstituteDays,
} from "../../src/provider/index.ts";
import { jp } from "../../src/jp/index.ts";
import { sg } from "../../src/sg/index.ts";
import { alsaceMoselle, metropole } from "../../src/fr/index.ts";
import { england, northernIreland, scotland, wales } from "../../src/uk/index.ts";
import { testProvider } from "./provider.ts";

type Obj = Record<string, unknown>;
// The cases pass wrong values on purpose: the functions are called without the static types
const createCalendar = (o: unknown) => createTyped(o as never);
const createSchedule = (o: unknown) => scheduleTyped(o as never);
const combineCalendars = (list: unknown, o?: unknown) => combineTyped(list as never, o as never);
const createCalendarFromSchedule = (s: unknown, f: unknown, o?: unknown) =>
  fromScheduleTyped(s as never, f as never, o as never);
/** The message of what `f` throws */
const thrown = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return `${String((e as { code?: unknown }).code)}: ${(e as Error).message}`;
  }
  return "(nothing thrown)";
};
type Item = { code: string; path: string; message: string };
/** The message of the diagnostic at `path` (with its code); several when more than one */
const at = (list: readonly Item[], path: string, code?: string): string =>
  list
    .filter((d) => d.path === path && (code === undefined || d.code === code))
    .map((d) => `${d.code}: ${d.message}`)
    .join(" | ") || `(no diagnostic at ${path})`;
const cal = (o: unknown, path: string, code?: string): string =>
  at(diagnoseCalendar(o as never) as unknown as Item[], path, code);
const cal2 = (o: unknown, asOf: string, path: string, code?: string): string =>
  at(diagnoseCalendar(o as never, { asOf }) as unknown as Item[], path, code);
const sch = (o: Obj, path: string, code?: string): string =>
  at(
    diagnoseSchedule({ timeZone: "UTC", weekdayValues: W7, ...o } as never) as unknown as Item[],
    path,
    code,
  );
const W7 = ["a", "a", "a", "a", "a", "a", "a"];
const UTC = createCalendar({ timeZone: "UTC" });
const TOKYO = createCalendar({ timeZone: "Asia/Tokyo" });
const NEW_YORK = createCalendar({ timeZone: "America/New_York" });
const CLOSED = { closedWeekdays: [0, 1, 2, 3, 4, 5, 6] };
const ALL_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const custom = (over: Obj = {}): HolidayProvider<string> =>
  testProvider({
    id: "X",
    timeZone: "UTC",
    supportedYears: { from: 2000, to: 2050 },
    dataVersion: "1",
    holidaysInYear: (y: number) => [
      { date: `${y}-01-01`, name: "N", kind: "regular", confirmed: y < 2030 },
    ],
    ...over,
  }) as never;
/** withSubstituteDays with valid options: the holidays are checked first */
const subst = (holidays: unknown) =>
  withSubstituteDays(holidays as never, { directions: { 0: "next" }, kind: "substitute" } as never);
const lookup = createSchedule({ timeZone: "UTC", weekdayValues: W7, holidayProvider: jp } as never);
const schedule = createSchedule({ timeZone: "UTC", weekdayValues: W7 } as never);

/** [label, the message] in the order of src (file, then line) */
export const MESSAGE_CASES: readonly (readonly [string, () => string])[] = [
  // src/core/calendar.ts
  ["calendar: options not an object", () => cal(5, "")],
  ["calendar: closedWeekdays not an array", () => cal({ closedWeekdays: 1 }, "closedWeekdays")],
  ["calendar: closedWeekdays out of 0-6", () => cal({ closedWeekdays: [7] }, "closedWeekdays[0]")],
  ["calendar: holidayPolicy", () => cal({ holidayPolicy: "x" }, "holidayPolicy")],
  ["calendar: searchDayLimit", () => cal({ searchDayLimit: 0 }, "searchDayLimit")],
  [
    "no-business-day (5 days)",
    () =>
      thrown(() => createCalendar({ ...CLOSED, searchDayLimit: 5 }).nextBusinessDay("2026-01-01")),
  ],
  [
    "no-business-day (9 days)",
    () =>
      thrown(() =>
        createCalendar({ ...CLOSED, searchDayLimit: 9 }).previousBusinessDay("2027-03-01"),
      ),
  ],
  [
    "no-business-day (in its month, 3 days)",
    () =>
      thrown(() =>
        createCalendar({
          closedWeekdays: [],
          closedDates: [{ from: "2026-10-11", to: "2026-10-31" }],
          searchDayLimit: 3,
        }).adjust("2026-10-31", { convention: "modified-following" }),
      ),
  ],
  [
    "no-business-day (in its month, 9 days)",
    () =>
      thrown(() =>
        createCalendar({
          closedWeekdays: [],
          closedDates: [{ from: "2027-03-01", to: "2027-03-20" }],
          searchDayLimit: 9,
        }).adjust("2027-03-01", { convention: "modified-preceding" }),
      ),
  ],
  [
    "no-closed-day (5 days)",
    () =>
      thrown(() =>
        createCalendar({ closedWeekdays: [], searchDayLimit: 5 }).nextClosedDay("2026-01-01"),
      ),
  ],
  [
    "no-closed-day (9 days)",
    () =>
      thrown(() =>
        createCalendar({ closedWeekdays: [], searchDayLimit: 9 }).previousClosedDay("2027-03-01"),
      ),
  ],
  [
    "adjust: convention",
    () => thrown(() => UTC.adjust("2026-01-03", { convention: "x" as never })),
  ],
  [
    "closingPeriod: no period (December)",
    () =>
      thrown(() =>
        createCalendar({
          closedWeekdays: [],
          closedDates: [{ from: "2026-11-30", to: "2026-12-29" }],
        }).closingPeriod("2026-12", 30, { convention: "following" }),
      ),
  ],
  [
    "closingPeriod: no period (March)",
    () =>
      thrown(() =>
        createCalendar({
          closedWeekdays: [],
          closedDates: [{ from: "2027-02-27", to: "2027-03-27" }],
        }).closingPeriod("2027-03", 28, { convention: "following" }),
      ),
  ],
  ["nthBusinessDayOfMonth: n 0", () => thrown(() => UTC.nthBusinessDayOfMonth("2026-01", 0))],
  ["nthBusinessDayOfMonth: n 1.5", () => thrown(() => UTC.nthBusinessDayOfMonth("2026-01", 1.5))],
  ["nthBusinessDayOfMonth: 40th", () => thrown(() => UTC.nthBusinessDayOfMonth("2026-01", 40))],
  [
    "nthBusinessDayOfMonth: last 30th",
    () => thrown(() => UTC.nthBusinessDayOfMonth("2026-02", -30)),
  ],
  [
    "businessDayOnOrAfter: cutoff with a date",
    () => thrown(() => UTC.businessDayOnOrAfter("2026-01-05", { cutoff: "10:00" })),
  ],
  ["daysBetween: from after to", () => thrown(() => UTC.daysBetween("2026-02-01", "2026-01-01"))],
  [
    "daysBetween: from after to (other days)",
    () => thrown(() => UTC.daysBetween("2027-05-03", "2027-05-02")),
  ],
  ["dueDate options: not an object (5)", () => thrown(() => UTC.dueDate("2026-01", 5 as never))],
  [
    "dueDate options: not an object (null)",
    () => thrown(() => UTC.dueDate("2026-01", null as never)),
  ],
  [
    "dueDate: dayOfMonth 0",
    () => thrown(() => UTC.dueDate("2026-01", { dayOfMonth: 0, convention: "following" } as never)),
  ],
  [
    "dueDate: dayOfMonth 32",
    () =>
      thrown(() => UTC.dueDate("2026-01", { dayOfMonth: 32, convention: "following" } as never)),
  ],
  [
    "businessDayOnOrAfter options",
    () => thrown(() => UTC.businessDayOnOrAfter("2026-01-05", 5 as never)),
  ],
  ["addBusinessDays: n 1.5", () => thrown(() => UTC.addBusinessDays("2026-01-05", 1.5))],
  ["addBusinessDays: n NaN", () => thrown(() => UTC.addBusinessDays("2026-01-05", Number.NaN))],
  ["adjust options", () => thrown(() => UTC.adjust("2026-01-05", 5 as never))],
  ["closingMonth options", () => thrown(() => UTC.closingMonth("2026-01-05", 20, 5 as never))],
  ["closingPeriod options", () => thrown(() => UTC.closingPeriod("2026-01", 20, "x" as never))],
  ["combineCalendars: one calendar", () => thrown(() => combineCalendars([UTC], { open: "all" }))],
  [
    "combineCalendars: calendars[1] not a calendar",
    () => thrown(() => combineCalendars([UTC, {} as never], { open: "all" })),
  ],
  [
    "combineCalendars: calendars[0] not a calendar",
    () => thrown(() => combineCalendars([{} as never, UTC], { open: "all" })),
  ],
  [
    "combineCalendars: the same calendar [1] [0]",
    () => thrown(() => combineCalendars([UTC, UTC], { open: "all" })),
  ],
  [
    "combineCalendars: the same calendar [2] [1]",
    () => thrown(() => combineCalendars([TOKYO, UTC, UTC], { open: "all" })),
  ],
  [
    "combineCalendars options",
    () => thrown(() => combineCalendars([UTC, createCalendar({ timeZone: "UTC" })], 5 as never)),
  ],
  [
    "combineCalendars: open",
    () =>
      thrown(() =>
        combineCalendars([UTC, createCalendar({ timeZone: "UTC" })], { open: "x" as never }),
      ),
  ],
  [
    "combineCalendars: searchDayLimit",
    () =>
      thrown(() =>
        combineCalendars([UTC, createCalendar({ timeZone: "UTC" })], {
          open: "all",
          searchDayLimit: 0,
        }),
      ),
  ],
  [
    "combineCalendars: time zones (UTC, Tokyo)",
    () => thrown(() => combineCalendars([UTC, TOKYO], { open: "all" })),
  ],
  [
    "combineCalendars: time zones (New York, Tokyo)",
    () => thrown(() => combineCalendars([NEW_YORK, TOKYO], { open: "any" })),
  ],
  [
    "combineCalendars: a copy (calendars[0])",
    () =>
      thrown(() => combineCalendars([{ ...TOKYO, timeZone: "Nowhere/X" }, TOKYO], { open: "all" })),
  ],
  [
    "combineCalendars: a schedule (calendars[1])",
    () => thrown(() => combineCalendars([TOKYO, schedule as never], { open: "all" })),
  ],
  [
    "createCalendarFromSchedule: schedule",
    () => thrown(() => createCalendarFromSchedule({} as never, () => true)),
  ],
  [
    "createCalendarFromSchedule: isOpen",
    () => thrown(() => createCalendarFromSchedule(schedule, 5 as never)),
  ],
  [
    "createCalendarFromSchedule options",
    () => thrown(() => createCalendarFromSchedule(schedule, () => true, 5 as never)),
  ],
  [
    "createCalendarFromSchedule: searchDayLimit",
    () => thrown(() => createCalendarFromSchedule(schedule, () => true, { searchDayLimit: 0 })),
  ],
  [
    "createCalendarFromSchedule: isOpen returns a string",
    () =>
      thrown(() =>
        createCalendarFromSchedule(schedule, (() => "x") as never).isBusinessDay("2026-01-01"),
      ),
  ],
  [
    "createCalendarFromSchedule: isOpen returns a number",
    () =>
      thrown(() =>
        createCalendarFromSchedule(schedule, (() => 1) as never).isBusinessDay("2026-01-01"),
      ),
  ],
  [
    "businessDatesBetween: from after to",
    () => thrown(() => UTC.businessDatesBetween("2026-02-01", "2026-01-01")),
  ],
  [
    "businessDatesBetween: from after to (other days)",
    () => thrown(() => UTC.businessDatesBetween("2027-05-03", "2027-05-02")),
  ],
  // src/core/date.ts
  ["date string: slashes", () => thrown(() => addDays("2026/01/01" as never, 1))],
  ["date string: a number", () => thrown(() => addDays(20260101 as never, 1))],
  ["date: February 30", () => thrown(() => addDays("2026-02-30", 1))],
  ["date: month 13", () => thrown(() => diffDays("2026-13-01", "2026-01-01"))],
  ["year out of range: 10000", () => thrown(() => addDays("9999-12-31", 1))],
  ["year out of range: 999", () => thrown(() => addDays("1000-01-01", -1))],
  [
    "year out of range: beyond Date (2026-01-01 + 1e15)",
    () => thrown(() => addDays("2026-01-01", 1e15)),
  ],
  [
    "year out of range: beyond Date (1500-06-30 - 2^53)",
    () => thrown(() => addDays("1500-06-30", -(2 ** 53))),
  ],
  ["month: 13", () => thrown(() => lengthOfMonth(2026, 13))],
  ["month: 0", () => thrown(() => lengthOfMonth(2026, 0))],
  ["addDays: n 1.5", () => thrown(() => addDays("2026-01-01", 1.5))],
  ["addDays: n Infinity", () => thrown(() => addDays("2026-01-01", Number.POSITIVE_INFINITY))],
  // src/core/diagnose.ts
  [
    "diagnose: provider threw an Error",
    () =>
      cal(
        {
          holidayProvider: custom({
            holidaysInYear: () => {
              throw new Error("boom");
            },
          }),
        },
        "holidayProvider",
      ),
  ],
  [
    "diagnose: provider threw a string",
    () =>
      cal(
        {
          holidayProvider: custom({
            holidaysInYear: () => {
              // eslint-disable-next-line no-throw-literal -- what a provider may do
              throw "gone";
            },
          }),
        },
        "holidayProvider",
      ),
  ],
  [
    "out-of-range: date without a day in the range",
    () => cal({ closedDates: ["2150-01-01"] }, "closedDates[0]"),
  ],
  [
    "out-of-range: effective period without a day in the range",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, effectiveFrom: "2150-01-01" }] },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "out-of-range: date outside a provider (throw, X)",
    () => cal({ holidayProvider: custom(), closedDates: ["2060-01-01"] }, "closedDates[0]"),
  ],
  [
    "out-of-range: date outside a provider (throw, SG)",
    () => cal({ holidayProvider: sg, closedDates: ["2030-01-07"] }, "closedDates[0]"),
  ],
  [
    "out-of-range: date outside a provider (ignore)",
    () =>
      cal(
        { holidayProvider: custom(), outOfRangePolicy: "ignore", closedDates: ["2060-01-01"] },
        "closedDates[0]",
      ),
  ],
  [
    "shadowed: date",
    () =>
      cal(
        { closedDates: [{ from: "2026-01-01", to: "2026-01-31" }, "2026-01-05"] },
        "closedDates[1]",
      ),
  ],
  [
    "shadowed: date (other path)",
    () => cal({ openDates: ["2026-01-05", "2026-01-07", "2026-01-05"] }, "openDates[2]"),
  ],
  [
    "out-of-range: rule outside a provider (throw, X)",
    () =>
      cal(
        {
          holidayProvider: custom(),
          closedRecurringRules: [{ weekday: 1, effectiveFrom: "2060-01-01" }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "out-of-range: rule outside a provider (throw, SG)",
    () =>
      cal(
        { holidayProvider: sg, closedRecurringRules: [{ weekday: 1, effectiveTo: "2019-12-31" }] },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "out-of-range: rule outside a provider (ignore)",
    () =>
      cal(
        {
          holidayProvider: custom(),
          outOfRangePolicy: "ignore",
          closedRecurringRules: [{ weekday: 1, effectiveFrom: "2060-01-01" }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "shadowed: annual date",
    () => cal({ closedAnnualDates: ["01-02", "01-02"] }, "closedAnnualDates[1]"),
  ],
  [
    "shadowed: annual date (other path)",
    () =>
      cal(
        { closedAnnualDates: [{ from: "12-29", to: "01-03" }, "05-01", "12-30"] },
        "closedAnnualDates[2]",
      ),
  ],
  [
    "never-matches: no provider",
    () => cal({ closedRecurringRules: [{ holiday: true }] }, "closedRecurringRules[0]"),
  ],
  [
    "never-matches: holiday",
    () =>
      cal(
        {
          holidayProvider: jp,
          closedRecurringRules: [{ holiday: true, months: [6], kinds: ["regular"] }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: day after",
    () =>
      cal(
        {
          holidayProvider: custom(),
          closedRecurringRules: [{ dayAfterHoliday: true, months: [6] }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: day before",
    () =>
      cal(
        {
          holidayProvider: custom(),
          closedRecurringRules: [{ dayBeforeHoliday: true, months: [6] }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: week count",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [
            {
              businessDayOfWeek: 6,
              weekStart: 1,
              effectiveFrom: "2000-01-01",
              effectiveTo: "2050-12-31",
            },
          ],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: month count",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [
            { businessDayOfMonth: 24, effectiveFrom: "2000-01-01", effectiveTo: "2050-12-31" },
          ],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: no such day",
    () =>
      cal({ closedRecurringRules: [{ dayOfMonth: 31, months: [2] }] }, "closedRecurringRules[0]"),
  ],
  [
    "never-matches: within the period",
    () =>
      cal(
        {
          closedRecurringRules: [
            {
              weekday: 1,
              nth: 5,
              months: [2],
              effectiveFrom: "2016-03-01",
              effectiveTo: "2044-02-28",
            },
          ],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: checked years only",
    () =>
      cal(
        {
          closedRecurringRules: [{ weekday: 1, nth: 5, months: [2], effectiveFrom: "2073-01-01" }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "never-matches: national",
    () =>
      cal(
        {
          holidayProvider: custom(),
          closedRecurringRules: [{ holiday: true, kinds: ["national"] }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "redundant: over-holiday (calendar)",
    () =>
      cal(
        {
          holidayProvider: jp,
          closedRecurringRules: [{ businessDayOfMonth: 1, holidayOverlapPolicy: "over-holiday" }],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "shadowed: recurring rule",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1 }, { weekday: 1, months: [3] }] },
        "closedRecurringRules[1]",
      ),
  ],
  [
    "shadowed: recurring rule (other path)",
    () =>
      cal(
        {
          closedRecurringRules: [{ dayOfMonth: 5 }, { weekday: 2 }, { dayOfMonth: 5, months: [4] }],
        },
        "closedRecurringRules[2]",
      ),
  ],
  [
    "counting-basis: opened weekday",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          openRecurringRules: [{ weekday: 6 }],
          closedRecurringRules: [{ businessDayOfMonth: 1 }],
        },
        "closedRecurringRules[0]",
        "counting-basis",
      ),
  ],
  [
    "counting-basis: opened weekday (other path)",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [{ businessDayOfMonth: 2 }],
          openRecurringRules: [{ dayOfMonth: 3 }, { weekday: 0 }],
        },
        "closedRecurringRules[0]",
        "counting-basis",
      ),
  ],
  [
    "counting-basis: closed weekday",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [{ businessDayOfMonth: 1 }, { weekday: 3 }],
        },
        "closedRecurringRules[0]",
        "counting-basis",
      ),
  ],
  [
    "counting-basis: closed weekday (other path)",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [{ businessDayOfMonth: 1 }, { dayOfMonth: 9 }, { weekday: 1 }],
        },
        "closedRecurringRules[0]",
        "counting-basis",
      ),
  ],
  ["no-business-day", () => cal(CLOSED, "")],
  ["no-business-day (with a provider)", () => cal({ ...CLOSED, holidayProvider: sg }, "")],
  [
    "no-business-day (one year)",
    () =>
      cal({ ...CLOSED, holidayProvider: custom({ supportedYears: { from: 2020, to: 2020 } }) }, ""),
  ],
  [
    "no-business-day: dates close every day",
    () => cal({ closedDates: [{ from: "1000-01-01", to: "9999-12-31" }] }, ""),
  ],
  [
    "no-business-day: dates close every day (with a provider)",
    () => cal({ holidayProvider: sg, closedDates: [{ from: "2020-01-01", to: "2027-12-31" }] }, ""),
  ],
  [
    "no-business-day: rules and dates",
    () =>
      cal(
        {
          closedRecurringRules: [{ dayOfMonth: ALL_DAYS, effectiveTo: "2030-12-31" }],
          closedDates: [{ from: "2031-01-01", to: "9999-12-31" }],
        },
        "",
      ),
  ],
  [
    "no-business-day: rules and dates (one year)",
    () =>
      cal(
        {
          closedRecurringRules: [
            { dayOfMonth: ALL_DAYS, effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" },
          ],
          closedDates: [
            { from: "1000-01-01", to: "2026-03-01" },
            { from: "2026-06-01", to: "9999-12-31" },
          ],
        },
        "",
      ),
  ],
  [
    "redundant: date never used",
    () =>
      sch(
        {
          dates: [
            { date: "2026-01-05", value: "x" },
            { date: "2026-01-06", value: "x" },
            { from: "2026-01-05", to: "2026-01-06", value: "y" },
          ],
        },
        "dates[2]",
      ),
  ],
  [
    "redundant: date",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedDates: ["2026-11-23"],
          closedRecurringRules: [{ weekday: 1 }],
          openDates: [],
        },
        "closedDates[0]",
      ),
  ],
  [
    "redundant: date (beyond the range)",
    () =>
      cal(
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [
            { dayOfMonth: [26, 27, 28, 29, 30, 31], months: [12] },
            { dayOfMonth: [1, 2, 3], months: [1] },
          ],
          closedDates: [{ from: "2099-12-26", to: "2100-01-03" }],
        },
        "closedDates[0]",
      ),
  ],
  [
    "redundant: rule never used",
    () =>
      cal(
        {
          closedAnnualDates: [{ from: "01-01", to: "12-31" }],
          closedRecurringRules: [{ weekday: 1 }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "redundant: rule",
    () =>
      cal(
        { closedWeekdays: [0, 6], closedRecurringRules: [{ weekday: 0 }] },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "redundant: rule (with a provider)",
    () =>
      cal(
        { closedWeekdays: [0, 6], holidayProvider: sg, closedRecurringRules: [{ weekday: 6 }] },
        "closedRecurringRules[0]",
      ),
  ],
  ["diagnose options: not an object", () => thrown(() => diagnoseCalendar({}, 5 as never))],
  [
    "diagnose options: asOf",
    () => thrown(() => diagnoseCalendar({}, { asOf: "2026/01/01" } as never)),
  ],
  [
    "diagnose options: asOf (number)",
    () => thrown(() => diagnoseCalendar({}, { asOf: 20260101 } as never)),
  ],
  [
    "no-more-matches: rule",
    () =>
      cal2(
        { closedRecurringRules: [{ dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" }] },
        "2026-03-01",
        "closedRecurringRules[0]",
      ),
  ],
  [
    "no-more-matches: annual date",
    () =>
      cal2(
        { closedAnnualDates: [{ from: "08-13", to: "08-16", effectiveTo: "2026-12-31" }] },
        "2026-09-01",
        "closedAnnualDates[0]",
      ),
  ],
  ["expired: date", () => cal2({ closedDates: ["2026-01-05"] }, "2026-02-01", "closedDates[0]")],
  [
    "expired: date range",
    () =>
      cal2(
        { closedDates: [{ from: "2025-12-29", to: "2026-01-04" }] },
        "2026-03-01",
        "closedDates[0]",
      ),
  ],
  [
    "expired: rule",
    () =>
      cal2(
        { closedRecurringRules: [{ weekday: 1, effectiveTo: "2025-12-31" }] },
        "2026-01-10",
        "closedRecurringRules[0]",
      ),
  ],
  [
    "expired: date with a counting rule",
    () =>
      cal2(
        { closedRecurringRules: [{ businessDayOfMonth: 1 }], closedDates: ["2026-01-05"] },
        "2026-02-10",
        "closedDates[0]",
      ),
  ],
  [
    "expired: after-holiday rule",
    () =>
      cal2(
        {
          holidayProvider: jp,
          closedRecurringRules: [
            { weekday: 1, holidayOverlapPolicy: "after-holiday", effectiveTo: "2025-12-31" },
          ],
        },
        "2026-02-15",
        "closedRecurringRules[0]",
      ),
  ],
  [
    "unconfirmedHolidayPolicy: no provider",
    () => cal({ unconfirmedHolidayPolicy: "throw" }, "unconfirmedHolidayPolicy"),
  ],
  [
    "unconfirmedHolidayPolicy: holidays not used",
    () =>
      cal(
        { holidayProvider: jp, holidayPolicy: "ignore", unconfirmedHolidayPolicy: "throw" },
        "unconfirmedHolidayPolicy",
      ),
  ],
  [
    "out-of-range: providers whose years do not overlap",
    () =>
      cal(
        {
          holidayProvider: [
            custom({ id: "A", supportedYears: { from: 2000, to: 2010 } }),
            custom({ id: "B", supportedYears: { from: 2020, to: 2030 } }),
          ],
        },
        "holidayProvider",
      ),
  ],
  [
    "out-of-range: providers whose years do not overlap (three)",
    () =>
      cal(
        {
          holidayProvider: [
            custom({ id: "P", supportedYears: { from: 1990, to: 1999 } }),
            sg,
            custom({ id: "Q", supportedYears: { from: 2030, to: 2040 } }),
          ],
          timeZone: "UTC",
        },
        "holidayProvider",
      ),
  ],
  ["holidays-ignored (JP)", () => sch({ holidayProvider: jp }, "holidayPolicy")],
  ["holidays-ignored (UK)", () => sch({ holidayProvider: england }, "holidayPolicy")],
  [
    "never-matches: national with JP (0.36.0: no invalid-option)",
    () =>
      cal(
        {
          holidayProvider: jp,
          closedRecurringRules: [{ holiday: true, kinds: ["national"] }],
        },
        "closedRecurringRules[0]",
      ),
  ],
  ["unknown option with a suggestion", () => cal({ closedWeekday: [0] }, "closedWeekday")],
  [
    "unknown option with another suggestion",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, effectiveFrm: "2026-01-01" }] },
        "closedRecurringRules[0].effectiveFrm",
      ),
  ],
  ["unknown option with two suggestions", () => cal({ holi: 1 }, "holi")],
  ["unknown option with four suggestions", () => cal({ clos: 1 }, "clos")],
  ["unknown option: an old name gets its new name", () => cal({ holidays: jp }, "holidays")],
  [
    "unknown option: an old name gets its new name (schedule)",
    () => sch({ holiday: "previous" }, "holiday"),
  ],
  // src/core/errors.ts
  ["unknown option", () => cal({ zzz: 1 }, "zzz")],
  ["unknown option (other key)", () => sch({ yyyyyy: 1 }, "yyyyyy")],
  // src/core/input.ts
  ["time zone: invalid", () => thrown(() => createCalendar({ timeZone: "Nowhere/City" }))],
  [
    "time zone: invalid (other)",
    () => thrown(() => toDateTimeParts("2026-01-01T00:00Z", "Mars/Base")),
  ],
  ["time zone: not a string", () => thrown(() => toDateString(new Date(0), 5 as never))],
  ["instant: invalid Date", () => thrown(() => toDateString(new Date(Number.NaN), "UTC"))],
  [
    "instant: out of range (beyond Date)",
    () => thrown(() => toDateString({ epochMilliseconds: 9e15 } as never, "UTC")),
  ],
  [
    "instant: out of range (after)",
    () => thrown(() => toDateString(new Date(Date.UTC(10001, 0, 1)), "UTC")),
  ],
  ["instant: year 10000", () => thrown(() => toDateString(new Date(Date.UTC(10000, 0, 1)), "UTC"))],
  [
    "instant: out of range (before)",
    () => thrown(() => toDateString({ epochMilliseconds: Date.UTC(998, 0, 1) } as never, "UTC")),
  ],
  ["date-time: not a date", () => thrown(() => toDateString("tomorrow" as never, "UTC"))],
  ["date-time: not a date (other)", () => thrown(() => toDateString("2026-1-1" as never, "UTC"))],
  ["date-time: hour 24", () => thrown(() => toDateString("2026-01-01T24:00Z" as never, "UTC"))],
  [
    "date-time: offset 24",
    () => thrown(() => toDateString("2026-01-01T10:00+24:00" as never, "UTC")),
  ],
  [
    "date-time: second 60",
    () => thrown(() => toDateString("2026-01-01T10:00:60Z" as never, "UTC")),
  ],
  [
    "date-time: 10 fraction digits",
    () => thrown(() => toDateString("2026-01-01T10:00:00.1234567890Z" as never, "UTC")),
  ],
  [
    "Temporal-like: calendar",
    () =>
      thrown(() =>
        UTC.isBusinessDay({ year: 2026, month: 1, day: 5, calendarId: "japanese" } as never),
      ),
  ],
  [
    "Temporal-like: calendar (other)",
    () =>
      thrown(() =>
        UTC.isBusinessDay({ year: 2026, month: 1, day: 5, calendarId: "gregory" } as never),
      ),
  ],
  [
    "year object: 999",
    () => thrown(() => UTC.isBusinessDay({ year: 999, month: 1, day: 5 } as never)),
  ],
  [
    "year object: 1.5",
    () => thrown(() => UTC.isBusinessDay({ year: 2026.5, month: 1, day: 5 } as never)),
  ],
  [
    "month object: 5.5",
    () => thrown(() => UTC.isBusinessDay({ year: 2026, month: 5.5, day: 1 } as never)),
  ],
  [
    "month object: NaN",
    () => thrown(() => UTC.isBusinessDay({ year: 2026, month: Number.NaN, day: 1 } as never)),
  ],
  [
    "day object: 1.5",
    () => thrown(() => UTC.isBusinessDay({ year: 2026, month: 5, day: 1.5 } as never)),
  ],
  [
    "day object: Infinity",
    () => thrown(() => UTC.isBusinessDay({ year: 2026, month: 5, day: Infinity } as never)),
  ],
  ["unsupported input: number", () => thrown(() => UTC.isBusinessDay(5 as never))],
  // An object that only claims to be a Date (Symbol.toStringTag) is not a Date (0.33.2)
  [
    "unsupported input: claims to be a Date",
    () => thrown(() => UTC.isBusinessDay({ [Symbol.toStringTag]: "Date" } as never)),
  ],
  ["time of day: 25:00", () => thrown(() => toInstant("2026-01-01", "25:00", "UTC"))],
  ["time of day: 9", () => thrown(() => toInstant("2026-01-01", "9" as never, "UTC"))],
  ["toInstant: date", () => thrown(() => toInstant("2026-02-30", "10:00", "UTC"))],
  ["toInstant: date (other)", () => thrown(() => toInstant("2026-13-01", "10:00", "UTC"))],
  ["toInstant: date not a string", () => thrown(() => toInstant(5 as never, "10:00", "UTC"))],
  [
    "toInstant: date not a string (null)",
    () => thrown(() => toInstant(null as never, "10:00", "UTC")),
  ],
  // src/core/migrate.ts
  ["migrate: not a plain object", () => thrown(() => migrateCalendarOptions(5 as never))],
  [
    "migrate: cycle",
    () =>
      thrown(() => {
        const options: Obj = { closedWeekdays: [0] };
        options["self"] = options;
        return migrateCalendarOptions(options as never);
      }),
  ],
  // src/core/month.ts
  ["month: invalid", () => thrown(() => UTC.firstBusinessDayOfMonth("2026-13" as never))],
  ["month: invalid (other)", () => thrown(() => UTC.firstBusinessDayOfMonth("202601" as never))],
  ["monthOf: offset 1.5", () => thrown(() => monthOf("2026-01", 1.5))],
  ["monthOf: offset NaN", () => thrown(() => monthOf("2026-01", Number.NaN))],
  [
    "month: year out of range",
    () => thrown(() => UTC.closingMonth("9999-12-31", 20, { convention: "following" })),
  ],
  [
    "closingDayOfMonth: 0",
    () => thrown(() => UTC.closingMonth("2026-01-05", 0, { convention: "following" })),
  ],
  [
    "closingDayOfMonth: 32",
    () => thrown(() => UTC.closingPeriod("2026-01", 32, { convention: "following" })),
  ],
  // src/core/names.ts (through the provider data check)
  [
    "names: not an object",
    () =>
      thrown(() =>
        subst([{ date: "2026-01-01", name: "N", kind: "k", confirmed: true, names: 5 }] as never),
      ),
  ],
  [
    "names: not a language tag",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { "x y": "n" },
          },
        ] as never),
      ),
  ],
  [
    "names: not a language tag (other)",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { "1": "n" },
          },
        ] as never),
      ),
  ],
  [
    "names: canonical form",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { CY: "n" },
          },
        ] as never),
      ),
  ],
  [
    "names: canonical form (other)",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { "ZH-hant": "n" },
          },
        ] as never),
      ),
  ],
  [
    "names: empty",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { cy: "" },
          },
        ] as never),
      ),
  ],
  [
    "names: empty (other)",
    () =>
      thrown(() =>
        subst([
          {
            date: "2026-01-01",
            name: "N",
            kind: "k",
            confirmed: true,
            names: { ja: 5 },
          },
        ] as never),
      ),
  ],
  // The old value "weekday" of holidayPolicy is a wrong value (0.35.0)
  [
    "holidayPolicy: the old value weekday",
    () => sch({ holidayPolicy: "weekday" }, "holidayPolicy"),
  ],
  // src/core/schedule.ts
  [
    "effectiveFrom after effectiveTo",
    () =>
      cal(
        {
          closedRecurringRules: [
            { weekday: 1, effectiveFrom: "2026-02-01", effectiveTo: "2026-01-01" },
          ],
        },
        "closedRecurringRules[0]",
      ),
  ],
  [
    "effectiveFrom after effectiveTo (other)",
    () =>
      cal(
        {
          closedAnnualDates: [
            { date: "01-02", effectiveFrom: "2030-05-05", effectiveTo: "2030-05-04" },
          ],
        },
        "closedAnnualDates[0]",
      ),
  ],
  [
    "name not a string",
    () => cal({ closedDates: [{ date: "2026-01-01", name: 5 }] }, "closedDates[0].name"),
  ],
  ["invalid date", () => cal({ closedDates: ["2026-02-30"] }, "closedDates[0].date")],
  [
    "invalid date (other)",
    () => cal({ closedDates: [{ from: "2026/01/01", to: "2026-01-02" }] }, "closedDates[0].from"),
  ],
  ["invalid annual date", () => cal({ closedAnnualDates: ["02-30"] }, "closedAnnualDates[0].date")],
  [
    "invalid annual date (other)",
    () => cal({ closedAnnualDates: [{ date: "1-1" }] }, "closedAnnualDates[0].date"),
  ],
  ["dates not an array", () => cal({ closedDates: "2026-01-01" }, "closedDates")],
  ["date entry not a string or object", () => cal({ closedDates: [5] }, "closedDates[0]")],
  ["schedule date entry not an object", () => sch({ dates: ["2026-01-01"] }, "dates[0]")],
  [
    "date with both date and from",
    () =>
      cal(
        { closedDates: [{ date: "2026-01-01", from: "2026-01-01", to: "2026-01-02" }] },
        "closedDates[0]",
      ),
  ],
  [
    "date without date or from/to",
    () => cal({ closedDates: [{ from: "2026-01-01" }] }, "closedDates[0]"),
  ],
  [
    "date range from after to",
    () => cal({ closedDates: [{ from: "2026-02-01", to: "2026-01-01" }] }, "closedDates[0]"),
  ],
  [
    "date range from after to (other)",
    () => cal({ openDates: [{ from: "2027-05-03", to: "2027-05-02" }] }, "openDates[0]"),
  ],
  ["annual dates not an array", () => cal({ closedAnnualDates: "01-01" }, "closedAnnualDates")],
  [
    "annual entry not a string or object",
    () => cal({ closedAnnualDates: [5] }, "closedAnnualDates[0]"),
  ],
  ["schedule annual entry not an object", () => sch({ annualDates: ["01-01"] }, "annualDates[0]")],
  [
    "annual with both date and from",
    () =>
      cal(
        { closedAnnualDates: [{ date: "01-01", from: "01-01", to: "01-02" }] },
        "closedAnnualDates[0]",
      ),
  ],
  [
    "annual without date or from/to",
    () => cal({ closedAnnualDates: [{ to: "01-01" }] }, "closedAnnualDates[0]"),
  ],
  [
    "months: not 1-12",
    () =>
      cal({ closedRecurringRules: [{ weekday: 1, months: 13 }] }, "closedRecurringRules[0].months"),
  ],
  [
    "weekday: not 0-6",
    () => cal({ closedRecurringRules: [{ weekday: 7 }] }, "closedRecurringRules[0].weekday"),
  ],
  [
    "interval without anchor",
    () => cal({ closedRecurringRules: [{ weekday: 1, interval: 2 }] }, "closedRecurringRules[0]"),
  ],
  [
    "interval with nth",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, nth: 1, interval: 2, anchor: "2026-01-05" }] },
        "closedRecurringRules[0].interval",
      ),
  ],
  [
    "interval: 1",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, interval: 1, anchor: "2026-01-05" }] },
        "closedRecurringRules[0].interval",
      ),
  ],
  [
    "interval: 469598",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, interval: 469598, anchor: "2026-01-05" }] },
        "closedRecurringRules[0].interval",
      ),
  ],
  [
    "anchor: other weekday",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, interval: 2, anchor: "2026-01-06" }] },
        "closedRecurringRules[0].anchor",
      ),
  ],
  [
    "anchor: other weekday (other)",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 5, interval: 3, anchor: "2026-01-04" }] },
        "closedRecurringRules[0].anchor",
      ),
  ],
  [
    "cycle: 1",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 1, anchor: "2026-01-01", positions: [1] }] },
        "closedRecurringRules[0].cycle",
      ),
  ],
  [
    "cycle: 3287183",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 3287183, anchor: "2026-01-01", positions: [1] }] },
        "closedRecurringRules[0].cycle",
      ),
  ],
  [
    "cycle without anchor",
    () => cal({ closedRecurringRules: [{ cycle: 3, positions: [1] }] }, "closedRecurringRules[0]"),
  ],
  [
    "positions: not an array",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 3, anchor: "2026-01-01", positions: 1 }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "positions: out of the cycle (3)",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 3, anchor: "2026-01-01", positions: [4] }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "positions: out of the cycle (7)",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 7, anchor: "2026-01-01", positions: [0] }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "positions: twice",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 3, anchor: "2026-01-01", positions: [1, 1] }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "positions: every day",
    () =>
      cal(
        { closedRecurringRules: [{ cycle: 2, anchor: "2026-01-01", positions: [1, 2] }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "cycle with after-holiday",
    () =>
      cal(
        {
          closedRecurringRules: [
            {
              cycle: 3,
              anchor: "2026-01-01",
              positions: [1],
              holidayOverlapPolicy: "after-holiday",
            },
          ],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "businessDayOfWeek: 8",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfWeek: 8, weekStart: 1 }] },
        "closedRecurringRules[0].businessDayOfWeek",
      ),
  ],
  [
    "businessDayOfMonth: 32",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfMonth: 32 }] },
        "closedRecurringRules[0].businessDayOfMonth",
      ),
  ],
  [
    "weekStart: required",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfWeek: 1 }] },
        "closedRecurringRules[0].weekStart",
      ),
  ],
  [
    "weekStart: not 0-6",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfWeek: 1, weekStart: 7 }] },
        "closedRecurringRules[0].weekStart",
      ),
  ],
  [
    "nth business day with after-holiday (month)",
    () =>
      cal(
        {
          closedRecurringRules: [{ businessDayOfMonth: 1, holidayOverlapPolicy: "after-holiday" }],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "nth business day with after-holiday (week)",
    () =>
      cal(
        {
          closedRecurringRules: [
            { businessDayOfWeek: 1, weekStart: 1, holidayOverlapPolicy: "after-holiday" },
          ],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "calendar in a calendar",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfMonth: 1, calendar: UTC }] },
        "closedRecurringRules[0].calendar",
      ),
  ],
  [
    "calendar required in a schedule",
    () =>
      sch(
        { recurringRules: [{ businessDayOfMonth: 1, value: "x" }] },
        "recurringRules[0].calendar",
      ),
  ],
  [
    "holiday: not true",
    () => cal({ closedRecurringRules: [{ holiday: false }] }, "closedRecurringRules[0].holiday"),
  ],
  [
    "dayAfterHoliday: not true",
    () =>
      cal(
        { closedRecurringRules: [{ dayAfterHoliday: 1 }] },
        "closedRecurringRules[0].dayAfterHoliday",
      ),
  ],
  [
    "holidayOverlapPolicy with dayAfterHoliday",
    () =>
      cal(
        {
          closedRecurringRules: [{ dayAfterHoliday: true, holidayOverlapPolicy: "under-holiday" }],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "holidayOverlapPolicy with dayBeforeHoliday",
    () =>
      cal(
        {
          closedRecurringRules: [{ dayBeforeHoliday: true, holidayOverlapPolicy: "under-holiday" }],
        },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "holidayOverlapPolicy with holiday",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, holidayOverlapPolicy: "under-holiday" }] },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "kinds: not an array",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, kinds: "regular" }] },
        "closedRecurringRules[0].kinds",
      ),
  ],
  [
    "kinds: not a string",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, kinds: [5] }] },
        "closedRecurringRules[0].kinds",
      ),
  ],
  [
    "nth with something else",
    () => cal({ closedRecurringRules: [{ dayOfMonth: 1, nth: 1 }] }, "closedRecurringRules[0].nth"),
  ],
  [
    "interval with something else",
    () =>
      cal(
        { closedRecurringRules: [{ dayOfMonth: 1, interval: 2 }] },
        "closedRecurringRules[0].interval",
      ),
  ],
  [
    "anchor with something else",
    () =>
      cal(
        { closedRecurringRules: [{ dayOfMonth: 1, anchor: "2026-01-01" }] },
        "closedRecurringRules[0].anchor",
      ),
  ],
  [
    "dayOfMonth: 0",
    () => cal({ closedRecurringRules: [{ dayOfMonth: 0 }] }, "closedRecurringRules[0].dayOfMonth"),
  ],
  [
    "calendar with something else",
    () =>
      sch(
        { recurringRules: [{ weekday: 1, calendar: UTC, value: "x" }] },
        "recurringRules[0].calendar",
      ),
  ],
  [
    "weekStart with something else",
    () =>
      cal(
        { closedRecurringRules: [{ businessDayOfMonth: 1, weekStart: 1 }] },
        "closedRecurringRules[0].weekStart",
      ),
  ],
  [
    "positions with something else",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, positions: [1] }] },
        "closedRecurringRules[0].positions",
      ),
  ],
  [
    "kinds with something else",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, kinds: ["regular"] }] },
        "closedRecurringRules[0].kinds",
      ),
  ],
  [
    "keys with something else",
    () =>
      cal({ closedRecurringRules: [{ weekday: 1, keys: ["a"] }] }, "closedRecurringRules[0].keys"),
  ],
  [
    "keys: not an array",
    () =>
      cal({ closedRecurringRules: [{ holiday: true, keys: "a" }] }, "closedRecurringRules[0].keys"),
  ],
  [
    "keys: not a key",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, keys: ["A B"] }] },
        "closedRecurringRules[0].keys",
      ),
  ],
  [
    "weekdays with something else",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, weekdays: [1] }] },
        "closedRecurringRules[0].weekdays",
      ),
  ],
  [
    "weekdays: not an array",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, weekdays: 1 }] },
        "closedRecurringRules[0].weekdays",
      ),
  ],
  [
    "weekdays: not 0-6",
    () =>
      cal(
        { closedRecurringRules: [{ holiday: true, weekdays: [7] }] },
        "closedRecurringRules[0].weekdays",
      ),
  ],
  [
    "months: empty",
    () =>
      cal({ closedRecurringRules: [{ weekday: 1, months: [] }] }, "closedRecurringRules[0].months"),
  ],
  [
    "months: 13 in an array",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, months: [13] }] },
        "closedRecurringRules[0].months",
      ),
  ],
  [
    "holidayOverlapPolicy: unknown",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, holidayOverlapPolicy: "x" }] },
        "closedRecurringRules[0].holidayOverlapPolicy",
      ),
  ],
  [
    "skipWeekdays with something else",
    () =>
      cal(
        { closedRecurringRules: [{ weekday: 1, skipWeekdays: [0] }] },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  [
    "skipWeekdays: not an array",
    () =>
      cal(
        { closedRecurringRules: [{ dayAfterHoliday: true, skipWeekdays: 0 }] },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  [
    "skipWeekdays: not 0-6",
    () =>
      cal(
        { closedRecurringRules: [{ dayAfterHoliday: true, skipWeekdays: [7] }] },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  [
    "skipWeekdays: every weekday",
    () =>
      cal(
        { closedRecurringRules: [{ dayAfterHoliday: true, skipWeekdays: [0, 1, 2, 3, 4, 5, 6] }] },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  [
    "skipWeekdays: own weekday 1",
    () =>
      cal(
        {
          closedRecurringRules: [
            { weekday: 1, holidayOverlapPolicy: "after-holiday", skipWeekdays: [1] },
          ],
        },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  [
    "skipWeekdays: own weekday 3",
    () =>
      cal(
        {
          closedRecurringRules: [
            { weekday: 3, holidayOverlapPolicy: "after-holiday", skipWeekdays: [3, 4] },
          ],
        },
        "closedRecurringRules[0].skipWeekdays",
      ),
  ],
  ["rule not an object", () => cal({ closedRecurringRules: [5] }, "closedRecurringRules[0]")],
  ["rule without a pattern", () => cal({ closedRecurringRules: [{}] }, "closedRecurringRules[0]")],
  ["rules not an array", () => cal({ closedRecurringRules: {} }, "closedRecurringRules")],
  ["schedule entry without value", () => sch({ dates: [{ date: "2026-01-01" }] }, "dates[0]")],
  ["provider: not an object", () => cal({ holidayProvider: 5 }, "holidayProvider")],
  ["provider: id", () => cal({ holidayProvider: custom({ id: "" }) }, "holidayProvider")],
  [
    "provider: timeZone not a string",
    () => cal({ holidayProvider: custom({ timeZone: 5 as never }) }, "holidayProvider"),
  ],
  [
    "provider: timeZone invalid",
    () => cal({ holidayProvider: custom({ timeZone: "Nowhere/City" }) }, "holidayProvider"),
  ],
  [
    "provider: timeZone invalid (other)",
    () => cal({ holidayProvider: custom({ timeZone: "Mars/Base" }) }, "holidayProvider"),
  ],
  [
    "provider: language not a string",
    () => cal({ holidayProvider: custom({ language: 5 }) }, "holidayProvider"),
  ],
  [
    "provider: language not a language tag",
    () => cal({ holidayProvider: custom({ language: "en_US" }) }, "holidayProvider"),
  ],
  [
    "provider: language not a language tag (other)",
    () => cal({ holidayProvider: custom({ language: "e" }) }, "holidayProvider"),
  ],
  [
    "provider: language not canonical",
    () => cal({ holidayProvider: custom({ language: "EN" }) }, "holidayProvider"),
  ],
  [
    "provider: language not canonical (other)",
    () => cal({ holidayProvider: custom({ language: "ja-jp" }) }, "holidayProvider"),
  ],
  [
    "provider: supportedYears",
    () =>
      cal(
        { holidayProvider: custom({ supportedYears: { from: 2050, to: 2000 } }) },
        "holidayProvider",
      ),
  ],
  [
    "provider: dataVersion",
    () => cal({ holidayProvider: custom({ dataVersion: 1 as never }) }, "holidayProvider"),
  ],
  [
    "provider: confirmedThrough",
    () =>
      cal({ holidayProvider: custom({ confirmedThrough: 2026.5 } as never) }, "holidayProvider"),
  ],
  [
    "provider: holidaysInYear",
    () => cal({ holidayProvider: custom({ holidaysInYear: 5 as never }) }, "holidayProvider"),
  ],
  [
    "unknown option with a suggestion (provider)",
    () => cal({ holidayProviders: [jp] }, "holidayProviders"),
  ],
  ["timeZone: invalid", () => cal({ timeZone: "Nowhere/City" }, "timeZone")],
  ["timeZone: invalid (other)", () => cal({ timeZone: "Mars/Base" }, "timeZone")],
  ["providers: time zones", () => cal({ holidayProvider: [jp, custom()] }, "timeZone")],
  [
    "providers: time zones (other)",
    () => cal({ holidayProvider: [sg, custom({ timeZone: "Europe/Paris" })] }, "timeZone"),
  ],
  ["outOfRangePolicy", () => cal({ outOfRangePolicy: "x" }, "outOfRangePolicy")],
  [
    "unconfirmedHolidayPolicy",
    () => cal({ unconfirmedHolidayPolicy: "x" }, "unconfirmedHolidayPolicy"),
  ],
  [
    "provider data: not an array (X 2026)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({ holidaysInYear: () => 5 as never }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: not an array (X 2030)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({ holidaysInYear: () => 5 as never }),
        }).isBusinessDay("2030-01-07"),
      ),
  ],
  [
    "provider data: item not an object",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({ holidaysInYear: () => [5] as never }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: item 1 not an object",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [{ date: `${y}-01-01`, name: "N", kind: "k", confirmed: true }, null] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: invalid date",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: () =>
              [{ date: "2026-02-30", name: "N", kind: "k", confirmed: true }] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: date of another year",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: () =>
              [{ date: "2027-01-01", name: "N", kind: "k", confirmed: true }] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: duplicate date",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [
                { date: `${y}-01-01`, name: "N", kind: "k", confirmed: true },
                { date: `${y}-01-01`, name: "M", kind: "k", confirmed: true },
              ] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: name and kind",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [{ date: `${y}-01-01`, name: 5, kind: "k", confirmed: true }] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: confirmed",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [{ date: `${y}-01-01`, name: "N", kind: "k", confirmed: "yes" }] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: names object",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [
                {
                  date: `${y}-01-01`,
                  name: "N",
                  kind: "k",
                  confirmed: true,
                  names: 5,
                },
              ] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: names in the provider's language",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            language: "en",
            holidaysInYear: (y: number) =>
              [
                {
                  date: `${y}-01-01`,
                  name: "N",
                  kind: "k",
                  confirmed: true,
                  names: { en: "M" },
                },
              ] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: names in the provider's language (other)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            language: "ja",
            holidaysInYear: (y: number) =>
              [
                {
                  date: `${y}-01-01`,
                  name: "N",
                  kind: "k",
                  confirmed: true,
                  names: { ja: "M" },
                },
              ] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "provider data: key",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              [
                {
                  date: `${y}-01-01`,
                  name: "N",
                  kind: "k",
                  confirmed: true,
                  key: "A B",
                },
              ] as never,
          }),
        }).isBusinessDay("2026-01-05"),
      ),
  ],
  [
    "out-of-range: provider year (X)",
    () => thrown(() => createCalendar({ holidayProvider: custom() }).isBusinessDay("2060-01-05")),
  ],
  [
    "out-of-range: provider year (SG)",
    () => thrown(() => createCalendar({ holidayProvider: sg }).isBusinessDay("2030-01-07")),
  ],
  [
    "unconfirmed holiday (X)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({ confirmedThrough: 2029 } as never),
          unconfirmedHolidayPolicy: "throw",
        }).isBusinessDay("2031-01-01"),
      ),
  ],
  [
    "unconfirmed holiday (without confirmedThrough)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom(),
          unconfirmedHolidayPolicy: "throw",
        }).isBusinessDay("2032-01-01"),
      ),
  ],
  ["holidaysInYear: year 1.5", () => thrown(() => lookup.holidaysInYear(1.5))],
  ["holidaysInYear: year 10000", () => thrown(() => lookup.holidaysInYear(10000))],
  ["holidaysInYear: year 999", () => thrown(() => lookup.holidaysInYear(999))],
  ["today: not a Date", () => thrown(() => lookup.today(5 as never))],
  [
    "today: claims to be a Date",
    () => thrown(() => lookup.today({ [Symbol.toStringTag]: "Date" } as never)),
  ],
  [
    "holidaysBetween: from after to",
    () => thrown(() => lookup.holidaysBetween("2026-02-01", "2026-01-01")),
  ],
  [
    "holidaysBetween: from after to (other)",
    () => thrown(() => lookup.holidaysBetween("2027-05-03", "2027-05-02")),
  ],
  [
    "schedule: options not an object",
    () => at(diagnoseSchedule(5 as never) as unknown as Item[], ""),
  ],
  ["schedule: weekdayValues", () => sch({ weekdayValues: ["a"] }, "weekdayValues")],
  [
    "schedule: holidayPolicy sameAs and value",
    () => sch({ holidayPolicy: { sameAs: 0, value: "x" } }, "holidayPolicy"),
  ],
  [
    "schedule: holidayPolicy sameAs",
    () => sch({ holidayPolicy: { sameAs: 7 } }, "holidayPolicy.sameAs"),
  ],
  ["schedule: holidayPolicy", () => sch({ holidayPolicy: "x" }, "holidayPolicy")],
  [
    "schedule: calendar time zone (Tokyo)",
    () =>
      sch(
        { recurringRules: [{ businessDayOfMonth: 1, calendar: TOKYO, value: "x" }] },
        "recurringRules[0].calendar",
      ),
  ],
  [
    "schedule: calendar time zone (New York)",
    () =>
      sch(
        {
          timeZone: "Asia/Tokyo",
          recurringRules: [{ businessDayOfWeek: 1, weekStart: 1, calendar: NEW_YORK, value: "x" }],
        },
        "recurringRules[0].calendar",
      ),
  ],
  [
    "holiday-run-too-long: day out of reach",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              y !== 2026
                ? []
                : Array.from({ length: 40 }, (_, i) => ({
                    date: addDays("2026-05-01", i),
                    name: "G",
                    kind: "k",
                    confirmed: true,
                  })),
          }),
          closedWeekdays: [],
          closedRecurringRules: [
            { dayOfMonth: 1, months: [5], holidayOverlapPolicy: "after-holiday" },
          ],
        }).isBusinessDay("2026-06-10"),
      ),
  ],
  [
    "holiday-run-too-long: day out of reach (other)",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              y !== 2027
                ? []
                : Array.from({ length: 35 }, (_, i) => ({
                    date: addDays("2027-03-01", i),
                    name: "G",
                    kind: "k",
                    confirmed: true,
                  })),
          }),
          closedWeekdays: [],
          closedRecurringRules: [
            { dayOfMonth: 2, months: [3], holidayOverlapPolicy: "after-holiday" },
          ],
        }).isBusinessDay("2027-04-05"),
      ),
  ],
  [
    "holiday-run-too-long: run longer than the scan",
    () =>
      thrown(() =>
        createCalendar({
          holidayProvider: custom({
            holidaysInYear: (y: number) =>
              y !== 2026 && y !== 2027
                ? []
                : Array.from({ length: 365 }, (_, i) => addDays(`${y}-01-01`, i))
                    .filter((d) => d.startsWith(String(y)))
                    .map((date) => ({ date, name: "G", kind: "k", confirmed: true })),
          }),
          closedWeekdays: [],
          closedRecurringRules: [
            { dayOfMonth: 29, months: [2], holidayOverlapPolicy: "after-holiday" },
          ],
        }).isBusinessDay("2028-01-01"),
      ),
  ],
  [
    "setValues range: from after to",
    () => thrown(() => schedule.daysBetween("2026-02-01", "2026-01-01")),
  ],
  // src/provider/checks.ts and src/provider/index.ts
  ["provider: year 999", () => thrown(() => easterSunday(999))],
  ["provider: year 1.5", () => thrown(() => nthWeekdayOfMonth(2026.5, 1, 1, 1))],
  ["provider: month 13", () => thrown(() => nthWeekdayOfMonth(2026, 13, 1, 1))],
  ["provider: month 0", () => thrown(() => lengthOfMonth(2026, 0))],
  ["checkHolidays: not an array", () => thrown(() => subst(5 as never))],
  ["checkHolidays: [0] not an object", () => thrown(() => subst([5] as never))],
  [
    "checkHolidays: [1] not an object",
    () =>
      thrown(() =>
        subst([{ date: "2026-01-01", name: "N", kind: "k", confirmed: true }, null] as never),
      ),
  ],
  [
    "checkHolidays: invalid date",
    () =>
      thrown(() => subst([{ date: "2026-02-30", name: "N", kind: "k", confirmed: true }] as never)),
  ],
  [
    "checkHolidays: one year",
    () =>
      thrown(() =>
        subst([
          { date: "2026-01-01", name: "N", kind: "k", confirmed: true },
          { date: "2027-01-01", name: "N", kind: "k", confirmed: true },
        ] as never),
      ),
  ],
  [
    "checkHolidays: duplicate",
    () =>
      thrown(() =>
        subst([
          { date: "2026-01-01", name: "N", kind: "k", confirmed: true },
          { date: "2026-01-01", name: "N", kind: "k", confirmed: true },
        ] as never),
      ),
  ],
  [
    "checkHolidays: name not a string",
    () =>
      thrown(() => subst([{ date: "2026-01-01", name: 5, kind: "k", confirmed: true }] as never)),
  ],
  [
    "checkHolidays: kind not a string",
    () =>
      thrown(() =>
        subst([
          { date: "2026-01-01", name: "N", kind: "k", confirmed: true },
          { date: "2026-01-02", name: "M", kind: 5, confirmed: true },
        ] as never),
      ),
  ],
  [
    "checkHolidays: names",
    () =>
      thrown(() =>
        subst([{ date: "2026-01-01", name: "N", kind: "k", confirmed: true, names: 5 }] as never),
      ),
  ],
  [
    "checkHolidays: confirmed",
    () =>
      thrown(() => subst([{ date: "2026-01-01", name: "N", kind: "k", confirmed: 1 }] as never)),
  ],
  [
    "checkHolidays: key",
    () =>
      thrown(() =>
        subst([{ date: "2026-01-01", name: "N", kind: "k", confirmed: true, key: "A" }] as never),
      ),
  ],
  ["withSubstituteDays: options", () => thrown(() => withSubstituteDays([], 5 as never))],
  [
    "withSubstituteDays: directions",
    () => thrown(() => withSubstituteDays([], { directions: 5 } as never)),
  ],
  [
    "withSubstituteDays: directions weekday",
    () => thrown(() => withSubstituteDays([], { directions: { 7: "next" } } as never)),
  ],
  [
    "withSubstituteDays: direction",
    () => thrown(() => withSubstituteDays([], { directions: { 0: "up" } } as never)),
  ],
  [
    "withSubstituteDays: every weekday",
    () =>
      thrown(() =>
        withSubstituteDays([], {
          directions: {
            0: "next",
            1: "next",
            2: "next",
            3: "next",
            4: "next",
            5: "next",
            6: "next",
          },
        } as never),
      ),
  ],
  [
    "withSubstituteDays: kind",
    () => thrown(() => withSubstituteDays([], { directions: { 0: "next" }, kind: "" } as never)),
  ],
  [
    "withSubstituteDays: renameSubstitute",
    () =>
      thrown(() =>
        withSubstituteDays([], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: 5,
        } as never),
      ),
  ],
  [
    "withSubstituteDays: originalPolicy",
    () =>
      thrown(() =>
        withSubstituteDays([], {
          directions: { 0: "next" },
          kind: "substitute",
          originalPolicy: "x",
        } as never),
      ),
  ],
  ["nthWeekdayOfMonth: weekday 7", () => thrown(() => nthWeekdayOfMonth(2026, 1, 7 as never, 1))],
  ["nthWeekdayOfMonth: n 6", () => thrown(() => nthWeekdayOfMonth(2026, 1, 1, 6))],
  ["nthWeekdayOfMonth: no 5th Monday", () => thrown(() => nthWeekdayOfMonth(2026, 2, 1, 5))],
  ["nthWeekdayOfMonth: no 5th Friday", () => thrown(() => nthWeekdayOfMonth(2027, 6, 5, 5))],
  [
    "withSubstituteDays: renameSubstitute returns",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2026-01-04", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => 5,
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (other)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ({ name: "x", names: { "not a tag": "y" } }),
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (an array)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ["x"],
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (a wrong name)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ({ name: 1 }),
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (an unknown key)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ({ name: "x", note: "y" }),
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (a wrong names)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ({ name: "x", names: 1 }),
        } as never),
      ),
  ],
  [
    "withSubstituteDays: renameSubstitute returns (no name)",
    () =>
      thrown(() =>
        withSubstituteDays([{ date: "2027-01-03", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "substitute",
          renameSubstitute: () => ({ names: { en: "x" } }),
        } as never),
      ),
  ],
  [
    "createHolidayProvider: definition not an object (5)",
    () => thrown(() => createHolidayProvider(5 as never)),
  ],
  [
    "createHolidayProvider: definition not an object (array)",
    () => thrown(() => createHolidayProvider([] as never)),
  ],
  [
    "createHolidayProvider: unknown key (nameEn)",
    () => thrown(() => createHolidayProvider({ id: "X", nameEn: "x" } as never)),
  ],
  [
    "createHolidayProvider: unknown key (note)",
    () => thrown(() => createHolidayProvider({ id: "X", note: "x" } as never)),
  ],
  [
    "jp.holidaysInYear: year not an integer",
    () => thrown(() => jp.holidaysInYear(2026.5 as never)),
  ],
  [
    "jp.holidaysInYear: year not an integer (string)",
    () => thrown(() => jp.holidaysInYear("2026" as never)),
  ],
  [
    "jp.holidaysInYear: year before the supported years",
    () => thrown(() => jp.holidaysInYear(1900 as never)),
  ],
  [
    "jp.holidaysInYear: year after the supported years",
    () => thrown(() => jp.holidaysInYear(2200 as never)),
  ],
  [
    "sg.holidaysInYear: year not an integer",
    () => thrown(() => sg.holidaysInYear(2026.5 as never)),
  ],
  [
    "sg.holidaysInYear: year not an integer (string)",
    () => thrown(() => sg.holidaysInYear("2026" as never)),
  ],
  [
    "sg.holidaysInYear: year before the supported years",
    () => thrown(() => sg.holidaysInYear(1900 as never)),
  ],
  [
    "sg.holidaysInYear: year after the supported years",
    () => thrown(() => sg.holidaysInYear(2200 as never)),
  ],
  [
    "metropole.holidaysInYear: year not an integer",
    () => thrown(() => metropole.holidaysInYear(2026.5 as never)),
  ],
  [
    "metropole.holidaysInYear: year not an integer (string)",
    () => thrown(() => metropole.holidaysInYear("2026" as never)),
  ],
  [
    "metropole.holidaysInYear: year before the supported years",
    () => thrown(() => metropole.holidaysInYear(1900 as never)),
  ],
  [
    "metropole.holidaysInYear: year after the supported years",
    () => thrown(() => metropole.holidaysInYear(2200 as never)),
  ],
  [
    "alsaceMoselle.holidaysInYear: year not an integer",
    () => thrown(() => alsaceMoselle.holidaysInYear(2026.5 as never)),
  ],
  [
    "alsaceMoselle.holidaysInYear: year not an integer (string)",
    () => thrown(() => alsaceMoselle.holidaysInYear("2026" as never)),
  ],
  [
    "alsaceMoselle.holidaysInYear: year before the supported years",
    () => thrown(() => alsaceMoselle.holidaysInYear(1900 as never)),
  ],
  [
    "alsaceMoselle.holidaysInYear: year after the supported years",
    () => thrown(() => alsaceMoselle.holidaysInYear(2200 as never)),
  ],
  [
    "england.holidaysInYear: year not an integer",
    () => thrown(() => england.holidaysInYear(2026.5 as never)),
  ],
  [
    "england.holidaysInYear: year not an integer (string)",
    () => thrown(() => england.holidaysInYear("2026" as never)),
  ],
  [
    "england.holidaysInYear: year before the supported years",
    () => thrown(() => england.holidaysInYear(1900 as never)),
  ],
  [
    "england.holidaysInYear: year after the supported years",
    () => thrown(() => england.holidaysInYear(2200 as never)),
  ],
  [
    "wales.holidaysInYear: year not an integer",
    () => thrown(() => wales.holidaysInYear(2026.5 as never)),
  ],
  [
    "wales.holidaysInYear: year not an integer (string)",
    () => thrown(() => wales.holidaysInYear("2026" as never)),
  ],
  [
    "wales.holidaysInYear: year before the supported years",
    () => thrown(() => wales.holidaysInYear(1900 as never)),
  ],
  [
    "wales.holidaysInYear: year after the supported years",
    () => thrown(() => wales.holidaysInYear(2200 as never)),
  ],
  [
    "scotland.holidaysInYear: year not an integer",
    () => thrown(() => scotland.holidaysInYear(2026.5 as never)),
  ],
  [
    "scotland.holidaysInYear: year not an integer (string)",
    () => thrown(() => scotland.holidaysInYear("2026" as never)),
  ],
  [
    "scotland.holidaysInYear: year before the supported years",
    () => thrown(() => scotland.holidaysInYear(1900 as never)),
  ],
  [
    "scotland.holidaysInYear: year after the supported years",
    () => thrown(() => scotland.holidaysInYear(2200 as never)),
  ],
  [
    "northernIreland.holidaysInYear: year not an integer",
    () => thrown(() => northernIreland.holidaysInYear(2026.5 as never)),
  ],
  [
    "northernIreland.holidaysInYear: year not an integer (string)",
    () => thrown(() => northernIreland.holidaysInYear("2026" as never)),
  ],
  [
    "northernIreland.holidaysInYear: year before the supported years",
    () => thrown(() => northernIreland.holidaysInYear(1900 as never)),
  ],
  [
    "northernIreland.holidaysInYear: year after the supported years",
    () => thrown(() => northernIreland.holidaysInYear(2200 as never)),
  ],
  // The input boundary of 0.35.0 (src/core/boundary.ts and the places that read at it)
  ["options: a provider as the options", () => cal(jp, "")],
  [
    "options: a spread provider as the options",
    () => thrown(() => createSchedule({ ...jp, weekdayValues: W7 })),
  ],
  [
    "array: length that is not an integer",
    () => cal({ closedDates: lengthProxy("x") }, "closedDates"),
  ],
  ["array: length that is negative", () => sch({ dates: lengthProxy(-1) }, "dates")],
  ["array: too long", () => cal({ closedDates: lengthProxy(3_287_183) }, "closedDates")],
  [
    "array: too long (other)",
    () => cal({ closedWeekdays: lengthProxy(4_000_000) }, "closedWeekdays"),
  ],
  [
    "method options: unknown key",
    () =>
      thrown(() => UTC.adjust("2026-01-01", { convention: "following", conventon: 1 } as never)),
  ],
  [
    "method options: unknown key (other)",
    () =>
      thrown(() =>
        UTC.dueDate("2026-01", { dayOfMonth: 1, convention: "following", day: 1 } as never),
      ),
  ],
  [
    "combineCalendars: calendars with a wrong length",
    () => thrown(() => combineCalendars(lengthProxy(2.5), { open: "all" })),
  ],
  [
    "diagnose options: unknown key",
    () => thrown(() => diagnoseCalendar({}, { asof: "2026-01-01" } as never)),
  ],
  [
    "date input: unknown key",
    () =>
      thrown(() => toDateString({ year: 2026, month: 1, day: 1, timeZone: "UTC" } as never, "UTC")),
  ],
  [
    "date input: unknown key (other)",
    () => thrown(() => toDateString({ epochMilliseconds: 0, offset: "+09:00" } as never, "UTC")),
  ],
  [
    "provider data: unknown key",
    () =>
      cal(
        {
          holidayProvider: custom({
            holidaysInYear: (y: number) => [
              {
                date: `${y}-01-01`,
                name: "N",
                kind: "regular",
                confirmed: true,
                kye: "x",
              },
            ],
          }),
        },
        "holidayProvider",
      ),
  ],
  [
    "provider data: unknown key (other)",
    () =>
      cal(
        {
          holidayProvider: custom({
            holidaysInYear: (y: number) => [
              {
                date: `${y}-01-01`,
                name: "N",
                kind: "regular",
                confirmed: true,
                note: 1,
              },
            ],
          }),
        },
        "holidayProvider",
      ),
  ],
  [
    "provider data: too many holidays",
    () =>
      cal(
        { holidayProvider: custom({ holidaysInYear: () => lengthProxy(367) }) },
        "holidayProvider",
      ),
  ],
  [
    "provider data: too many holidays (other)",
    () =>
      cal(
        { holidayProvider: custom({ holidaysInYear: () => lengthProxy(1000) }) },
        "holidayProvider",
      ),
  ],
  [
    "provider data: length that is not an integer",
    () =>
      cal(
        { holidayProvider: custom({ holidaysInYear: () => lengthProxy(Number.NaN) }) },
        "holidayProvider",
      ),
  ],
  [
    "withSubstituteDays: holiday with an unknown key",
    () =>
      thrown(() =>
        withSubstituteDays(
          [
            {
              date: "2026-01-04",
              name: "N",
              kind: "k",
              confirmed: true,
              kye: "a",
            } as never,
          ],
          { directions: { 0: "next" }, kind: "substitute" },
        ),
      ),
  ],
  [
    "withSubstituteDays: holiday with an unknown key (other)",
    () =>
      thrown(() =>
        withSubstituteDays(
          [
            {
              date: "2026-01-04",
              name: "N",
              kind: "k",
              confirmed: true,
              note: 1,
            } as never,
          ],
          { directions: { 0: "next" }, kind: "substitute" },
        ),
      ),
  ],
  [
    "withSubstituteDays: options with an unknown key",
    () =>
      thrown(() =>
        withSubstituteDays([], {
          directions: { 0: "next" },
          kind: "substitute",
          rules: {},
        } as never),
      ),
  ],
  [
    "withSubstituteDays: holidays with a wrong length",
    () =>
      thrown(() =>
        withSubstituteDays(lengthProxy(-1), { directions: { 0: "next" }, kind: "substitute" }),
      ),
  ],
  [
    "migrate: array with a wrong length",
    () => thrown(() => migrateCalendarOptions({ closedDates: lengthProxy("x") })),
  ],
];

/** An array whose length reads as the given value (a Proxy of an empty array; the elements are not read) */
function lengthProxy(length: unknown): never {
  return new Proxy([], {
    get: (target, key, receiver) =>
      key === "length" ? length : Reflect.get(target, key, receiver),
  }) as never;
}
