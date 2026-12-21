// How the library treats a value depending on how it is passed (T-6 of RELEASING.md, "品質の確認";
// docs/decisions.md #6 and #8).
// A level is a place of the inputs (the options of a calendar, an element of closedDates, a rule, the options of a
// method, a date input, a holiday a provider returns, ...). Its known keys come from the public types of
// etc/api.md; each key gets a value that changes the result (VALUES of the level) and is passed in every form
// (FORMS). The result of a form is compared with the result of the key written as an own data property and with the
// result of the key left out:
//   効く (the same as own), 黙って無視 (the same as left out; "（診断が知らせる）" when the diagnostics say something
//   they do not say for the own key), 誤り(code), code のない例外, ほかの結果, 見分けられない (own and left out give
//   the same result: the value of the sample does not tell; a problem of the sample).
// For the forms that are not an own enumerable property (継承した項目, プロトタイプの getter, 列挙できない項目) a result
// that is the same as left out (the same value, or the same code and message) is 省いたときと同じ: since 0.36.0 the
// library reads only the own enumerable properties of the holidays (and of the definition of createHolidayProvider),
// so such a key is read as not written (docs/decisions.md #6).
// Arrays are passed in the forms of ARRAY_FORMS, and every level gets an unknown key (a typo of a known key).
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import * as root from "../../src/index.ts";
import * as diagnose from "../../src/diagnose/index.ts";
import { createHolidayProvider, withSubstituteDays } from "../../src/provider/index.ts";
import { jp } from "../../src/jp/index.ts";
import { calendar } from "./public-calls.ts";
import { testProvider } from "./provider.ts";

type Obj = Record<string, unknown>;

/** The result of a call as a text: the observed value, or the error (its code and message) */
export function outcomeOf(f: () => unknown): string {
  try {
    return `ok ${JSON.stringify(f())}`;
  } catch (e) {
    if (root.isBizdaysError(e)) return `誤り(${e.code}) ${e.message}`;
    return `code のない例外(${e instanceof Error ? e.constructor.name : typeof e})`;
  }
}

/** Nov-Dec 2026, and the 26th of November of the years before and after (an annual date and its effective period) */
const DAYS = [
  "2025-11-26",
  ...Array.from({ length: 61 }, (_, i) => root.addDays("2026-11-01", i)),
  "2027-11-26",
];

/** What a calendar shows: its policies and the information of Nov-Dec 2026, and a search over a long closure */
export function calendarView(c: root.Calendar, days: readonly string[] = DAYS): unknown {
  let next: string;
  try {
    next = c.nextBusinessDay("2026-11-30");
  } catch (e) {
    next = root.isBizdaysError(e) ? e.code : "?";
  }
  return {
    timeZone: c.timeZone,
    outOfRangePolicy: c.outOfRangePolicy,
    unconfirmedHolidayPolicy: c.unconfirmedHolidayPolicy,
    days: days.map((d) => c.dayInfoOn(d)),
    next,
  };
}

/** What a schedule shows */
export function scheduleView(s: root.Schedule<unknown>, days: readonly string[] = DAYS): unknown {
  return { timeZone: s.timeZone, days: days.map((d) => s.dayInfoOn(d)) };
}

/** The diagnostics as a text (severity, code and path) */
const diagnosticsText = (
  list: readonly { severity: string; code: string; path: string }[],
): string => JSON.stringify(list.map((d) => `${d.severity} ${d.code} ${d.path}`).sort());

/** A provider written by the caller, whose holidays come from a function of the test */
function providerOf(holidays: (year: number) => unknown[]): Obj {
  return testProvider({
    id: "FORMS",
    timeZone: "Asia/Tokyo",
    supportedYears: { from: 2020, to: 2030 },
    dataVersion: "1",
    holidaysInYear: (year: number) => holidays(year) as never,
  }) as unknown as Obj;
}

/** A level: its known keys (from the public types), the values, and the calls that read it */
export interface Level {
  readonly name: string;
  /** The interfaces of etc/api.md whose keys are the known keys (deprecated and `never` keys left out) */
  readonly types: readonly string[];
  /** Known keys given without a value, with the reason (a key of the types without a value and a reason fails) */
  readonly notProbed?: Readonly<Record<string, string>>;
  /** The object of the level with every probed key (own data properties) */
  readonly base: () => Obj;
  /** The entries that read the level: label -> the result of a call with the object of the level */
  readonly calls: Readonly<Record<string, (o: object) => string>>;
  /** The diagnostics of a call with the object, for 黙って無視（診断が知らせる） */
  readonly diagnose?: (o: object) => string;
  /** The object of the level is an error by design (its keys are seen by the error); otherwise it must work */
  readonly baseIsError?: true;
}

const rule = (o: object): Obj => ({ closedRecurringRules: [o] });

/**
 * The first Fridays from October 2026 to February 2027: the rule of the level closes the first Friday of October,
 * December and February from 2026-11-01 to 2027-01-31, so that every key of it changes the result (months adds
 * November and January, effectiveFrom October, effectiveTo February, nth every Friday)
 */
