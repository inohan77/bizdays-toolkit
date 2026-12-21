// With holiday providers into which failures are injected, checks that the results of judgement, diagnostics and
// combination are as documented (the sections of docs/guide.ja.md on the outside of the supported years,
// unconfirmed holidays, errors and option diagnostics, and of docs/providers.ja.md on the provider contract and
// the handling of mistakes) (docs/development-log.md, 0.30.6).
// A provider that breaks the contract of the same result for the same year (it throws after its data passed the
// check, or returns other holidays on each call) has results that are not defined (decisions.md #24); only that
// the diagnostics do not throw is checked for it (the last test; decisions.md #30).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import {
  addDays,
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  isBizdaysError,
  type CalendarOptions,
} from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import {
  DAY_BEFORE,
  DAY_IN_INJECTED_YEAR,
  HOLIDAY_AFTER,
  HOLIDAY_IN_INJECTED_YEAR,
  INJECTED_YEAR,
  invalidDataInYear,
  throwingInYear,
  unconfirmedInYear,
  type InvalidData,
} from "./support/faulty.ts";
import { random } from "./support/catalog.ts";
import { SHORT_DAYS, SHORT_PROVIDER, testProvider } from "./support/provider.ts";
import { diagnoseOptions } from "./support/sites.ts";
import { flagEnv } from "./support/env.ts";
import { withoutStackTraces } from "./support/stack.ts";

/** f throws an error with the code */
const throwsCode = (f: () => unknown, code: string, context: string): void => {
  assert.throws(
    f,
    (e: unknown) => isBizdaysError(e) && e.code === code,
    `${context}: ${code} を投げない`,
  );
};

const KINDS: readonly InvalidData[] = ["format", "duplicate", "type", "hole"];

const strictCalendar = () =>
  createCalendar({
    holidayProvider: unconfirmedInYear(INJECTED_YEAR),
    closedWeekdays: [0, 6],
    unconfirmedHolidayPolicy: "throw",
  });

const plainCalendar = (holidayPolicy: "closed" | "open" = "closed") =>
  createCalendar({ holidayProvider: SHORT_PROVIDER, closedWeekdays: [0, 6], holidayPolicy });

/** The error thrown by the provider is rethrown as it is (an injected error without a code) */
const isInjected = (e: unknown): boolean =>
  e instanceof RangeError &&
  e.message === `injected failure for ${INJECTED_YEAR}` &&
  (e as { code?: unknown }).code === undefined;

// One test per promise checked; the kinds of injection (3 kinds of wrong data, an unconfirmed year in the
// middle, throwing in a given year) are looped inside.
// Failed combinations are collected as "injection: what is checked: message" and reported together (not
// stopping at the first)

interface Case {
  readonly injection: string;
  readonly check: string;
  readonly run: () => void;
}
/** Runs every combination and collects the failures (0 combinations tried fails: not an empty run) */
function runCases(cases: readonly Case[]): void {
  assert.ok(cases.length > 0, "試した組み合わせが 0 件");
  assert.deepEqual(failuresOf(cases), []);
}

