// Tests of null, holes in arrays, and a single day written together with a period (decisions.md #6, #8)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
  isBizdaysError,
  monthOf,
  closingPeriod,
} from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { COMMON_RULE_KEYS, CONTEXTS, picker, random, SHAPES } from "./support/catalog.ts";

type Obj = Record<string, unknown>;

/** The code of the error at creation (undefined when creation works) */
const codeOf = (f: () => unknown): string | undefined => {
  try {
    f();
    return undefined;
  } catch (error) {
    assert.ok(isBizdaysError(error), `code のない例外: ${String(error)}`);
    return error.code;
  }
};
const errorCodes = (diagnostics: readonly { severity: string; code: string }[]): string[] =>
  diagnostics.filter((d) => d.severity === "error").map((d) => d.code);

/**
 * The keys of a public type of etc/api.md (for the comparison; renamed old names are read as decision #10 says,
 * so they are checked in the same way)
 */
function apiKeys(name: string): string[] {
  const api = readFileSync(new URL("../etc/api.md", import.meta.url), "utf8");
  const body = new RegExp(`export interface ${name}\\b[^{]*\\{([\\s\\S]*?)\\n\\}`).exec(api)?.[1];
  assert.ok(body, name);
  // ?: never properties that only separate shapes cannot be written and are left out (unknown keys at run time.
  // decisions.md #8, #9)
  return [...body.matchAll(/readonly (\w+)\??:(?! never;)/g)].map((m) => m[1]!);
}

test("null は省略ではなく値の誤り: 設定・規則・メソッドのオプションのどのキーに null を書いても、作成は code 付きの例外、診断は同じ code の error（decisions.md の 6 番）", () => {
  const schedule = createSchedule({ weekdayValues: [1, 1, 1, 1, 1, 1, 1] });
  const cases: [
    label: string,
    create: () => unknown,
    diagnose: () => readonly { severity: string; code: string }[],
  ][] = [];
  const calendarKeys = [...apiKeys("HolidaySourceOptions"), ...apiKeys("CalendarOptions")];
  for (const key of calendarKeys)
    cases.push([
      `createCalendar.${key}`,
      () => createCalendar({ [key]: null } as never),
      () => diagnoseCalendar({ [key]: null } as never),
    ]);
  // The elements of weekdayValues and `value` of a schedule are values (null is a value too), so only null for
  // the keys themselves is checked
  for (const key of [...apiKeys("HolidaySourceOptions"), ...apiKeys("ScheduleOptions")]) {
    const options = { weekdayValues: [1, 1, 1, 1, 1, 1, 1], [key]: null };
    cases.push([
      `createSchedule.${key}`,
      () => createSchedule(options as never),
      () => diagnoseSchedule(options as never),
    ]);
  }
  for (const key of apiKeys("CombineCalendarsOptions"))
    cases.push([
      `combineCalendars.${key}`,
      () =>
        combineCalendars([createCalendar(), createCalendar()], {
          open: "all",
          [key]: null,
        } as never),
      () => [],
    ]);
  for (const key of apiKeys("CalendarFromScheduleOptions"))
    cases.push([
      `createCalendarFromSchedule.${key}`,
      () => createCalendarFromSchedule(schedule, (v) => v === 1, { [key]: null } as never),
      () => [],
    ]);
  // The keys per rule shape (the list of shapes of the catalog is compared with the types of etc/api.md in
  // test/tools/catalog.test.ts)
  const p = picker(random(20261112));
  for (const shape of SHAPES)
    for (const key of [...shape.keys, ...COMMON_RULE_KEYS]) {
      const rule = { ...shape.make(p, CONTEXTS.properties), [key]: null };
      const options = { holidayProvider: jp, closedRecurringRules: [rule] };
      cases.push([
        `${shape.pattern}.${key}`,
        () => createCalendar(options as never),
        () => diagnoseCalendar(options as never),
      ]);
    }
  assert.ok(cases.length > 60, `確かめた組み合わせが少ない: ${cases.length}`);
  for (const [label, create, diagnose] of cases) {
    const code = codeOf(create);
    assert.ok(code !== undefined, `${label}: null を黙って通した`);
    const errors = errorCodes(diagnose());
    if (errors.length > 0)
      assert.ok(errors.includes(code), `${label}: 作成は ${code}、診断は ${errors.join(", ")}`);
  }
  // null for the minute of a time is a wrong value too (only undefined equals omission)
  assert.equal(
    codeOf(() =>
      createCalendar().civilOf({ year: 2026, month: 1, day: 1, hour: 1, minute: null } as never),
    ),
    "invalid-time",
  );
  // A minute value that cannot become a string is also invalid-time with a code (building the message does not
  // fail. decisions.md #3)
  assert.equal(
    codeOf(() =>
      createCalendar().civilOf({
        year: 2026,
        month: 1,
        day: 1,
        hour: 1,
        minute: [Symbol("s")],
      } as never),
    ),
    "invalid-time",
  );
});

