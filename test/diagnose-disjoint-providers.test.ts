// out-of-range at holidayProvider (0.33.0): with outOfRangePolicy "throw", holiday providers whose supported years
// have no year in common make every judgement throw (decisions.md #31). The item, what is and is not reported with it,
// and its claim checked by judging days.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, createSchedule, type HolidayProvider } from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { metropole } from "../src/fr/index.ts";
import { jp } from "../src/jp/index.ts";
import { sg } from "../src/sg/index.ts";
import { england } from "../src/uk/index.ts";
import { testProvider } from "./support/provider.ts";

const brief = (list: readonly { severity: string; code: string; path: string }[]) =>
  list.map((d) => `${d.severity} ${d.code} ${d.path}`);
const custom = (id: string, from: number, to: number, bad = false): HolidayProvider<string> =>
  testProvider({
    id,
    timeZone: "UTC",
    supportedYears: { from, to },
    dataVersion: "1",
    holidaysInYear: (y: number) =>
      bad
        ? [{ date: `${y}-13-01`, name: "x", kind: "regular", confirmed: true }]
        : [{ date: `${y}-01-01`, name: "N", kind: "regular", confirmed: true }],
  }) as never;
const AB = [custom("A", 2000, 2010), custom("B", 2020, 2030)];
const DISJOINT = "warning out-of-range holidayProvider";

test("提供元どうしの対応年が重ならない: warning の out-of-range（path は holidayProvider）を出す。営業日カレンダーとスケジュールの両方", () => {
  const list = diagnoseCalendar({ holidayProvider: AB });
  assert.deepEqual(brief(list), [DISJOINT]);
  assert.equal(
    list[0]!.message,
    'The supported years of the holiday providers do not overlap (A 2000-2010, B 2020-2030); evaluating any day throws. Use holiday providers whose supported years overlap, or set outOfRangePolicy: "ignore" to evaluate the days outside them without holidays',
  );
  assert.equal(list[0]!.relatedPath, undefined);
  assert.deepEqual(
    brief(diagnoseSchedule({ holidayProvider: AB, weekdayValues: [0, 1, 1, 1, 1, 1, 0] })),
    [DISJOINT],
  );
  // Three providers: two of them overlap, the third does not
  assert.deepEqual(brief(diagnoseCalendar({ holidayProvider: [custom("P", 1990, 2099), ...AB] })), [
    DISJOINT,
  ]);
});

test("提供元どうしの対応年が重ならない: 出さない設定（1 年でも重なる、提供元が 1 つ、ignore）", () => {
  assert.deepEqual(
    brief(
      diagnoseCalendar({ holidayProvider: [custom("A", 2000, 2020), custom("B", 2020, 2030)] }),
    ),
    [],
  );
  assert.deepEqual(brief(diagnoseCalendar({ holidayProvider: custom("A", 2000, 2010) })), []);
  assert.deepEqual(
    brief(diagnoseCalendar({ holidayProvider: AB, outOfRangePolicy: "ignore" })),
    [],
  );
});

