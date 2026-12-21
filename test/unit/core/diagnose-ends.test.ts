// Unit tests of the functions of src/core/diagnose.ts added in 0.33.0 for the ends of the judgeable days and of
// the effective periods: closed dates that run to the edges (no-business-day), rules that match no day before
// their end (no-more-matches), the start of a block of holidays, the confirmed years of the holidays involved and
// providers whose supported years do not overlap. One describe per function, named after the function; each test
// is one statement of the function's specification (its TSDoc)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { combineCalendars, createCalendar } from "../../../src/core/calendar.ts";
import { createCalendarFromSchedule, createSchedule } from "../../../src/index.ts";
import {
  holidaysConfirmedThrough,
  moveBlockStart,
  providersDisjoint,
  reportClosedToEdges,
  reportNoMoreMatches,
  returnsPrediction,
  yearOf,
  yearsText,
} from "../../../src/core/diagnose.ts";
import { internalError, InternalError, rangeError } from "../../../src/core/errors.ts";
import {
  createResolver,
  throwLostShift,
  type CompiledSchedule,
} from "../../../src/core/schedule.ts";
import type { HolidaySource } from "../../../src/core/schedule.ts";
import {
  calendarOf,
  compiledOf,
  contextOf,
  day,
  holiday,
  holidayRun,
  issuesOf,
  provider,
  recordOf,
} from "./diagnose-support.ts";

const ALL_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const SPAN = { from: day("1955-01-01"), to: day("2099-12-31") };

/** A lookup whose holidayOfDate throws an error that is neither of this library nor thrown by provider code */
const throwingLookup = <T extends object>(lookup: T): T => ({
  ...lookup,
  holidayOfDate: () => {
    throw new TypeError("raised for the test");
  },
});

