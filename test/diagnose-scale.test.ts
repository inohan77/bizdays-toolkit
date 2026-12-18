/**
 * The diagnostics of large options (0.33.2): a very long unknown key, and many specific dates. The suggestion for an
 * unknown key compared every option name with the key, in time and memory growing with the length of the key; the
 * redundancy check copied all the specific dates for each date it judged, in time growing with the square of their
 * number. The fixes do not change any item, so these tests check the items only (the speed is measured by
 * scripts/bench.ts, which compares it with the previous version in the bench job of CI; time is not a pass condition
 * of the tests, as the results depend on the machine)
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { createCalendar } from "../src/index.ts";
import { jp } from "../src/jp/index.ts";

/** `count` weekdays (Monday to Friday) from January 1 of `year`, in order */
function weekdays(year: number, count: number): string[] {
  const out: string[] = [];
  for (let n = Date.UTC(year, 0, 1); out.length < count; n += 86400000) {
    const w = new Date(n).getUTCDay();
    if (w !== 0 && w !== 6) out.push(new Date(n).toISOString().slice(0, 10));
  }
  return out;
}

test("大きな設定: 10 万文字の未知のキーは、候補のない invalid-option が 1 件", () => {
  const key = "x".repeat(100000);
  const items = diagnoseCalendar({ [key]: 1 } as never);
  assert.equal(items.length, 1);
  assert.equal(items[0]!.code, "invalid-option");
  assert.equal(items[0]!.severity, "error");
  assert.equal(items[0]!.path, key);
  assert.doesNotMatch(items[0]!.message, /did you mean/i);
});

test("大きな設定: 指定日 2,000 件と、自分の設定で数える第 n 営業日の規則（項目なし）", () => {
  assert.deepEqual(
    diagnoseCalendar({
      closedWeekdays: [0, 6],
      closedDates: weekdays(2001, 2000),
      closedRecurringRules: [{ businessDayOfMonth: 5 }],
    }),
    [],
  );
});

test("大きな設定: 日本の祝日の提供元と指定日 600 件（未確定の年を含む）。祝日と重なる指定日は redundant、覆われた指定日は shadowed", () => {
  const dates = weekdays(2026, 600);
  // The 600 weekdays run to 2028-04-19: 2028 is a year of predicted holidays (confirmedThrough 2027)
  assert.equal(dates.at(-1), "2028-04-19");
  const items = diagnoseCalendar({
    holidayProvider: jp,
    closedWeekdays: [0],
    closedDates: [...dates, "2026-01-05", { from: "2026-01-05", to: "2026-01-06" }],
    closedRecurringRules: [{ holiday: true }, { businessDayOfMonth: -1 }],
  });
  const redundantDates = [
    0, 2, 3, 7, 29, 37, 56, 84, 87, 88, 89, 142, 158, 187, 188, 189, 202, 218, 232, 261, 267, 290,
    298, 317, 345, 347, 348, 349, 402, 419, 447, 450, 462, 479, 493, 527, 551, 559, 577,
  ];
  assert.deepEqual(
    items.map((i) => [i.severity, i.code, i.path, i.relatedPath ?? null]),
    [
      ["warning", "shadowed", "closedDates[600]", "closedDates[2]"],
      ...redundantDates.map((n) => [
        "info",
        "redundant",
        `closedDates[${n}]`,
        n === 2 || n === 3 ? "closedDates[601]" : null,
      ]),
      ["info", "redundant", "closedRecurringRules[0]", null],
    ],
  );
});

test("大きな設定（0.33.3）: 指定日 16,000 件のうち 1 組だけが重なっても、範囲のメソッドと診断の結果は重なりを除いた設定と同じ", () => {
  const d = weekdays(2001, 16000);
  const last = d.at(-1)!;
  const apart = createCalendar({ closedDates: d });
  // One date written twice (the same days are closed) and two ranges that share a day (the same days too)
  const twice = createCalendar({ closedDates: [...d, d[0]!] });
  const sharing = createCalendar({
    closedDates: [...d.slice(2), { from: d[0]!, to: d[1]! }, { from: d[1]!, to: d[2]! }],
  });
  // d[0], d[1] and d[2] are 2001-01-01 to 2001-01-03, so the two ranges close the same days
  const expected = apart.diffBusinessDays(d[0]!, last);
  assert.equal(twice.diffBusinessDays(d[0]!, last), expected);
  assert.deepEqual(
    twice.businessDatesBetween("2001-01-01", "2001-03-31"),
    apart.businessDatesBetween("2001-01-01", "2001-03-31"),
  );
  assert.equal(sharing.diffBusinessDays(d[0]!, last), apart.diffBusinessDays(d[0]!, last));
  const rules = [{ businessDayOfMonth: 5 }];
  const reference = diagnoseCalendar({ closedDates: d, closedRecurringRules: rules });
  const items = diagnoseCalendar({ closedDates: [...d, d[0]!], closedRecurringRules: rules });
  assert.deepEqual(
    items.filter((i) => i.path !== `closedDates[${d.length}]`),
    reference,
  );
  assert.deepEqual(
    items.filter((i) => i.path === `closedDates[${d.length}]`).map((i) => i.code),
    ["shadowed"],
  );
});