/** The cases that throw, as "injection: check: message" (only the message of what was thrown is read, not its stack) */
function failuresOf(cases: readonly Case[]): string[] {
  const failures: string[] = [];
  for (const c of cases) {
    try {
      c.run();
    } catch (error) {
      failures.push(
        `${c.injection}: ${c.check}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return failures;
}

/** The injected providers (kind name → provider) */
const INJECTIONS: readonly (readonly [string, NonNullable<CalendarOptions["holidayProvider"]>])[] =
  [
    ...KINDS.map(
      (kind) => [`不正なデータ: ${kind}`, invalidDataInYear(INJECTED_YEAR, kind)] as const,
    ),
    ["途中の年を未確定", unconfirmedInYear(INJECTED_YEAR)],
    ["特定の年で例外を投げる", throwingInYear(INJECTED_YEAR)],
  ];

test("約束: 作成は通る（どの注入でも、営業日カレンダー・スケジュール・スケジュールから作るカレンダー・合成の作成は、使う年を判定するまで投げない）", () => {
  runCases(
    INJECTIONS.map(([injection, provider]) => ({
      injection,
      check: "作成",
      run: () => {
        const calendar = createCalendar({ holidayProvider: provider, closedWeekdays: [0, 6] });
        const schedule = createSchedule({
          holidayProvider: provider,
          weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
          holidayPolicy: { value: "closed" },
        });
        createCalendarFromSchedule(schedule, (v) => v === "open");
        combineCalendars([calendar, createCalendar({ closedWeekdays: [0, 6] })], { open: "all" });
      },
    })),
  );
});

test("約束: 使った年だけ投げる（判定は、注入した年を使う判定だけが投げ、ほかの年は投げない）", () => {
  runCases([
    ...KINDS.map((kind) => ({
      injection: `不正なデータ: ${kind}`,
      check: `判定: 作成は通り、使った年の判定だけが invalid-provider-data になる`,
      run: () => {
        const provider = invalidDataInYear(INJECTED_YEAR, kind);
        // Creation examines only the years used (invalid-provider-data in the table of option diagnostics)
        const calendar = createCalendar({ holidayProvider: provider, closedWeekdays: [0, 6] });
        assert.equal(calendar.isBusinessDay(DAY_BEFORE), true);
        throwsCode(
          () => calendar.isBusinessDay(DAY_IN_INJECTED_YEAR),
          "invalid-provider-data",
          "isBusinessDay",
        );
        throwsCode(
          () => calendar.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR),
          "invalid-provider-data",
          "dayInfoOn",
        );
        // Once a search enters the injected year, it uses that year
        throwsCode(
          () => calendar.addBusinessDays("2025-12-30", 5),
          "invalid-provider-data",
          "addBusinessDays",
        );
      },
    })),
    {
      injection: "途中の年を未確定",
      check:
        '判定: 既定では予測をそのまま使い、"throw" では未確定の祝日を引いた判定だけが unconfirmed-holiday',
      run: () => {
        const provider = unconfirmedInYear(INJECTED_YEAR);
        const accept = createCalendar({ holidayProvider: provider, closedWeekdays: [0, 6] });
        assert.equal(accept.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR), false);
        assert.equal(accept.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR).reason, "holiday");

        const strict = createCalendar({
          holidayProvider: provider,
          closedWeekdays: [0, 6],
          unconfirmedHolidayPolicy: "throw",
        });
        throwsCode(
          () => strict.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "isBusinessDay",
        );
        // The days a search passes on the way are part of "a judgement that looked it up" too
        throwsCode(
          () => strict.addBusinessDays("2026-05-01", 1),
          "unconfirmed-holiday",
          "addBusinessDays",
        );
        // A holiday of a confirmed year does not throw
        assert.equal(strict.isBusinessDay(HOLIDAY_AFTER), false);
        // The list does not throw (the way out for listing the affected days after catching the error)
        assert.ok(strict.holidaysInYear(INJECTED_YEAR).every((h) => h.confirmed === false));
        assert.ok(strict.holidaysBetween("2026-01-01", "2026-12-31").length > 0);
      },
    },
    {
      injection: "途中の年を未確定",
      check:
        '判定: "ignore" で祝日に依存しない設定は、判定・第 n 営業日の数え方・探索で投げず、dayInfoOn は投げる',
      run: () => {
        // Options with an nth-business-day rule are included too (the business days of the counting basis do
        // not depend on holidays either)
        for (const rules of [
          [],
          [{ businessDayOfMonth: 1 }],
          [{ businessDayOfWeek: -1, weekStart: 1 }],
        ]) {
          const options = {
            holidayProvider: unconfirmedInYear(INJECTED_YEAR),
            closedWeekdays: [0, 6],
            holidayPolicy: "ignore",
            closedRecurringRules: rules,
            unconfirmedHolidayPolicy: "throw",
          } as CalendarOptions;
          const strict = createCalendar(options);
          const plain = createCalendar({
            ...options,
            unconfirmedHolidayPolicy: "accept",
          } as CalendarOptions);
          const context = JSON.stringify(rules);
          // The result equals options that do not care about unconfirmed holidays (accept), and nothing throws
          assert.equal(
            strict.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
            plain.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
            context,
          );
          assert.equal(
            strict.addBusinessDays("2026-05-01", 3),
            plain.addBusinessDays("2026-05-01", 3),
            context,
          );
          assert.equal(
            strict.nextBusinessDay("2026-05-02"),
            plain.nextBusinessDay("2026-05-02"),
            context,
          );
          assert.deepEqual(
            strict.businessDatesBetween("2026-05-01", "2026-05-31"),
            plain.businessDatesBetween("2026-05-01", "2026-05-31"),
            context,
          );
          // The information of that day carries `holiday`, so it throws
          throwsCode(
            () => strict.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR),
            "unconfirmed-holiday",
            `dayInfoOn ${context}`,
          );
          throwsCode(
            () => strict.daysBetween("2026-05-01", "2026-05-31"),
            "unconfirmed-holiday",
            `daysBetween ${context}`,
          );
        }
        // The same for a schedule
        const schedule = createSchedule({
          holidayProvider: unconfirmedInYear(INJECTED_YEAR),
          weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
          holidayPolicy: "ignore",
          unconfirmedHolidayPolicy: "throw",
        });
        assert.equal(schedule.valueOn(HOLIDAY_IN_INJECTED_YEAR), "open");
        throwsCode(
          () => schedule.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "schedule dayInfoOn",
        );
      },
    },
    {
      injection: "途中の年を未確定",
      check:
        '判定: "ignore" でも祝日の上で先に判定する規則（"over-holiday"）があれば、結果が祝日に依存するので投げる',
      run: () => {
        const strict = createCalendar({
          holidayProvider: unconfirmedInYear(INJECTED_YEAR),
          closedWeekdays: [0, 6],
          holidayPolicy: "ignore",
          closedRecurringRules: [{ weekday: 1, holidayOverlapPolicy: "over-holiday" }],
          openRecurringRules: [{ weekday: 1 }],
          unconfirmedHolidayPolicy: "throw",
        });
        // 2026-05-04 is a holiday Monday. On a holiday the closing rule comes first, otherwise the opening rule,
        // so the holiday changes the result
        throwsCode(
          () => strict.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "over-holiday",
        );
      },
    },
    {
      injection: "途中の年を未確定",
      check:
        '判定（スケジュールから作ったカレンダー）: "ignore" で結果が祝日に依存しなければ投げず、dayInfoOn は投げる',
      run: () => {
        const schedule = createSchedule({
          holidayProvider: unconfirmedInYear(INJECTED_YEAR),
          weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
          holidayPolicy: "ignore",
          // An nth-business-day rule of a schedule requires the calendar used as counting basis (`calendar`)
          // (a schedule's values are not business days or closed days, so no default basis can be built;
          // without calendar it is invalid-option). Only the rules of calendars go through the default basis
          // (createBasis), which the test of the "ignore" calendar (with an nth-business-day rule) checks
          recurringRules: [{ businessDayOfMonth: 1, value: "closed", calendar: plainCalendar() }],
          unconfirmedHolidayPolicy: "throw",
        });
        const calendar = createCalendarFromSchedule(schedule, (v) => v === "open");
        assert.equal(calendar.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR), true);
        assert.equal(calendar.addBusinessDays("2026-05-01", 1), "2026-05-04");
        throwsCode(
          () => calendar.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "fromSchedule dayInfoOn",
        );
        throwsCode(
          () => calendar.daysBetween("2026-05-01", "2026-05-31"),
          "unconfirmed-holiday",
          "fromSchedule daysBetween",
        );
        // Options that are not "ignore" throw in the business-day judgement too
        const strict = createCalendarFromSchedule(
          createSchedule({
            holidayProvider: unconfirmedInYear(INJECTED_YEAR),
            weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
            holidayPolicy: { value: "closed" },
            unconfirmedHolidayPolicy: "throw",
          }),
          (v) => v === "open",
        );
        throwsCode(
          () => strict.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "fromSchedule（closed）",
        );
      },
    },
    {
      injection: "途中の年を未確定",
      check: "判定（スケジュール）: unconfirmedHolidayPolicy はスケジュールにも効く",
      run: () => {
        const schedule = createSchedule({
          holidayProvider: unconfirmedInYear(INJECTED_YEAR),
          weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
          holidayPolicy: { value: "holiday" },
          unconfirmedHolidayPolicy: "throw",
        });
        throwsCode(
          () => schedule.valueOn(HOLIDAY_IN_INJECTED_YEAR),
          "unconfirmed-holiday",
          "valueOn",
        );
        assert.equal(schedule.valueOn(HOLIDAY_AFTER), "holiday");
      },
    },
    {
      injection: "特定の年で例外を投げる",
      check: "判定・合成: その年を使う判定は、提供元の例外を包まずにそのまま投げる",
      run: () => {
        const calendar = createCalendar({
          holidayProvider: throwingInYear(INJECTED_YEAR),
          closedWeekdays: [0, 6],
        });
        assert.equal(calendar.isBusinessDay(DAY_BEFORE), true);
        assert.throws(() => calendar.isBusinessDay(DAY_IN_INJECTED_YEAR), isInjected);
        assert.throws(() => calendar.addBusinessDays("2025-12-30", 5), isInjected);
        for (const open of ["all", "any"] as const)
          assert.throws(
            () =>
              combineCalendars([calendar, plainCalendar()], { open }).isBusinessDay(
                DAY_IN_INJECTED_YEAR,
              ),
            isInjected,
          );
      },
    },
  ]);
});

test("約束: 診断は全年を調べる（診断は例外を投げず、提供元の誤りを error で返し、未確定の祝日はそのまま使う）", () => {
  runCases([
    ...KINDS.map((kind) => ({
      injection: `不正なデータ: ${kind}`,
      check: `診断: 対応年のすべての年を調べて error の invalid-provider-data を返す`,
      run: () => {
        const provider = invalidDataInYear(INJECTED_YEAR, kind);
        for (const list of [
          diagnoseCalendar({
            holidayProvider: provider,
            closedRecurringRules: [{ dayAfterHoliday: true }],
          }),
          diagnoseSchedule({
            holidayProvider: provider,
            weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
            holidayPolicy: { value: "holiday" },
          }),
        ])
          assert.ok(
            list.some((d) => d.severity === "error" && d.code === "invalid-provider-data"),
            JSON.stringify(list),
          );
      },
    })),
    {
      injection: "途中の年を未確定",
      check: '診断: 未確定の祝日はそのまま使って調べ、"throw" でも報告しない',
      run: () => {
        for (const list of [
          diagnoseCalendar({
            holidayProvider: unconfirmedInYear(INJECTED_YEAR),
            unconfirmedHolidayPolicy: "throw",
            closedRecurringRules: [{ dayAfterHoliday: true }],
          }),
          diagnoseSchedule({
            holidayProvider: unconfirmedInYear(INJECTED_YEAR),
            weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
            holidayPolicy: { value: "holiday" },
            unconfirmedHolidayPolicy: "throw",
          }),
        ]) {
          assert.ok(!list.some((d) => d.severity === "error"), JSON.stringify(list));
          assert.ok(!list.some((d) => d.code === "unconfirmed-holiday"), JSON.stringify(list));
        }
      },
    },
    {
      injection: "特定の年で例外を投げる",
      check:
        "診断: どの設定でも error の invalid-provider-data を返し、例外を祝日なしとして受け止めたまま error のない結果を返さない",
      run: () => {
        // Combinations of the year that throws (the first, a middle and the last supported year) with catalog
        // options (built as in the diagnostics property tests)
        let checked = 0;
        for (const year of [2025, 2026, 2027]) {
          const rand = random(20261103 + year);
          for (let run = 0; run < 40; run++) {
            const options = {
              ...diagnoseOptions(rand, "short"),
              holidayProvider: throwingInYear(year),
            };
            const list = diagnoseCalendar(options);
            assert.ok(
              list.some(
                (d) =>
                  d.severity === "error" &&
                  d.code === "invalid-provider-data" &&
                  d.message.includes("injected failure"),
              ),
              `year=${year} run=${run}: ${JSON.stringify(list.map((d) => [d.severity, d.code]))}`,
            );
            checked++;
          }
        }
        assert.equal(checked, 120);
      },
    },
  ]);
});

test("約束: 合成は投げる側に従う（合成したカレンダーは、どれかのカレンダーが投げる日に投げる）", () => {
  runCases([
    {
      injection: "途中の年を未確定",
      check: "合成: 投げるカレンダーが先でも後でも、合成したカレンダーも投げる",
      run: () => {
        // Placed second, a day whose result the first calendar decides is chosen (closed with "all", open with
        // "any"). Up to 0.30.8 the later calendar was not judged
        for (const [open, other] of [
          ["all", () => plainCalendar("closed")],
          ["any", () => plainCalendar("open")],
        ] as const) {
          for (const order of ["strict-first", "strict-last"] as const) {
            const calendars =
              order === "strict-first" ? [strictCalendar(), other()] : [other(), strictCalendar()];
            const combined = combineCalendars(calendars, { open });
            const label = `合成（${open}・${order}）`;
            throwsCode(
              () => combined.isBusinessDay(HOLIDAY_IN_INJECTED_YEAR),
              "unconfirmed-holiday",
              label,
            );
            throwsCode(
              () => combined.dayInfoOn(HOLIDAY_IN_INJECTED_YEAR),
              "unconfirmed-holiday",
              `${label} dayInfoOn`,
            );
            // A search judges every calendar on the days it passes too (going back from the day before, the
            // first day passed is the predicted holiday)
            throwsCode(
              () => combined.previousBusinessDay(addDays(HOLIDAY_IN_INJECTED_YEAR, 1)),
              "unconfirmed-holiday",
              `${label} previousBusinessDay`,
            );
            assert.equal(combined.isBusinessDay(DAY_BEFORE), true, label);
          }
        }
      },
    },
    ...KINDS.map((kind) => ({
      injection: `不正なデータ: ${kind}`,
      check: `合成: 投げるカレンダーが先なら、合成したカレンダーも invalid-provider-data を投げる`,
      run: () => {
        const bad = createCalendar({
          holidayProvider: invalidDataInYear(INJECTED_YEAR, kind),
          closedWeekdays: [0, 6],
        });
        for (const open of ["all", "any"] as const) {
          const combined = combineCalendars([bad, plainCalendar()], { open });
          throwsCode(
            () => combined.isBusinessDay(DAY_IN_INJECTED_YEAR),
            "invalid-provider-data",
            `合成（${open}）`,
          );
          assert.equal(combined.isBusinessDay(DAY_BEFORE), true);
        }
      },
    })),
  ]);
});

/**
 * The number of options of the test that diagnostics and judgement agree (diagnostics take time, so 12 in pnpm
 * check; the full 150 run with CONSISTENCY_FULL=1 in the diagnose-consistency job of CI)
 */
const CONSISTENCY_RUNS = flagEnv("CONSISTENCY_FULL") ? 150 : 12;

test('診断と判定の一致（オラクル）: 診断が unconfirmedHolidayPolicy を redundant と出した設定は、"throw" を "accept" に変えても全日の判定（例外の有無を含む）が変わらない', () => {
  // Catalog options (the context without shapes that depend on holidays) built with holiday handling "ignore"
  // and a provider that has an unconfirmed year. With and without "over-holiday" / "after-holiday" rules, both
  // options reported as redundant and options not reported occur
  const rand = random(20261104);
  const days = SHORT_DAYS;
  const outcome = (calendar: ReturnType<typeof createCalendar>, day: string): string => {
    try {
      return String(calendar.isBusinessDay(day));
    } catch (e) {
      return `throw:${isBizdaysError(e) ? e.code : String(e)}`;
    }
  };
  /**
   * Counts per group: the diagnostics result (reported as redundant or not), failed creation, all days compared,
   * and options with a difference
   */
  const groups = {
    redundant: { configs: 0, failed: 0, compared: 0, differed: 0 },
    other: { configs: 0, failed: 0, compared: 0, differed: 0 },
  };
  for (let run = 0; run < CONSISTENCY_RUNS; run++) {
    const options = {
      ...diagnoseOptions(rand, "none"),
      holidayProvider: unconfirmedInYear(INJECTED_YEAR),
      holidayPolicy: "ignore",
      unconfirmedHolidayPolicy: "throw",
    } as CalendarOptions;
    const flagged = diagnoseCalendar(options).some(
      (d) => d.code === "redundant" && d.path === "unconfirmedHolidayPolicy",
    );
    const group = flagged ? groups.redundant : groups.other;
    group.configs++;
    let strict: ReturnType<typeof createCalendar>;
    let plain: ReturnType<typeof createCalendar>;
    try {
      strict = createCalendar(options);
      plain = createCalendar({
        ...options,
        unconfirmedHolidayPolicy: "accept",
      } as CalendarOptions);
    } catch {
      group.failed++;
      continue;
    }
    group.compared++;
    const context = `run=${run} ${JSON.stringify({ ...options, holidayProvider: "UNCONFIRMED-2026" })}`;
    if (days.some((day) => outcome(strict, day) !== outcome(plain, day))) group.differed++;
    // Options reported as redundant are the same on every day (options not reported may differ and are only
    // counted)
    if (flagged)
      for (const day of days)
        assert.equal(outcome(strict, day), outcome(plain, day), `${context} ${day}`);
  }
  const line = (g: (typeof groups)["redundant"]) =>
    `${g.configs} 件（全日を比べた ${g.compared} 件・作成に失敗した ${g.failed} 件・違いのあった ${g.differed} 件）`;
  console.log(
    `# redundant と出た設定 ${line(groups.redundant)}、出なかった設定 ${line(groups.other)}`,
  );
  // Both groups have at least one options whose days were all compared (not an empty run)
  assert.ok(
    groups.redundant.compared > 0 && groups.other.compared > 0,
    `比べた設定が足りない（空振り）: ${JSON.stringify(groups)}`,
  );
});

/**
 * A provider that breaks the contract of decisions.md #24: "after" returns valid data on the first call of each
 * year and throws on the later ones; "vary" returns other holidays (another date, another kind, unconfirmed after
 * 2030) on every second call. Every fourth year has a run of 20 holidays in July (for the moves of "after-holiday").
 */
const breakingProvider = (mode: "after" | "vary", from = 2000, to = 2050) => {
  const calls = new Map<number, number>();
  return testProvider({
    id: "BREAKS",
    timeZone: "UTC",
    dataVersion: "1",
    supportedYears: { from, to },
    holidaysInYear(year: number) {
      const n = (calls.get(year) ?? 0) + 1;
      calls.set(year, n);
      if (mode === "after" && n > 1) throw new RangeError(`later call for ${year}`);
      const other = mode === "vary" && n % 2 === 0;
      const list = [
        {
          date: `${year}-05-0${other ? 6 : 4}`,
          name: "H",
          kind: other ? "special" : "regular",
          confirmed: !(other && year > 2030),
        },
      ];
      if (year % 4 === 0)
        for (let d = 10; d < 30; d++)
          list.push({
            date: `${year}-07-${d}`,
            name: "R",
            kind: "regular",
            confirmed: true,
          });
      return list;
    },
  });
};

test("約束: 契約を破る提供元でも、診断は例外を投げない（データの検査の後に投げる・呼ぶたびに違う祝日を返す。24 番・30 番）", () => {
  const ruleSets: readonly Record<string, unknown>[][] = [
    [{ holiday: true }],
    [{ dayAfterHoliday: true }],
    [{ dayBeforeHoliday: true, kinds: ["special"] }],
    [{ weekday: 1, holidayOverlapPolicy: "after-holiday" }],
    [{ dayOfMonth: 4, holidayOverlapPolicy: "over-holiday" }],
    [{ businessDayOfMonth: [1, -1] }],
    [{ businessDayOfWeek: 2, weekStart: 1 }],
  ];
  const cases: Case[] = [];
  for (const mode of ["after", "vary"] as const)
    for (const policy of ["throw", "ignore"] as const)
      for (const rules of ruleSets) {
        const injection = `${mode} ${policy} ${JSON.stringify(rules)}`;
        cases.push({
          injection,
          check: "diagnoseCalendar",
          run: () => {
            diagnoseCalendar({
              holidayProvider: breakingProvider(mode),
              outOfRangePolicy: policy,
              unconfirmedHolidayPolicy: "throw",
              closedWeekdays: [0, 6],
              closedRecurringRules: rules,
              closedDates: ["2026-05-04", { from: "1990-01-01", to: "1990-01-10" }],
            } as never);
          },
        });
        cases.push({
          injection,
          check: "diagnoseSchedule",
          run: () => {
            const basis = createCalendar({
              holidayProvider: breakingProvider(mode, 2010, 2040) as never,
              outOfRangePolicy: policy,
              closedWeekdays: [0, 6],
            });
            diagnoseSchedule({
              timeZone: "UTC",
              holidayProvider: breakingProvider(mode),
              outOfRangePolicy: policy,
              weekdayValues: [0, 1, 1, 1, 1, 1, 0],
              recurringRules: rules.map((r) => ({
                ...r,
                value: 1,
                ...("businessDayOfMonth" in r || "businessDayOfWeek" in r
                  ? { calendar: basis }
                  : {}),
              })),
              dates: [{ date: "2026-05-04", value: 2 }],
              annualDates: [{ date: "05-04", value: 2 }],
            } as never);
          },
        });
      }
  // The breaking provider throws at every later call and the diagnostics catch it: no stack is recorded during the
  // runs (the stack of a failing assertion is kept: the comparison is made outside)
  assert.ok(cases.length > 0, "試した組み合わせが 0 件");
  assert.deepEqual(
    withoutStackTraces(() => failuresOf(cases)),
    [],
  );
});

/** What f throws (undefined when it returns) */
const caught = (f: () => unknown): unknown => {
  try {
    f();
    return undefined;
  } catch (e) {
    return e;
  }
};

/**
 * A provider of UTC with a holiday on January 1 of each year (implementation overridable). Written as an object
 * literal (not testProvider), as the tests rewrite its members after a calendar is made
 */
const plainProvider = (
  id: string,
  from: number,
  to: number,
  extra: Record<string, unknown> = {},
) => ({
  id,
  timeZone: "UTC",
  language: "en",
  dataVersion: "1",
  supportedYears: { from, to },
  holidaysInYear: (y: number) => [
    { date: `${y}-01-01`, name: "N", kind: "regular", confirmed: true },
  ],
  ...extra,
});

test("提供元のメンバーは作成時に 1 回だけ読む: 作成の後で supportedYears・confirmedThrough・id を書き換えても、判定とメッセージは変わらない（0.34.0）", () => {
  const p = plainProvider("G", 2000, 2030, { confirmedThrough: 2027 });
  const calendar = createCalendar({ holidayProvider: p });
  throwsCode(() => calendar.isBusinessDay("2031-06-02"), "out-of-range", "作成時の対応年");
  p.supportedYears = { from: 2000, to: 2040 };
  p.id = "H";
  throwsCode(() => calendar.isBusinessDay("2031-06-02"), "out-of-range", "書き換えの後");
  assert.throws(
    () => calendar.isBusinessDay("2031-06-02"),
    /Holidays for G are supported for 2000-2030/,
  );
  // The provider object given is what the calendar shows (the same object, not a copy)
  assert.equal(calendar.providers[0], p);
});

test("同じ年に 2 つの問題があるときは、対応年の外が先に決まる（どの提供元も呼ぶ前。提供元の順によらない。0.34.0）", () => {
  for (const how of ["bad", "throws"] as const)
    for (const first of [true, false]) {
      let calls = 0;
      const wrong = plainProvider("A", 2000, 2050, {
        holidaysInYear: () => {
          calls++;
          if (how === "throws") throw new Error("own failure");
          return [{ date: "bad" }];
        },
      });
      const narrow = plainProvider("B", 2000, 2029);
      const calendar = createCalendar({
        holidayProvider: first ? [wrong, narrow] : [narrow, wrong],
      });
      throwsCode(() => calendar.isBusinessDay("2030-06-03"), "out-of-range", `${how} ${first}`);
      assert.equal(calls, 0, `${how} ${first}: no provider is called`);
    }
});

test("データの誤りは提供元ごと・年ごとに覚えて、同じ年では提供元を呼ばずに作り直す。提供元が自分で投げた例外は覚えず、その提供元だけを呼び直す（0.34.0）", () => {
  let badCalls = 0;
  let flakyCalls = 0;
  let goodCalls = 0;
  const bad = plainProvider("BAD", 2000, 2050, {
    holidaysInYear: (y: number) =>
      ++badCalls === 1
        ? [{ date: "bad" }]
        : [{ date: `${y}-02-01`, name: "N", kind: "regular", confirmed: true }],
  });
  const calendar = createCalendar({ holidayProvider: bad });
  const first = caught(() => calendar.isBusinessDay("2026-03-02"));
  const second = caught(() => calendar.isBusinessDay("2026-03-02"));
  assert.ok(isBizdaysError(first) && first.code === "invalid-provider-data");
  assert.ok(isBizdaysError(second) && second.code === "invalid-provider-data");
  assert.notEqual(first, second, "created again");
  assert.equal((first as Error).message, (second as Error).message);
  assert.equal(badCalls, 1, "a provider whose data was invalid is not called again for the year");
  // A provider that throws once is called again; the provider read before it is not
  const good = plainProvider("OK", 2000, 2050, { holidaysInYear: () => (goodCalls++, []) });
  const flaky = plainProvider("FLAKY", 2000, 2050, {
    holidaysInYear: () => {
      if (++flakyCalls === 1) throw new Error("busy");
      return [];
    },
  });
  const both = createCalendar({ holidayProvider: [good, flaky] });
  assert.throws(() => both.isBusinessDay("2026-03-02"), /busy/);
  assert.equal(both.isBusinessDay("2026-03-02"), true);
  assert.deepEqual([goodCalls, flakyCalls], [1, 2]);
});

test("提供元が返したデータを読むときに投げても、診断は例外を投げず invalid-provider-data を返す。判定では例外がそのまま伝わる（0.34.0）", () => {
  const good = (y: number) => ({
    date: `${y}-01-01`,
    name: "N",
    kind: "regular",
    confirmed: true,
  });
  const cases: Record<string, (y: number) => unknown> = {
    getter: (y) => [
      Object.defineProperty({ ...good(y) }, "date", {
        get() {
          throw new Error("getter");
        },
        enumerable: true,
      }),
    ],
    proxy: () =>
      new Proxy([], {
        get(t, k) {
          if (k === "length") throw new Error("proxy");
          return Reflect.get(t, k);
        },
      }),
    call: () => {
      throw new Error("call");
    },
    "a string": () => {
      // eslint-disable-next-line no-throw-literal -- what a provider may do
      throw "thrown string";
    },
  };
  for (const [label, holidaysInYear] of Object.entries(cases)) {
    const p = plainProvider("P", 1955, 2099, { holidaysInYear });
    assert.throws(
      () => createCalendar({ holidayProvider: p }).isBusinessDay("2026-01-05"),
      (e: unknown) => !isBizdaysError(e),
      label,
    );
    const list = diagnoseCalendar({
      holidayProvider: p,
      closedWeekdays: [0, 6],
      closedRecurringRules: [{ weekday: 1, nth: [1] }, { holiday: true }],
    });
    assert.deepEqual(
      list.filter((d) => d.severity === "error").map((d) => [d.code, d.path]),
      [["invalid-provider-data", "holidayProvider"]],
      label,
    );
  }
});

test("提供元が投げた、このライブラリの code つきの例外（別の提供元に任せる提供元）は、診断では提供元の誤りとして報告する（0.34.0）", () => {
  // A provider of 1900-2200 that hands the year to a narrower provider: the inner provider's out-of-range comes out
  // of the outer provider's call
  const inner = plainProvider("IN", 2000, 2050);
  const outer = plainProvider("OUT", 1900, 2200, {
    holidaysInYear: (y: number) => createCalendar({ holidayProvider: inner }).holidaysInYear(y),
  });
  const list = diagnoseCalendar({
    holidayProvider: outer,
    closedRecurringRules: [{ holiday: true }],
  });
  const errors = list.filter((d) => d.severity === "error");
  assert.deepEqual(
    errors.map((d) => [d.code, d.path]),
    [["invalid-provider-data", "holidayProvider"]],
    JSON.stringify(list),
  );
});

test("呼び出し側のスタックが深い所で判定が失敗しても、作ったものに何も残らない: 後のふつうの判定は、新しく作ったものと同じ（冷えた子プロセスで、あふれの近くのすべての深さ。0.34.0）", () => {
  // A failure on a nearly used-up stack must not be remembered (decisions.md #24). It shows only while the
  // functions of the library are cold (V8 compiles a function at its first call, which needs stack), so each kind
  // runs in a new process, and the reference result is taken after the dive. Regular expressions stay interpreted
  // (compiling one near the stack limit aborts V8, an engine limit outside the library)
  const index = new URL("../src/index.ts", import.meta.url).href;
  const script = (make: string, judge: string): string => `
const lib = await import(${JSON.stringify(index)});
const h = (y) => ({ date: y + "-01-01", name: "n", kind: "regular", confirmed: true, names: { ja: "n" }, key: "new-year" });
const provider = { id: "P", timeZone: "UTC", language: "en", dataVersion: "1", supportedYears: { from: 2000, to: 2100 }, holidaysInYear: (y) => [h(y)] };
const make = () => { ${make} };
const show = (f) => { try { return JSON.stringify(f()); } catch (e) { return String(e && e.code) + " " + String(e && e.message); } };
const made = [];
let count = 0;
const dive = () => {
  try { dive(); } catch {}
  if (count >= 1500) return;
  count++;
  let o;
  try { o = make(); } catch { return; }
  show(() => ${judge});
  made.push(o);
};
dive();
const o = make();
const expected = show(() => ${judge});
const differ = [...new Set(made.map((o) => show(() => ${judge})).filter((r) => r !== expected))];
console.log(JSON.stringify({ judged: made.length, expected, differ }));
`;
  const kinds: [string, string, string][] = [
    [
      "calendar",
      "return lib.createCalendar({ holidayProvider: provider });",
      "o.isBusinessDay('2030-01-01')",
    ],
    [
      "schedule",
      "return lib.createSchedule({ holidayProvider: provider, weekdayValues: [1, 1, 1, 1, 1, 1, 1], holidayPolicy: { value: 0 } });",
      "o.valueOn('2030-01-01')",
    ],
    [
      "combined",
      "return lib.combineCalendars([lib.createCalendar({ holidayProvider: provider }), lib.createCalendar({ timeZone: 'UTC' })], { open: 'all' });",
      "o.isBusinessDay('2030-01-01')",
    ],
    [
      "from a schedule",
      "return lib.createCalendarFromSchedule(lib.createSchedule({ holidayProvider: provider, weekdayValues: [1, 1, 1, 1, 1, 1, 1], holidayPolicy: { value: 0 } }), (v) => v === 1);",
      "o.isBusinessDay('2030-01-01')",
    ],
    [
      "basis",
      "return lib.createSchedule({ timeZone: 'UTC', weekdayValues: ['a', 'a', 'a', 'a', 'a', 'a', 'a'], recurringRules: [{ businessDayOfMonth: 1, calendar: lib.createCalendar({ holidayProvider: provider }), value: 'b' }] });",
      "o.valueOn('2030-01-02')",
    ],
  ];
  for (const [label, make, judge] of kinds) {
    const out = execFileSync(
      process.execPath,
      ["--no-regexp-tier-up", "--input-type=module", "-e", script(make, judge)],
      { encoding: "utf8" },
    );
    const result = JSON.parse(out.trim().split("\n").pop()!) as {
      judged: number;
      expected: string;
      differ: string[];
    };
    assert.ok(result.judged > 500, `${label}: ${out}`);
    assert.deepEqual(result.differ, [], `${label}: expected ${result.expected}`);
  }
});

test("規則の calendar と合成の構成カレンダーにスケジュールを渡すと、作成と診断で止まる（このライブラリが作ったものでも、カレンダーでなければ受けない。0.34.0）", () => {
  const calendar = createCalendar({ closedWeekdays: [0, 6] });
  const schedule = createSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0] });
  throwsCode(
    () => combineCalendars([calendar, schedule as never], { open: "all" }),
    "invalid-argument",
    "合成",
  );
  const options = {
    weekdayValues: ["a", "a", "a", "a", "a", "a", "a"],
    recurringRules: [{ businessDayOfMonth: 1, calendar: schedule as never, value: "b" }],
  };
  throwsCode(() => createSchedule(options as never), "invalid-option", "規則の calendar");
  assert.deepEqual(
    diagnoseSchedule(options)
      .filter((d) => d.severity === "error")
      .map((d) => [d.code, d.path]),
    [["invalid-option", "recurringRules[0].calendar"]],
  );
  // The other way round (a calendar for createCalendarFromSchedule) stops too
  throwsCode(
    () => createCalendarFromSchedule(calendar as never, () => true),
    "invalid-argument",
    "createCalendarFromSchedule",
  );
});