const FIRST_FRIDAYS = [
  "2026-10-02",
  "2026-10-09",
  "2026-11-06",
  "2026-11-13",
  "2026-12-04",
  "2026-12-11",
  "2027-01-01",
  "2027-01-08",
  "2027-02-05",
  "2027-02-12",
];

/** A schedule closed in December 2026 (a search from 2026-11-30 needs more than 3 days) */
const longClosure = root.createSchedule({
  weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
  dates: [{ from: "2026-12-01", to: "2026-12-31", value: "c" }],
});

/** A schedule with one element at a key, as the elements of a schedule are read (createSchedule and the diagnostics) */
const scheduleElement = (key: string, days: readonly string[] = DAYS) => ({
  calls: {
    createSchedule: (o: object): string =>
      outcomeOf(() =>
        scheduleView(
          root.createSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0], [key]: [o] } as never),
          days,
        ),
      ),
  },
  diagnose: (o: object): string =>
    diagnosticsText(
      diagnose.diagnoseSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0], [key]: [o] }),
    ),
});

/** A basis of counting that differs from the schedule's own weekdays (Mondays closed too) */
const MONDAYS_CLOSED = root.createCalendar({ closedWeekdays: [0, 1, 6] });

/** The elements of a schedule */
const SCHEDULE_ELEMENT_LEVELS: readonly Level[] = [
  {
    name: "スケジュールの個別の日付",
    types: ["ScheduleSpecificDate"],
    base: () => ({ date: "2026-11-26", value: 9, name: "n" }),
    ...scheduleElement("dates"),
  },
  {
    name: "スケジュールの個別の期間",
    types: ["ScheduleDateRange"],
    base: () => ({ from: "2026-11-26", to: "2026-11-27", value: 9, name: "n" }),
    ...scheduleElement("dates"),
  },
  {
    name: "スケジュールの毎年の月日",
    types: ["ScheduleAnnualDate", "EffectivePeriod"],
    base: () => ({
      date: "11-26",
      value: 9,
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2026-11-30",
    }),
    ...scheduleElement("annualDates"),
  },
  {
    name: "スケジュールの毎年の期間",
    types: ["ScheduleAnnualRange", "EffectivePeriod"],
    base: () => ({
      from: "11-26",
      to: "11-27",
      value: 9,
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2026-11-30",
    }),
    ...scheduleElement("annualDates"),
  },
  {
    name: "スケジュールの繰り返しの規則",
    types: ["WeekdayPattern", "EffectivePeriod", "ScheduleRecurringRule"],
    notProbed: {
      interval: "anchor と組で書く値で、nth と組めない（繰り返しの規則の段と同じ）",
      anchor: "interval と組で書く値（同上）",
      onHolidayRule: "祝日の規則と重なるときだけ効く値で、この段の見本では見分けられない",
      calendar:
        "営業日の規則（businessDayOfMonth・businessDayOfWeek）だけが持つ値で、曜日の規則には書けない",
    },
    base: () => ({
      weekday: 5,
      nth: [1],
      months: [10, 12, 2],
      value: 9,
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2027-01-31",
    }),
    ...scheduleElement("recurringRules", FIRST_FRIDAYS),
  },
  {
    name: "スケジュールの月の営業日の規則",
    types: ["BusinessDayOfMonthPattern", "ScheduleRecurringRule"],
    notProbed: {
      holidayOverlapPolicy:
        "祝日と重なる日の扱いで、この段の見本（祝日のないスケジュール）では見分けられない",
      onHolidayRule: "祝日の規則と重なるときだけ効く値で、この段の見本では見分けられない",
    },
    base: () => ({
      businessDayOfMonth: 3,
      months: [11],
      calendar: MONDAYS_CLOSED,
      value: 9,
      name: "n",
    }),
    ...scheduleElement("recurringRules"),
  },
];

/**
 * Holidays of a caller's provider for the holiday rules: every filter of a rule (kinds [a], keys [k1], weekdays
 * Tuesday, months November) leaves out a holiday the others keep
 */
const FILTERED_HOLIDAYS = [
  ["2026-11-03", "a", "k1"],
  ["2026-11-10", "b", "k1"],
  ["2026-11-17", "a", "k2"],
  ["2026-11-23", "a", "k1"],
  ["2026-12-01", "a", "k1"],
  ["2026-11-27", "a", "k1"],
  ["2026-12-08", "a", "k1"],
].map(([date, kind, key]) => ({ date, name: date, kind, key, confirmed: true }));

/** A calendar of the holidays above (holidays are business days unless a rule closes them) with a closed rule */
const holidayRuleCalendar = (o: object): root.Calendar =>
  root.createCalendar({
    holidayProvider: providerOf((y) =>
      y === 2026 ? FILTERED_HOLIDAYS.map((h) => ({ ...h })) : [],
    ) as never,
    holidayPolicy: "open",
    closedRecurringRules: [o],
  } as never);

const patternLevel = (
  name: string,
  types: readonly string[],
  base: () => Obj,
  notProbed: Readonly<Record<string, string>> = {},
  make: (o: object) => root.Calendar = (o) => root.createCalendar(rule(o) as never),
): Level => ({
  name,
  types,
  notProbed,
  base,
  calls: { createCalendar: (o) => outcomeOf(() => calendarView(make(o))) },
  diagnose: (o) => {
    try {
      return diagnosticsText(diagnose.diagnoseCalendar(rule(o)));
    } catch (e) {
      return String(e);
    }
  },
});

