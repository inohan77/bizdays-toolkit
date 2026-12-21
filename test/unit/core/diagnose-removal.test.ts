// Unit tests of the functions of src/core/diagnose.ts that report counting-basis, no-business-day and
// redundant, and of the entry points of the diagnostics. One describe per function, named after the function;
// each test is one statement of the function's specification (its TSDoc)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createCalendar, createCalendarFromSchedule } from "../../../src/core/calendar.ts";
import {
  analyzeRules,
  checkExpired,
  checkUnconfirmedOption,
  compileDiagnoseOptions,
  countingUnitsOf,
  dateRemoval,
  decidesOn,
  diagnoseCalendar,
  diagnoseSchedule,
  DIAGNOSTIC_YEARS,
  FAILED,
  originalOf,
  ownCountingUnits,
  relatedPathOf,
  removalKeeps,
  reportCountingBasis,
  reportNoBusinessDay,
  reportRedundant,
  resolverIn,
  ruleRemoval,
  expectedOnly,
  libraryCode,
  thrownText,
  run,
  skippingDateFinder,
  throwsUnconfirmed,
} from "../../../src/core/diagnose.ts";
import { createDateRuleFinder, createSchedule, type DateRule } from "../../../src/core/schedule.ts";
import { internalError, IssueCollector, rangeError } from "../../../src/core/errors.ts";
import {
  compileScheduleOptions,
  createResolver,
  dateOfDayNumber,
  loadProviderYear,
  throwLostShift,
  weekdayOfDate,
  type CompiledSchedule,
} from "../../../src/core/schedule.ts";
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
  WEEK,
} from "./diagnose-support.ts";

const LABEL = `${DIAGNOSTIC_YEARS.from}-${DIAGNOSTIC_YEARS.to}`;
const calendar = createCalendar({ closedWeekdays: [0, 6] });
const dates = (days: Iterable<number>): string[] =>
  [...days].sort((a, b) => a - b).map(dateOfDayNumber);
const messagesOf = (ctx: { readonly c: IssueCollector }): string[] =>
  ctx.c.issues.map((i) => i.message);
const ALL_CLOSED = [false, false, false, false, false, false, false];
const LONG_RUN = holidayRun("2026-01-15", 45);
/** The plain resolver of compiled options with the context's lookup */
const plain = (ctx: ReturnType<typeof contextOf>, compiled: CompiledSchedule<unknown, string>) =>
  createResolver(compiled, ctx.lookup, throwLostShift);
const days = (from: string, to: string): number[] =>
  Array.from({ length: day(to) - day(from) + 1 }, (_, i) => day(from) + i);

/** A lookup whose holidayOfDate throws an error that is neither of this library nor thrown by provider code */
const throwingLookup = <T extends object>(lookup: T): T => ({
  ...lookup,
  holidayOfDate: () => {
    throw new TypeError("raised for the test");
  },
});

describe("reportCountingBasis", () => {
  const report = (
    entries: Record<string, unknown>[],
    unused: number[] = [],
    options: Record<string, unknown> = {},
  ) => {
    const ctx = contextOf(calendarOf(options, ...entries));
    for (const i of unused) ctx.unused.add(ctx.compiled.recurring[i]!);
    reportCountingBasis(ctx);
    return ctx;
  };
  test("info for a rule that counts the options' own business days and a weekly weekday rule that closes an open weekday", () => {
    const ctx = report([{ businessDayOfMonth: 1 }, { weekday: 3 }]);
    assert.deepEqual(issuesOf(ctx), [
      "info counting-basis closedRecurringRules[0] <- closedRecurringRules[1]",
    ]);
    assert.equal(
      messagesOf(ctx)[0],
      "The business days are counted without recurring rules, so the weekday rule closedRecurringRules[1] does not reduce the count; write regular closed weekdays as closedWeekdays if they should not be counted",
    );
  });
  test("a weekday rule that opens a closed weekday: its days are not counted", () => {
    const ctx = report([
      { businessDayOfWeek: 1, weekStart: 1 },
      { weekday: 6, value: true },
    ]);
    assert.deepEqual(issuesOf(ctx), [
      "info counting-basis closedRecurringRules[0] <- closedRecurringRules[1]",
    ]);
    assert.equal(
      messagesOf(ctx)[0],
      "The business days are counted without recurring rules, so the days opened by the weekday rule closedRecurringRules[1] are not counted",
    );
  });
  test("one info per pair of a counting rule and such a weekday rule", () => {
    const ctx = report([
      { weekday: 3 },
      { businessDayOfMonth: 1 },
      { weekday: 4 },
      { businessDayOfMonth: 2 },
    ]);
    assert.deepEqual(issuesOf(ctx), [
      "info counting-basis closedRecurringRules[1] <- closedRecurringRules[0]",
      "info counting-basis closedRecurringRules[1] <- closedRecurringRules[2]",
      "info counting-basis closedRecurringRules[3] <- closedRecurringRules[0]",
      "info counting-basis closedRecurringRules[3] <- closedRecurringRules[2]",
    ]);
  });
  test("not for a weekday rule with nth, interval or months, with the value of closedWeekdays, or that is unused", () => {
    assert.deepEqual(issuesOf(report([{ businessDayOfMonth: 1 }, { weekday: 3, nth: 1 }])), []);
    assert.deepEqual(
      issuesOf(
        report([{ businessDayOfMonth: 1 }, { weekday: 3, interval: 2, anchor: "2026-11-25" }]),
      ),
      [],
    );
    assert.deepEqual(
      issuesOf(report([{ businessDayOfMonth: 1 }, { weekday: 3, months: [5] }])),
      [],
    );
    assert.deepEqual(issuesOf(report([{ businessDayOfMonth: 1 }, { weekday: 6 }])), []);
    assert.deepEqual(
      issuesOf(report([{ businessDayOfMonth: 1 }, { weekday: 3, value: true }])),
      [],
    );
    assert.deepEqual(issuesOf(report([{ businessDayOfMonth: 1 }, { dayOfMonth: 3 }])), []);
    assert.deepEqual(issuesOf(report([{ businessDayOfMonth: 1 }, { weekday: 3 }], [1])), []);
  });
  test("not when the effective periods do not overlap", () => {
    assert.deepEqual(
      issuesOf(
        report([
          { businessDayOfMonth: 1, effectiveTo: "2026-12-31" },
          { weekday: 3, effectiveFrom: "2027-01-01" },
        ]),
      ),
      [],
    );
    assert.equal(
      report([
        { businessDayOfMonth: 1, effectiveTo: "2027-01-01" },
        { weekday: 3, effectiveFrom: "2027-01-01" },
      ]).c.issues.length,
      1,
    );
  });
  test("not for a rule with a basis calendar, and not without a counting rule", () => {
    const ctx = contextOf(
      compiledOf({
        recurringRules: [
          { businessDayOfMonth: 1, calendar, value: "R" },
          { weekday: 3, value: "W" },
        ],
      }),
    );
    reportCountingBasis(ctx);
    assert.deepEqual(issuesOf(ctx), []);
    assert.deepEqual(issuesOf(report([{ weekday: 3 }])), []);
  });
});

describe("reportNoBusinessDay", () => {
  const report = (compiled: CompiledSchedule<unknown, string>) => {
    const ctx = contextOf(compiled);
    reportNoBusinessDay(ctx);
    return ctx;
  };
  test("a warning at the root when no examined day is a business day", () => {
    const ctx = report(calendarOf({ weekdayValues: ALL_CLOSED }));
    assert.deepEqual(issuesOf(ctx), ["warning no-business-day "]);
    assert.equal(
      messagesOf(ctx)[0],
      `No day of 1955-2099 is a business day with these options (checked ${ctx.window!.label}); a search for a business day finds none in 1955-2099`,
    );
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf(
            {},
            { weekday: 1 },
            { weekday: 2 },
            { weekday: 3 },
            { weekday: 4 },
            { weekday: 5 },
          ),
        ),
      ),
      ["warning no-business-day "],
    );
  });
  test("nothing when a day is a business day", () => {
    assert.deepEqual(issuesOf(report(calendarOf({}))), []);
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf({ weekdayValues: ALL_CLOSED }, { dayOfMonth: 29, months: [2], value: true }),
        ),
      ),
      [],
    );
  });
  test("not examined when a specific date opens a day, and without a window", () => {
    assert.deepEqual(
      issuesOf(
        report(
          calendarOf({ weekdayValues: ALL_CLOSED, dates: [{ date: "2026-11-23", value: true }] }),
        ),
      ),
      [],
    );
    const apart = {
      holidayProvider: [provider("A", 2000, 2010), provider("B", 2020, 2030)],
      timeZone: "UTC",
    };
    assert.deepEqual(issuesOf(report(calendarOf({ ...apart, weekdayValues: ALL_CLOSED }))), []);
  });
  test("the window is judged without the specific dates: dates that close days do not make a calendar without business days", () => {
    // Dates that do not run to the edges of the judgeable days (the ones that do: reportClosedToEdges, 0.33.0)
    const closure = { dates: [{ from: "1955-01-02", to: "2099-12-30", value: false }] };
    assert.deepEqual(issuesOf(report(calendarOf(closure))), []);
    const toEdges = { dates: [{ from: "1955-01-01", to: "2099-12-31", value: false }] };
    assert.deepEqual(issuesOf(report(calendarOf(toEdges))), ["warning no-business-day "]);
  });
  test("with date units their days are judged with the specific dates", () => {
    const closed = calendarOf(
      { weekdayValues: ALL_CLOSED, dates: [{ date: "2040-06-15", value: false }] },
      { businessDayOfMonth: 1 },
    );
    const ctx = report(closed);
    assert.equal(ctx.dateUnits.length, 1);
    assert.deepEqual(issuesOf(ctx), ["warning no-business-day "]);
  });
  test("a day whose judgement throws holiday-run-too-long or at an edge of the supported years is not a business day", () => {
    const lost = calendarOf(
      {
        holidayProvider: provider("X", 2000, 2050, LONG_RUN),
        weekdayValues: ALL_CLOSED,
        holidayPolicy: { value: false },
      },
      {
        dayOfMonth: 20,
        months: [1],
        value: true,
        holidayOverlapPolicy: "after-holiday",
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-12-31",
      },
    );
    assert.deepEqual(issuesOf(report(lost)), ["warning no-business-day "]);
    const edge = calendarOf(
      {
        holidayProvider: provider("X", 2000, 2050, [holiday("2000-01-01")]),
        weekdayValues: ALL_CLOSED,
      },
      { dayAfterHoliday: true, value: true, effectiveTo: "2000-01-01" },
    );
    assert.deepEqual(issuesOf(report(edge)), ["warning no-business-day "]);
  });
  test("any other error of a judgement is thrown", () => {
    const base = compiledOf({
      weekdayValues: ALL_CLOSED,
      recurringRules: [{ businessDayOfMonth: 1, calendar, value: false }],
    });
    const broken = {
      ...base,
      recurring: base.recurring.map((r) => ({
        ...r,
        basis: () => {
          throw new TypeError("boom");
        },
      })),
    };
    assert.throws(() => report(broken), { name: "TypeError", message: "boom" });
  });
});

