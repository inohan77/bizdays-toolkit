// One test per row of the list of changes of 0.35.0 (CHANGELOG; 0.35.0 detailed design, chapter 5), C-4 to C-13
// (C-1 to C-3 are in test/removed-names.test.ts). The rows that stop an input 0.34.2 accepted check the code written
// in the row.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  toDateTimeParts,
  type HolidayProvider,
} from "../src/index.ts";
import { diagnoseCalendar, migrateCalendarOptions } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";

const WEEK = ["c", "o", "o", "o", "o", "o", "c"] as const;
const calendar = createCalendar({ closedWeekdays: [0, 6] });
const other = createCalendar({ closedWeekdays: [0] });
const schedule = createSchedule({ weekdayValues: WEEK });
const holiday = { date: "2026-01-04", name: "N", nameEn: "N", kind: "k", confirmed: true };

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
const provider = (extra: object = {}, list?: () => unknown): HolidayProvider<string> => ({
  id: "X",
  timeZone: "UTC",
  supportedYears: { from: 2000, to: 2050 },
  dataVersion: "1",
  holidaysInYear: (y: number) =>
    (list?.() ?? [
      { date: `${y}-01-05`, name: "H", nameEn: "H", kind: "regular", confirmed: true, ...extra },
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
    nameEn: "H",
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
        renameSubstitute: () => ({ name: "a", nameEn: "b", memo: 1 }),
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
