import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";
import {
  addDays,
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  toInstant,
  createSchedule,
  isBizdaysError,
  type Holiday,
  type HolidayInput,
  type HolidayProvider,
} from "../src/index.ts";
import { holidayRun, testProvider } from "./support/provider.ts";
import { jp } from "../src/jp/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";
import {
  diagnoseCalendar,
  diagnoseSchedule,
  migrateCalendarOptions,
} from "../src/diagnose/index.ts";
import { IssueCollector } from "../src/core/errors.ts";
import { compileCalendarOptions } from "../src/core/calendar.ts";

/** The calendar of Japan with the default options (bizdays-toolkit/jp has no functions of its own from 0.36.0) */
const jpCalendar = createCalendar({ holidayProvider: jp });

/** Checks that an error has a code and is an instance of the class of the table (classOf) */
function throwsCode(
  fn: () => unknown,
  code: string,
  cls: ErrorConstructor = RangeError,
  label = code,
): void {
  assert.throws(
    fn,
    (error: unknown) => {
      assert.ok(isBizdaysError(error), `${label}: expected a bizdays error, got ${String(error)}`);
      assert.equal(error.code, code, label);
      assert.ok(
        error instanceof cls,
        `${label}: expected ${cls.name}, got ${error.constructor.name}`,
      );
      return true;
    },
    `${label}: no exception`,
  );
}

/**
 * The table of error classes per code (docs/decisions.md #3 and the beginning of src/core/errors.ts). Only
 * invalid-input is a TypeError; every other code is a RangeError. Per code, both the path of a wrong argument
 * type and of a wrong value (when they exist) are made to throw
 */
const classOf = (code: string): ErrorConstructor =>
  code === "invalid-input" ? TypeError : RangeError;
const notAProvider = { id: "X" } as unknown as HolidayProvider;
const badDataProvider = testProvider({
  id: "BAD",
  timeZone: "Asia/Tokyo",
  dataVersion: "1",
  supportedYears: { from: 2026, to: 2026 },
  holidaysInYear: () => [{ date: "2026-13-01" } as unknown as Holiday],
}) as HolidayProvider;
const TRIGGERS: Readonly<Record<string, readonly (() => unknown)[]>> = {
  "invalid-date": [
    () => addDays("2026-13-01", 1),
    () => jpCalendar.isHoliday("2026/11/23"),
    () => toInstant(20261123 as unknown as string, "10:00", "UTC"),
  ],
  "invalid-month": [() => createCalendar().nthBusinessDayOfMonth("2026-13", 1)],
  "invalid-annual-date": [() => createCalendar({ closedAnnualDates: ["02-30"] })],
  "invalid-time": [
    () => jpCalendar.isHoliday("2026-11-23T25:00"),
    () => createCalendar().businessDayOnOrAfter("2026-10-10T10:00", { cutoff: "25:00" }),
  ],
  "invalid-input": [
    () => jpCalendar.isHoliday(20261123 as unknown as string),
    // A Temporal shape with a calendar other than ISO (the other path of an input of a kind that is not accepted)
    () => jpCalendar.isHoliday({ year: 2026, month: 11, day: 23, calendarId: "japanese" } as never),
    // A calendarId that is not a string (it used to fail where the message is built)
    () =>
      jpCalendar.isHoliday({ year: 2026, month: 11, day: 23, calendarId: Symbol("x") } as never),
  ],
  "invalid-time-zone": [() => createCalendar({ timeZone: "Asia/Nowhere" })],
  "invalid-range": [
    () => createCalendar({ closedDates: [{ from: "2026-12-31", to: "2026-12-01" }] }),
  ],
  "invalid-weekday": [() => createCalendar({ closedWeekdays: [7 as 0] })],
  "invalid-argument": [
    () => addDays("2026-01-01", 1.5),
    () => withSubstituteDays("x" as never, { directions: {}, kind: "s" }),
    () => withSubstituteDays([], null as never),
    () => migrateCalendarOptions(null as never),
    () => createCalendarFromSchedule({} as never, () => true),
    () => createCalendar().businessDayOnOrAfter("2026-10-10", { cutoff: "10:00" }),
  ],
  "invalid-option": [() => createCalendar({ searchDayLimit: 0 })],
  "time-zone-conflict": [
    () =>
      combineCalendars(
        [createCalendar({ timeZone: "Asia/Tokyo" }), createCalendar({ timeZone: "UTC" })],
        { open: "all" },
      ),
  ],
  "out-of-range": [
    () => jpCalendar.holidaysInYear(2100),
    // An instant beyond the range a Date can represent (±8.64e15 ms) (the year could not be read and Intl's
    // formatting failed)
    () => jpCalendar.isHoliday({ epochMilliseconds: 1e20 } as never),
    () => jpCalendar.isHoliday({ epochMilliseconds: -1e20 } as never),
  ],
  "unconfirmed-holiday": [
    () =>
      createCalendar({ holidayProvider: jp, unconfirmedHolidayPolicy: "throw" }).isBusinessDay(
        "2099-03-20",
      ),
  ],
  "invalid-provider": [() => createCalendar({ holidayProvider: notAProvider })],
  "invalid-provider-data": [
    () => createCalendar({ holidayProvider: badDataProvider }).isBusinessDay("2026-01-01"),
  ],
  "holiday-run-too-long": [
    // Holidays lasting 40 days from 2026-07-01. The rule day of July 1 cannot be moved to August 10, the day
    // after the run (test/lost-shift.test.ts)
    () =>
      createCalendar({
        holidayProvider: holidayRun(40),
        holidayPolicy: "open",
        closedRecurringRules: [
          { dayOfMonth: 1, months: [7], holidayOverlapPolicy: "after-holiday" },
        ],
      }).isBusinessDay("2026-08-10"),
  ],
  "no-business-day": [
    () =>
      createCalendar({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6], searchDayLimit: 10 }).nextBusinessDay(
        "2026-01-01",
      ),
  ],
  "no-closed-day": [() => createCalendar({ searchDayLimit: 10 }).nextClosedDay("2026-01-01")],
};