test("提供元の holidaysInYear も作成時に 1 回だけ読む: 作成の後で差し替えても効かず、関数でない値にしても判定は変わらない（0.34.0）", () => {
  const p = plainProvider("P", 2000, 2050);
  const calendar = createCalendar({ holidayProvider: p });
  assert.equal(calendar.isBusinessDay("2030-01-01"), false);
  p.holidaysInYear = () => [];
  assert.equal(
    calendar.isBusinessDay("2031-01-01"),
    false,
    "the function read at creation is used",
  );
  (p as { holidaysInYear: unknown }).holidaysInYear = 5;
  assert.equal(calendar.isBusinessDay("2032-01-01"), false);
  // `this` is the provider (a provider written as a class)
  class Provider {
    readonly id = "C";
    readonly timeZone = "UTC";
    readonly language = "en";
    readonly dataVersion = "1";
    readonly supportedYears = { from: 2000, to: 2050 };
    readonly day = "05-01";
    holidaysInYear(y: number) {
      return [{ date: `${y}-${this.day}`, name: "n", kind: "regular", confirmed: true }];
    }
  }
  assert.equal(
    createCalendar({ holidayProvider: new Provider() }).isBusinessDay("2030-05-01"),
    false,
  );
});

test("名前（names）の誤りは、確かめが実行環境の Intl に頼るので覚えず、次の判定で提供元を呼び直す（0.34.0）", () => {
  let calls = 0;
  const p = plainProvider("P", 2000, 2050, {
    holidaysInYear: (y: number) => (
      calls++,
      [
        {
          date: `${y}-01-01`,
          name: "n",
          kind: "regular",
          confirmed: true,
          names: { "not a tag": "n" },
        },
      ]
    ),
  });
  const calendar = createCalendar({ holidayProvider: p });
  for (let i = 0; i < 2; i++)
    throwsCode(() => calendar.isBusinessDay("2030-01-02"), "invalid-provider-data", `${i}`);
  assert.equal(calls, 2);
  // Data invalid by itself (a date) is remembered: the provider is not called again for the year
  let dateCalls = 0;
  const q = plainProvider("Q", 2000, 2050, {
    holidaysInYear: () => (dateCalls++, [{ date: "bad" }]),
  });
  const other = createCalendar({ holidayProvider: q });
  for (let i = 0; i < 2; i++)
    throwsCode(() => other.isBusinessDay("2030-01-02"), "invalid-provider-data", `${i}`);
  assert.equal(dateCalls, 1);
});

