// One test per row of the list of changes of 0.35.0 (the CHANGELOG of 0.35.0), C-4 to C-13
// (C-1 to C-3 are in test/removed-names.test.ts). The rows that stop an input 0.34.2 accepted check the code written
// in the row. After C-8, the test of 0.35.1 that extends it to the options (decisions.md #8).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  toDateTimeParts,
  type HolidayProvider,
} from "../src/index.ts";
import {
  diagnoseCalendar,
  diagnoseSchedule,
  migrateCalendarOptions,
} from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";
import { testProvider } from "./support/provider.ts";

const WEEK = ["c", "o", "o", "o", "o", "o", "c"] as const;
const calendar = createCalendar({ closedWeekdays: [0, 6] });
const other = createCalendar({ closedWeekdays: [0] });
const schedule = createSchedule({ weekdayValues: WEEK });
const holiday = { date: "2026-01-04", name: "N", kind: "k", confirmed: true };

const codeOf = (call: () => unknown): string => {
  try {
    call();
    return "ok";
  } catch (e) {
    return String((e as { code?: unknown }).code);
  }
};
/** An array whose length reads as `length` */
const sized = (length: unknown): never =>
  new Proxy([], { get: (t, k, r) => (k === "length" ? length : Reflect.get(t, k, r)) }) as never;
/** A provider with one holiday a year, whose holidays get `extra` */
const provider = (extra: object = {}, list?: () => unknown): HolidayProvider<string> =>
  testProvider({
    id: "X",
    timeZone: "UTC",
    supportedYears: { from: 2000, to: 2050 },
    dataVersion: "1",
    holidaysInYear: (y: number) =>
      (list?.() ?? [
        { date: `${y}-01-05`, name: "H", kind: "regular", confirmed: true, ...extra },
      ]) as never,
  });

test("C-4: 知らないキーは、値が undefined でも誤り（設定・要素・合成・createCalendarFromSchedule は invalid-option、メソッドのオプションと診断の第 2 引数は invalid-argument）", () => {
  for (const extra of [{ memo: "x" }, { memo: undefined }]) {
    const rows: [string, () => unknown, string][] = [
      ["設定", () => createCalendar({ closedWeekdays: [0], ...extra } as never), "invalid-option"],
      [
        "要素",
        () => createCalendar({ closedDates: [{ date: "2026-01-05", ...extra }] } as never),
        "invalid-option",
      ],
      [
        "スケジュールの規則",
        () =>
          createSchedule({
            weekdayValues: WEEK,
            recurringRules: [{ weekday: 1, value: 1, ...extra }],
          } as never),
        "invalid-option",
      ],
      [
        "合成",
        () => combineCalendars([calendar, other], { open: "all", ...extra } as never),
        "invalid-option",
      ],
      [
        "createCalendarFromSchedule",
        () => createCalendarFromSchedule(schedule, () => true, extra as never),
        "invalid-option",
      ],
      [
        "adjust",
        () => calendar.adjust("2026-01-03", { convention: "following", ...extra } as never),
        "invalid-argument",
      ],
      [
        "businessDayOnOrAfter",
        () => calendar.businessDayOnOrAfter("2026-01-03", extra as never),
        "invalid-argument",
      ],
      ["診断の第 2 引数", () => diagnoseCalendar({}, extra as never), "invalid-argument"],
    ];
    for (const [where, call, code] of rows)
      assert.equal(codeOf(call), code, `${where} ${JSON.stringify(extra)}`);
  }
  // The reuse of the options of dueDate for adjust stops (a usual migration case)
  const due = { dayOfMonth: 25, convention: "following" } as const;
  assert.equal(
    codeOf(() => calendar.dueDate("2026-01", due)),
    "ok",
  );
  assert.equal(
    codeOf(() => calendar.adjust("2026-01-03", due as never)),
    "invalid-argument",
  );
});

test("C-5: 継承した項目・プロトタイプの getter・列挙できない自分の項目も、どの段でも効く", () => {
  const inherited = Object.assign(Object.create({ closedWeekdays: [0] }), {});
  const getter = Object.create({
    get closedWeekdays() {
      return [0];
    },
  });
  const hidden = Object.defineProperty({}, "closedWeekdays", { value: [0], enumerable: false });
  for (const options of [inherited, getter, hidden])
    assert.equal(createCalendar(options).isBusinessDay("2026-01-04"), false);
  const rule = Object.assign(Object.create({ weekday: 1 }), {});
  assert.equal(createCalendar({ closedRecurringRules: [rule] }).isBusinessDay("2026-01-05"), false);
  const options = Object.create({ convention: "following" });
  assert.equal(calendar.adjust("2026-01-03", options), "2026-01-05");
});