describe("countingUnitsOf", () => {
  test("the given days when no month and no week is counted", () => {
    assert.deepEqual(dates(countingUnitsOf([day("2026-11-23"), day("2026-12-01")], false, [])), [
      "2026-11-23",
      "2026-12-01",
    ]);
    assert.equal(countingUnitsOf([], true, [1]).size, 0);
  });
  test("with countsMonth: every day of the months of the days", () => {
    const units = dates(countingUnitsOf([day("2024-02-10"), day("2026-11-30")], true, []));
    assert.deepEqual(
      [units[0], units[28], units[29], units.at(-1), units.length],
      ["2024-02-01", "2024-02-29", "2026-11-01", "2026-11-30", 59],
    );
  });
  test("per week start: the 7 days of the weeks of the days", () => {
    // 2026-11-25 is a Wednesday
    assert.deepEqual(dates(countingUnitsOf([day("2026-11-25")], false, [1])), [
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
    ]);
    const two = dates(countingUnitsOf([day("2026-11-25")], false, [1, 4]));
    assert.deepEqual([two[0], two.at(-1), two.length], ["2026-11-19", "2026-11-29", 11]);
    assert.deepEqual(dates(countingUnitsOf([day("2026-11-23")], false, [1]))[0], "2026-11-23");
  });
  test("months and weeks together", () => {
    const units = dates(countingUnitsOf([day("2026-11-30")], true, [1]));
    assert.deepEqual([units[0], units.at(-1), units.length], ["2026-11-01", "2026-12-06", 36]);
  });
});

describe("expectedOnly", () => {
  test("returns for an error of this library and for a value a provider's code threw; passes on anything else", () => {
    expectedOnly(rangeError("out-of-range", "x"));
    expectedOnly("a string a provider threw");
    expectedOnly(null);
    const own = new RangeError("Maximum call stack size exceeded");
    assert.throws(
      () => expectedOnly(own),
      (e: unknown) => e === own,
    );
    const internal = internalError("defect");
    assert.throws(
      () => expectedOnly(internal),
      (e: unknown) => e === internal,
    );
    // An object with a code that is not marked by this library is not one of its errors
    const lookalike = Object.assign(new RangeError("x"), { code: "out-of-range" });
    assert.throws(
      () => expectedOnly(lookalike),
      (e: unknown) => e === lookalike,
    );
  });
});

describe("libraryCode", () => {
  test("the code of an error this library threw itself; undefined for an error a provider's code threw, a look-alike or anything else", () => {
    assert.equal(libraryCode(rangeError("out-of-range", "x")), "out-of-range");
    const fromProvider = rangeError("out-of-range", "passed on by a provider");
    const p = provider("P", 2000, 2050, [], {
      holidaysInYear: () => {
        throw fromProvider;
      },
    });
    assert.throws(() => createCalendar({ holidayProvider: p }).isBusinessDay("2030-01-01"));
    assert.equal(libraryCode(fromProvider), undefined);
    for (const v of [
      Object.assign(new RangeError("x"), { code: "out-of-range" }),
      new RangeError("x"),
      "x",
      null,
    ])
      assert.equal(libraryCode(v), undefined);
  });
});

describe("originalOf", () => {
  test("the value of a day, or FAILED when the judgement throws an error of this library or of a provider; each day is judged once", () => {
    const calls: string[] = [];
    const original = originalOf(((date: string) => {
      calls.push(date);
      if (date === "2026-11-24") throw rangeError("out-of-range", "boom");
      if (date === "2026-11-26") throw new RangeError("not of this library");
      return { day: { value: date === "2026-11-25" ? undefined : `v${date}` }, rule: null };
    }) as never);
    assert.equal(original(day("2026-11-23")), "v2026-11-23");
    assert.equal(original(day("2026-11-24")), FAILED);
    assert.equal(original(day("2026-11-25")), undefined);
    assert.equal(original(day("2026-11-23")), "v2026-11-23");
    assert.equal(original(day("2026-11-24")), FAILED);
    assert.equal(original(day("2026-11-25")), undefined);
    assert.deepEqual(calls, ["2026-11-23", "2026-11-24", "2026-11-25"]);
    // An error without a code (a stack overflow) is passed on (0.34.0)
    assert.throws(() => original(day("2026-11-26")), { message: "not of this library" });
  });
});