const HOLIDAY_OVERLAP =
  "祝日と重なる日の扱いで、この段の見本（祝日のないカレンダー）では見分けられない";

/** The rules other than the weekday rule */
const PATTERN_LEVELS: readonly Level[] = [
  patternLevel(
    "周期の規則",
    ["CyclePattern"],
    () => ({ cycle: 7, anchor: "2026-11-02", positions: [1], months: [11] }),
    { holidayOverlapPolicy: HOLIDAY_OVERLAP },
  ),
  patternLevel("月の日の規則", ["DayOfMonthPattern"], () => ({ dayOfMonth: 26, months: [11] })),
  patternLevel(
    "月の営業日の規則",
    ["BusinessDayOfMonthPattern"],
    () => ({ businessDayOfMonth: 3, months: [11] }),
    {
      holidayOverlapPolicy: HOLIDAY_OVERLAP,
      calendar:
        "カレンダーの規則には書けない値（数える基準はカレンダー自身。スケジュールの営業日の規則の段で確かめる）",
    },
  ),
  patternLevel(
    "週の営業日の規則",
    ["BusinessDayOfWeekPattern"],
    () => ({ businessDayOfWeek: 2, weekStart: 1, months: [11] }),
    {
      holidayOverlapPolicy: HOLIDAY_OVERLAP,
      calendar:
        "カレンダーの規則には書けない値（数える基準はカレンダー自身。スケジュールの営業日の規則の段で確かめる）",
    },
  ),
  patternLevel(
    "祝日の規則",
    ["HolidayPattern"],
    () => ({ holiday: true, kinds: ["a"], keys: ["k1"], weekdays: [2], months: [11] }),
    {},
    holidayRuleCalendar,
  ),
  patternLevel(
    "祝日の翌日の規則",
    ["DayAfterHolidayPattern"],
    () => ({
      dayAfterHoliday: true,
      kinds: ["a"],
      keys: ["k1"],
      weekdays: [3, 1],
      months: [11],
      skipWeekdays: [6, 0],
    }),
    {},
    holidayRuleCalendar,
  ),
  patternLevel(
    "祝日の前日の規則",
    ["DayBeforeHolidayPattern"],
    () => ({
      dayBeforeHoliday: true,
      kinds: ["a"],
      keys: ["k1"],
      weekdays: [1, 5],
      months: [11],
      skipWeekdays: [6, 0],
    }),
    {},
    holidayRuleCalendar,
  ),
];

/**
 * The types of etc/api.md with members that no level reads, with the reason (a type with members that is neither
 * in a level nor here fails: a new input type gets a level)
 */
export const TYPES_WITHOUT_LEVEL: Readonly<Record<string, string>> = {
  CivilDateTimeParts: "出力の型（toDateTimeParts の結果）",
  DayInfo: "出力の型（dayInfoOn の結果）",
  ScheduleDayInfo: "出力の型（スケジュールの dayInfoOn の結果）",
  Diagnostic: "出力の型（診断の結果）",
  OptionChange: "出力の型（移行の関数の結果）",
  OptionsMigration: "出力の型（移行の関数の結果）",
  HolidayLookup: "出力の型（作ったカレンダーとスケジュールのメソッド）",
  Holiday:
    "出力の型（提供元・カレンダー・withSubstituteDays が返す祝日。受け付ける形は HolidayInput）",
  CreatedHolidayProvider:
    "出力の型（createHolidayProvider の結果。定義は createHolidayProvider の定義の段）",
  closingPeriod: "関数（結果の型の項目 from・to を持つ）",
  isBizdaysError: "関数（型の述語に code を持つ）",
  HolidayProvider:
    "提供元は振る舞いの値で、メンバーをそのまま呼ぶ（decisions.md の 4 番）。読む回数は test/read-once.test.ts の利用者の提供元の見本で確かめる",
};

/**
 * The types of etc/api.md that have members (not deprecated), as typeKeys reads them.
 * @param apiText - The text of etc/api.md.
 * @returns The names of the types.
 */
export function typesWithMembers(apiText: string): string[] {
  const out: string[] = [];
  let name: string | undefined;
  for (const line of apiText.split("\n")) {
    const h = /^### (\S+) \((@[^)]*)\)$/.exec(line);
    if (h) name = h[2]!.includes("@deprecated") ? undefined : h[1];
    else if (name !== undefined && /^ {4}readonly \w+\??: /.test(line) && !out.includes(name))
      out.push(name);
  }
  return out.sort();
}