describe("reportClosedToEdges", () => {
  const report = (
    compiled: CompiledSchedule<unknown, string>,
    judge: { from: number; to: number } = SPAN,
  ) => {
    const ctx = contextOf(compiled);
    const noDates = createResolver({ ...compiled, dates: [] }, ctx.lookup, throwLostShift);
    const years = yearsText([{ from: yearOf(judge.from), to: yearOf(judge.to) }]);
    reportClosedToEdges(ctx, noDates, judge, years);
    return ctx;
  };
  const closed = (from: string, to: string) => ({ from, to, value: false });
  test("nothing without a closed date that runs to an edge of the judgeable span", () => {
    assert.deepEqual(
      issuesOf(report(calendarOf({ dates: [closed("1955-01-02", "2099-12-30")] }))),
      [],
    );
  });
  test("a warning when the dates that run to the edges leave no judgeable day between them", () => {
    const ctx = report(calendarOf({ dates: [closed("1000-01-01", "9999-12-31")] }));
    assert.deepEqual(issuesOf(ctx), ["warning no-business-day "]);
    assert.equal(
      ctx.c.issues[0]!.message,
      "No day of 1955-2099 is a business day with these options: specific dates close every day of these years; a search for a business day finds none in 1955-2099",
    );
    // Two dates, one from each edge, that meet
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf({
            dates: [closed("1950-01-01", "2026-01-01"), closed("2026-01-02", "2150-12-31")],
          }),
        ),
      ),
      ["warning no-business-day "],
    );
  });
  test("the edges are those of the judgeable span given (narrowed by providers with throw)", () => {
    const judge = { from: day("2020-01-01"), to: day("2027-12-31") };
    const ctx = report(calendarOf({ dates: [closed("2020-01-01", "2027-12-31")] }), judge);
    assert.match(ctx.c.issues[0]!.message, /^No day of 2020-2027 is/);
    assert.deepEqual(
      issuesOf(report(calendarOf({ dates: [closed("2020-01-01", "2027-12-31")] }))),
      [],
    );
  });
  test("the rules are judged without the specific dates between the dates: a warning when they leave no business day there", () => {
    const options = {
      dates: [closed("2031-01-01", "9999-12-31")],
      weekdayValues: [true, true, true, true, true, true, true],
    };
    const ctx = report(calendarOf(options, { dayOfMonth: ALL_DAYS, effectiveTo: "2030-12-31" }));
    assert.deepEqual(issuesOf(ctx), ["warning no-business-day "]);
    assert.equal(
      ctx.c.issues[0]!.message,
      "No day of 1955-2099 is a business day with these options: the rules leave no business day in the years checked (1955-2030) and specific dates close the other days; a search for a business day finds none in 1955-2099",
    );
    // One business day between the dates (2030-12-31: the rule ends the day before)
    assert.deepEqual(
      issuesOf(report(calendarOf(options, { dayOfMonth: ALL_DAYS, effectiveTo: "2030-12-30" }))),
      [],
    );
  });
  test("the years checked are written as one year when lo..hi lies in one year", () => {
    const ctx = report(
      calendarOf(
        {
          dates: [closed("1000-01-01", "2026-03-01"), closed("2026-06-01", "9999-12-31")],
          weekdayValues: [true, true, true, true, true, true, true],
        },
        { dayOfMonth: ALL_DAYS, effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" },
      ),
    );
    assert.match(ctx.c.issues[0]!.message, /years checked \(2026\)/);
  });
  test("with a rule counting the own business days, only the check of lo..hi is skipped", () => {
    // lo..hi is empty: reported though a counting rule is present
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf({ dates: [closed("1000-01-01", "9999-12-31")] }, { businessDayOfMonth: 1 }),
        ),
      ),
      ["warning no-business-day "],
    );
    // lo..hi is not empty and the rules close it, but the counting rule skips the check
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf(
            { dates: [closed("2031-01-01", "9999-12-31")], weekdayValues: Array(7).fill(true) },
            { dayOfMonth: ALL_DAYS, effectiveTo: "2030-12-31" },
            { businessDayOfMonth: 1 },
          ),
        ),
      ),
      [],
    );
  });
  test("a day whose judgement throws an error of this library counts as a possible business day; an internal error or an error without a code is passed on", () => {
    const compiled = calendarOf({
      dates: [closed("2031-01-01", "9999-12-31")],
      weekdayValues: Array(7).fill(false),
    });
    const ctx = contextOf(compiled);
    const failing = () => {
      throw rangeError("out-of-range", "x");
    };
    reportClosedToEdges(ctx, failing as never, SPAN, "1955-2099");
    assert.deepEqual(issuesOf(ctx), []);
    const plain = new RangeError("plain");
    assert.throws(
      () =>
        reportClosedToEdges(
          contextOf(compiled),
          (() => {
            throw plain;
          }) as never,
          SPAN,
          "1955-2099",
        ),
      (e: unknown) => e === plain,
    );
    const broken = () => {
      throw internalError("broken");
    };
    assert.throws(
      () => reportClosedToEdges(contextOf(compiled), broken as never, SPAN, "1955-2099"),
      (e: unknown) => e instanceof InternalError,
    );
  });
});

describe("returnsPrediction", () => {
  const predicted = (date: string) =>
    ({ date, name: "p", kind: "regular", confirmed: false }) as const;
  test("true when a supported year from `from` to `to` returns a holiday with confirmed: false", () => {
    const p = provider("P", 2020, 2035, [predicted("2029-05-01")]);
    const r = recordOf(p);
    assert.equal(returnsPrediction(r, 2028, 2030), true);
    assert.equal(returnsPrediction(r, 2029, 2029), true);
    assert.equal(returnsPrediction(r, 2030, 2035), false);
    assert.equal(returnsPrediction(r, 2020, 2028), false);
  });
  test("does not read years outside the supported years", () => {
    const read: number[] = [];
    const p = recordOf({
      ...provider("P", 2020, 2025),
      holidaysInYear: (y: number) => (read.push(y), []),
    });
    assert.equal(returnsPrediction(p, 2018, 2030), false);
    assert.deepEqual(read, [2020, 2021, 2022, 2023, 2024, 2025]);
  });
  test("a year whose holidays cannot be read counts as returning one", () => {
    const p = recordOf({
      ...provider("P", 2020, 2035),
      holidaysInYear: (y: number) => {
        if (y === 2029) throw new Error("no data");
        return [];
      },
    });
    assert.equal(returnsPrediction(p, 2028, 2030), true);
    assert.equal(returnsPrediction(p, 2030, 2031), false);
  });
});

