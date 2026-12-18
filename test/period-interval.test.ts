import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  createCalendar,
  createSchedule,
  isBizdaysError,
  type AnnualDate,
  type AnnualRange,
  type RecurringRule,
} from "../src/index.ts";
import { jp } from "../src/jp/index.ts";

const closedOn = (rules: RecurringRule[], extra: Parameters<typeof createCalendar>[0] = {}) =>
  createCalendar({ holidayProvider: jp, closedRecurringRules: rules, ...extra });

test("有効期間: 定休日の曜日の変更を 1 つのカレンダーで表し、過去の判定も変えない", () => {
  const shop = closedOn([
    { weekday: 1, name: "月曜定休", effectiveTo: "2027-03-31" },
    { weekday: 2, name: "火曜定休", effectiveFrom: "2027-04-01" },
  ]);
  assert.deepEqual(
    ["2027-03-29", "2027-03-30", "2027-04-05", "2027-04-06"].map((d) => shop.isBusinessDay(d)),
    [false, true, true, false],
    "3 月は月曜休み、4 月から火曜休み",
  );
  assert.deepEqual(shop.dayInfoOn("2027-04-06"), {
    date: "2027-04-06",
    weekday: 2,
    open: false,
    reason: "closed-recurring",
    name: "火曜定休",
    optionPath: "closedRecurringRules[1]",
  });
  // A calculation across the switch date is right with one calendar (3/31 Wed, 4/1 Thu, 4/2 Fri)
  assert.equal(shop.addBusinessDays("2027-03-30", 3), "2027-04-02");
  assert.equal(
    shop.diffBusinessDays("2027-03-29", "2027-04-12"),
    12,
    "14 日のうち月曜 1 日と火曜 1 日が休み",
  );
  // Both ends of the period are included
  assert.equal(shop.isBusinessDay("2027-03-29"), false, "2027-03-31 までの月曜");
  assert.equal(shop.isBusinessDay("2027-04-06"), false, "2027-04-01 からの火曜");
});

test("有効期間: 第 n 曜日・日の規則・月の絞り込みとも組み合わせられる", () => {
  const cal = closedOn([
    { weekday: 3, nth: 3, name: "棚卸し", effectiveTo: "2028-03-31" },
    { dayOfMonth: -1, months: [3, 9], name: "決算", effectiveFrom: "2027-01-01" },
  ]);
  assert.equal(cal.isBusinessDay("2028-03-15"), false, "2028 年 3 月の第 3 水曜");
  assert.equal(cal.isBusinessDay("2028-04-19"), true, "2028 年 4 月以降は棚卸しをしない");
  assert.equal(cal.isBusinessDay("2026-09-30"), true, "2027 年より前の決算日は営業");
  assert.equal(cal.isBusinessDay("2027-09-30"), false);
  assert.equal(cal.isBusinessDay("2027-10-29"), true, "月の絞り込みは有効");
});

test("有効期間: 毎年の月日（月日・期間）にも付けられる", () => {
  const closedAnnualDates: (AnnualDate | AnnualRange)[] = [
    { from: "08-13", to: "08-16", name: "お盆休み", effectiveTo: "2026-12-31" },
    { date: "11-03", name: "創業記念日", effectiveFrom: "2027-01-01" },
  ];
  const cal = createCalendar({ holidayProvider: jp, holidayPolicy: "open", closedAnnualDates });
  assert.equal(cal.dayInfoOn("2026-08-14").reason, "closed-annual");
  assert.equal(cal.dayInfoOn("2027-08-13").reason, "default", "2027 年からお盆休みをやめる");
  assert.equal(
    cal.dayInfoOn("2026-11-03").reason,
    "holiday",
    "祝日で営業（期間の外の毎年の規則は書かれていないのと同じ）",
  );
  assert.equal(cal.dayInfoOn("2027-11-03").reason, "closed-annual", "期間の中は祝日より優先");
  assert.equal(cal.dayInfoOn("2027-11-03").name, "創業記念日");
});

test("有効期間: 振替（after-holiday）は振替元の日で判定する", () => {
  // Closed on the 1st of every month (the next day when it is a holiday). 2027-01-01 (Fri, New Year's Day) moves
  // to 01-02 (Sat)
  const cal = closedOn([
    { dayOfMonth: 1, holidayOverlapPolicy: "after-holiday", effectiveTo: "2027-01-01" },
  ]);
  assert.deepEqual(
    cal.dayInfoOn("2027-01-02").shiftedFrom,
    "2027-01-01",
    "振替元が期間の中なら振替先が期間の外でも振り替える",
  );
  const ended = closedOn([
    { dayOfMonth: 1, holidayOverlapPolicy: "after-holiday", effectiveTo: "2026-12-31" },
  ]);
  assert.equal(ended.isBusinessDay("2027-01-02"), true, "振替元が期間の外なら振り替えない");
  assert.equal(ended.isBusinessDay("2026-12-01"), false);
});