/** The levels (the top level, the elements, the method options, the date input, the data) */
export const LEVELS: readonly Level[] = [
  {
    name: "カレンダーの設定",
    types: ["CalendarOptions", "HolidaySourceOptions"],
    base: () => ({
      holidayProvider: jp,
      timeZone: "America/New_York",
      outOfRangePolicy: "ignore",
      unconfirmedHolidayPolicy: "throw",
      closedWeekdays: [3],
      closedAnnualDates: ["11-25"],
      closedDates: ["2026-11-26", { from: "2026-12-01", to: "2026-12-31" }],
      openDates: ["2026-11-23"],
      closedRecurringRules: [{ weekday: 5, nth: [1] }],
      openRecurringRules: [{ weekday: 3, nth: [2] }],
      holidayPolicy: "open",
      searchDayLimit: 10,
    }),
    calls: {
      createCalendar: (o) => outcomeOf(() => calendarView(root.createCalendar(o))),
      migrateCalendarOptions: (o) => outcomeOf(() => diagnose.migrateCalendarOptions(o).options),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar(o)),
  },
  {
    name: "スケジュールの設定",
    types: ["ScheduleOptions", "HolidaySourceOptions"],
    notProbed: {
      outOfRangePolicy:
        "スケジュールの設定の値は、カレンダーの設定の段で確かめる（同じ HolidaySourceOptions）",
      unconfirmedHolidayPolicy:
        "スケジュールの設定の値は、カレンダーの設定の段で確かめる（同じ HolidaySourceOptions）",
    },
    base: () => ({
      holidayProvider: jp,
      timeZone: "America/New_York",
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
      holidayPolicy: { value: 7 },
      recurringRules: [{ weekday: 5, nth: [1], value: 5 }],
      annualDates: [{ date: "11-25", value: 3 }],
      dates: [{ date: "2026-11-26", value: 4 }],
    }),
    calls: {
      createSchedule: (o) => outcomeOf(() => scheduleView(root.createSchedule(o as never))),
      migrateScheduleOptions: (o) => outcomeOf(() => diagnose.migrateScheduleOptions(o).options),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseSchedule(o)),
  },
  {
    name: "個別の日付",
    types: ["SpecificDate"],
    base: () => ({ date: "2026-11-26", name: "n" }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() => calendarView(root.createCalendar({ closedDates: [o] as never }))),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar({ closedDates: [o] })),
  },
  {
    name: "個別の期間",
    types: ["DateRange"],
    base: () => ({ from: "2026-11-26", to: "2026-11-27", name: "n" }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() => calendarView(root.createCalendar({ closedDates: [o] as never }))),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar({ closedDates: [o] })),
  },
  {
    name: "毎年の月日",
    types: ["AnnualDate", "EffectivePeriod"],
    base: () => ({
      date: "11-26",
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2026-11-30",
    }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() => calendarView(root.createCalendar({ closedAnnualDates: [o] as never }))),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar({ closedAnnualDates: [o] })),
  },
  {
    name: "繰り返しの規則",
    types: ["WeekdayPattern", "EffectivePeriod", "RecurringRule", "RecurringPattern"],
    notProbed: {
      holidayOverlapPolicy:
        "祝日と重なる日の扱いで、この段の見本（祝日のないカレンダー）では見分けられない",
      skipWeekdays: "祝日の後に動かす形（after-holiday）で使う値で、この段の見本では見分けられない",
      interval: "anchor と組で書く値で、nth と組めない。間隔の規則は目録の生成器が別の形で作る",
      anchor: "interval と組で書く値（同上）",
      onHolidayRule: "祝日の規則と重なるときだけ効く値で、この段の見本では見分けられない",
    },
    base: () => ({
      weekday: 5,
      nth: [1],
      months: [10, 12, 2],
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2027-01-31",
    }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() => calendarView(root.createCalendar(rule(o) as never), FIRST_FRIDAYS)),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar(rule(o))),
  },
  {
    name: "holidayPolicy（sameAs）",
    types: ["ScheduleHolidayPolicy"],
    notProbed: { value: "value の形は holidayPolicy（value）の段で確かめる" },
    base: () => ({ sameAs: 0 }),
    calls: {
      createSchedule: (o) =>
        outcomeOf(() =>
          scheduleView(
            root.createSchedule({
              holidayProvider: jp,
              weekdayValues: [0, 1, 1, 1, 1, 1, 2],
              holidayPolicy: o,
            } as never),
          ),
        ),
    },
  },
  {
    name: "holidayPolicy（value）",
    types: ["ScheduleHolidayPolicy"],
    notProbed: { sameAs: "sameAs の形は holidayPolicy（sameAs）の段で確かめる" },
    base: () => ({ value: 9 }),
    calls: {
      createSchedule: (o) =>
        outcomeOf(() =>
          scheduleView(
            root.createSchedule({
              holidayProvider: jp,
              weekdayValues: [0, 1, 1, 1, 1, 1, 0],
              holidayPolicy: o,
            } as never),
          ),
        ),
    },
  },
  {
    name: "メソッドのオプション（dueDate）",
    types: ["DueDateOptions"],
    base: () => ({ dayOfMonth: 23, convention: "preceding" }),
    calls: { "calendar.dueDate": (o) => outcomeOf(() => calendar.dueDate("2026-11", o as never)) },
  },
  {
    name: "メソッドのオプション（businessDayOnOrAfter）",
    types: ["BusinessDayOnOrAfterOptions"],
    base: () => ({ cutoff: "09:00" }),
    calls: {
      "calendar.businessDayOnOrAfter": (o) =>
        outcomeOf(() => calendar.businessDayOnOrAfter("2026-11-20T10:00", o as never)),
    },
  },
  {
    name: "メソッドのオプション（adjust）",
    types: ["AdjustOptions"],
    base: () => ({ convention: "preceding" }),
    calls: { "calendar.adjust": (o) => outcomeOf(() => calendar.adjust("2026-11-23", o as never)) },
  },
  {
    name: "合成のオプション",
    types: ["CombineCalendarsOptions"],
    base: () => ({ open: "all", searchDayLimit: 3 }),
    calls: {
      combineCalendars: (o) =>
        outcomeOf(() =>
          calendarView(
            root.combineCalendars(
              [
                calendar,
                root.createCalendar({
                  timeZone: "Asia/Tokyo",
                  closedDates: [{ from: "2026-12-01", to: "2026-12-31" }],
                }),
              ],
              o as never,
            ),
          ),
        ),
    },
  },
  {
    name: "createCalendarFromSchedule のオプション",
    types: ["CalendarFromScheduleOptions"],
    base: () => ({ searchDayLimit: 3 }),
    calls: {
      createCalendarFromSchedule: (o) =>
        outcomeOf(() =>
          calendarView(root.createCalendarFromSchedule(longClosure, (v) => v === "o", o as never)),
        ),
    },
  },
  {
    name: "withSubstituteDays のオプション",
    types: ["WithSubstituteDaysOptions"],
    base: () => ({
      directions: { 0: "next" },
      kind: "sub",
      renameSubstitute: (h: { name: string }) => ({
        name: `${h.name}*`,
      }),
      originalPolicy: "drop",
    }),
    calls: {
      withSubstituteDays: (o) =>
        outcomeOf(() =>
          withSubstituteDays(
            [{ date: "2026-11-22", name: "x", kind: "k", confirmed: true }],
            o as never,
          ),
        ),
    },
  },
  {
    name: "directions",
    types: [],
    base: () => ({ 0: "next", 6: "previous" }),
    calls: {
      withSubstituteDays: (o) =>
        outcomeOf(() =>
          withSubstituteDays(
            [
              { date: "2026-11-22", name: "x", kind: "k", confirmed: true },
              { date: "2026-11-28", name: "y", kind: "k", confirmed: true },
            ],
            { directions: o as never, kind: "sub" },
          ),
        ),
    },
  },
  {
    name: "診断の第 2 引数",
    types: ["DiagnoseOptions"],
    base: () => ({ asOf: "2030-01-01" }),
    calls: {
      diagnoseCalendar: (o) =>
        outcomeOf(() =>
          diagnosticsText(diagnose.diagnoseCalendar({ closedDates: ["2026-11-26"] }, o as never)),
        ),
    },
  },
  {
    name: "提供元が返す祝日",
    types: ["HolidayInput"],
    base: () => ({
      date: "2026-11-24",
      name: "n",
      kind: "k",
      confirmed: false,
      key: "kk",
      names: { fr: "f" },
    }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() =>
          calendarView(
            root.createCalendar({
              holidayProvider: providerOf((y) => (y === 2026 ? [o] : [])) as never,
              unconfirmedHolidayPolicy: "accept",
              closedRecurringRules: [{ holiday: true, keys: ["kk"] }],
            } as never),
          ),
        ),
    },
  },
  {
    name: "祝日の names",
    types: [],
    base: () => ({ fr: "f", de: "d" }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() =>
          root
            .createCalendar({
              holidayProvider: providerOf((y) =>
                y === 2026
                  ? [
                      {
                        date: "2026-11-24",
                        name: "n",
                        kind: "k",
                        confirmed: true,
                        names: o,
                      },
                    ]
                  : [],
              ) as never,
            })
            .holidayOn("2026-11-24"),
        ),
    },
  },
  {
    name: "withSubstituteDays に渡す祝日",
    types: ["HolidayInput"],
    base: () => ({
      date: "2026-11-22",
      name: "n",
      kind: "k",
      confirmed: false,
      key: "kk",
      names: { fr: "f" },
    }),
    calls: {
      withSubstituteDays: (o) =>
        outcomeOf(() =>
          withSubstituteDays([o as never], { directions: { 0: "next" }, kind: "sub" }),
        ),
    },
  },
  {
    name: "renameSubstitute の戻り値",
    types: [],
    base: () => ({ name: "s", names: { fr: "f" } }),
    calls: {
      withSubstituteDays: (o) =>
        outcomeOf(() =>
          withSubstituteDays([{ date: "2026-11-22", name: "x", kind: "k", confirmed: true }], {
            directions: { 0: "next" },
            kind: "sub",
            renameSubstitute: () => o as never,
          }),
        ),
    },
  },
  {
    name: "createHolidayProvider の定義",
    types: [],
    base: () => ({
      id: "XX",
      timeZone: "Asia/Tokyo",
      language: "fr",
      supportedYears: { from: 2025, to: 2027 },
      dataVersion: "d",
      confirmedThrough: 2025,
      holidaysInYear: (year: number) => [
        { date: `${year}-11-24`, name: "n", kind: "k", confirmed: true },
      ],
    }),
    calls: {
      createHolidayProvider: (o) =>
        outcomeOf(() => {
          const p = createHolidayProvider(o as never);
          return { ...p, holidaysInYear: p.holidaysInYear(2026) };
        }),
    },
  },
  {
    name: "日付の入力（年月日と時刻）",
    types: ["TemporalDateLike", "TemporalDateTimeLike"],
    notProbed: { calendarId: "ISO 以外の暦は誤りになる値で、日付の入力（暦）の段で確かめる" },
    base: () => ({ year: 2026, month: 11, day: 20, hour: 15, minute: 30 }),
    calls: { "calendar.civilOf": (o) => outcomeOf(() => calendar.civilOf(o as never)) },
  },
  {
    name: "日付の入力（暦）",
    types: ["TemporalDateLike", "TemporalDateTimeLike"],
    notProbed: {
      year: "日付の入力（年月日と時刻）の段で確かめる",
      month: "同上",
      day: "同上",
      hour: "同上",
      minute: "同上",
    },
    base: () => ({ calendarId: "japanese" }),
    baseIsError: true,
    calls: {
      // The date is written into the object of the form (a spread would copy only the own enumerable keys and
      // drop the calendarId of the inherited forms)
      "calendar.civilOf": (o) =>
        outcomeOf(() =>
          calendar.civilOf(Object.assign(o, { year: 2026, month: 11, day: 20 }) as never),
        ),
    },
  },
  {
    name: "日付の入力（瞬間）",
    types: ["TemporalInstantLike"],
    base: () => ({ epochMilliseconds: Date.UTC(2026, 10, 20, 6, 30) }),
    calls: { "calendar.civilOf": (o) => outcomeOf(() => calendar.civilOf(o as never)) },
  },
  ...SCHEDULE_ELEMENT_LEVELS,
  {
    name: "毎年の期間",
    types: ["AnnualRange", "EffectivePeriod"],
    base: () => ({
      from: "11-26",
      to: "11-27",
      name: "n",
      effectiveFrom: "2026-11-01",
      effectiveTo: "2026-11-30",
    }),
    calls: {
      createCalendar: (o) =>
        outcomeOf(() => calendarView(root.createCalendar({ closedAnnualDates: [o] as never }))),
    },
    diagnose: (o) => diagnosticsText(diagnose.diagnoseCalendar({ closedAnnualDates: [o] })),
  },
  ...PATTERN_LEVELS,
];

