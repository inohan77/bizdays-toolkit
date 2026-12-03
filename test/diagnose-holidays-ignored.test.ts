// holidays-ignored (0.33.0): a schedule with a holiday provider, holidayPolicy not written and no rule that uses
// holidays, where holidays take the weekday values (decisions.md #19). The fixed cases, the conditions under which it
// is not reported, and its promise: removing the providers changes no value of a day that could be judged before.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSchedule, type HolidayProvider } from "../src/index.ts";
import { diagnoseSchedule } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { sg } from "../src/sg/index.ts";
import { england } from "../src/uk/index.ts";
import { flagEnv } from "./support/env.ts";
import { outsidePromise, promiseDays, resultsOf } from "./support/promise-days.ts";

/** Every random setting is checked (DIAGNOSE_ENDS_FULL=1; the diagnose-ends job of CI) */
const FULL = flagEnv("DIAGNOSE_ENDS_FULL");
const brief = (list: readonly { severity: string; code: string; path: string }[]) =>
  list.map((d) => `${d.severity} ${d.code} ${d.path}`);
const WEEK = ["closed", "9-17", "9-17", "9-17", "9-17", "9-17", "closed"];
const IGNORED = "info holidays-ignored holidayPolicy";

test("holidays-ignored: 提供元を渡して holidayPolicy を書かず、祝日を使う規則がないスケジュールに info を 1 件出す", () => {
  const list = diagnoseSchedule({ holidayProvider: jp, weekdayValues: WEEK });
  assert.deepEqual(brief(list), [IGNORED]);
  assert.equal(
    list[0]!.message,
    'The holiday provider does not change the values: holidayPolicy is not written, so holidays take the weekday values; write holidayPolicy: { value } or { sameAs } to give holidays their own value, or holidayPolicy: "ignore" to keep this',
  );
  // Several providers, and rules that do not use holidays
  assert.deepEqual(
    brief(
      diagnoseSchedule({
        holidayProvider: [england, jp],
        timeZone: "UTC",
        weekdayValues: WEEK,
        recurringRules: [{ weekday: 3, nth: 1, value: "closed" }],
        annualDates: [{ date: "12-31", value: "closed" }],
      }),
    ),
    [IGNORED],
  );
  // Old names of other keys do not count as holidayPolicy (weekly is the old name of weekdayValues; outOfRange
  // that of outOfRangePolicy)
  assert.ok(
    brief(
      diagnoseSchedule({ holidayProvider: jp, weekly: WEEK, outOfRange: "throw" } as never),
    ).includes(IGNORED),
  );
});

test("holidays-ignored: holidayPolicy を書いた設定（ignore・旧名・値）、祝日を使う規則がある設定、提供元のない設定、営業日カレンダーには出さない", () => {
  const cases: [string, Record<string, unknown>][] = [
    ['holidayPolicy: "ignore"', { holidayPolicy: "ignore" }],
    ["holidayPolicy: { value }", { holidayPolicy: { value: "closed" } }],
    ["旧名 holiday", { holiday: "weekday" }],
    ["祝日の規則", { recurringRules: [{ holiday: true, value: "closed" }] }],
    ["祝日の翌日の規則", { recurringRules: [{ dayAfterHoliday: true, value: "closed" }] }],
    [
      "after-holiday の規則",
      { recurringRules: [{ weekday: 1, holidayOverlapPolicy: "after-holiday", value: "x" }] },
    ],
  ];
  for (const [label, extra] of cases)
    assert.deepEqual(
      brief(
        diagnoseSchedule({ holidayProvider: jp, weekdayValues: WEEK, ...extra } as never),
      ).filter((i) => i.includes("holidays-ignored")),
      [],
      label,
    );
  assert.deepEqual(brief(diagnoseSchedule({ weekdayValues: WEEK })), [], "提供元なし");
  // An explicit undefined is the same as omitting it
  assert.deepEqual(
    brief(diagnoseSchedule({ holidayProvider: jp, holidayPolicy: undefined, weekdayValues: WEEK })),
    [IGNORED],
  );
});

test("holidays-ignored: 設定の誤りがある設定と、提供元どうしの対応年が重ならない設定には出さない", () => {
  assert.deepEqual(
    brief(diagnoseSchedule({ holidayProvider: jp, weekdayValues: WEEK, dates: "x" } as never)),
    ["error invalid-option dates"],
  );
  const custom = (id: string, from: number, to: number): HolidayProvider<string> =>
    ({
      id,
      timeZone: "UTC",
      supportedYears: { from, to },
      dataVersion: "1",
      holidaysInYear: () => [],
    }) as never;
  assert.deepEqual(
    brief(
      diagnoseSchedule({
        holidayProvider: [custom("A", 2000, 2010), custom("B", 2020, 2030)],
        weekdayValues: WEEK,
      }),
    ),
    ["warning out-of-range holidayProvider"],
  );
});

test("holidays-ignored の約束: 出た設定から提供元を外しても、前に判定できた日の値は変わらない（乱数の設定）", () => {
  let seed = 20261203;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const pick = <T>(xs: readonly T[]) => xs[int(0, xs.length - 1)]!;
  const total = FULL ? 120 : 8;
  // Without FULL, the days of a few years (the edges of the range and years with data of every provider)
  const SAMPLE_YEARS = ["1955", "1974", "2020", "2026", "2027", "2099"];
  const days = FULL
    ? promiseDays()
    : promiseDays().filter((d) => SAMPLE_YEARS.includes(d.slice(0, 4)));
  let reported = 0;
  let notReported = 0;
  for (let i = 0; i < total; i++) {
    const usesHolidays = rnd() < 0.3;
    const provider = pick([jp, england, sg]);
    const options: Record<string, unknown> = {
      holidayProvider: provider,
      ...(provider === sg ? { outOfRangePolicy: pick(["throw", "ignore"]) } : {}),
      weekdayValues: WEEK,
      recurringRules: [
        usesHolidays
          ? pick([{ holiday: true }, { dayAfterHoliday: true }, { dayBeforeHoliday: true }])
          : pick([
              { weekday: int(0, 6) },
              { dayOfMonth: int(1, 31) },
              { weekday: int(0, 6), nth: 1 },
            ]),
      ].map((r) => ({ ...r, value: "x" })),
      annualDates: rnd() < 0.5 ? [{ date: "12-31", value: "closed" }] : [],
    };
    const list = diagnoseSchedule(options as never);
    if (!brief(list).includes(IGNORED)) {
      notReported++;
      continue;
    }
    reported++;
    const before = resultsOf((d) => createSchedule(options as never).valueOn(d), days);
    const { holidayProvider: _, outOfRangePolicy: __, ...without } = options;
    const after = resultsOf((d) => createSchedule(without as never).valueOn(d), days);
    const changed = days.filter((_, k) => !outsidePromise(before[k]!) && before[k] !== after[k]);
    assert.deepEqual(changed.slice(0, 3), [], JSON.stringify({ i, provider: provider.id }));
  }
  console.log(
    `holidays-ignored の約束: 設定 ${total}、出た ${reported}、出なかった ${notReported}${FULL ? "（全件）" : "（抜き出し: 設定と比べる年。全件は DIAGNOSE_ENDS_FULL=1）"}`,
  );
  assert.ok(reported > 0 && notReported > 0, `出た ${reported}・出なかった ${notReported}`);
});