test("単日と期間の併記: 個別の日付・毎年の月日の 5 つの配列で、date と from・to を併記すると作成は invalid-option、診断も同じ error。片方が明示的な undefined なら通る（decisions.md の 8 番）", () => {
  const calendarLists: [string, Obj][] = [
    ["closedDates", { date: "2026-12-31", from: "2026-12-29", to: "2027-01-03" }],
    ["openDates", { date: "2026-12-31", from: "2026-12-29" }],
    ["closedAnnualDates", { date: "12-31", to: "01-03" }],
  ];
  for (const [key, entry] of calendarLists) {
    assert.equal(
      codeOf(() => createCalendar({ [key]: [entry] } as never)),
      "invalid-option",
      key,
    );
    assert.deepEqual(
      errorCodes(diagnoseCalendar({ [key]: [entry] } as never)),
      ["invalid-option"],
      key,
    );
    const single = { ...entry, from: undefined, to: undefined };
    assert.equal(
      codeOf(() => createCalendar({ [key]: [single] } as never)),
      undefined,
      `${key} undefined`,
    );
  }
  const scheduleLists: [string, Obj][] = [
    ["dates", { date: "2026-12-31", from: "2026-12-29", to: "2027-01-03", value: 0 }],
    ["annualDates", { date: "12-31", from: "12-29", to: "01-03", value: 0 }],
  ];
  for (const [key, entry] of scheduleLists) {
    const options = { weekdayValues: [1, 1, 1, 1, 1, 1, 1], [key]: [entry] };
    assert.equal(
      codeOf(() => createSchedule(options as never)),
      "invalid-option",
      key,
    );
    assert.deepEqual(errorCodes(diagnoseSchedule(options as never)), ["invalid-option"], key);
    const range = { ...entry, date: undefined };
    assert.equal(
      codeOf(() => createSchedule({ ...options, [key]: [range] } as never)),
      undefined,
      `${key} undefined`,
    );
  }
});