/** The keys of the levels whose types are not interfaces of etc/api.md (the weekdays, the language tags) */
const KEYS_WITHOUT_TYPES: Readonly<Record<string, readonly string[]>> = {
  directions: ["0", "6"],
  "祝日の names": ["fr", "de"],
  "renameSubstitute の戻り値": ["name", "names"],
  "createHolidayProvider の定義": [
    "id",
    "timeZone",
    "language",
    "supportedYears",
    "dataVersion",
    "confirmedThrough",
    "holidaysInYear",
  ],
};

/**
 * The keys of interfaces of etc/api.md, without the keys typed never and the deprecated ones.
 * @param apiText - The text of etc/api.md.
 * @param names - The interfaces (or object types) to read.
 * @param deprecated - "Interface.key" of the deprecated keys.
 * @returns The keys, in the order they are written.
 */
export function typeKeys(
  apiText: string,
  names: readonly string[],
  deprecated: ReadonlySet<string>,
): string[] {
  const out: string[] = [];
  for (const name of names) {
    const block = new RegExp(
      `^### ${name} \\(@public[^)]*\\)\\n\\n\`\`\`ts\\n([\\s\\S]*?)\\n\`\`\``,
      "m",
    ).exec(apiText);
    if (block === null) throw new Error(`${name} is not in etc/api.md`);
    // The members of the type itself are indented by 4 (a member of a nested type by more)
    for (const m of block[1]!.matchAll(/^ {4}readonly (\w+)\??: (.*?);?$/gm)) {
      const [, key, type] = m;
      if (type === "never" || deprecated.has(`${name}.${key}`) || out.includes(key!)) continue;
      out.push(key!);
    }
  }
  return out;
}