test("C-6: 各項目と配列の length・要素を 1 回だけ読む（読むたびに違う値を返す getter でも、確かめた値を使う）", () => {
  let reads = 0;
  const options = {
    get closedWeekdays() {
      reads++;
      return reads === 1 ? [0] : [1];
    },
  };
  const made = createCalendar(options as never);
  assert.equal(reads, 1);
  assert.equal(made.isBusinessDay("2026-01-04"), false);
  assert.equal(made.isBusinessDay("2026-01-05"), true);
  // The length and each element of an array are read once too (0.34.2 read closedWeekdays.length 6 times)
  const counts = new Map<string, number>();
  const weekdays = new Proxy<(0 | 6)[]>([0, 6], {
    get(target, key, receiver) {
      if (typeof key === "string") counts.set(key, (counts.get(key) ?? 0) + 1);
      return Reflect.get(target, key, receiver) as unknown;
    },
  });
  const weekend = createCalendar({ closedWeekdays: weekdays });
  assert.deepEqual(Object.fromEntries(counts), { length: 1, 0: 1, 1: 1 });
  assert.equal(weekend.isBusinessDay("2026-01-03"), false);
  assert.equal(weekend.isBusinessDay("2026-01-05"), true);
  // (every public entry is checked by test/read-once.test.ts, without a list of exceptions)
});

test("C-7: 配列は添字で読む。length が 0 以上の整数でない配列と、長すぎる配列は、要素を読む前に code のある誤り", () => {
  const list = [0, 6];
  Object.defineProperty(list, Symbol.iterator, { value: () => [][Symbol.iterator]() });
  assert.equal(
    createCalendar({ closedWeekdays: list as never }).isBusinessDay("2026-01-04"),
    false,
  );
  for (const length of ["2", -1, 1.5, 3_287_183])
    assert.equal(
      codeOf(() => createCalendar({ closedDates: sized(length) })),
      "invalid-option",
      String(length),
    );
  assert.equal(
    codeOf(() => combineCalendars(sized(-1), { open: "all" })),
    "invalid-argument",
  );
  const many = createCalendar({ holidayProvider: provider({}, () => sized(367)) });
  assert.equal(
    codeOf(() => many.isHoliday("2026-01-05")),
    "invalid-provider-data",
  );
  // 366 holidays (every day of a leap year) are accepted
  const everyDay = Array.from({ length: 366 }, (_, i) => ({
    date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10),
    name: "H",
    kind: "regular",
    confirmed: true,
  }));
  const full = createCalendar({ holidayProvider: provider({}, () => everyDay) });
  assert.equal(full.isHoliday("2024-12-31"), true);
});

test("C-8: 提供元・カレンダー・スケジュールを設定として渡した呼び出しは invalid-option", () => {
  for (const call of [
    () => createCalendar(jp as never),
    () => createSchedule({ ...jp, weekdayValues: WEEK } as never),
    () => createCalendar(calendar as never),
    () => createSchedule(schedule as never),
  ])
    assert.equal(codeOf(call), "invalid-option");
  const found = diagnoseCalendar(jp as never);
  assert.deepEqual(
    found.map((d) => [d.severity, d.code, d.path]),
    [["error", "invalid-option", ""]],
  );
});

/**
 * The places that take settings or options, from etc/api.md: every parameter of a function or a method whose type
 * names an Options type ("name#index"). The migration functions take `object` (they copy any key; decisions.md #10).
 * The rule of the names (N7 of etc/naming.md) names a type ending in Options after a function that takes it, but does
 * not make every settings or options parameter end in Options: a new one whose type has another name is not found here.
 */