test("有効期間: 期間の外では書かれていないのと同じで、優先順位に影響しない", () => {
  const cal = createCalendar({
    holidayProvider: jp,
    closedWeekdays: [1],
    openRecurringRules: [{ weekday: 1, nth: 1, effectiveTo: "2026-12-31" }],
  });
  assert.equal(cal.isBusinessDay("2026-11-02"), true, "第 1 月曜は営業");
  assert.equal(cal.isBusinessDay("2027-01-04"), false, "期間の外では定休日のまま");
});

test("周期: 隔週水曜定休は「第 1・3 水曜」とは別物", () => {
  // "over-holiday", so that it counts as closed on a holiday (4/29) too
  const biweekly = closedOn([
    {
      weekday: 3,
      interval: 2,
      anchor: "2026-01-07",
      name: "隔週水曜定休",
      holidayOverlapPolicy: "over-holiday",
    },
  ]);
  const closed = [];
  for (let d = "2026-01-01"; d <= "2026-05-31"; d = addDays(d, 1)) {
    if (biweekly.dayInfoOn(d).reason === "closed-recurring") closed.push(d);
  }
  assert.deepEqual(closed, [
    "2026-01-07",
    "2026-01-21",
    "2026-02-04",
    "2026-02-18",
    "2026-03-04",
    "2026-03-18",
    "2026-04-01",
    "2026-04-15",
    "2026-04-29",
    "2026-05-13",
    "2026-05-27",
  ]);
  assert.equal(biweekly.isBusinessDay("2025-12-24"), false, "起点より前の日にも当てはまる");
  assert.equal(biweekly.isBusinessDay("2026-05-20"), true, "第 3 水曜だが周期の上では営業");
  const firstThird = closedOn([{ weekday: 3, nth: [1, 3] }]);
  assert.equal(firstThird.isBusinessDay("2026-05-20"), false);
  assert.equal(firstThird.isBusinessDay("2026-05-13"), true);
});

test("周期: 起点から始めるには effectiveFrom を併せて指定する。months・holidayOverlapPolicy とも組み合わせられる", () => {
  const cal = createCalendar({
    holidayProvider: jp,
    holidayPolicy: "open",
    closedRecurringRules: [
      {
        weekday: 1,
        interval: 2,
        anchor: "2026-11-02",
        effectiveFrom: "2026-11-02",
        holidayOverlapPolicy: "after-holiday",
        months: [11, 12, 1, 2],
      },
    ],
  });
  assert.equal(cal.isBusinessDay("2026-10-19"), true, "起点より前は営業（effectiveFrom）");
  assert.equal(cal.isBusinessDay("2026-11-02"), false);
  assert.equal(cal.isBusinessDay("2026-11-09"), true);
  assert.equal(cal.isBusinessDay("2026-11-16"), false);
  // 2026-11-23 (Mon, Labor Thanksgiving Day) is 3 weeks from the anchor, so the cycle does not match and nothing
  // moves
  assert.equal(cal.isBusinessDay("2026-11-23"), true, "祝日は営業（holidayPolicy: open）");
  assert.equal(cal.dayInfoOn("2026-11-24").reason, "default");
  assert.equal(cal.isBusinessDay("2026-11-30"), false);
  assert.equal(cal.isBusinessDay("2027-03-01"), true, "3 月は月の絞り込みの外");
  // 2027-01-11 (Mon, Coming of Age Day) is 10 weeks from the anchor, a matching holiday. It moves to the next
  // day, 01-12
  assert.equal(cal.dayInfoOn("2027-01-12").shiftedFrom, "2027-01-11");
});

test("周期: スケジュールの値にも使える", () => {
  const hours = createSchedule({
    holidayProvider: jp,
    weekdayValues: ["closed", "9-18", "9-18", "9-18", "9-18", "9-18", "9-17"],
    recurringRules: [
      { weekday: 5, interval: 2, anchor: "2026-01-09", value: "9-21", name: "延長営業" },
    ],
    annualDates: [{ date: "12-31", value: "9-15", effectiveFrom: "2027-01-01" }],
  });
  assert.equal(hours.valueOn("2026-01-09"), "9-21");
  assert.equal(hours.valueOn("2026-01-16"), "9-18");
  assert.equal(hours.valueOn("2026-01-23"), "9-21");
  assert.equal(hours.valueOn("2026-12-31"), "9-18", "2027 年からの毎年の規則");
  assert.equal(hours.valueOn("2027-12-31"), "9-15");
});