/** The forms of passing a key (the own data property is the reference; 省略 is the key left out) */
export const FORMS: Readonly<Record<string, (base: Obj, key: string) => object>> = {
  継承した項目: (b, k) => {
    const o = Object.create({ [k]: b[k] }) as Obj;
    for (const [key, v] of Object.entries(b)) if (key !== k) o[key] = v;
    return o;
  },
  "自分の getter": (b, k) => {
    const o = { ...b };
    const v = b[k];
    Object.defineProperty(o, k, { get: () => v, enumerable: true, configurable: true });
    return o;
  },
  "プロトタイプの getter": (b, k) => {
    const v = b[k];
    const proto = {};
    Object.defineProperty(proto, k, { get: () => v, enumerable: false, configurable: true });
    const o = Object.create(proto) as Obj;
    for (const [key, x] of Object.entries(b)) if (key !== k) o[key] = x;
    return o;
  },
  列挙できない項目: (b, k) => {
    const o = { ...b };
    Object.defineProperty(o, k, {
      value: b[k],
      enumerable: false,
      configurable: true,
      writable: true,
    });
    return o;
  },
  別の実行環境: (b) => Object.assign(runInNewContext("({})") as object, b),
  Proxy: (b) => new Proxy({ ...b }, {}),
};

/** Arrays of a key passed in other forms; the reference is the same elements in a plain array */
export const ARRAY_FORMS: Readonly<Record<string, (a: readonly unknown[]) => unknown[]>> = {
  穴: (a) => {
    const b = [...a];
    b.length = a.length + 1;
    return b;
  },
  "length の大きい配列": (a) => {
    const b = [...a];
    b.length = 3_287_183;
    return b;
  },
  "length が数でない Proxy": (a) =>
    new Proxy([...a], {
      get: (t, k) => (k === "length" ? { valueOf: () => t.length } : Reflect.get(t, k)),
    }),
  "自前の Symbol.iterator": (a) => {
    const b = [...a];
    Object.defineProperty(b, Symbol.iterator, { value: function* () {}, enumerable: false });
    return b;
  },
  "Symbol.species の派生クラス": (a) => {
    class Species extends Array {
      static override get [Symbol.species](): ArrayConstructor {
        return Object as never;
      }
    }
    return Species.from(a);
  },
  自分のメソッド: (a) => {
    const b = [...a];
    for (const m of ["slice", "map", "forEach"])
      Object.defineProperty(b, m, { value: () => [], enumerable: false });
    return b;
  },
  別の実行環境の配列: (a) => (runInNewContext("[]") as unknown[]).concat(a),
};