const optionPlaces = (): string[] => {
  const api = readFileSync(new URL("../etc/api.md", import.meta.url), "utf8");
  const places: string[] = [];
  for (const m of api.matchAll(/^(?:export declare function |    )(\w+)(?:<[^(]*>)?\((.*)\):/gm)) {
    // The parameters, split at the commas outside <>, (), [] and {}
    const params: string[] = [];
    let depth = 0;
    let start = 0;
    const text = m[2]!;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      if ("<([{".includes(ch)) depth++;
      else if (">)]}".includes(ch) && text[i - 1] !== "=") depth--;
      else if (ch === "," && depth === 0) {
        params.push(text.slice(start, i));
        start = i + 1;
      }
    }
    params.push(text.slice(start));
    params.forEach((p, i) => {
      if (/:\s*.*\b\w+Options\b/.test(p)) places.push(`${m[1]!}#${i}`);
    });
  }
  return places.sort();
};

class ClassProvider {
  get id(): string {
    return "X";
  }
  get timeZone(): string {
    return "UTC";
  }
  get dataVersion(): string {
    return "1";
  }
  get supportedYears(): { from: number; to: number } {
    return { from: 2000, to: 2050 };
  }
  holidaysInYear(): never[] {
    return [];
  }
}

/** The settings and options places (decisions.md #8): the call, the code of the place and the name in the message */
const PLACES: Readonly<
  Record<string, { call: (x: never) => unknown; code: string; what: string }>
> = {
  "createCalendar#0": { call: (x) => createCalendar(x), code: "invalid-option", what: "" },
  "createSchedule#0": { call: (x) => createSchedule(x), code: "invalid-option", what: "" },
  "diagnoseCalendar#0": { call: (x) => diagnoseCalendar(x), code: "invalid-option", what: "" },
  "diagnoseSchedule#0": { call: (x) => diagnoseSchedule(x), code: "invalid-option", what: "" },
  "combineCalendars#1": {
    call: (x) => combineCalendars([calendar, other], x),
    code: "invalid-option",
    what: "combineCalendars options",
  },
  "createCalendarFromSchedule#2": {
    call: (x) => createCalendarFromSchedule(schedule, (v) => v === "o", x),
    code: "invalid-option",
    what: "createCalendarFromSchedule options",
  },
  "diagnoseCalendar#1": {
    call: (x) => diagnoseCalendar({}, x),
    code: "invalid-argument",
    what: "diagnose options",
  },
  "diagnoseSchedule#1": {
    call: (x) => diagnoseSchedule({ weekdayValues: WEEK }, x),
    code: "invalid-argument",
    what: "diagnose options",
  },
  "withSubstituteDays#1": {
    call: (x) => withSubstituteDays([], x),
    code: "invalid-argument",
    what: "options",
  },
  "businessDayOnOrAfter#1": {
    call: (x) => calendar.businessDayOnOrAfter("2026-05-08", x),
    code: "invalid-argument",
    what: "businessDayOnOrAfter options",
  },
  "adjust#1": {
    call: (x) => calendar.adjust("2026-05-10", x),
    code: "invalid-argument",
    what: "adjust options",
  },
  "dueDate#1": {
    call: (x) => calendar.dueDate("2026-05", x),
    code: "invalid-argument",
    what: "dueDate options",
  },
  "closingMonth#2": {
    call: (x) => calendar.closingMonth("2026-05-10", 20, x),
    code: "invalid-argument",
    what: "closingMonth options",
  },
  "closingPeriod#2": {
    call: (x) => calendar.closingPeriod("2026-05", 20, x),
    code: "invalid-argument",
    what: "closingPeriod options",
  },
};

/** The code and the message of the error of a call: the thrown error, or the first error of the diagnostics */
const errorOf = (call: () => unknown): { code: string; message: string } => {
  try {
    const value = call();
    const first = Array.isArray(value)
      ? (value as { severity: string; code: string; message: string }[]).find(
          (d) => d.severity === "error",
        )
      : undefined;
    return first === undefined ? { code: "ok", message: "" } : first;
  } catch (e) {
    const error = e as { code?: unknown; message?: unknown };
    return { code: String(error.code), message: String(error.message) };
  }
};