describe("holidaysConfirmedThrough", () => {
  const source = (...confirmed: (number | undefined)[]) =>
    ({
      providers: confirmed.map((c, i) =>
        recordOf(provider(`P${i}`, 1955, 2099, [], c === undefined ? {} : { confirmedThrough: c })),
      ),
    }) as unknown as HolidaySource<string>;
  test("true when every provider is confirmed through the year; a provider without confirmedThrough counts as confirmed when it returns no prediction", () => {
    assert.equal(holidaysConfirmedThrough(source(2027, undefined), null, 2027), true);
    assert.equal(holidaysConfirmedThrough(source(2027, 2030), null, 2028), false);
    assert.equal(holidaysConfirmedThrough(source(), null, 2099), true);
  });
  test("a provider without confirmedThrough is confirmed only when no year from `from` to the year returns confirmed: false (0.33.1)", () => {
    const predicted2029 = {
      providers: [
        recordOf(
          provider("P", 1955, 2099, [
            { date: "2029-05-01", name: "p", kind: "regular", confirmed: false },
          ]),
        ),
      ],
    } as unknown as HolidaySource<string>;
    assert.equal(holidaysConfirmedThrough(predicted2029, null, 2030, 2028), false);
    assert.equal(holidaysConfirmedThrough(predicted2029, null, 2028, 2026), true);
    assert.equal(holidaysConfirmedThrough(predicted2029, null, 2031, 2030), true);
    // `from` defaults to the year
    assert.equal(holidaysConfirmedThrough(predicted2029, null, 2029), false);
    assert.equal(holidaysConfirmedThrough(predicted2029, null, 2030), true);
  });
  test("a calendar shared by several paths is examined once (0.36.0; the fourth security audit, finding 4)", () => {
    let calls = 0;
    const counted = provider("P", 1955, 2099);
    const leafProvider = {
      ...counted,
      holidaysInYear: (year: number) => {
        calls++;
        return counted.holidaysInYear(year);
      },
    };
    let p = createCalendar({ holidayProvider: leafProvider, closedWeekdays: [0] });
    let q = createCalendar({ holidayProvider: leafProvider, closedWeekdays: [6] });
    for (let i = 0; i < 20; i++)
      [p, q] = [
        combineCalendars([p, q], { open: "all" }),
        combineCalendars([q, p], { open: "all" }),
      ];
    calls = 0;
    assert.equal(holidaysConfirmedThrough(source(), p, 2027), true);
    // The two leaf calendars, one year each (2^20 paths lead to each)
    assert.equal(calls, 2);
    // A calendar already examined counts as confirmed (its result is already in the answer)
    calls = 0;
    assert.equal(holidaysConfirmedThrough(source(), p, 2027, 2027, new Set([p])), true);
    assert.equal(calls, 0);
  });
  test("the providers of a basis calendar, and of the bases inside it, count too", () => {
    const basis = createCalendar({
      holidayProvider: provider("B", 1955, 2099, [], { confirmedThrough: 2027 }),
    });
    assert.equal(holidaysConfirmedThrough(source(), basis, 2027), true);
    assert.equal(holidaysConfirmedThrough(source(), basis, 2028), false);
    const late = createCalendar({
      holidayProvider: provider("C", 1955, 2099, [], { confirmedThrough: 2030 }),
    });
    // A combined calendar: every calendar in it
    assert.equal(
      holidaysConfirmedThrough(source(), combineCalendars([late, basis], { open: "all" }), 2027),
      true,
    );
    assert.equal(
      holidaysConfirmedThrough(source(), combineCalendars([late, basis], { open: "all" }), 2028),
      false,
    );
    // A calendar from a schedule whose rule counts on a basis: that basis too
    const fromSchedule = (inner: object) =>
      createCalendarFromSchedule(
        createSchedule({
          weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
          recurringRules: [{ businessDayOfMonth: 1, calendar: inner, value: "c" }],
        } as never),
        (v: unknown) => v === "o",
      );
    assert.equal(holidaysConfirmedThrough(source(), fromSchedule(late), 2028), true);
    assert.equal(holidaysConfirmedThrough(source(), fromSchedule(basis), 2028), false);
  });
});