test("提供元が中で使う別のカレンダーの invalid-provider-data は、外のカレンダーでは提供元が投げたもの: 外は覚えず、次の判定で外の提供元を呼び直す。中のカレンダーは自分の提供元の誤りを覚える（0.34.0）", () => {
  // The outer provider makes an inner calendar on each call; the inner provider returns invalid data once
  let innerCalls = 0;
  let outerCalls = 0;
  const inner = plainProvider("IN", 2000, 2050, {
    holidaysInYear: (y: number) =>
      ++innerCalls === 1
        ? [{ date: "bad" }]
        : [{ date: `${y}-01-01`, name: "n", kind: "regular", confirmed: true }],
  });
  const outer = plainProvider("OUT", 2000, 2050, {
    holidaysInYear: (y: number) => (
      outerCalls++,
      createCalendar({ holidayProvider: inner }).holidaysInYear(y)
    ),
  });
  const calendar = createCalendar({ holidayProvider: outer });
  throwsCode(() => calendar.isBusinessDay("2030-01-01"), "invalid-provider-data", "1 回目");
  assert.equal(calendar.isBusinessDay("2030-01-01"), false, "2 回目は判定できる");
  assert.equal(calendar.isBusinessDay("2030-01-01"), false, "3 回目");
  assert.equal(outerCalls, 2);
  // A provider that looks at the year before in a calendar of its own: the inner calendar remembers the invalid
  // data of its provider (not called again); the outer provider is called again each time
  let previousCalls = 0;
  let selfCalls = 0;
  const previous = plainProvider("PREV", 2000, 2050, {
    holidaysInYear: (y: number) => (
      previousCalls++,
      y === 2029
        ? [{ date: "bad" }]
        : [{ date: `${y}-01-01`, name: "n", kind: "regular", confirmed: true }]
    ),
  });
  const own = createCalendar({ holidayProvider: previous });
  const looking = plainProvider("P", 2000, 2050, {
    holidaysInYear: (y: number) => (selfCalls++, own.holidaysInYear(y - 1), []),
  });
  const outerCalendar = createCalendar({ holidayProvider: looking });
  for (let i = 0; i < 2; i++)
    throwsCode(() => outerCalendar.isBusinessDay("2030-06-03"), "invalid-provider-data", `${i}`);
  assert.deepEqual([selfCalls, previousCalls], [2, 1]);
});