test("周期: 起点と同じ曜日で、起点との日数の差が 7 × interval の倍数の日だけ", () => {
  // Every other Monday anchored at 2026-11-02 is 11-02, 11-16, 11-30. 11-23 does not match
  const cal = closedOn([{ weekday: 1, interval: 2, anchor: "2026-11-02" }]);
  assert.deepEqual(
    ["2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30"].map(
      (d) => cal.dayInfoOn(d).reason,
    ),
    ["closed-recurring", "default", "closed-recurring", "holiday", "closed-recurring"],
  );
});

test("入力の誤り: 有効期間・周期", () => {
  const cases: [unknown, string, RegExp][] = [
    [
      { weekday: 3, interval: 2 },
      "invalid-option",
      /closedRecurringRules\[0\]: "interval" and "anchor"/,
    ],
    [{ weekday: 3, anchor: "2026-01-07" }, "invalid-option", /"interval" and "anchor"/],
    [
      { weekday: 3, interval: 1, anchor: "2026-01-07" },
      "invalid-option",
      /closedRecurringRules\[0\]\.interval: must be an integer from 2 to 469597 \(weeks; a longer one does not repeat within the dates 1000-01-01 to 9999-12-31\)/,
    ],
    [{ weekday: 3, interval: 2.5, anchor: "2026-01-07" }, "invalid-option", /\.interval/],
    [
      { weekday: 3, interval: 2, anchor: "2026-01-08" },
      "invalid-option",
      /closedRecurringRules\[0\]\.anchor: must be on the same weekday/,
    ],
    [
      { weekday: 3, interval: 2, anchor: "2026/01/07" },
      "invalid-date",
      /closedRecurringRules\[0\]\.anchor/,
    ],
    [
      { weekday: 3, nth: 1, interval: 2, anchor: "2026-01-07" },
      "invalid-option",
      /"interval" cannot be used with "nth"/,
    ],
    [
      { dayOfMonth: 1, interval: 2, anchor: "2026-01-07" },
      "invalid-option",
      /closedRecurringRules\[0\]\.interval: "interval" can be used only with "weekday"/,
    ],
    [
      { dayOfMonth: 1, anchor: "2026-01-07" },
      "invalid-option",
      /closedRecurringRules\[0\]\.anchor/,
    ],
    [
      { weekday: 1, effectiveFrom: "2027-4-1" },
      "invalid-date",
      /closedRecurringRules\[0\]\.effectiveFrom/,
    ],
    [
      { weekday: 1, effectiveTo: 20270401 },
      "invalid-date",
      /closedRecurringRules\[0\]\.effectiveTo/,
    ],
    [
      { weekday: 1, effectiveFrom: "2027-04-01", effectiveTo: "2027-03-31" },
      "invalid-range",
      /closedRecurringRules\[0\]: "effectiveFrom" must not be after "effectiveTo"/,
    ],
  ];
  for (const [entry, code, message] of cases) {
    assert.throws(
      () => createCalendar({ closedRecurringRules: [entry as RecurringRule] }),
      (e: unknown) => isBizdaysError(e) && e.code === code && message.test(e.message),
      JSON.stringify(entry),
    );
  }
  assert.throws(
    () =>
      createCalendar({
        closedAnnualDates: [
          { date: "01-02", effectiveFrom: "2027-01-01", effectiveTo: "2026-12-31" },
        ],
      }),
    (e: unknown) =>
      isBizdaysError(e) && e.code === "invalid-range" && /closedAnnualDates\[0\]/.test(e.message),
  );
  assert.throws(
    () =>
      createSchedule({
        weekdayValues: [0, 0, 0, 0, 0, 0, 0],
        annualDates: [{ date: "01-02", value: 1, effectiveTo: "x" }],
      }),
    (e: unknown) =>
      isBizdaysError(e) &&
      e.code === "invalid-date" &&
      /annualDates\[0\]\.effectiveTo/.test(e.message),
  );
  // A specific date gets no effective period: the key is unknown there, an error (0.35.0; 0.34.x ignored it)
  assert.throws(
    () =>
      createCalendar({
        closedDates: [{ date: "2026-10-19", effectiveTo: "2020-01-01" } as never],
      }),
    { code: "invalid-option", message: /closedDates\[0\]\.effectiveTo/ },
  );
});