describe("removalKeeps", () => {
  const november = days("2026-11-01", "2026-11-30");
  /** Whether removing the first recurring rule keeps the results of the days */
  const keeps = (
    options: Record<string, unknown>,
    on: number[] = november,
    split = false,
    remove = 0,
  ) => {
    const compiled = compiledOf(options);
    const ctx = contextOf(compiled);
    const resolve = split ? resolverIn(ctx, compiled) : plain(ctx, compiled);
    return removalKeeps(ctx, compiled.recurring[remove]!, compiled, on, originalOf(resolve), split);
  };
  test("with findDates (a specific date), the lookups are used instead of copying the dates without the rule", () => {
    const compiled = compiledOf({
      dates: [
        { from: "2026-11-23", to: "2026-11-24", value: "mon" },
        { date: "2026-11-23", value: "X" },
      ],
      recurringRules: [{ dayOfMonth: 24, value: "mon" }],
    });
    const ctx = contextOf(compiled);
    const original = originalOf(plain(ctx, compiled));
    const finder = skippingDateFinder(compiled.dates);
    for (const [index, expected] of [
      [0, false],
      [1, true],
    ] as const) {
      const rule = compiled.dates[index]!;
      const lookups = [finder(() => false), finder((r) => r === rule)] as const;
      assert.equal(
        removalKeeps(ctx, rule, compiled, november, original),
        expected,
        `date ${index}`,
      );
      assert.equal(
        removalKeeps(ctx, rule, compiled, november, original, false, lookups),
        expected,
        `date ${index} with lookups`,
      );
      // The lookups are not used with split, so the types allow them only with split false
      // @ts-expect-error -- no overload takes split true with lookups
      const withSplit = () => removalKeeps(ctx, rule, compiled, november, original, true, lookups);
      assert.equal(typeof withSplit, "function");
    }
  });
  test("true when the value of every day is the same without the rule", () => {
    assert.equal(keeps({ recurringRules: [{ weekday: 1, value: "mon" }] }), true);
    assert.equal(
      keeps({
        recurringRules: [
          { weekday: 1, value: ["x", { y: 1 }] },
          { weekday: 1, value: ["x", { y: 1 }] },
        ],
      }),
      true,
    );
    assert.equal(keeps({ recurringRules: [{ weekday: 1, value: "X" }] }, []), true);
  });
  test("false as soon as a value differs", () => {
    assert.equal(keeps({ recurringRules: [{ weekday: 1, value: "X" }] }), false);
    assert.equal(
      keeps({ recurringRules: [{ weekday: 1, value: "X" }] }, [day("2026-11-24")]),
      true,
    );
  });
  test("a day that throws on one side only differs; a day that throws on both sides is unchanged", () => {
    const options = {
      holidayProvider: provider("X", 2000, 2050, LONG_RUN),
      recurringRules: [
        { dayOfMonth: 20, months: [1], value: "sun", holidayOverlapPolicy: "after-holiday" },
        { weekday: 2, value: "tue" },
      ],
    };
    const lostDay = [day("2026-03-01"), day("2026-03-02"), day("2026-03-03")];
    assert.equal(keeps(options, lostDay, false, 0), false);
    assert.equal(keeps(options, lostDay, false, 1), true);
    assert.equal(keeps(options, [day("2026-03-02")], false, 0), true);
  });
  test("with unconfirmedHolidayPolicy throw: a day on which only one side throws unconfirmed-holiday differs", () => {
    const after = WEEK[weekdayOfDate("2030-03-21")];
    const options = (policy: string) => ({
      holidayProvider: provider("X", 2000, 2050, [holiday("2030-03-20", { confirmed: false })]),
      unconfirmedHolidayPolicy: policy,
      recurringRules: [{ dayAfterHoliday: true, value: after }],
    });
    const on = [day("2030-03-21"), day("2030-03-22")];
    assert.equal(keeps(options("accept"), on), true);
    assert.equal(keeps(options("throw"), on), false);
    assert.equal(keeps(options("throw"), [day("2030-03-22")]), true);
    // The day of the unconfirmed holiday throws on both sides
    assert.equal(keeps(options("throw"), [day("2030-03-20")]), true);
  });
  test("with findDates and unconfirmedHolidayPolicy throw: the judgement with the rule uses the lookup that keeps it", () => {
    // The specific date decides 2030-03-21; without it the rule after the unconfirmed holiday decides the same
    // value, but looks up the holiday and throws with the options' own policy
    const after = WEEK[weekdayOfDate("2030-03-21")];
    const compiled = compiledOf({
      holidayProvider: provider("X", 2000, 2050, [holiday("2030-03-20", { confirmed: false })]),
      unconfirmedHolidayPolicy: "throw",
      dates: [{ date: "2030-03-21", value: after }],
      recurringRules: [{ dayAfterHoliday: true, value: after }],
    });
    const ctx = contextOf(compiled);
    const rule = compiled.dates[0]!;
    const finder = skippingDateFinder(compiled.dates);
    const on = [day("2030-03-21")];
    const original = originalOf(plain(ctx, compiled));
    assert.equal(removalKeeps(ctx, rule, compiled, on, original), false);
    assert.equal(
      removalKeeps(ctx, rule, compiled, on, original, false, [
        finder(() => false),
        finder((r) => r === rule),
      ]),
      false,
    );
  });
  test("without split every specific date is kept; with split the dates are ignored outside the date units", () => {
    const base = calendarOf(
      {
        dates: [
          { date: "2040-06-15", value: false },
          { date: "2026-11-24", value: false },
        ],
      },
      { businessDayOfMonth: 1 },
      { dayOfMonth: 24, months: [11], effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" },
    );
    // Only the date of 2040 makes a date unit in this context
    const ctx = contextOf({ ...base, dates: base.dates.slice(0, 1) });
    const rule = base.recurring[1]!;
    const on = [day("2026-11-24")];
    assert.equal(removalKeeps(ctx, rule, base, on, originalOf(plain(ctx, base))), true);
    assert.equal(removalKeeps(ctx, rule, base, on, originalOf(resolverIn(ctx, base)), true), false);
  });
  test("an error that is neither of this library nor thrown by provider code is passed on (decisions.md #30)", () => {
    const compiled = compiledOf({
      holidayProvider: provider("X", 2000, 2050, [holiday("2026-11-23")]),
      recurringRules: [
        { holiday: true, value: "H" },
        { weekday: 1, value: "M" },
      ],
    });
    const ctx = contextOf(compiled);
    const broken = { ...ctx, lookup: throwingLookup(ctx.lookup) };
    assert.throws(
      () =>
        removalKeeps(
          broken,
          compiled.recurring[1]!,
          compiled,
          days("2026-11-01", "2026-11-30"),
          () => "M",
          false,
        ),
      { name: "TypeError" },
    );
  });
});

describe("decidesOn", () => {
  const compiled = compiledOf({
    holidayProvider: provider("X", 2000, 2050),
    recurringRules: [
      { weekday: 1, value: "R0" },
      { weekday: 1, value: "R1" },
    ],
  });
  const resolve = plain(contextOf(compiled), compiled);
  test("true when the judgement of the day names the rule", () => {
    assert.equal(decidesOn(resolve, day("2026-11-23"), compiled.recurring[0]!), true);
  });
  test("false when another rule or none decides", () => {
    assert.equal(decidesOn(resolve, day("2026-11-23"), compiled.recurring[1]!), false);
    assert.equal(decidesOn(resolve, day("2026-11-24"), compiled.recurring[0]!), false);
  });
  test("what the judgement of the day throws", () => {
    assert.throws(() => decidesOn(resolve, day("2051-01-02"), compiled.recurring[0]!), {
      code: "out-of-range",
    });
  });
});

describe("throwsUnconfirmed", () => {
  const compiled = compiledOf({
    holidayProvider: provider("X", 2000, 2050, [holiday("2030-03-20", { confirmed: false })]),
    unconfirmedHolidayPolicy: "throw",
    recurringRules: [{ holiday: true, value: "H" }],
  });
  // Judged with the options' own policy ("throw"), as removalKeeps does
  const ctx = contextOf(compiled);
  const resolve = resolverIn(ctx, compiled, ctx.strictLookup!);
  test("true when the judgement throws unconfirmed-holiday", () => {
    assert.equal(throwsUnconfirmed(resolve, day("2030-03-20")), true);
  });
  test("false when it throws another error or does not throw", () => {
    assert.equal(throwsUnconfirmed(resolve, day("2051-01-02")), false);
    assert.equal(throwsUnconfirmed(resolve, day("2030-03-21")), false);
  });
  test("an error that is neither of this library nor thrown by provider code is passed on (decisions.md #30)", () => {
    assert.throws(
      () =>
        throwsUnconfirmed(() => {
          throw new TypeError("raised for the test");
        }, day("2030-03-20")),
      { name: "TypeError" },
    );
  });
});

describe("relatedPathOf", () => {
  const compiled = compiledOf({
    dates: [{ date: "2026-11-24", value: "D" }],
    recurringRules: [{ weekday: 1, value: "R" }],
  });
  const resolve = plain(contextOf(compiled), compiled);
  test("the path of the single rule that decides every day", () => {
    assert.equal(
      relatedPathOf(resolve, [day("2026-11-23"), day("2026-11-30")]),
      "recurringRules[0]",
    );
    assert.equal(relatedPathOf(resolve, [day("2026-11-24")]), "dates[0]");
  });
  test("undefined when different rules or a weekday decide some days, and without days", () => {
    assert.equal(relatedPathOf(resolve, [day("2026-11-23"), day("2026-11-24")]), undefined);
    assert.equal(relatedPathOf(resolve, [day("2026-11-23"), day("2026-11-25")]), undefined);
    assert.equal(relatedPathOf(resolve, [day("2026-11-25")]), undefined);
    assert.equal(relatedPathOf(resolve, []), undefined);
  });
  test("what the judgement of a day throws", () => {
    const limited = compiledOf({
      holidayProvider: provider("X", 2000, 2050),
      recurringRules: [{ weekday: 1, value: "R" }],
    });
    const throwing = plain(contextOf(limited), limited);
    assert.equal(relatedPathOf(throwing, [day("2050-12-26")]), "recurringRules[0]");
    assert.throws(() => relatedPathOf(throwing, [day("2050-12-26"), day("2051-01-02")]), {
      code: "out-of-range",
    });
  });
});

describe("ownCountingUnits", () => {
  const on = [day("2026-11-25")];
  test("counts is false without a rule that counts the options' own business days; the units are the days", () => {
    const withCalendar = compiledOf({
      recurringRules: [
        { businessDayOfMonth: 1, calendar, value: "R" },
        { weekday: 1, value: "W" },
      ],
    });
    const units = ownCountingUnits(withCalendar.recurring);
    assert.equal(units.counts, false);
    assert.deepEqual(dates(units.of(on)), ["2026-11-25"]);
    assert.equal(ownCountingUnits([]).counts, false);
  });
  test("with a month rule the units are the months of the days", () => {
    const units = ownCountingUnits(
      calendarOf({}, { weekday: 3 }, { businessDayOfMonth: 1 }).recurring,
    );
    assert.equal(units.counts, true);
    assert.equal(units.of(on).size, 30);
  });
  test("with week rules the units are the weeks of the days, per distinct week start", () => {
    const one = ownCountingUnits(
      calendarOf({}, { businessDayOfWeek: 1, weekStart: 1 }, { businessDayOfWeek: 2, weekStart: 1 })
        .recurring,
    );
    assert.deepEqual([one.counts, one.of(on).size], [true, 7]);
    const two = ownCountingUnits(
      calendarOf({}, { businessDayOfWeek: 1, weekStart: 1 }, { businessDayOfWeek: 1, weekStart: 4 })
        .recurring,
    );
    assert.equal(two.of(on).size, 11);
    const both = ownCountingUnits(
      calendarOf({}, { businessDayOfWeek: 1, weekStart: 1 }, { businessDayOfMonth: 1 }).recurring,
    );
    assert.equal(both.of(on).size, 30);
    assert.equal(both.of([day("2026-11-30")]).size, 36);
  });
});

describe("dateRemoval", () => {
  /** The removal of the specific date at the index */
  const removal = (compiled: CompiledSchedule<unknown, string>, index = 0) => {
    const ctx = contextOf(compiled);
    const found = dateRemoval(
      ctx,
      compiled.dates[index]!,
      compiled,
      ownCountingUnits(compiled.recurring),
    );
    return (
      found && {
        message: found.message,
        decided: dates(found.decided),
        affected: dates(found.affected),
      }
    );
  };
  test("with findDates, the same removal as with the dates of base copied without the rule", () => {
    const compiled = compiledOf({
      dates: [
        { from: "2026-11-20", to: "2026-11-22", value: "A" },
        { from: "2026-11-23", to: "2026-11-24", value: "mon" },
        { from: "2026-11-21", to: "2026-11-24", value: "C" },
      ],
      recurringRules: [{ dayOfMonth: 24, value: "mon" }],
    });
    const ctx = contextOf(compiled);
    const units = ownCountingUnits(compiled.recurring);
    const finder = skippingDateFinder(compiled.dates);
    compiled.dates.forEach((rule, i) => {
      const lookups = [finder(() => false), finder((r) => r === rule)] as const;
      assert.deepEqual(
        dateRemoval(ctx, rule, compiled, units, lookups),
        dateRemoval(ctx, rule, compiled, units),
        `date ${i}`,
      );
    });
  });
  test("the removal when no result changes: the days the date decided and no affected day", () => {
    const compiled = compiledOf({
      dates: [{ from: "2026-11-23", to: "2026-11-24", value: "mon" }],
      recurringRules: [{ dayOfMonth: 24, value: "mon" }],
    });
    assert.deepEqual(removal(compiled), {
      message: "Removing this rule does not change any result",
      decided: ["2026-11-23", "2026-11-24"],
      affected: [],
    });
  });
  test("undefined when a result changes", () => {
    assert.equal(
      removal(compiledOf({ dates: [{ from: "2026-11-23", to: "2026-11-24", value: "mon" }] })),
      undefined,
    );
  });
  test("never used when earlier dates decide all of its days", () => {
    const compiled = compiledOf({
      dates: [
        { from: "2026-11-20", to: "2026-11-22", value: "A" },
        { from: "2026-11-23", to: "2026-11-25", value: "B" },
        { from: "2026-11-21", to: "2026-11-24", value: "C" },
      ],
    });
    assert.deepEqual(removal(compiled, 2), {
      message: "This rule is never used: earlier rules cover all of its days",
      decided: [],
      affected: [],
    });
  });
  test("only the part of the period in the diagnostic range is examined, with the note", () => {
    const compiled = compiledOf({
      dates: [{ from: "1954-12-30", to: "1955-01-02", value: WEEK[weekdayOfDate("1955-01-01")] }],
      recurringRules: [{ dayOfMonth: 2, value: WEEK[weekdayOfDate("1955-01-01")] }],
    });
    assert.deepEqual(removal(compiled), {
      message: `Removing this rule does not change any result (checked ${LABEL} only)`,
      decided: ["1955-01-01", "1955-01-02"],
      affected: [],
    });
  });
  test("undefined when no day of the period can be judged", () => {
    const compiled = compiledOf({
      holidayProvider: provider("X", 2000, 2050),
      dates: [{ date: "2060-01-01", value: WEEK[weekdayOfDate("2060-01-01")] }],
    });
    assert.equal(removal(compiled), undefined);
    const ignoring = compiledOf({
      holidayProvider: provider("X", 2000, 2050),
      outOfRangePolicy: "ignore",
      dates: [{ date: "2060-01-01", value: WEEK[weekdayOfDate("2060-01-01")] }],
    });
    assert.equal(removal(ignoring)!.message, "Removing this rule does not change any result");
  });
  test("with rules that count the options' own business days: compared on the counting units of the period, which are the affected days", () => {
    // Saturday 7 November 2026 is closed anyway
    const saturday = removal(
      calendarOf({ dates: [{ date: "2026-11-07", value: false }] }, { businessDayOfMonth: 1 }),
    );
    assert.equal(saturday!.message, "Removing this rule does not change any result");
    assert.deepEqual(saturday!.decided, ["2026-11-07"]);
    assert.deepEqual(
      [saturday!.affected[0], saturday!.affected.at(-1), saturday!.affected.length],
      ["2026-11-01", "2026-11-30", 30],
    );
    // Monday 2 November is closed with and without the date (it is the first business day, which the rule
    // closes), but with the date the first business day is the 3rd
    const monday = calendarOf(
      { dates: [{ date: "2026-11-02", value: false }] },
      { businessDayOfMonth: 1 },
    );
    assert.equal(removal(monday), undefined);
    const ctx = contextOf(monday);
    const notCounting = dateRemoval(ctx, monday.dates[0]!, monday, {
      counts: false,
      of: (on) => new Set(on),
    });
    assert.deepEqual(dates(notCounting!.decided), ["2026-11-02"]);
  });
  test("an error that is neither of this library nor thrown by provider code is passed on (decisions.md #30)", () => {
    const compiled = compiledOf({
      holidayProvider: provider("X", 2000, 2050, [holiday("2026-11-23")]),
      dates: [{ from: "2026-11-20", to: "2026-11-25", value: "D" }],
      recurringRules: [{ holiday: true, value: "H" }],
    });
    const ctx = contextOf(compiled);
    const broken = { ...ctx, lookup: throwingLookup(ctx.lookup) };
    assert.throws(
      () => dateRemoval(broken, compiled.dates[0]!, compiled, ownCountingUnits(compiled.recurring)),
      { name: "TypeError" },
    );
  });
});

describe("ruleRemoval", () => {
  const compiled = compiledOf({
    recurringRules: [
      {
        dayOfMonth: 2,
        months: [11],
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-12-31",
        value: "mon",
      },
      {
        dayOfMonth: 3,
        months: [11],
        effectiveFrom: "2026-01-01",
        effectiveTo: "2026-12-31",
        value: "X",
      },
    ],
  });
  const ctx = contextOf(compiled);
  const never = (): unknown => {
    throw new Error("the original results are not asked");
  };
  test("the removal when no result changes on the days the rule decides, whose original result is the rule's value", () => {
    const on = [day("2026-11-02")];
    const found = ruleRemoval(ctx, compiled.recurring[0]!, compiled, on, on, never, "2001-2028")!;
    assert.equal(
      found.message,
      "Removing this rule does not change any result (checked 2001-2028)",
    );
    assert.equal(found.decided, on);
    assert.deepEqual(dates(found.affected), ["2026-11-02", "2026-11-02"]);
  });
  test("undefined when a result changes", () => {
    const on = [day("2026-11-03")];
    assert.equal(
      ruleRemoval(ctx, compiled.recurring[1]!, compiled, on, on, never, "2001-2028"),
      undefined,
    );
  });
  test("never used when the rule decides no day", () => {
    const none: number[] = [];
    const found = ruleRemoval(
      ctx,
      compiled.recurring[0]!,
      compiled,
      none,
      none,
      never,
      "2001-2028",
    )!;
    assert.equal(
      found.message,
      "This rule is never used: other rules decide every day it matches (checked 2001-2028)",
    );
    assert.deepEqual([...found.affected], []);
  });
  test("other days to compare are compared with the original results; the affected days are both", () => {
    const decided = [day("2026-11-02")];
    const checked = new Set([day("2026-11-02"), day("2026-11-03"), day("2026-11-04")]);
    const original = originalOf(resolverIn(ctx, compiled));
    const found = ruleRemoval(
      ctx,
      compiled.recurring[0]!,
      compiled,
      decided,
      checked,
      original,
      "2001-2028",
    )!;
    assert.equal(
      found.message,
      "Removing this rule does not change any result (checked 2001-2028)",
    );
    assert.deepEqual(dates(found.affected), [
      "2026-11-02",
      "2026-11-02",
      "2026-11-03",
      "2026-11-04",
    ]);
    assert.equal(
      ruleRemoval(ctx, compiled.recurring[1]!, compiled, [], checked, original, "2001-2028"),
      undefined,
    );
    const wrong = (n: number): unknown => (n === day("2026-11-04") ? "other" : original(n));
    assert.equal(
      ruleRemoval(ctx, compiled.recurring[0]!, compiled, decided, checked, wrong, "2001-2028"),
      undefined,
    );
  });
});

describe("reportRedundant", () => {
  const report = (
    compiled: CompiledSchedule<unknown, string>,
    unsure?: (code: string, path: string) => boolean,
    unused: string[] = [],
  ) => {
    const ctx = contextOf(compiled, unsure);
    for (const r of [...compiled.dates, ...compiled.annual, ...compiled.recurring])
      if (unused.includes(r.path)) ctx.unused.add(r);
    reportRedundant(ctx);
    return ctx;
  };
  const in2026 = { effectiveFrom: "2026-01-01", effectiveTo: "2026-12-31" };
  test("redundant (info) for a rule whose removal changes no result", () => {
    const ctx = report(
      compiledOf({
        recurringRules: [
          { weekday: 1, value: "mon" },
          { weekday: 2, value: "X" },
        ],
      }),
    );
    assert.deepEqual(issuesOf(ctx), ["info redundant recurringRules[0]"]);
    assert.equal(
      messagesOf(ctx)[0],
      `Removing this rule does not change any result (checked ${ctx.window!.label})`,
    );
  });
  test("the related path is the single rule that decides the rule's days after the removal", () => {
    const ctx = report(
      compiledOf({
        recurringRules: [
          { dayOfMonth: 2, months: [11], ...in2026, value: "X" },
          { weekday: 1, value: "X" },
        ],
      }),
    );
    assert.deepEqual(issuesOf(ctx), ["info redundant recurringRules[0] <- recurringRules[1]"]);
  });
  test("never used when other rules decide every day the rule matches", () => {
    const ctx = report(
      compiledOf({
        annualDates: [{ date: "11-02", ...in2026, value: "A" }],
        recurringRules: [{ dayOfMonth: 2, months: [11], ...in2026, value: "X" }],
      }),
    );
    assert.deepEqual(issuesOf(ctx), ["info redundant recurringRules[0]"]);
    assert.equal(
      messagesOf(ctx)[0],
      `This rule is never used: other rules decide every day it matches (checked ${ctx.window!.label})`,
    );
  });
  test("annual dates and recurring rules are judged without the specific dates outside the date units", () => {
    // The date decides 2 November 2026, but without it the rule decides that day with another value
    const ctx = report(
      compiledOf({
        dates: [{ date: "2026-11-02", value: "D" }],
        recurringRules: [{ dayOfMonth: 2, months: [11], ...in2026, value: "X" }],
      }),
    );
    assert.deepEqual(issuesOf(ctx), []);
  });
  test("sequential removal: the reported rules can be removed together", () => {
    // Each of the two rules can be removed alone, but not both
    const ctx = report(
      compiledOf({
        annualDates: [{ date: "11-02", ...in2026, value: "X" }],
        recurringRules: [{ dayOfMonth: 2, months: [11], ...in2026, value: "X" }],
      }),
    );
    assert.deepEqual(issuesOf(ctx), ["info redundant annualDates[0] <- recurringRules[0]"]);
    // Three rules with the same effect: all but the last can be removed
    const three = report(
      compiledOf({
        dates: [{ date: "2026-11-02", value: "X" }],
        annualDates: [{ date: "11-02", ...in2026, value: "X" }],
        recurringRules: [{ dayOfMonth: 2, months: [11], ...in2026, value: "X" }],
      }),
    );
    // The annual date decides no day while the specific date is kept: no related path
    assert.deepEqual(issuesOf(three), [
      "info redundant dates[0] <- recurringRules[0]",
      "info redundant annualDates[0]",
    ]);
  });
  test("reported in the order specific dates, annual dates, recurring rules", () => {
    const ctx = report(
      compiledOf({
        dates: [
          { date: "2026-11-23", value: "mon" },
          { date: "2026-11-24", value: "X" },
          { date: "2026-11-25", value: "wed" },
        ],
        annualDates: [{ date: "11-26", ...in2026, value: "thu" }],
        recurringRules: [{ weekday: 5, value: "fri" }],
      }),
    );
    assert.deepEqual(issuesOf(ctx), [
      "info redundant dates[0]",
      "info redundant dates[2]",
      "info redundant annualDates[0]",
      "info redundant recurringRules[0]",
    ]);
    assert.equal(messagesOf(ctx)[0], "Removing this rule does not change any result");
  });
  test("the unused rules are removed first and are not reported", () => {
    const options = {
      recurringRules: [
        { weekday: 1, value: "X" },
        { weekday: 1, nth: 1, value: "X" },
        { weekday: 2, value: "tue" },
      ],
    };
    assert.deepEqual(issuesOf(report(compiledOf(options), undefined, ["recurringRules[1]"])), [
      "info redundant recurringRules[2]",
    ]);
    // Without the first rule, the second decides the first Monday with another value than the weekday
    assert.deepEqual(issuesOf(report(compiledOf(options), undefined, ["recurringRules[0]"])), [
      "info redundant recurringRules[2]",
    ]);
    assert.deepEqual(
      issuesOf(
        report(compiledOf({ dates: [{ date: "2026-11-23", value: "mon" }] }), undefined, [
          "dates[0]",
        ]),
      ),
      [],
    );
  });
  test("rules for which the predicate holds are not judged", () => {
    const compiled = compiledOf({
      dates: [{ date: "2026-11-23", value: "mon" }],
      annualDates: [{ date: "11-26", ...in2026, value: "thu" }],
      recurringRules: [{ weekday: 5, value: "fri" }],
    });
    const asked: string[] = [];
    const ctx = report(compiled, (code, path) => {
      asked.push(`${code} ${path}`);
      return path !== "recurringRules[0]";
    });
    assert.deepEqual(issuesOf(ctx), ["info redundant recurringRules[0]"]);
    assert.ok(asked.every((a) => a.startsWith("redundant ")));
    assert.deepEqual(issuesOf(report(compiled, () => true)), []);
  });
  test("nothing when no rule can be removed, and without rules", () => {
    assert.deepEqual(
      issuesOf(
        report(
          compiledOf({
            dates: [{ date: "2026-11-23", value: "D" }],
            annualDates: [{ date: "12-31", value: "A" }],
            recurringRules: [{ weekday: 1, value: "R" }],
          }),
        ),
      ),
      [],
    );
    assert.deepEqual(issuesOf(report(compiledOf({}))), []);
  });
  test("without a window annual dates and recurring rules are not judged", () => {
    const apart = {
      holidayProvider: [provider("A", 2000, 2010), provider("B", 2020, 2030)],
      timeZone: "UTC",
    };
    const ctx = report(
      compiledOf({
        ...apart,
        dates: [{ date: "2026-11-23", value: "mon" }],
        recurringRules: [{ weekday: 1, value: "mon" }],
      }),
    );
    assert.equal(ctx.window, undefined);
    assert.deepEqual(issuesOf(ctx), []);
  });
  test("a day that cannot be judged is decided by no rule and stays out of the comparison", () => {
    // 2050-12-31 looks at the day after, outside the supported years, and throws
    const ctx = report(
      compiledOf({
        holidayProvider: provider("X", 2000, 2050),
        recurringRules: [
          { dayBeforeHoliday: true, value: "B" },
          { weekday: 1, value: "mon" },
        ],
      }),
    );
    assert.deepEqual(issuesOf(ctx), [
      "info redundant recurringRules[0]",
      "info redundant recurringRules[1]",
    ]);
  });
  test("after a removal, a day that could not be judged at first is not judged again", () => {
    // 26 December 2026 is a Saturday. The counting unit of the annual date is December, whose last day looks
    // at 2027-01-01, outside the supported years, and throws
    const ctx = report(
      calendarOf(
        {
          holidayProvider: provider("X", 2000, 2026),
          annualDates: [{ date: "12-26", ...in2026, value: false }],
        },
        { businessDayOfMonth: 1 },
        { dayBeforeHoliday: true },
      ),
    );
    assert.deepEqual(issuesOf(ctx), [
      "info redundant annualDates[0]",
      "info redundant closedRecurringRules[1]",
    ]);
  });
  test("with rules that count the options' own business days, an annual date is compared on its counting units", () => {
    // 7 November is a Saturday in 2026; 2 November 2026 is the first business day of its month
    const saturday = report(
      calendarOf(
        { annualDates: [{ date: "11-07", ...in2026, value: false }] },
        { businessDayOfMonth: 1 },
      ),
    );
    assert.deepEqual(issuesOf(saturday), ["info redundant annualDates[0]"]);
    const monday = report(
      calendarOf(
        { annualDates: [{ date: "11-02", ...in2026, value: false }] },
        { businessDayOfMonth: 1 },
      ),
    );
    assert.deepEqual(issuesOf(monday), []);
    const dated = report(
      calendarOf(
        {
          dates: [
            { date: "2026-11-07", value: false },
            { date: "2026-11-02", value: false },
          ],
        },
        { businessDayOfMonth: 1 },
      ),
    );
    assert.deepEqual(issuesOf(dated), ["info redundant dates[0]"]);
  });
  test("an error that is neither of this library nor thrown by provider code is passed on (decisions.md #30)", () => {
    const compiled = compiledOf({
      holidayProvider: provider("X", 2000, 2050, [holiday("2026-11-23")]),
      recurringRules: [
        { holiday: true, value: "H" },
        { weekday: 1, value: "M" },
      ],
    });
    const ctx = contextOf(compiled);
    const broken = { ...ctx, lookup: throwingLookup(ctx.lookup) };
    assert.throws(() => reportRedundant(broken), { name: "TypeError" });
  });
});

describe("analyzeRules", () => {
  const analyzed = (
    compiled: CompiledSchedule<unknown, string>,
    isCalendar: boolean,
    unsure?: (code: string, path: string) => boolean,
  ) => {
    const c = new IssueCollector();
    analyzeRules(c, compiled, isCalendar, unsure);
    return issuesOf({ c });
  };
  test("the steps run in a fixed order, which is the order of the issues", () => {
    const compiled = calendarOf(
      {
        holidayProvider: provider("X", 2000, 2050, LONG_RUN),
        dates: [
          { date: "2060-01-01", value: false },
          // A Saturday, closed anyway
          { date: "2026-11-21", value: false },
        ],
        annualDates: [
          { date: "12-31", value: false },
          { date: "12-31", value: false },
          { date: "12-30", value: false, effectiveFrom: "2051-01-01" },
        ],
      },
      { dayOfMonth: 20, months: [1], holidayOverlapPolicy: "after-holiday" },
      { dayOfMonth: 31, months: [2] },
      { businessDayOfMonth: 1 },
      { weekday: 3 },
      { weekday: 3 },
    );
    assert.deepEqual(analyzed(compiled, true), [
      "warning holiday-run-too-long closedRecurringRules[0] <- holidayProvider",
      "warning out-of-range dates[0] <- holidayProvider",
      "warning out-of-range annualDates[2] <- holidayProvider",
      "warning shadowed annualDates[1] <- annualDates[0]",
      "warning never-matches closedRecurringRules[1]",
      "warning shadowed closedRecurringRules[4] <- closedRecurringRules[3]",
      "info counting-basis closedRecurringRules[2] <- closedRecurringRules[3]",
      "info redundant dates[1]",
    ]);
    // no-business-day comes before redundant
    assert.deepEqual(analyzed(calendarOf({ weekdayValues: ALL_CLOSED }, { weekday: 1 }), true), [
      "warning no-business-day ",
      "info redundant closedRecurringRules[0]",
    ]);
  });
  test("no-business-day only for a business calendar", () => {
    const closed = calendarOf({ weekdayValues: ALL_CLOSED });
    assert.deepEqual(analyzed(closed, true), ["warning no-business-day "]);
    assert.deepEqual(analyzed(closed, false), []);
  });
  test("stops at provider data errors", () => {
    const bad = provider("X", 2000, 2050, [holiday("2040-01-01"), holiday("2040-01-01")]);
    const compiled = compiledOf({
      holidayProvider: bad,
      recurringRules: [
        { weekday: 1, value: "A" },
        { weekday: 1, value: "B" },
      ],
    });
    assert.deepEqual(analyzed(compiled, false), ["error invalid-provider-data holidayProvider"]);
  });
  test("diagnostics for which the predicate holds are not reported; by default nothing is unsure", () => {
    const compiled = compiledOf({
      recurringRules: [
        { dayOfMonth: 31, months: [2], value: "A" },
        { weekday: 1, value: "mon" },
      ],
    });
    assert.deepEqual(analyzed(compiled, false), [
      "warning never-matches recurringRules[0]",
      "info redundant recurringRules[1]",
    ]);
    assert.deepEqual(
      analyzed(compiled, false, (code) => code === "redundant"),
      ["warning never-matches recurringRules[0]"],
    );
    assert.deepEqual(
      analyzed(compiled, false, () => true),
      [],
    );
  });
});

describe("compileDiagnoseOptions", () => {
  test("asOf as a day number, or null when not given", () => {
    assert.deepEqual(compileDiagnoseOptions(undefined), { asOf: null });
    assert.deepEqual(compileDiagnoseOptions({}), { asOf: null });
    assert.deepEqual(compileDiagnoseOptions({ asOf: undefined }), { asOf: null });
    assert.deepEqual(compileDiagnoseOptions({ asOf: "2026-11-23" }), { asOf: day("2026-11-23") });
  });
  test("an unknown key is invalid-argument, also when undefined", () => {
    for (const options of [{ asOf: "2026-11-23", other: 1 }, { other: undefined }])
      assert.throws(() => compileDiagnoseOptions(options), {
        name: "RangeError",
        code: "invalid-argument",
        message: 'diagnose options.other: "other" is not a known key',
      });
  });
  test("invalid-argument when it is not an object", () => {
    for (const options of [null, "2026-11-23", 5, []])
      assert.throws(() => compileDiagnoseOptions(options), {
        name: "RangeError",
        code: "invalid-argument",
      });
  });
  test("invalid-date when asOf is not a date string", () => {
    for (const asOf of ["2026-02-30", "2026/11/23", 20261123, null, new Date(0)])
      assert.throws(() => compileDiagnoseOptions({ asOf }), {
        name: "RangeError",
        code: "invalid-date",
      });
  });
});

describe("checkExpired", () => {
  const expired = (compiled: CompiledSchedule<unknown, string>, asOf: string) => {
    const c = new IssueCollector();
    checkExpired(c, compiled, day(asOf));
    return c.issues.map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`);
  };
  const TAIL = "it no longer affects results and can be removed if the past need not be reproduced";
  const options = {
    dates: [
      { date: "2026-11-23", value: false },
      { from: "2026-11-20", to: "2026-11-24", value: false },
    ],
    annualDates: [
      { date: "12-31", value: false, effectiveTo: "2026-11-23" },
      { date: "12-30", value: false },
      { date: "12-29", value: false, effectiveFrom: "2020-01-01" },
    ],
    recurringRules: [
      { weekday: 1, value: false, effectiveTo: "2026-11-23" },
      { weekday: 2, value: false },
    ],
  };
  test("info for every specific date and every rule with effectiveTo that ended before asOf", () => {
    assert.deepEqual(expired(compiledOf(options), "2026-11-24"), [
      `info expired dates[0]: This date ended on 2026-11-23, before 2026-11-24; ${TAIL}`,
      `info expired annualDates[0]: This rule ended on 2026-11-23, before 2026-11-24; ${TAIL}`,
      `info expired recurringRules[0]: This rule ended on 2026-11-23, before 2026-11-24; ${TAIL}`,
    ]);
    assert.equal(expired(compiledOf(options), "2026-11-25").length, 4);
  });
  test("an item ending on asOf is not expired", () => {
    assert.deepEqual(expired(compiledOf(options), "2026-11-23"), []);
  });
  test("with a rule that counts the business days of a month, dates and annual dates reach to the end of the month", () => {
    const compiled = calendarOf(options, { businessDayOfMonth: 1 });
    assert.deepEqual(expired(compiled, "2026-11-30"), []);
    const why =
      "(it could affect results until 2026-11-30: a rule counting the business days of a month or week counts it)";
    assert.deepEqual(expired(compiled, "2026-12-01"), [
      `info expired dates[0]: This date ended on 2026-11-23 ${why}, before 2026-12-01; ${TAIL}`,
      `info expired dates[1]: This date ended on 2026-11-24 ${why}, before 2026-12-01; ${TAIL}`,
      `info expired annualDates[0]: This rule ended on 2026-11-23 ${why}, before 2026-12-01; ${TAIL}`,
    ]);
  });
  test("with a rule that counts the business days of a week, they reach 6 days further", () => {
    const compiled = calendarOf(
      {
        dates: [
          { date: "2026-11-23", value: false },
          { date: "2026-11-30", value: false },
        ],
      },
      { businessDayOfWeek: 1, weekStart: 1 },
    );
    assert.deepEqual(expired(compiled, "2026-11-29"), []);
    assert.deepEqual(expired(compiled, "2026-11-30"), [
      `info expired dates[0]: This date ended on 2026-11-23 (it could affect results until 2026-11-29: a rule counting the business days of a month or week counts it), before 2026-11-30; ${TAIL}`,
    ]);
    // With both kinds of rule the later of the two days is taken
    const both = calendarOf(
      {
        dates: [
          { date: "2026-11-23", value: false },
          { date: "2026-11-30", value: false },
        ],
      },
      { businessDayOfWeek: 1, weekStart: 1 },
      { businessDayOfMonth: 1 },
    );
    assert.deepEqual(
      expired(both, "2026-12-07").map((m) => m.slice(0, 95)),
      [
        "info expired dates[0]: This date ended on 2026-11-23 (it could affect results until 2026-11-30:",
        "info expired dates[1]: This date ended on 2026-11-30 (it could affect results until 2026-12-06:",
      ],
    );
    assert.equal(expired(both, "2026-12-06").length, 1);
  });
  test("a rule with a basis calendar does not extend the reach, and recurring rules are not extended by counting rules", () => {
    const withCalendar = compiledOf({
      dates: [{ date: "2026-11-23", value: "D" }],
      recurringRules: [{ businessDayOfMonth: 1, calendar, value: "R" }],
    });
    assert.equal(expired(withCalendar, "2026-11-24").length, 1);
    const own = calendarOf(
      {},
      { businessDayOfMonth: 1 },
      { weekday: 1, effectiveTo: "2026-11-23" },
    );
    assert.deepEqual(expired(own, "2026-11-24"), [
      `info expired closedRecurringRules[1]: This rule ended on 2026-11-23, before 2026-11-24; ${TAIL}`,
    ]);
  });
  test("an after-holiday rule reaches 31 days further", () => {
    const compiled = compiledOf({
      recurringRules: [
        {
          weekday: 1,
          value: "R",
          effectiveTo: "2026-11-23",
          holidayOverlapPolicy: "after-holiday",
        },
      ],
    });
    assert.deepEqual(expired(compiled, "2026-12-24"), []);
    assert.deepEqual(expired(compiled, "2026-12-25"), [
      `info expired recurringRules[0]: This rule ended on 2026-11-23 (it could affect results until 2026-12-24: a day moved by "after-holiday" falls at most 31 days after it), before 2026-12-25; ${TAIL}`,
    ]);
  });
  test("an after-holiday rule is not expired while a block of holidays longer than 31 days that starts on or before its end runs to the day before asOf", () => {
    // Holidays from 2026-03-01 to 04-15 (46 days); the rule ends on March 1 (a holiday). The judgement of 04-16
    // throws with the rule (it cannot be moved that far), so the rule still changes that day
    const rule = {
      dayOfMonth: 1,
      months: [3],
      value: "R",
      effectiveTo: "2026-03-01",
      holidayOverlapPolicy: "after-holiday",
    };
    const compiled = (holidays: ReturnType<typeof holiday>[]) =>
      compiledOf({ holidayProvider: provider("H", 1955, 2099, holidays), recurringRules: [rule] });
    const long = compiled(holidayRun("2026-03-01", 46));
    assert.deepEqual(expired(long, "2026-04-05"), []);
    assert.deepEqual(expired(long, "2026-04-16"), []);
    assert.equal(expired(long, "2026-04-17").length, 1, "the block ended on 04-15");
    // A shorter block, and no holidays: as before
    assert.equal(expired(compiled(holidayRun("2026-03-01", 20)), "2026-04-05").length, 1);
    assert.equal(expired(compiled([]), "2026-04-05").length, 1);
  });
  test("the block is looked up only with providers and when the day before asOf is a judgeable day", () => {
    const rule = {
      dayOfMonth: 1,
      months: [3],
      value: "R",
      effectiveTo: "2026-03-01",
      holidayOverlapPolicy: "after-holiday",
    };
    // Supported years end in 2026: asOf in 2027 is outside them, so the rule is expired as before
    const short = compiledOf({
      holidayProvider: provider("H", 2000, 2026, holidayRun("2026-03-01", 46)),
      recurringRules: [rule],
    });
    assert.equal(expired(short, "2027-06-01").length, 1);
    // The day before asOf before the supported years
    const late = compiledOf({
      holidayProvider: provider("H", 2027, 2099),
      recurringRules: [{ ...rule, effectiveTo: "2000-03-01" }],
    });
    assert.equal(expired(late, "2001-01-01").length, 1);
    // A lookup that throws withholds expired (an earlier day may move past asOf)
    const throwing = compiledOf({
      holidayProvider: provider("H", 1955, 2099, [], {
        holidaysInYear: (y: number) => {
          if (y === 2026) throw new RangeError("x");
          return [];
        },
      }),
      recurringRules: [rule],
    });
    assert.deepEqual(expired(throwing, "2026-06-01"), []);
  });
});

describe("checkUnconfirmedOption", () => {
  const check = (options: Record<string, unknown>) => {
    const c = new IssueCollector();
    checkUnconfirmedOption(c, compiledOf(options));
    return c.issues.map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`);
  };
  const x = provider("X", 2000, 2050);
  test("redundant (info) for unconfirmedHolidayPolicy throw without a provider", () => {
    assert.deepEqual(check({ unconfirmedHolidayPolicy: "throw", holidayPolicy: { value: "H" } }), [
      'info redundant unconfirmedHolidayPolicy: unconfirmedHolidayPolicy: "throw" has no effect: there is no holiday provider',
    ]);
  });
  test("redundant (info) when the results do not depend on holidays", () => {
    assert.deepEqual(
      check({
        holidayProvider: x,
        unconfirmedHolidayPolicy: "throw",
        recurringRules: [{ weekday: 1, value: "R" }],
      }),
      [
        'info redundant unconfirmedHolidayPolicy: unconfirmedHolidayPolicy: "throw" has no effect on results: holidays are not used (holidayPolicy: "ignore" and no holiday-based, "after-holiday" or "over-holiday" rule); dayInfoOn still throws when it looks up the holiday to report',
      ],
    );
  });
  test("nothing when the results depend on holidays, and with the policy accept", () => {
    assert.deepEqual(
      check({
        holidayProvider: x,
        unconfirmedHolidayPolicy: "throw",
        holidayPolicy: { value: "H" },
      }),
      [],
    );
    assert.deepEqual(
      check({
        holidayProvider: x,
        unconfirmedHolidayPolicy: "throw",
        recurringRules: [{ holiday: true, value: "R" }],
      }),
      [],
    );
    assert.deepEqual(check({}), []);
    assert.deepEqual(check({ holidayProvider: x }), []);
  });
});