/** One observation: an entry, a level, a key and a form, with its treatment */
export interface FormRow {
  readonly entry: string;
  readonly level: string;
  readonly key: string;
  readonly form: string;
  readonly treatment: string;
}

/** The forms that are not an own enumerable property of the object passed */
export const NOT_OWN_FORMS: ReadonlySet<string> = new Set([
  "継承した項目",
  "プロトタイプの getter",
  "列挙できない項目",
]);

/**
 * The text of a treatment: the result of a form compared with the own key and with the key left out.
 * @param own - The outcome with the key written as an own data property.
 * @param left - The outcome with the key left out.
 * @param form - The outcome with the key passed in the form.
 * @param diagnosed - Whether the diagnostics say something for the form they do not say for the own key.
 * @param formName - The name of the form (a form of NOT_OWN_FORMS can be 省いたときと同じ).
 * @returns The treatment.
 */
export function treatmentOf(
  own: string,
  left: string,
  form: string,
  diagnosed?: boolean,
  formName?: string,
): string {
  if (
    formName !== undefined &&
    NOT_OWN_FORMS.has(formName) &&
    form === left &&
    own !== left &&
    diagnosed !== true
  )
    return "省いたときと同じ";
  if (!form.startsWith("ok ")) {
    // 誤り(code) without the message; an exception without a code without its kind
    const kind = form.startsWith("誤り(") ? form.slice(0, form.indexOf(")") + 1) : form;
    return kind.replace(/\(.*\)$/, (m) => (kind.startsWith("誤り") ? m : ""));
  }
  if (own === left) return "見分けられない";
  if (form === own) return "効く";
  if (form === left) return diagnosed === true ? "黙って無視（診断が知らせる）" : "黙って無視";
  return "ほかの結果";
}

/** A typo of a key that is not a known key of the level (the key without its last letter, or with "x") */
export function typoOf(key: string, known: readonly string[]): string {
  const cut = key.slice(0, -1);
  return cut !== "" && !known.includes(cut) ? cut : `${key}x`;
}

/**
 * Observes every level: every probed key in every form, arrays in every array form, and an unknown key (with a
 * value and with undefined).
 * @param deprecated - "Interface.key" of the deprecated keys of etc/api.md.
 * @returns The rows, the problems of the levels (a key without a value or a reason, a value that does not tell),
 * and the times of the long arrays.
 */