test("提供元どうしの対応年が重ならない設定では、規則と個別の日付の診断を行わない。日付だけで決まる項目と提供元のデータの検査は行う", () => {
  const rows: [string, Record<string, unknown>, string[], { asOf: string }?][] = [
    [
      "同じ規則 2 つ（shadowed）",
      { closedRecurringRules: [{ weekday: 3 }, { weekday: 3 }] },
      [DISJOINT],
    ],
    [
      "当たらない規則（never-matches）",
      { closedRecurringRules: [{ dayOfMonth: 31, months: [2] }] },
      [DISJOINT],
    ],
    [
      "数える規則と曜日の規則（counting-basis・never-matches）",
      { closedRecurringRules: [{ businessDayOfMonth: 1 }, { weekday: 3 }] },
      [DISJOINT],
    ],
    ["営業日がない（no-business-day）", { closedWeekdays: [0, 1, 2, 3, 4, 5, 6] }, [DISJOINT]],
    ["範囲の外の日付（out-of-range）", { closedDates: ["1900-01-01"] }, [DISJOINT]],
    ["重なる日付（redundant）", { closedWeekdays: [0], closedDates: ["2026-01-04"] }, [DISJOINT]],
    // An unknown key is an error, and with an error the diagnostics return only the errors (0.35.0)
    ["知らないキー（invalid-option）", { extra: 1 }, ["error invalid-option extra"]],
    [
      "終わった規則（expired）",
      { closedRecurringRules: [{ weekday: 3, effectiveTo: "2020-12-31" }] },
      ["info expired closedRecurringRules[0]", DISJOINT],
      { asOf: "2026-01-01" },
    ],
    [
      "当たる日のない規則（no-more-matches も行わない）",
      { closedRecurringRules: [{ dayOfMonth: 29, months: [2], effectiveTo: "2027-12-31" }] },
      [DISJOINT],
      { asOf: "2026-03-01" },
    ],
    [
      "unconfirmedHolidayPolicy の redundant（祝日を使わない設定）",
      { holidayPolicy: "ignore", unconfirmedHolidayPolicy: "throw" },
      ["info redundant unconfirmedHolidayPolicy", DISJOINT],
    ],
  ];
  for (const [label, extra, expected, options] of rows)
    assert.deepEqual(
      brief(diagnoseCalendar({ holidayProvider: AB, ...extra } as never, options)),
      expected,
      label,
    );
  // The data of the providers is still checked
  assert.deepEqual(
    brief(
      diagnoseCalendar({
        holidayProvider: [custom("A", 2000, 2010, true), custom("B", 2020, 2030)],
      }),
    ),
    [DISJOINT, "error invalid-provider-data holidayProvider[0]"],
  );
});

test("提供元どうしの対応年が重ならない設定の主張: 作ったカレンダーとスケジュールは、抜き出した日の判定がすべて out-of-range（乱数の提供元の組）", () => {
  let seed = 31;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  let reported = 0;
  let notReported = 0;
  for (let i = 0; i < 20; i++) {
    const count = int(2, 3);
    const providers = Array.from({ length: count }, (_, k) => {
      const from = int(1960, 2090);
      return custom(`P${k}`, from, Math.min(2099, from + int(0, 15)));
    });
    const list = diagnoseCalendar({ holidayProvider: providers });
    const said = brief(list).includes(DISJOINT);
    const disjoint =
      Math.max(...providers.map((p) => p.supportedYears.from)) >
      Math.min(...providers.map((p) => p.supportedYears.to));
    assert.equal(said, disjoint, JSON.stringify(providers.map((p) => p.supportedYears)));
    if (!said) {
      notReported++;
      continue;
    }
    reported++;
    const calendar = createCalendar({ holidayProvider: providers });
    const schedule = createSchedule({
      holidayProvider: providers,
      weekdayValues: [0, 1, 1, 1, 1, 1, 0],
    });
    const years = [
      1955,
      2099,
      ...providers.flatMap((p) => [p.supportedYears.from, p.supportedYears.to]),
      ...providers.map((p) => p.supportedYears.to + 1).filter((y) => y <= 2099),
    ];
    for (const year of years)
      for (const judge of [
        (d: string) => calendar.isBusinessDay(d),
        (d: string) => schedule.valueOn(d),
      ])
        assert.throws(
          () => judge(`${year}-06-15`),
          (e: unknown) => (e as { code?: string }).code === "out-of-range",
          `${year}`,
        );
  }
  assert.ok(reported > 0 && notReported > 0, `出た ${reported}・出なかった ${notReported}`);
});

test("同梱の提供元は、どの 2・3・4 個の組でも対応年が重なり、out-of-range（holidayProvider）を出さない", () => {
  const bundled = [jp, england, metropole, sg] as const;
  const sets: HolidayProvider<string>[][] = [];
  for (let mask = 0; mask < 16; mask++) {
    const set = bundled.filter((_, k) => (mask >> k) & 1) as HolidayProvider<string>[];
    if (set.length >= 2) sets.push(set);
  }
  assert.equal(sets.length, 11);
  for (const set of sets)
    assert.deepEqual(
      brief(diagnoseCalendar({ holidayProvider: set, timeZone: "UTC" })).filter(
        (i) => i === DISJOINT,
      ),
      [],
      set.map((p) => p.id).join(", "),
    );
});