test("配列の穴は undefined の要素と同じ: 設定の配列・holidayProvider・combineCalendars の引数で、穴と明示的な undefined の要素は同じ code（decisions.md の 6 番）。weekdayValues の穴は値 undefined", () => {
  const hole = (before: unknown[], after: unknown[]): unknown[] => {
    const list: unknown[] = [...before];
    list.length = before.length + 1; // leaves one hole
    list.push(...after);
    return list;
  };
  const rule = (extra: Obj): Obj => ({ weekday: 1, ...extra });
  const cases: [string, (v: unknown[]) => () => unknown][] = [
    ["closedDates", (v) => () => createCalendar({ closedDates: v } as never)],
    ["openDates", (v) => () => createCalendar({ openDates: v } as never)],
    ["closedAnnualDates", (v) => () => createCalendar({ closedAnnualDates: v } as never)],
    ["closedRecurringRules", (v) => () => createCalendar({ closedRecurringRules: v } as never)],
    ["closedWeekdays", (v) => () => createCalendar({ closedWeekdays: v } as never)],
    [
      "months",
      (v) => () => createCalendar({ closedRecurringRules: [rule({ months: v })] } as never),
    ],
    ["nth", (v) => () => createCalendar({ closedRecurringRules: [rule({ nth: v })] } as never)],
    [
      "holidayProvider",
      (v) => () => createCalendar({ holidayProvider: v, timeZone: "Asia/Tokyo" } as never),
    ],
    ["combineCalendars", (v) => () => combineCalendars(v as never, { open: "all" })],
  ];
  const valid: Record<string, unknown> = {
    closedDates: "2026-01-01",
    openDates: "2026-01-02",
    closedAnnualDates: "01-01",
    closedRecurringRules: { weekday: 0 },
    closedWeekdays: 0,
    months: 1,
    nth: 1,
    holidayProvider: jp,
    combineCalendars: createCalendar({ timeZone: "Asia/Tokyo" }),
  };
  for (const [label, make] of cases) {
    const v = valid[label];
    const withHole = codeOf(make(hole([v], [v])));
    const withUndefined = codeOf(make([v, undefined, v]));
    assert.ok(withHole !== undefined, `${label}: 穴を黙って飛ばした`);
    assert.equal(withHole, withUndefined, label);
  }
  const values: unknown[] = [1];
  values.length = 7;
  values.fill(1, 2);
  assert.equal(createSchedule({ weekdayValues: values as never }).valueOn("2026-11-09"), undefined); // a Monday
});

test("monthOf の月と暦日の読み分けは closingPeriod と同じ（ハイフンで区切った部分が 3 つ以上なら暦日。decisions.md の 8 番）", () => {
  for (const input of [
    "2026-11-05T10:00-05:00",
    "2026-1-1-1",
    "2026-11-05T10:00",
    "2026-1",
    "2026/11",
    "2026-13",
    "2026-11-31",
  ]) {
    const a = codeOf(() => monthOf(input as never));
    const b = codeOf(() => closingPeriod(input as never, 20));
    assert.equal(a, b, input);
  }
  assert.equal(monthOf("2026-11-05"), "2026-11");
  assert.equal(monthOf("2026-11"), "2026-11");
});

test("holidayPolicy のオブジェクトの中の知らないキーは、作成と診断の invalid-option（decisions.md の 8 番。0.35.0 から）", () => {
  const options = {
    holidayProvider: jp,
    weekdayValues: [0, 1, 1, 1, 1, 1, 1],
    holidayPolicy: { value: null, sameAS: 0 },
  };
  assert.deepEqual(
    diagnoseSchedule(options as never).map((d) => `${d.severity} ${d.code} ${d.path}`),
    ["error invalid-option holidayPolicy.sameAS"],
  );
  assert.throws(() => createSchedule(options as never), {
    code: "invalid-option",
    message: 'holidayPolicy.sameAS: "sameAS" is not a known key',
  });
});

test("Temporal の形の時刻: 時に null・文字列・小数・配列を書くと invalid-time（分と同じ）。時を書かずに分だけを書いた形は 0 時の時刻（0.35.0 から。decisions.md の 6 番）", () => {
  const calendar = createCalendar({ timeZone: "Asia/Tokyo" });
  const at = (hour: unknown) => ({ year: 2026, month: 12, day: 28, hour, minute: 30 });
  for (const hour of [null, "15", 15.5, [Symbol("s")], true])
    assert.equal(
      codeOf(() => calendar.civilOf(at(hour) as never)),
      "invalid-time",
      String(typeof hour),
    );
  assert.deepEqual(calendar.civilOf(at(15) as never), { date: "2026-12-28", time: "15:30" });
  assert.deepEqual(calendar.civilOf({ year: 2026, month: 12, day: 28, minute: 30 } as never), {
    date: "2026-12-28",
    time: "00:30",
  });
});