describe("moveBlockStart", () => {
  const lookupOf = (holidays: ReturnType<typeof holiday>[]) =>
    contextOf(compiledOf({ holidayProvider: provider("H", 1955, 2099, holidays) })).lookup;
  test("asOf when the day before it is neither a holiday nor a skipped weekday", () => {
    assert.equal(
      moveBlockStart(lookupOf([]), day("2026-05-06"), null, SPAN.from),
      day("2026-05-06"),
    );
  });
  test("the first day of the block of holidays and skipped weekdays that ends the day before asOf", () => {
    const lookup = lookupOf(holidayRun("2026-05-03", 3));
    assert.equal(moveBlockStart(lookup, day("2026-05-06"), null, SPAN.from), day("2026-05-03"));
    // 2026-05-02 is a Saturday: skipped, so the block starts the day before
    assert.equal(
      moveBlockStart(lookup, day("2026-05-06"), new Set([6]), SPAN.from),
      day("2026-05-02"),
    );
    // A block longer than 31 days
    assert.equal(
      moveBlockStart(lookupOf(holidayRun("2026-03-01", 46)), day("2026-04-05"), null, SPAN.from),
      day("2026-03-01"),
    );
  });
  test("null when the block reaches the first judgeable day or a lookup throws an error of this library; an internal error or an error without a code is passed on", () => {
    const lookup = lookupOf(holidayRun("2026-05-01", 10));
    assert.equal(moveBlockStart(lookup, day("2026-05-06"), null, day("2026-05-03")), null);
    const throwing = (thrown: unknown) => ({
      holidayOfDate: () => {
        throw thrown;
      },
    });
    assert.equal(
      moveBlockStart(
        throwing(rangeError("out-of-range", "x")) as never,
        day("2026-05-06"),
        null,
        SPAN.from,
      ),
      null,
    );
    const plain = new RangeError("plain");
    assert.throws(
      () => moveBlockStart(throwing(plain) as never, day("2026-05-06"), null, SPAN.from),
      (e: unknown) => e === plain,
    );
    const broken = {
      holidayOfDate: () => {
        throw internalError("broken");
      },
    };
    assert.throws(
      () => moveBlockStart(broken as never, day("2026-05-06"), null, SPAN.from),
      (e: unknown) => e instanceof InternalError,
    );
  });
});