describe("run", () => {
  /** Compiles schedule options and runs all diagnostics */
  const diagnose = (options: unknown, asOf: string | null = null, isCalendar = false) => {
    const c = new IssueCollector();
    const compiled = compileScheduleOptions<unknown, string>(c, options);
    return run(c, compiled, isCalendar, asOf === null ? null : day(asOf));
  };
  const summary = (found: readonly { severity: string; code: string; path: string }[]) =>
    found.map((i) => `${i.severity} ${i.code} ${i.path}`);
  /**
   * The compiled options with rules that call `raise` from the `from`-th read of them on (a read is any get on the
   * array of rules). run copies the options for the reader of the diagnosis (0.36.0), so a getter of `recurring`
   * would be read once there: the throw is put in the array itself.
   */
  const withRulesThrowing = <T extends CompiledSchedule<unknown, string>>(
    base: T,
    raise: () => unknown,
    from = 2,
  ): T => {
    let reads = 0;
    const recurring = new Proxy(base.recurring as object, {
      get: (target, key, receiver) => {
        if (++reads >= from) raise();
        return Reflect.get(target, key, receiver) as unknown;
      },
    }) as T["recurring"];
    return { ...base, recurring };
  };
  /**
   * Runs all diagnostics on schedule options whose rules throw `thrown` once the provider has been called (from the
   * check of the provider data on), as the provider's code throws it (marked by loadProviderYear). Since 0.36.0 a
   * diagnosis reads each year of a provider once (decisions.md #24), so a provider that throws only later in the
   * same diagnosis cannot be written; this stands for a provider error met during the rule diagnostics.
   */
  const throwingDuringRules = (
    options: Record<string, unknown>,
    thrown: unknown,
    asOf: string | null = null,
  ) => {
    let called = false;
    const c = new IssueCollector();
    const compiled = compileScheduleOptions<unknown, string>(c, {
      ...options,
      holidayProvider: provider("X", 2000, 2003, [], {
        holidaysInYear: () => {
          called = true;
          return [];
        },
      }),
    })!;
    const failing = recordOf(
      provider("X", 2000, 2003, [], {
        holidaysInYear: () => {
          throw thrown;
        },
      }),
    );
    const broken = withRulesThrowing(compiled, () => called && loadProviderYear(failing, 2000), 1);
    return run(c, broken, false, asOf === null ? null : day(asOf));
  };
  test("frozen diagnostics with only the public properties", () => {
    const found = diagnose({
      weekdayValues: WEEK,
      recurringRules: [
        { weekday: 1, value: "A" },
        { weekday: 1, value: "B" },
      ],
    });
    assert.deepEqual(found, [
      {
        severity: "warning",
        code: "shadowed",
        path: "recurringRules[1]",
        message:
          "This rule is never used: the earlier rule recurringRules[0] covers all of its days",
        relatedPath: "recurringRules[0]",
      },
    ]);
    assert.ok(Object.isFrozen(found) && Object.isFrozen(found[0]));
    assert.deepEqual(diagnose({ weekdayValues: WEEK }), []);
  });
  test("with validation errors, only the validation issues", () => {
    const found = diagnose(
      {
        weekdayValues: WEEK,
        extra: 1,
        dates: [{ date: "2026-02-30", value: "D" }],
        recurringRules: [
          { weekday: 1, value: "A" },
          { weekday: 1, value: "B" },
        ],
      },
      "2030-01-01",
    );
    assert.deepEqual(summary(found), [
      "error invalid-option extra",
      "error invalid-date dates[0].date",
    ]);
    assert.deepEqual(summary(diagnose(null)), ["error invalid-option "]);
  });
  test("expired is reported only with asOf, before the unconfirmedHolidayPolicy check and the rule diagnostics", () => {
    const options = {
      weekdayValues: WEEK,
      unconfirmedHolidayPolicy: "throw",
      dates: [{ date: "2026-11-23", value: "mon" }],
    };
    assert.deepEqual(summary(diagnose(options, "2026-11-24")), [
      "info expired dates[0]",
      "info redundant unconfirmedHolidayPolicy",
      "info redundant dates[0]",
    ]);
    assert.deepEqual(summary(diagnose(options)), [
      "info redundant unconfirmedHolidayPolicy",
      "info redundant dates[0]",
    ]);
  });
  test("providers whose supported years do not overlap: out-of-range at holidayProvider, the data of the providers is checked, and the rule and date checks are not run", () => {
    const options = (holidays: ReturnType<typeof holiday>[] = []) => ({
      weekdayValues: WEEK,
      holidayProvider: [provider("A", 2000, 2010, holidays), provider("B", 2020, 2030)],
      recurringRules: [
        { weekday: 1, value: "A" },
        { weekday: 1, value: "B" },
      ],
    });
    const found = diagnose(options());
    assert.deepEqual(summary(found), ["warning out-of-range holidayProvider"]);
    assert.equal(
      found[0]!.message,
      'The supported years of the holiday providers do not overlap (A 2000-2010, B 2020-2030); evaluating any day throws. Use holiday providers whose supported years overlap, or set outOfRangePolicy: "ignore" to evaluate the days outside them without holidays',
    );
    assert.deepEqual(summary(diagnose(options([holiday("2005-13-01")]))), [
      "warning out-of-range holidayProvider",
      "error invalid-provider-data holidayProvider[0]",
    ]);
    // holidays-ignored is not reported either
    assert.deepEqual(
      summary(
        run(
          new IssueCollector(),
          compileScheduleOptions(new IssueCollector(), options()),
          false,
          null,
          false,
        ),
      ),
      ["warning out-of-range holidayProvider"],
    );
  });
  test("holidays-ignored for a schedule with providers, holidayPolicy not written, holidays not used and no error", () => {
    const run2 = (options: Record<string, unknown>, written: boolean, isCalendar = false) => {
      const c = new IssueCollector();
      const compiled = compileScheduleOptions<unknown, string>(c, {
        weekdayValues: WEEK,
        ...options,
      });
      return summary(run(c, compiled, isCalendar, null, written));
    };
    const withProvider = { holidayProvider: provider("H", 1955, 2099) };
    assert.deepEqual(run2(withProvider, false), ["info holidays-ignored holidayPolicy"]);
    assert.deepEqual(run2(withProvider, true), [], "written");
    // Without the argument, holidayPolicy counts as written (the callers other than diagnoseSchedule)
    {
      const c = new IssueCollector();
      const compiled = compileScheduleOptions<unknown, string>(c, {
        weekdayValues: WEEK,
        ...withProvider,
      });
      assert.deepEqual(summary(run(c, compiled, false, null)), [], "the default");
    }
    assert.deepEqual(run2({}, false), [], "no provider");
    assert.deepEqual(
      run2(
        { ...withProvider, weekdayValues: [false, true, true, true, true, true, false] },
        false,
        true,
      ),
      [],
      "a calendar",
    );
    assert.deepEqual(
      run2(
        {
          holidayProvider: provider("H", 1955, 2099, [holiday("2026-05-05")]),
          recurringRules: [{ holiday: true, value: "H" }],
        },
        false,
      ),
      [],
      "a rule uses holidays",
    );
    assert.deepEqual(
      run2({ holidayProvider: provider("H", 1955, 2099, [holiday("2026-13-01")]) }, false),
      ["error invalid-provider-data holidayProvider"],
      "an error",
    );
  });
  test("no-business-day for a business calendar", () => {
    assert.deepEqual(summary(diagnose({ weekdayValues: ALL_CLOSED }, null, true)), [
      "warning no-business-day ",
    ]);
    assert.deepEqual(summary(diagnose({ weekdayValues: ALL_CLOSED })), []);
  });
  test("an unknown key gets a suggestion when a key is close enough", () => {
    const found = diagnose({
      weekdayValues: WEEK,
      holidayPolcy: "ignore",
      zzz: 1,
      recurringRules: [{ weekdya: 1, weekday: 1, value: "X" }],
    });
    assert.deepEqual(
      found.map((i) => [i.path, / \(did you mean "[A-Za-z]+"\?\)$/.exec(i.message)?.[0]]),
      [
        ["holidayPolcy", ' (did you mean "holidayPolicy"?)'],
        ["zzz", undefined],
        ["recurringRules[0].weekdya", ' (did you mean "weekday"?)'],
      ],
    );
    assert.ok(found.every((i) => !("unknownKey" in i) && !("knownKeys" in i)));
  });
  test("kinds national is a kind like any other, also with the provider whose ID is JP (never-matches when no holiday has it)", () => {
    const options = (holidayProvider: unknown) => ({
      holidayProvider,
      timeZone: "UTC",
      weekdayValues: WEEK,
      recurringRules: [{ holiday: true, kinds: ["national"], value: "R" }],
    });
    const jp = provider("JP", 2000, 2050, [holiday("2026-11-23")]);
    const other = provider("X", 2000, 2050, [holiday("2026-11-03", { kind: "national" })]);
    assert.deepEqual(summary(diagnose(options(jp))), ["warning never-matches recurringRules[0]"]);
    assert.deepEqual(summary(diagnose(options([jp, other]))), []);
    assert.deepEqual(summary(diagnose(options(other))), []);
  });
  test("when a provider throws during the rule diagnostics, their issues are replaced by one error at holidayProvider", () => {
    const options = {
      weekdayValues: WEEK,
      unconfirmedHolidayPolicy: "throw",
      recurringRules: [{ weekday: 1, value: "R", holidayOverlapPolicy: "after-holiday" }],
    };
    const diagnose = (thrown: unknown) => throwingDuringRules(options, thrown);
    // An out-of-range thrown by the provider's code is the provider's error (0.34.0)
    const outOfRange = diagnose(rangeError("out-of-range", "late out of range"));
    assert.deepEqual(
      outOfRange.map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`),
      ["error invalid-provider-data holidayProvider: late out of range"],
    );
    const other = diagnose(new TypeError("late failure"));
    assert.deepEqual(
      other.map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`),
      ["error invalid-provider-data holidayProvider: late failure"],
    );
    for (const thrown of ["text", null])
      assert.deepEqual(
        diagnose(thrown).map((i) => `${i.code} ${i.path}: ${i.message}`),
        [`invalid-provider-data holidayProvider: Holiday provider threw ${String(thrown)}`],
      );
  });
  test("the issues recorded before the rule diagnostics are kept when a provider throws", () => {
    const found = throwingDuringRules(
      {
        weekdayValues: WEEK,
        dates: [{ date: "2001-01-01", value: "D" }],
        recurringRules: [{ weekday: 1, value: "R", holidayOverlapPolicy: "after-holiday" }],
      },
      new TypeError("late failure"),
      "2030-01-01",
    );
    assert.deepEqual(summary(found), [
      "info expired dates[0]",
      "error invalid-provider-data holidayProvider",
    ]);
  });
  test("an out-of-range of the library raised inside the rule diagnostics is reported as out-of-range at holidayProvider", () => {
    // A stand-in for compiled options whose rules throw a library out-of-range on the second read (the error is
    // not marked as thrown by a provider, so libraryCode reads its code)
    const c = new IssueCollector();
    const base = compileScheduleOptions<unknown, string>(c, {
      weekdayValues: WEEK,
      holidayProvider: provider("X", 1955, 2099, []),
    })!;
    const broken = withRulesThrowing(base, () => {
      throw rangeError("out-of-range", "raised for the test");
    });
    assert.deepEqual(
      run(c, broken, false, null).map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`),
      ["error out-of-range holidayProvider: raised for the test"],
    );
  });
  test("without a holiday provider, an error of this library raised inside the rule diagnostics is thrown as the internal error (a defect; not shown as an error of a provider. decisions.md #30)", () => {
    const c = new IssueCollector();
    const base = compileScheduleOptions<unknown, string>(c, { weekdayValues: WEEK })!;
    const broken = withRulesThrowing(base, () => {
      throw rangeError("invalid-provider-data", "raised for the test");
    });
    assert.throws(
      () => run(c, broken, false, null),
      (error: unknown) =>
        error instanceof Error &&
        error.name === "BizdaysInternalError" &&
        !("code" in error) &&
        error.message ===
          "bizdays-toolkit internal error: the rule diagnostics threw without a holiday provider: invalid-provider-data: raised for the test",
    );
    // A value that is not an object (taken as thrown by a provider, decisions.md #30) has no code
    const throwsText = withRulesThrowing(
      base,
      () => {
        // eslint-disable-next-line no-throw-literal -- a value that is not an object, as a provider may throw
        throw "raised text";
      },
      1,
    );
    assert.throws(
      () => run(new IssueCollector(), throwsText, false, null),
      (error: unknown) =>
        error instanceof Error &&
        error.message ===
          "bizdays-toolkit internal error: the rule diagnostics threw without a holiday provider: no code: raised text",
    );
  });
  test("a value thrown by a provider without a string form is shown by its type (the diagnostics do not throw)", () => {
    const c = new IssueCollector();
    const base = compileScheduleOptions<unknown, string>(c, {
      weekdayValues: WEEK,
      holidayProvider: provider("X", 1955, 2099, [], {
        holidaysInYear: () => {
          throw Object.create(null);
        },
      }),
    })!;
    assert.deepEqual(
      run(c, base, false, null).map((i) => `${i.severity} ${i.code} ${i.path}: ${i.message}`),
      [
        `error invalid-provider-data holidayProvider: Holiday provider threw an object that cannot be shown`,
      ],
    );
  });
  test("an InternalError raised inside the rule diagnostics is thrown", () => {
    // No input reaches the watches of the rule diagnostics, so the error is raised by a stand-in for compiled
    // options whose rules cannot be read
    const c = new IssueCollector();
    const base = compileScheduleOptions<unknown, string>(c, { weekdayValues: WEEK })!;
    // The first read (before the diagnostics) succeeds, so the error is raised inside them
    const broken = withRulesThrowing(base, () => {
      throw internalError("raised for the test");
    });
    assert.throws(() => run(c, broken, false, null), {
      name: "BizdaysInternalError",
      message: /raised for the test/,
    });
  });
  test("an error that is neither of this library nor thrown by a provider's code (a stack overflow, a defect) is passed on unchanged, with or without providers (0.34.0; decisions.md #30)", () => {
    // The stand-in throws a RangeError without a code from the second read of its rules, inside the diagnostics
    const cause = new RangeError("raised for the test");
    for (const holidayProvider of [undefined, provider("H", 1955, 2099)]) {
      const base = compileScheduleOptions<unknown, string>(new IssueCollector(), {
        weekdayValues: WEEK,
        ...(holidayProvider ? { holidayProvider, holidayPolicy: "ignore" } : {}),
        recurringRules: [{ weekday: 1, value: "R" }],
      })!;
      const broken = withRulesThrowing(base, () => {
        throw cause;
      });
      assert.throws(
        () => run(new IssueCollector(), broken, false, null),
        (e: unknown) => e === cause,
      );
    }
  });
  test("a basis whose isOpen changes how it answers or throws during one diagnosis does not make the diagnostics throw", () => {
    for (const mode of ["after", "flip"]) {
      let calls = 0;
      const basis = createCalendarFromSchedule(
        createSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0] }),
        (v: number) => {
          calls++;
          if (mode === "after" && calls > 500) throw new TypeError("changed");
          return mode === "flip" ? calls % 2 === 0 : v === 1;
        },
      );
      assert.ok(
        !diagnose({
          weekdayValues: WEEK,
          recurringRules: [{ businessDayOfMonth: 1, calendar: basis, value: "R" }],
        }).some((i) => i.severity === "error"),
        mode,
      );
    }
  });
});

describe("diagnoseCalendar", () => {
  const summary = (found: readonly { severity: string; code: string; path: string }[]) =>
    found.map((i) => `${i.severity} ${i.code} ${i.path}`);
  test("an empty frozen array when there is no problem, also without options", () => {
    const found = diagnoseCalendar();
    assert.deepEqual(found, []);
    assert.ok(Object.isFrozen(found));
    assert.deepEqual(diagnoseCalendar({ closedWeekdays: [0, 6] }), []);
  });
  test("the problems of calendar options", () => {
    assert.deepEqual(summary(diagnoseCalendar({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6] })), [
      "warning no-business-day ",
    ]);
    assert.deepEqual(summary(diagnoseCalendar({ closedDates: ["2026-11-23", "2026-11-23"] })), [
      "warning shadowed closedDates[1]",
    ]);
    assert.deepEqual(
      summary(diagnoseCalendar({ closedWeekdays: [0, 6], closedRecurringRules: [{ weekday: 6 }] })),
      ["info redundant closedRecurringRules[0]"],
    );
  });
  test("values of the wrong type are reported and never throw; with an error the relations between rules are not examined", () => {
    assert.deepEqual(
      summary(diagnoseCalendar({ closedWeekdays: [7], closedDates: ["2026-11-23", "2026-11-23"] })),
      ["error invalid-weekday closedWeekdays[0]"],
    );
    assert.deepEqual(summary(diagnoseCalendar(null as never)), ["error invalid-option "]);
    assert.deepEqual(summary(diagnoseCalendar({ closedWeekday: [0] })), [
      "error invalid-option closedWeekday",
    ]);
  });
  test("with asOf, rules that ended before that date are reported as expired", () => {
    assert.deepEqual(
      summary(diagnoseCalendar({ closedDates: ["2026-11-24"] }, { asOf: "2026-11-25" })),
      ["info expired closedDates[0]"],
    );
    assert.deepEqual(
      summary(diagnoseCalendar({ closedDates: ["2026-11-24"] }, { asOf: "2026-11-24" })),
      [],
    );
    assert.deepEqual(summary(diagnoseCalendar({ closedDates: ["2026-11-24"] }, {})), []);
  });
  test("RangeError for an invalid second argument", () => {
    assert.throws(() => diagnoseCalendar({}, null as never), {
      name: "RangeError",
      code: "invalid-argument",
    });
    assert.throws(() => diagnoseCalendar({}, { asOf: "2026-02-30" }), {
      name: "RangeError",
      code: "invalid-date",
    });
  });
});

describe("diagnoseSchedule", () => {
  const summary = (found: readonly { severity: string; code: string; path: string }[]) =>
    found.map((i) => `${i.severity} ${i.code} ${i.path}`);
  test("an empty frozen array when there is no problem", () => {
    const found = diagnoseSchedule({ weekdayValues: WEEK });
    assert.deepEqual(found, []);
    assert.ok(Object.isFrozen(found));
  });
  test("the problems of schedule options; no-business-day is not reported for a schedule", () => {
    assert.deepEqual(
      summary(
        diagnoseSchedule({
          weekdayValues: WEEK,
          recurringRules: [
            { weekday: 1, value: "A" },
            { weekday: 1, value: "B" },
          ],
        }),
      ),
      ["warning shadowed recurringRules[1]"],
    );
    assert.deepEqual(summary(diagnoseSchedule({ weekdayValues: ALL_CLOSED })), []);
  });
  test("an explicit undefined holidayPolicy is the same as omitting it; the old name holiday is an unknown key", () => {
    const options = { weekdayValues: WEEK, holidayProvider: provider("H", 1955, 2099) };
    const ignored = ["info holidays-ignored holidayPolicy"];
    assert.deepEqual(summary(diagnoseSchedule(options)), ignored);
    assert.deepEqual(summary(diagnoseSchedule({ ...options, holidayPolicy: undefined })), ignored);
    assert.deepEqual(summary(diagnoseSchedule({ ...options, holidayPolicy: "ignore" })), []);
    assert.deepEqual(summary(diagnoseSchedule({ ...options, holiday: "ignore" } as never)), [
      "error invalid-option holiday",
    ]);
    assert.deepEqual(summary(diagnoseSchedule(null as never)), ["error invalid-option "]);
  });
  test("values are compared by content for arrays and plain objects and by Object.is otherwise", () => {
    const week = (value: unknown) => [value, value, value, value, value, value, value];
    assert.deepEqual(
      summary(
        diagnoseSchedule({
          weekdayValues: week({ a: [1] }),
          recurringRules: [{ weekday: 1, value: { a: [1] } }],
        }),
      ),
      ["info redundant recurringRules[0]"],
    );
    assert.deepEqual(
      summary(
        diagnoseSchedule({
          weekdayValues: week(new Date(0)),
          recurringRules: [{ weekday: 1, value: new Date(0) }],
        }),
      ),
      [],
    );
    assert.deepEqual(
      summary(
        diagnoseSchedule({
          weekdayValues: week(Number.NaN),
          recurringRules: [{ weekday: 1, value: Number.NaN }],
        }),
      ),
      ["info redundant recurringRules[0]"],
    );
  });
  test("values of the wrong type are reported and never throw; with an error the relations between rules are not examined", () => {
    assert.deepEqual(summary(diagnoseSchedule({})), ["error invalid-option weekdayValues"]);
    assert.deepEqual(summary(diagnoseSchedule(null as never)), ["error invalid-option "]);
    assert.deepEqual(
      summary(
        diagnoseSchedule({
          weekdayValues: [1],
          recurringRules: [
            { weekday: 1, value: "A" },
            { weekday: 1, value: "B" },
          ],
        }),
      ),
      ["error invalid-option weekdayValues"],
    );
  });
  test("with asOf, rules that ended before that date are reported as expired", () => {
    const options = {
      weekdayValues: WEEK,
      recurringRules: [{ weekday: 1, value: "R", effectiveTo: "2026-11-23" }],
    };
    assert.deepEqual(summary(diagnoseSchedule(options, { asOf: "2026-11-24" })), [
      "info expired recurringRules[0]",
    ]);
    assert.deepEqual(summary(diagnoseSchedule(options)), []);
  });
  test("RangeError for an invalid second argument", () => {
    assert.throws(() => diagnoseSchedule({ weekdayValues: WEEK }, "2026-11-24" as never), {
      name: "RangeError",
      code: "invalid-argument",
    });
    assert.throws(() => diagnoseSchedule({ weekdayValues: WEEK }, { asOf: 20261124 as never }), {
      name: "RangeError",
      code: "invalid-date",
    });
  });
});

/** Specific-date rules over day numbers (path = value = the index as written) */
const dateRules = (spans: readonly (readonly [number, number])[]): DateRule<string>[] =>
  spans.map(([from, to], i) => ({ path: String(i), from, to, value: String(i), name: undefined }));

describe("skippingDateFinder", () => {
  // Every day of 0..120 is looked up with the skipping finder and with createDateRuleFinder of the dates without
  // the skipped rules (seeded random sets, with and without overlap)
  const compare = (dates: DateRule<string>[], skipped: ReadonlySet<DateRule<string>>): void => {
    const find = skippingDateFinder(dates)((r) => skipped.has(r));
    const reference = createDateRuleFinder(dates.filter((r) => !skipped.has(r)));
    for (let n = 0; n <= 120; n++) assert.equal(find(n), reference(n), `day ${n}`);
  };
  test("the same rule as createDateRuleFinder of the dates without the skipped rules", () => {
    let seed = 11;
    const next = (m: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % m;
    };
    for (let round = 0; round < 300; round++) {
      const overlap = round % 2 === 1;
      const spans: [number, number][] = [];
      for (
        let start = next(5);
        start < 110 && spans.length < 12;
        start += overlap ? 1 + next(6) : 2 + next(8)
      ) {
        const length = overlap ? next(15) : next(2);
        spans.push([start, start + length]);
      }
      // Written in a shuffled order
      for (let i = spans.length - 1; i > 0; i--) {
        const j = next(i + 1);
        [spans[i], spans[j]] = [spans[j]!, spans[i]!];
      }
      const dates = dateRules(spans);
      compare(dates, new Set(dates.filter(() => next(3) === 0)));
    }
  });
  test("with overlap, the first rule in the written order that is not skipped", () => {
    const dates = dateRules([
      [1, 10],
      [5, 6],
      [5, 20],
    ]);
    const find = skippingDateFinder(dates);
    assert.equal(find(() => false)(5)?.value, "0");
    assert.equal(find((r) => r.value === "0")(5)?.value, "1");
    assert.equal(find((r) => r.value !== "2")(5)?.value, "2");
    assert.equal(find(() => true)(5), undefined);
  });
  test("without overlap, a skipped rule leaves no date for its days", () => {
    const dates = dateRules([
      [10, 12],
      [1, 3],
    ]);
    const find = skippingDateFinder(dates);
    assert.equal(find(() => false)(2)?.value, "1");
    assert.equal(find((r) => r.value === "1")(2), undefined);
    assert.equal(find(() => false)(5), undefined);
    assert.equal(find(() => false)(0), undefined);
  });
});

describe("thrownText", () => {
  test("the message of an Error, String() of other values, and the prefix for values that are not an Error", () => {
    assert.equal(thrownText(new TypeError("boom")), "boom");
    assert.equal(thrownText("boom", "threw "), "threw boom");
    assert.equal(thrownText(null), "null");
  });
  test("the message of an Error that is not a string is converted to a string (0.33.5 put it in the issue as it was)", () => {
    const withMessage = (message: unknown) => Object.assign(new Error("x"), { message });
    assert.equal(thrownText(withMessage(Symbol("m"))), "Symbol(m)");
    assert.equal(thrownText(withMessage(42)), "42");
    assert.equal(thrownText(withMessage(undefined)), "undefined");
    assert.equal(thrownText(withMessage({ a: 1 })), "[object Object]");
    assert.equal(thrownText(withMessage(Object.create(null))), "an object that cannot be shown");
  });
  test("a value without a string form, or whose message or conversion throws, is shown by its type", () => {
    assert.equal(thrownText(Object.create(null), "threw "), "threw an object that cannot be shown");
    const bad = Object.defineProperty(new Error("x"), "message", {
      get: () => {
        throw new Error("no");
      },
    });
    assert.equal(thrownText(bad), "an object that cannot be shown");
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    assert.equal(thrownText(proxy), "an object that cannot be shown");
    const revocableFunction = Proxy.revocable(() => 0, {});
    revocableFunction.revoke();
    assert.equal(thrownText(revocableFunction.proxy), "a function that cannot be shown");
    assert.equal(thrownText(Symbol("s")), "Symbol(s)");
  });
});