/** Values without a string form: Object.create(null), an Error whose message throws, a revoked Proxy */
function unshowableValues(): unknown[] {
  const badMessage = Object.defineProperty(new Error("x"), "message", {
    get: () => {
      throw new Error("no");
    },
  });
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  return [Object.create(null), badMessage, proxy];
}

test("提供元が最初の読み込みで文字にできない値（Object.create(null)・message が投げる Error・取り消した Proxy）を投げても、診断は投げずに invalid-provider-data を返し、値は型で書く（0.34.0）", () => {
  for (const thrown of unshowableValues()) {
    const list = diagnoseCalendar({
      timeZone: "UTC",
      holidayProvider: testProvider({
        id: "THROWS",
        timeZone: "UTC",
        dataVersion: "1",
        supportedYears: { from: 2020, to: 2030 },
        holidaysInYear: () => {
          throw thrown;
        },
      }),
    });
    assert.deepEqual(
      list.map((d) => `${d.severity} ${d.code} ${d.path}`),
      ["error invalid-provider-data holidayProvider"],
    );
    assert.equal(list[0]!.message, "Holiday provider threw an object that cannot be shown");
  }
});

test("251 回目の呼び出しから文字にできない値を投げる提供元でも、診断は投げない（0.34.0。0.33.5 は例外が診断の外に出た）。0.36.0 から、1 回の診断は年ごとに 1 回だけ呼ぶので、その値に届かない", () => {
  for (const thrown of unshowableValues()) {
    let calls = 0;
    const list = diagnoseSchedule({
      timeZone: "UTC",
      weekdayValues: ["a", "b", "b", "b", "b", "b", "a"],
      holidayPolicy: { value: "h" },
      recurringRules: [{ weekday: 3, value: "d", holidayOverlapPolicy: "after-holiday" }],
      holidayProvider: testProvider({
        id: "LATER",
        timeZone: "UTC",
        dataVersion: "1",
        supportedYears: { from: 1900, to: 2200 },
        holidaysInYear: (year: number) => {
          // Until 0.35.1 the data check read fewer years than this and the rule diagnostics read them again, so the
          // throw came during the rule diagnostics (reported as invalid-provider-data, the value written by its type)
          if (++calls > 250) throw thrown;
          return [{ date: `${year}-01-01`, name: "n", kind: "regular", confirmed: true }];
        },
      }),
    });
    // The 145 years of the diagnostic range and the years next to it that the rules look at, once each
    assert.ok(calls <= 150, String(calls));
    assert.deepEqual(list, []);
  }
});

