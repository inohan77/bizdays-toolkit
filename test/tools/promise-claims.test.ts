/**
 * The claims of scripts/promise-claims.ts (T1 of 0.32.10): checkComplete gives each element that can still be removed
 * alone the first condition of decisions.md #31 it meets, and "none" (a FINDING of the inventory) when it meets none.
 * Each case below is an element the diagnostics did not report (the list passed is empty or partial): when the case of
 * a condition does not hold, the element is "none".
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { checkComplete, COMPLETE_CONDITIONS } from "../../scripts/promise-claims.ts";
import { createCalendar, createSchedule } from "../../src/index.ts";
import { testProvider } from "../support/provider.ts";

type Obj = Record<string, unknown>;
const daysOf = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};
const calendar = (o: Obj) => {
  const c = createCalendar(o as never);
  return (d: string) => c.isBusinessDay(d);
};
const DAYS_2026 = daysOf("2026-01-01", "2026-03-31");
/** A provider with one holiday a year (May 4), supported 2000-2050 */
const PROVIDER = testProvider({
  id: "X",
  timeZone: "UTC",
  dataVersion: "1",
  supportedYears: { from: 2000, to: 2050 },
  holidaysInYear: (y: number) => [
    { date: `${y}-05-04`, name: "H", kind: "regular", confirmed: true },
  ],
});
const run = (options: Obj, days: readonly string[], judgeOf = calendar) =>
  checkComplete({ options, list: [], days, judgeOf });

describe("checkComplete", () => {
  test("どの条件にも当たらない要素は none（同じ曜日の規則に覆われる規則を、診断が出さなかった）", () => {
    const r = run(
      {
        closedWeekdays: [0, 6],
        closedRecurringRules: [{ weekday: 1 }, { weekday: 1, months: [1] }],
      },
      DAYS_2026,
    );
    assert.deepEqual(r.none, ["closedRecurringRules[1]"]);
    assert.equal(r.conditions["none"], 1);
  });

  test('P1: 比べる日の全部で判定が例外を投げる（対応年の外の日だけを比べる "throw"）', () => {
    const r = run(
      {
        holidayProvider: PROVIDER,
        closedWeekdays: [0, 6],
        closedRecurringRules: [{ weekday: 1 }, { weekday: 1, months: [1] }],
      },
      daysOf("2060-01-01", "2060-01-31"),
    );
    assert.deepEqual(r.none, []);
    assert.ok((r.conditions["P1"] ?? 0) >= 1);
  });

  test("P2: 要素の期間に比べる日がない（範囲の外の個別の日付）。比べる日に入れば none", () => {
    const options = { closedWeekdays: [0, 6], closedDates: ["2026-06-03"] };
    const outside = run({ ...options, closedRecurringRules: [{ dayOfMonth: 3 }] }, DAYS_2026);
    assert.equal(outside.conditions["P2"], 1);
    const inside = run(
      { ...options, closedRecurringRules: [{ dayOfMonth: 3 }] },
      daysOf("2026-06-01", "2026-06-30"),
    );
    assert.deepEqual(inside.none, ["closedDates[0]"]);
  });

  test("P3: 要素の期間の日の全部で判定が例外を投げる。投げない日があれば none", () => {
    const rule = { weekday: 3, effectiveFrom: "2051-01-01" };
    const options = {
      holidayProvider: PROVIDER,
      closedWeekdays: [0, 6],
      closedRecurringRules: [{ weekday: 3 }, rule],
    };
    const thrown = run(options, [
      ...daysOf("2050-12-01", "2050-12-31"),
      ...daysOf("2051-01-01", "2051-01-31"),
    ]);
    assert.equal(thrown.conditions["P3"], 1);
    const judged = run(
      {
        ...options,
        closedRecurringRules: [{ weekday: 3 }, { ...rule, effectiveFrom: "2050-12-01" }],
      },
      // Some of its days throw (2051), others do not (December 2050): not P3
      daysOf("2050-11-01", "2051-01-31"),
    );
    assert.deepEqual(judged.none, ["closedRecurringRules[1]"]);
  });

  test("P4b: 第 n 営業日の規則の基準のカレンダーが、比べる日の月で例外を投げる。投げなければ none", () => {
    const basis = createCalendar({ holidayProvider: PROVIDER, closedWeekdays: [0, 6] } as never);
    const options = {
      timeZone: "UTC",
      weekdayValues: ["a", "a", "a", "a", "a", "a", "a"],
      recurringRules: [
        { businessDayOfMonth: 1, calendar: basis, value: "x" },
        { businessDayOfMonth: 1, calendar: basis, value: "x" },
      ],
    };
    const judgeOf = (o: Obj) => {
      const sc = createSchedule(o as never);
      return (d: string) => sc.valueOn(d);
    };
    const thrown = checkComplete({
      options,
      list: [],
      days: daysOf("2050-11-01", "2051-01-31"),
      judgeOf,
    });
    assert.ok((thrown.conditions["P4b"] ?? 0) >= 1);
    assert.deepEqual(thrown.none, []);
    const judged = checkComplete({
      options,
      list: [],
      days: daysOf("2050-11-01", "2050-12-31"),
      judgeOf,
    });
    assert.deepEqual(judged.none, ["recurringRules[0]", "recurringRules[1]"]);
  });

  test("P5: 個別の日付を除くと取り除けない毎年の月日・繰り返しの規則。日付がなくても取り除けるなら none", () => {
    const covered = run(
      {
        closedWeekdays: [0, 6],
        closedDates: [{ from: "2026-01-01", to: "2026-03-31" }],
        closedRecurringRules: [{ dayOfMonth: 3 }],
      },
      DAYS_2026,
    );
    assert.equal(covered.conditions["P5"], 1);
    assert.deepEqual(covered.none, []);
  });

  test("P7: 比べきれない値（読むと例外になる値）を持つ要素", () => {
    const unreadable = () =>
      Object.defineProperty({}, "boom", {
        enumerable: true,
        get: () => {
          throw new TypeError("unreadable");
        },
      });
    const options = {
      timeZone: "UTC",
      weekdayValues: ["a", "a", "a", "a", "a", "a", "a"],
      recurringRules: [
        { weekday: 1, value: "a" },
        { weekday: 2, value: unreadable() },
        { weekday: 2, value: unreadable() },
      ],
    };
    const r = checkComplete({
      options,
      list: [],
      days: DAYS_2026,
      judgeOf: (o: Obj) => {
        const s = createSchedule(o as never);
        return (d: string) => {
          const v = s.valueOn(d);
          return typeof v === "object" ? "object" : v;
        };
      },
    });
    assert.equal(r.conditions["P7"], 2);
    // The rule whose value is the weekday value is removable and meets no condition
    assert.deepEqual(r.none, ["recurringRules[0]"]);
  });

  test("条件の名前は 7 つ（P1・P2・P3・P4a・P4b・P5・P7）で、それぞれ 31 番の文を持つ", () => {
    assert.deepEqual(Object.keys(COMPLETE_CONDITIONS), [
      "P1",
      "P2",
      "P3",
      "P4a",
      "P4b",
      "P5",
      "P7",
    ]);
    for (const sentence of Object.values(COMPLETE_CONDITIONS)) assert.ok(sentence.length > 10);
  });
});