export function observeForms(deprecated: ReadonlySet<string>): {
  rows: FormRow[];
  problems: string[];
  times: string[];
} {
  const api = readFileSync(new URL("../../etc/api.md", import.meta.url), "utf8");
  const rows: FormRow[] = [];
  const problems: string[] = [];
  const times: string[] = [];
  for (const level of LEVELS) {
    const base = level.base();
    const known =
      level.types.length > 0
        ? typeKeys(api, level.types, deprecated)
        : [...KEYS_WITHOUT_TYPES[level.name]!];
    for (const key of known)
      if (!(key in base) && level.notProbed?.[key] === undefined)
        problems.push(`${level.name}: the key ${key} has no value and no reason`);
    for (const key of Object.keys(base))
      if (!known.includes(key))
        problems.push(`${level.name}: ${key} is not a key of ${level.types.join(", ")}`);
    const without = (k: string): Obj => {
      const o = level.base();
      delete o[k];
      return o;
    };
    const diagOwn = level.diagnose?.(level.base());
    const firstArray = Object.keys(base).find((k) => Array.isArray(base[k]));
    for (const [entry, call] of Object.entries(level.calls)) {
      // The diagnostics tell about the options a creating function reads, not about what a migration copies
      const diagnose = entry.startsWith("migrate") ? undefined : level.diagnose;
      const o = call(level.base());
      if (!o.startsWith("ok ") && level.baseIsError !== true)
        problems.push(`${level.name}: ${entry} fails with the object of the level (${o})`);
      for (const key of Object.keys(base)) {
        const left = call(without(key));
        for (const [form, make] of Object.entries(FORMS)) {
          const f = call(make(level.base(), key));
          const diagnosed =
            diagnose !== undefined && f === left && diagnose(make(level.base(), key)) !== diagOwn;
          const treatment = treatmentOf(o, left, f, diagnosed, form);
          rows.push({ entry, level: level.name, key, form, treatment });
        }
        const value = base[key];
        if (Array.isArray(value)) {
          const empty = call({ ...level.base(), [key]: [] });
          for (const [form, make] of Object.entries(ARRAY_FORMS)) {
            // A long array is passed at the first array key of a level only (it takes time)
            if (form === "length の大きい配列" && key !== firstArray) continue;
            const start = performance.now();
            const f = call({ ...level.base(), [key]: make(value) });
            if (form === "length の大きい配列")
              times.push(
                `${entry} ${level.name} ${key}: ${Math.round(performance.now() - start)} ms`,
              );
            const treatment = !f.startsWith("ok ")
              ? treatmentOf(o, left, f)
              : f === o
                ? "効く"
                : f === empty
                  ? "空の配列と同じ"
                  : f === left
                    ? "黙って無視"
                    : "ほかの結果";
            rows.push({ entry, level: level.name, key, form: `配列: ${form}`, treatment });
          }
        }
      }
      const typo = typoOf(Object.keys(base)[0]!, known);
      for (const [form, v] of [
        ["知らないキー", base[Object.keys(base)[0]!]],
        ["知らないキー（undefined）", undefined],
      ] as const) {
        const withTypo = { ...level.base(), [typo]: v };
        const f = call(withTypo);
        const diagnosed = diagnose !== undefined && diagnose(withTypo) !== diagOwn;
        const treatment = !f.startsWith("ok ")
          ? treatmentOf(o, o, f)
          : f === o
            ? diagnosed
              ? "黙って無視（診断が知らせる）"
              : "黙って無視"
            : "ほかの結果";
        rows.push({ entry, level: level.name, key: typo, form, treatment });
      }
    }
  }
  const dateLevel = "日付の入力（年月日と時刻）";
  for (const [key, form, input] of DATE_INPUT_CASES) {
    const out = outcomeOf(() => calendar.civilOf(input as never));
    const treatment = out.startsWith("ok ")
      ? `時刻 ${String((JSON.parse(out.slice(3)) as { time: string | null }).time ?? "なし")}`
      : treatmentOf(out, out, out);
    rows.push({ entry: "calendar.civilOf", level: dateLevel, key, form, treatment });
  }
  const covered = new Set(LEVELS.flatMap((l) => l.types));
  for (const type of typesWithMembers(api))
    if (!covered.has(type) && TYPES_WITHOUT_LEVEL[type] === undefined)
      problems.push(`the type ${type} of etc/api.md is in no level and has no reason`);
  for (const type of Object.keys(TYPES_WITHOUT_LEVEL))
    if (covered.has(type) || !typesWithMembers(api).includes(type))
      problems.push(
        `TYPES_WITHOUT_LEVEL: ${type} is in a level or not a type with members of etc/api.md`,
      );
  return { rows, problems, times };
}

/**
 * The date inputs whose time is partly written (T-6 of RELEASING.md, "品質の確認"): a typo of minute (minuet), hour alone and
 * minute alone. 0.35.0 makes a missing time field 0 and an unknown key an error, so these rows change.
 */
export const DATE_INPUT_CASES: readonly [string, string, object][] = [
  [
    "minuet",
    "minute の代わりの打ち間違い",
    { year: 2026, month: 11, day: 20, hour: 15, minuet: 30 },
  ],
  ["hour", "hour だけ", { year: 2026, month: 11, day: 20, hour: 15 }],
  ["minute", "minute だけ", { year: 2026, month: 11, day: 20, minute: 30 }],
];

/**
 * The group of a row in the table of rules: its level, and for the migration functions the level marked as such
 * (they copy what is written instead of reading it; docs/decisions.md #10).
 * @param row - An observation.
 * @returns The group.
 */
export const groupOf = (row: FormRow): string =>
  row.entry.startsWith("migrate") ? `${row.level}（移行の関数）` : row.level;

/**
 * The table of rules: for every group (groupOf) and form, the treatment most of its rows have (the first in the order
 * of the rows when two are as many), and the rows that differ from it.
 * @param rows - The observations.
 * @returns The rules (level -> form -> treatment) and the rows that do not follow them.
 */
export function rulesOf(rows: readonly FormRow[]): {
  rules: Record<string, Record<string, string>>;
  mismatches: FormRow[];
} {
  const counts = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const k = `${groupOf(r)}\t${r.form}`;
    let m = counts.get(k);
    if (m === undefined) counts.set(k, (m = new Map()));
    m.set(r.treatment, (m.get(r.treatment) ?? 0) + 1);
  }
  const rules: Record<string, Record<string, string>> = {};
  for (const [k, m] of counts) {
    const [level, form] = k.split("\t") as [string, string];
    let best = "";
    let n = -1;
    for (const [t, c] of m)
      if (c > n) {
        best = t;
        n = c;
      }
    (rules[level] ??= {})[form] = best;
  }
  const mismatches = rows.filter((r) => rules[groupOf(r)]![r.form] !== r.treatment);
  return { rules, mismatches };
}