describe("reportNoMoreMatches", () => {
  const report = (compiled: CompiledSchedule<unknown, string>, asOf: string) => {
    const ctx = contextOf(compiled);
    reportNoMoreMatches(ctx, day(asOf));
    return ctx;
  };
  test("info for a rule whose effective period ends within the judgeable days and that matches no day from asOf to its end", () => {
    const ctx = report(
      calendarOf({}, { dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" }),
      "2026-03-01",
    );
    assert.deepEqual(issuesOf(ctx), ["info no-more-matches closedRecurringRules[0]"]);
    assert.equal(
      ctx.c.issues[0]!.message,
      "This rule matches no day from 2026-03-01 to the end of its effective period (2027-12-31); it no longer affects results and can be removed if the past need not be reproduced",
    );
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf({}, { dayOfMonth: 29, months: [2], effectiveTo: "2028-12-31" }),
          "2026-03-01",
        ),
      ),
      [],
      "2028-02-29",
    );
  });
  test("nothing for a rule without an end, ending before asOf, or after the judgeable days", () => {
    for (const effectiveTo of [undefined, "2026-02-28", "2100-12-31"])
      assert.deepEqual(
        issuesOf(
          report(calendarOf({}, { dayOfMonth: 31, months: [2, 4], effectiveTo }), "2026-03-01"),
        ).filter((i) => i.includes("no-more-matches")),
        [],
        String(effectiveTo),
      );
  });
  test("annual dates are matched by month and day; with a rule counting the own business days, from the first day of the month of asOf", () => {
    const annual = (asOf: string, ...entries: Record<string, unknown>[]) =>
      issuesOf(
        report(
          calendarOf(
            { annualDates: [{ date: "06-02", value: false, effectiveTo: "2027-12-31" }] },
            ...entries,
          ),
          asOf,
        ),
      );
    assert.deepEqual(annual("2027-06-10"), ["info no-more-matches annualDates[0]"]);
    assert.deepEqual(annual("2027-06-10", { businessDayOfMonth: 3 }), []);
    assert.deepEqual(annual("2027-07-10", { businessDayOfMonth: 3 }), [
      "info no-more-matches annualDates[0]",
    ]);
    // A week rule: 6 days before asOf
    assert.deepEqual(annual("2027-06-08", { businessDayOfWeek: 1, weekStart: 1 }), []);
    assert.deepEqual(annual("2027-06-09", { businessDayOfWeek: 1, weekStart: 1 }), [
      "info no-more-matches annualDates[0]",
    ]);
  });
  test("an after-holiday rule is matched on its original day from the start of the block of holidays before asOf", () => {
    const holidays = holidayRun("2027-05-03", 3);
    const options = (effectiveTo: string) =>
      compiledOf({
        holidayProvider: provider("H", 1955, 2099, holidays),
        holidayPolicy: { value: "H" },
        recurringRules: [
          {
            dayOfMonth: 3,
            months: [5],
            value: "X",
            holidayOverlapPolicy: "after-holiday",
            effectiveTo,
          },
        ],
      });
    assert.deepEqual(issuesOf(report(options("2027-05-31"), "2027-05-06")), []);
    assert.deepEqual(issuesOf(report(options("2027-05-31"), "2027-05-07")), [
      "info no-more-matches recurringRules[0]",
    ]);
    // A block longer than 31 days: the original day is inside the scan
    const long = compiledOf({
      holidayProvider: provider("H", 1955, 2099, holidayRun("2026-03-01", 46)),
      holidayPolicy: { value: "H" },
      recurringRules: [
        {
          dayOfMonth: 1,
          months: [3],
          value: "X",
          holidayOverlapPolicy: "after-holiday",
          effectiveTo: "2026-12-31",
        },
      ],
    });
    assert.deepEqual(issuesOf(report(long, "2026-04-05")), []);
    // The block reaches the first judgeable day: an earlier day may move past asOf
    const fromFirst = compiledOf({
      holidayProvider: provider("H", 2026, 2027, holidayRun("2026-01-01", 40)),
      holidayPolicy: { value: "H" },
      recurringRules: [
        {
          dayOfMonth: 1,
          months: [1],
          value: "X",
          holidayOverlapPolicy: "after-holiday",
          effectiveTo: "2027-12-31",
        },
      ],
    });
    assert.deepEqual(issuesOf(report(fromFirst, "2026-02-01")), []);
  });
  test("an nth-business-day rule matches on the basis with the specific dates, or without them outside the date units", () => {
    const compiled = calendarOf(
      { dates: [{ date: "2026-01-05", value: false }] },
      { businessDayOfMonth: 23, effectiveTo: "2026-06-30" },
    );
    assert.deepEqual(issuesOf(report(compiled, "2026-04-01")), [
      "info no-more-matches closedRecurringRules[0]",
    ]);
    const july = calendarOf(
      { dates: [{ date: "2026-01-05", value: false }] },
      { businessDayOfMonth: 23, effectiveTo: "2026-07-31" },
    );
    assert.deepEqual(issuesOf(report(july, "2026-04-01")), [], "2026-07-31 is the 23rd");
  });
  test("an internal error of a judgement is thrown; an annual date without an end is not examined", () => {
    const compiled = compiledOf({
      holidayProvider: provider("H", 1955, 2099, [holiday("2026-05-05")]),
      holidayPolicy: { value: "H" },
      annualDates: [{ date: "05-05", value: "A" }],
      recurringRules: [{ holiday: true, value: "X", effectiveTo: "2026-12-31" }],
    });
    const ctx = contextOf(compiled);
    reportNoMoreMatches(ctx, day("2026-06-01"));
    assert.deepEqual(issuesOf(ctx), ["info no-more-matches recurringRules[0]"]);
    const broken = {
      ...contextOf(compiled),
      lookup: {
        ...ctx.lookup,
        holidayOfDate: () => {
          throw internalError("broken");
        },
      },
    };
    assert.throws(
      () => reportNoMoreMatches(broken as never, day("2026-06-01")),
      (e: unknown) => e instanceof InternalError,
    );
  });
  test("nothing for a rule already reported with a code that removes it, unused or unsure; other codes do not stop it", () => {
    const compiled = calendarOf({}, { dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" });
    const shadowed = contextOf(compiled);
    shadowed.c.warning("shadowed", "closedRecurringRules[0]", "x");
    reportNoMoreMatches(shadowed, day("2026-03-01"));
    assert.equal(issuesOf(shadowed).length, 1);
    const counting = contextOf(compiled);
    counting.c.info("counting-basis", "closedRecurringRules[0]", "x");
    reportNoMoreMatches(counting, day("2026-03-01"));
    assert.equal(issuesOf(counting).length, 2);
    const unsure = contextOf(compiled, (code) => code === "never-matches");
    reportNoMoreMatches(unsure, day("2026-03-01"));
    assert.deepEqual(issuesOf(unsure), []);
    const unused = contextOf(compiled);
    unused.unused.add(compiled.recurring[0]!);
    reportNoMoreMatches(unused, day("2026-03-01"));
    assert.deepEqual(issuesOf(unused), []);
  });
  test("a rule whose result depends on holidays is reported only when they are confirmed through its end", () => {
    const options = (confirmedThrough: number) =>
      calendarOf(
        {
          holidayProvider: provider("H", 1955, 2099, [holiday("2028-03-20")], { confirmedThrough }),
          holidayPolicy: { value: false },
        },
        { businessDayOfMonth: 23, effectiveTo: "2028-03-31" },
      );
    assert.deepEqual(issuesOf(report(options(2027), "2028-01-01")), []);
    assert.deepEqual(issuesOf(report(options(2028), "2028-01-01")), [
      "info no-more-matches closedRecurringRules[0]",
    ]);
  });
  test("a day whose judgement throws counts as a match (a holiday lookup too)", () => {
    // The day before December 31, 2027 looks up 2028, outside the supported years
    const compiled = calendarOf(
      {
        holidayProvider: provider("H", 2000, 2027, [holiday("2027-12-24")]),
        holidayPolicy: { value: true },
      },
      { dayBeforeHoliday: true, months: [12], effectiveTo: "2027-12-31" },
    );
    assert.deepEqual(issuesOf(report(compiled, "2027-12-30")), []);
  });
  test("an error that is neither of this library nor thrown by provider code is passed on (decisions.md #30)", () => {
    const compiled = calendarOf(
      {
        holidayProvider: provider("X", 1955, 2099, [holiday("2026-11-23")], {
          confirmedThrough: 2099,
        }),
      },
      { holiday: true, effectiveTo: "2027-12-31" },
    );
    const ctx = contextOf(compiled);
    assert.throws(
      () => reportNoMoreMatches({ ...ctx, lookup: throwingLookup(ctx.lookup) }, day("2026-03-01")),
      { name: "TypeError" },
    );
  });
});

describe("providersDisjoint", () => {
  const source = (outOfRangePolicy: string, ...years: [number, number][]) =>
    ({
      outOfRangePolicy,
      providers: years.map(([from, to], i) => provider(`P${i}`, from, to)),
    }) as unknown as HolidaySource<string>;
  test("true with two or more providers whose supported years do not overlap and outOfRangePolicy throw", () => {
    assert.equal(providersDisjoint(source("throw", [2000, 2010], [2020, 2030])), true);
    assert.equal(
      providersDisjoint(source("throw", [1990, 2099], [2000, 2010], [2020, 2030])),
      true,
    );
  });
  test("false when the years overlap (even in one year), with one provider, or with ignore", () => {
    assert.equal(providersDisjoint(source("throw", [2000, 2020], [2020, 2030])), false);
    assert.equal(providersDisjoint(source("throw", [2000, 2010])), false);
    assert.equal(providersDisjoint(source("ignore", [2000, 2010], [2020, 2030])), false);
  });
});