test("0.35.1 A-3: 提供元・カレンダー・スケジュールは、設定にもオプションにもなれない（場所の code、専用の文。場所は etc/api.md から並べる）", () => {
  assert.deepEqual(
    Object.keys(PLACES).sort(),
    optionPlaces(),
    "表にない場所、または etc/api.md にない場所",
  );
  const values: Record<string, unknown> = {
    日本の提供元: jp,
    クラスで書いた提供元: new ClassProvider(),
    カレンダー: calendar,
    スケジュール: schedule,
  };
  const failures: string[] = [];
  for (const [place, { call, code, what }] of Object.entries(PLACES))
    for (const [name, value] of Object.entries(values)) {
      const got = errorOf(() => call(value as never));
      const message =
        what === ""
          ? 'a holiday provider, a calendar or a schedule cannot be the options (it has "holidaysInYear"); pass a holiday provider in "holidayProvider"'
          : `a holiday provider, a calendar or a schedule cannot be the ${what} (it has "holidaysInYear")`;
      if (got.code !== code || got.message !== message)
        failures.push(`${place} ${name}: ${got.code} ${got.message}`);
    }
  assert.deepEqual(failures, []);
});

test("0.35.1 A-3: holidaysInYear が undefined なら、設定は通り、オプションは今までどおり知らないキーの誤り", () => {
  const unset = { holidaysInYear: undefined };
  assert.equal(
    codeOf(() => createCalendar({ closedWeekdays: [0], ...unset } as never)),
    "ok",
  );
  assert.equal(
    codeOf(() => createSchedule({ weekdayValues: WEEK, ...unset } as never)),
    "ok",
  );
  assert.deepEqual(diagnoseCalendar({ closedWeekdays: [0], ...unset }), []);
  for (const [place, { call, code, what }] of Object.entries(PLACES))
    if (what !== "")
      assert.deepEqual(
        errorOf(() => call(unset as never)),
        {
          code,
          message: `${what}.holidaysInYear: "holidaysInYear" is not a known key`,
        },
        place,
      );
});

test("C-9: 診断は、知らないキーを作成と同じ invalid-option の error で返し、ほかの診断を返さない", () => {
  const found = diagnoseCalendar({
    holidayProvider: jp,
    closedDates: ["1900-01-01"],
    memo: 1,
  } as never);
  assert.deepEqual(
    found.map((d) => [d.severity, d.code, d.path]),
    [["error", "invalid-option", "memo"]],
  );
});

test("C-10: 移行の関数は、配列の要素を 1 回だけ読み、その値を出力に入れる", () => {
  let reads = 0;
  const list: unknown[] = [];
  Object.defineProperty(list, 0, {
    enumerable: true,
    get: () => (++reads === 1 ? "2026-01-05" : "2026-01-06"),
  });
  list.length = 1;
  const { options } = migrateCalendarOptions({ closedDates: list });
  assert.deepEqual(options, { closedDates: ["2026-01-05"] });
  assert.equal(reads, 1);
});

test("C-11: 提供元が返す祝日・withSubstituteDays に渡す祝日・renameSubstitute の戻り値の知らないキーは誤り", () => {
  const made = createCalendar({ holidayProvider: provider({ kye: "x" }) });
  assert.equal(
    codeOf(() => made.isHoliday("2026-01-05")),
    "invalid-provider-data",
  );
  assert.equal(
    codeOf(() =>
      withSubstituteDays([{ ...holiday, memo: 1 } as never], {
        directions: { 0: "next" },
        kind: "s",
      }),
    ),
    "invalid-argument",
  );
  assert.equal(
    codeOf(() =>
      withSubstituteDays([holiday], {
        directions: { 0: "next" },
        kind: "s",
        renameSubstitute: () => ({ name: "a", memo: 1 }),
      }),
    ),
    "invalid-argument",
  );
});

test("C-12: オブジェクトの日付の入力の知らないキーは invalid-input（Temporal の値は今と同じく受け付ける）", () => {
  assert.equal(
    codeOf(() =>
      toDateTimeParts({ year: 2026, month: 1, day: 5, timeZone: "UTC" } as never, "UTC"),
    ),
    "invalid-input",
  );
  assert.equal(
    codeOf(() => toDateTimeParts({ epochMilliseconds: 0, timeZone: "UTC" } as never, "UTC")),
    "invalid-input",
  );
  // An object without own keys whose fields are on its prototype (the shape of a Temporal value)
  const plain = Object.create({ year: 2026, month: 1, day: 5, calendarId: "iso8601" });
  assert.deepEqual(toDateTimeParts(plain, "UTC"), { date: "2026-01-05", time: null });
});

test("C-13: minute だけを書いた日付の入力は、時 0 の時刻", () => {
  assert.deepEqual(toDateTimeParts({ year: 2026, month: 1, day: 5, minute: 30 } as never, "UTC"), {
    date: "2026-01-05",
    time: "00:30",
  });
});