test("祝日の names・key と names の中身を 1 回ずつ読み、確かめた値を持つ（読むたびに値が変わっても、確かめていない値は入らない。0.34.0。0.33.5 は names を 3 回・key を 4 回・names の中身を 2 回読み、後から読んだ値を持った）", () => {
  const reads = { names: 0, key: 0, en: 0 };
  const names = new Proxy(
    { en: "E" },
    {
      get: (target, property, receiver) => {
        if (property !== "en") return Reflect.get(target, property, receiver);
        return ++reads.en === 1 ? "E" : 42;
      },
    },
  );
  const item = (year: number) => ({
    date: `${year}-01-01`,
    name: "n",
    kind: "k",
    confirmed: true,
    get names() {
      return ++reads.names === 1 ? names : { en: 42 };
    },
    get key() {
      return ++reads.key === 1 ? "first-key" : "NOT A KEY";
    },
  });
  const calendar = createCalendar({
    timeZone: "UTC",
    holidayProvider: testProvider({
      id: "CHANGING",
      timeZone: "UTC",
      // names.en is a name in another language than the provider's
      language: "ja",
      dataVersion: "1",
      supportedYears: { from: 2020, to: 2030 },
      // names may return a number: the provider breaks the contract on purpose
      holidaysInYear: (year: number) => [item(year)] as never,
    }),
  });
  const [holiday] = calendar.holidaysInYear(2025);
  assert.deepEqual(
    { names: holiday!.names, key: holiday!.key },
    { names: { en: "E" }, key: "first-key" },
  );
  assert.deepEqual(reads, { names: 1, key: 1, en: 1 });
});