test("例外のクラスは code ごとの表のとおり（invalid-input だけが TypeError、ほかは RangeError）で、すべての code を確かめる", () => {
  // The codes checked are all of KnownErrorCode of src/core/errors.ts (a gap in the table fails).
  // Comments are removed before looking for the ";" that ends the type (a ";" inside a comment must not cut the
  // type short)
  const source = readFileSync(new URL("../src/core/errors.ts", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  const union = /export type KnownErrorCode =([\s\S]*?);/.exec(source)![1]!;
  const codes = [...union.matchAll(/\| "([a-z-]+)"/g)].map((m) => m[1]!);
  assert.deepEqual(Object.keys(TRIGGERS).sort(), [...codes].sort(), "表の code と KnownErrorCode");
  for (const [code, triggers] of Object.entries(TRIGGERS))
    triggers.forEach((fn, i) => throwsCode(fn, code, classOf(code), `${code} の ${i} 番目`));
});

test("曜日の番号の誤り: 曜日を受けるすべての項目で、要素の値の誤りは invalid-weekday（作成も診断も。decisions.md の 8 番）。空の配列・書き忘れは invalid-option", () => {
  // The position in the options at which a wrong value of each property is reported (the guide: messages contain
  // the position in the options)
  const paths: Record<string, string> = {
    closedWeekdays: "closedWeekdays[0]",
    weekday: "closedRecurringRules[0].weekday",
    weekStart: "closedRecurringRules[0].weekStart",
    weekdays: "closedRecurringRules[0].weekdays",
    skipWeekdays: "closedRecurringRules[0].skipWeekdays",
    sameAs: "holidayPolicy.sameAs",
  };
  // The properties that take weekdays, and options with the wrong value v written there (the rest is correct)
  const places: Record<
    string,
    (v: unknown) => [kind: "calendar" | "schedule", options: Record<string, unknown>]
  > = {
    closedWeekdays: (v) => ["calendar", { closedWeekdays: [v] }],
    weekday: (v) => ["calendar", { closedRecurringRules: [{ weekday: v }] }],
    weekStart: (v) => [
      "calendar",
      { closedRecurringRules: [{ businessDayOfWeek: 1, weekStart: v }] },
    ],
    weekdays: (v) => [
      "calendar",
      { holidayProvider: jp, closedRecurringRules: [{ holiday: true, weekdays: [v] }] },
    ],
    skipWeekdays: (v) => [
      "calendar",
      { holidayProvider: jp, closedRecurringRules: [{ dayAfterHoliday: true, skipWeekdays: [v] }] },
    ],
    sameAs: (v) => [
      "schedule",
      { weekdayValues: [1, 1, 1, 1, 1, 1, 1], holidayProvider: jp, holidayPolicy: { sameAs: v } },
    ],
  };
  // Comparison of the table with the source: the properties read where isWeekday checks a weekday equal the
  // properties of the table
  const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
  const sites = [read("../src/core/calendar.ts"), read("../src/core/schedule.ts")].flatMap(
    (text) => {
      const lines = text.split("\n");
      return lines.flatMap((line, i) => {
        const near = lines.slice(Math.max(0, i - 4), i + 1).join("\n");
        // Calls (isWeekday(...)) and the argument passed to checkSet (isWeekday,). The import line and the
        // definition are left out
        const call = /\bisWeekday\(/.test(line) && !/export const isWeekday/.test(line);
        const passed = line.trim() === "isWeekday," && /checkSet\(/.test(near);
        if (!call && !passed) return [];
        const hit = Object.keys(places).filter((k) => new RegExp(`\\b${k}\\b`).test(near));
        return [hit.length === 1 ? hit[0]! : `?${i + 1}: ${line.trim()}`];
      });
    },
  );
  assert.deepEqual(
    [...new Set(sites)].sort(),
    Object.keys(places).sort(),
    "isWeekday の箇所と表の項目",
  );
  const create = (kind: "calendar" | "schedule", o: Record<string, unknown>): void =>
    void (kind === "calendar" ? createCalendar(o as never) : createSchedule(o as never));
  const diagnose = (kind: "calendar" | "schedule", o: Record<string, unknown>) =>
    kind === "calendar" ? diagnoseCalendar(o as never) : diagnoseSchedule(o as never);
  for (const [place, build] of Object.entries(places)) {
    for (const v of [7, -1, 1.5, "1"]) {
      const [kind, options] = build(v);
      const label = `${place}: ${JSON.stringify(v)}`;
      assert.throws(
        () => create(kind, options),
        (e: unknown) =>
          e instanceof RangeError &&
          isBizdaysError(e) &&
          e.code === "invalid-weekday" &&
          e.message.startsWith(`${paths[place]}: `),
        label,
      );
      assert.deepEqual(
        diagnose(kind, options)
          .filter((d) => d.severity === "error")
          .map((d) => `${d.code} ${d.path}`),
        [`invalid-weekday ${paths[place]}`],
        label,
      );
    }
  }
  // What is not a wrong kind of value (an empty array, a missing required property) stays invalid-option
  for (const options of [
    { holidayProvider: jp, closedRecurringRules: [{ holiday: true, weekdays: [] }] },
    { holidayProvider: jp, closedRecurringRules: [{ dayAfterHoliday: true, skipWeekdays: [] }] },
    { closedRecurringRules: [{ businessDayOfWeek: 1 }] },
  ])
    assert.throws(
      () => createCalendar(options as never),
      (e: unknown) => isBizdaysError(e) && e.code === "invalid-option",
      JSON.stringify(options),
    );
});

test("設定の誤りのメッセージには、設定の中の位置が入る", () => {
  assert.throws(
    () => createCalendar({ closedDates: ["2026-12-01", "2026-12-32"] }),
    /closedDates\[1\]\.date/,
  );
  assert.throws(
    () =>
      createSchedule({
        weekdayValues: [0, 0, 0, 0, 0, 0, 0],
        dates: [{ date: "2026-01-01" } as never],
      }),
    /dates\[0\]: must have "value"/,
  );
});

test("isBizdaysError はほかの例外を区別する", () => {
  assert.equal(isBizdaysError(new RangeError("x")), false);
  assert.equal(isBizdaysError(Object.assign(new Error("x"), { code: "invalid-date" })), false);
  assert.equal(isBizdaysError("invalid-date"), false);
});

test("作ったあとに元の設定を書き換えても、結果は変わらない", () => {
  const weekly: [number, number, number, number, number, number, number] = [0, 1, 1, 1, 1, 1, 0];
  const closedDates = ["2026-10-14"];
  const holiday = { sameAs: 0 as const };
  const schedule = createSchedule({
    weekdayValues: weekly,
    holidayPolicy: holiday,
    holidayProvider: jp,
  });
  const calendar = createCalendar({ closedDates });

  weekly[3] = 99;
  closedDates.push("2026-10-15");
  (holiday as { sameAs: number }).sameAs = 3;

  assert.equal(schedule.valueOn("2026-10-14"), 1, "水曜の値は作った時点の 1 のまま");
  assert.equal(schedule.valueOn("2026-11-03"), 0, "祝日は作った時点の sameAs: 0（日曜）のまま");
  assert.equal(calendar.isBusinessDay("2026-10-15"), true, "あとから足した臨時休業日は効かない");
  assert.equal(calendar.isBusinessDay("2026-10-14"), false);
});

test("別の実行環境（vm）で作られた Date も受け付ける", () => {
  const foreign = runInNewContext('new Date("2026-11-22T15:30:00Z")') as Date;
  assert.equal(foreign instanceof Date, false, "前提: instanceof では判定できない");
  assert.equal(jpCalendar.isHoliday(foreign), true);
});

test("設定の知らないキーは誤り（作成は invalid-option で止まり、内部では誤りとして記録する。0.35.0 から）", () => {
  assert.throws(() => createCalendar({ closedWeekday: [0] } as never), {
    code: "invalid-option",
    message: 'closedWeekday: "closedWeekday" is not a known key',
  });
  const c = new IssueCollector();
  compileCalendarOptions(c, {
    closedWeekday: [0],
    closedDates: [{ date: "2026-01-01", nmae: "x" }],
  });
  assert.deepEqual(
    c.issues.map((i) => [i.severity, i.code, i.path]),
    [
      ["error", "invalid-option", "closedWeekday"],
      ["error", "invalid-option", "closedDates[0].nmae"],
    ],
  );
});

function provider(
  holidays: (year: number) => unknown,
  overrides: Partial<HolidayProvider> = {},
): HolidayProvider {
  return testProvider({
    supportedYears: { from: 2000, to: 2100 },
    holidaysInYear: holidays as (year: number) => readonly HolidayInput[],
    ...overrides,
  });
}

const ok = (date: string) => ({ date, name: "n", kind: "public", confirmed: true });

test("祝日の提供元の形式を、作る時点で検証する", () => {
  throwsCode(
    () => createCalendar({ holidayProvider: provider(() => [], { id: "" }) }),
    "invalid-provider",
  );
  throwsCode(
    () =>
      createCalendar({
        holidayProvider: provider(() => [], { supportedYears: { from: 2100, to: 2000 } }),
      }),
    "invalid-provider",
  );
  throwsCode(
    () => createCalendar({ holidayProvider: provider(() => [], { timeZone: "Nowhere/City" }) }),
    "invalid-provider",
  );
  throwsCode(
    () => createCalendar({ holidayProvider: [jp, provider(() => [])] }),
    "time-zone-conflict",
  );
});

test("祝日の提供元が返したデータを、年ごとに初めて使うときに検証する", () => {
  const cases: [string, (year: number) => unknown][] = [
    ["配列でない", () => ({})],
    ["日付の形式の誤り", () => [{ ...ok("2026-1-1") }]],
    ["別の年の日付", () => [ok("2025-12-31")]],
    ["同じ日付が 2 件", () => [ok("2026-05-01"), ok("2026-05-01")]],
    ["confirmed がない", () => [{ date: "2026-05-01", name: "n", kind: "public" }]],
  ];
  for (const [label, fn] of cases) {
    const calendar = createCalendar({ holidayProvider: provider(fn) });
    assert.throws(
      () => calendar.isHoliday("2026-05-01"),
      (e: unknown) => isBizdaysError(e) && e.code === "invalid-provider-data",
      label,
    );
  }
});

test("提供元が返した祝日は、契約の項目だけを持つ変更できないオブジェクトになる。契約にない項目は invalid-provider-data（0.35.0 から）", () => {
  const calendar = createCalendar({ holidayProvider: provider(() => [ok("2026-05-01")]) });
  const h = calendar.holidayOn("2026-05-01");
  // Every property of the contract is the holiday's own (names and key undefined when absent. 0.36.0)
  assert.deepEqual(h, { ...ok("2026-05-01"), names: undefined, key: undefined });
  assert.ok(Object.isFrozen(h));
  const extra = createCalendar({
    holidayProvider: provider(() => [{ ...ok("2026-05-01"), extra: 1 }]),
  });
  assert.throws(() => extra.holidayOn("2026-05-01"), {
    code: "invalid-provider-data",
    message: /item 0 has an unknown key "extra"/,
  });
  // With a provider out of order, the list is still in date order
  const unordered = createCalendar({
    holidayProvider: provider(() => [ok("2026-12-01"), ok("2026-01-01")]),
  });
  assert.deepEqual(
    unordered.holidaysInYear(2026).map((x) => x.date),
    ["2026-01-01", "2026-12-01"],
  );
});

test("日本の祝日も、提供元の検証を通る", () => {
  for (let y = jp.supportedYears.from; y <= jp.supportedYears.to; y++) jpCalendar.holidaysInYear(y);
});
