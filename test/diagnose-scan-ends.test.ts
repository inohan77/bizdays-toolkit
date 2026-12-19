/**
 * The ends of the days the diagnostics examine for a rule (decisions.md #31): a rule with an effective period limited
 * on one side is examined for one cycle from that side, and, without a provider, a rule without an effective period
 * for one cycle from 2001-01-01. A rule whose only matching day in the cycle is the first or the last day of that cycle still matches
 * (T6 of docs/development-log.md, 0.32.10)
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, type CalendarOptions } from "../src/index.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";

type Obj = Record<string, unknown>;
const codes = (o: Obj): string[] =>
  diagnoseCalendar(o as CalendarOptions).map((d) => `${d.code} ${d.path}`);
/** The 5th Monday of February: in the diagnostic range on 1960-02-29, 1988-02-29, 2016-02-29, 2044-02-29 and 2072-02-29 */
const FIFTH_MONDAY = { weekday: 1, nth: 5, months: [2] } as Record<string, unknown>;

test("T6: 28 年に 1 回だけ当たる規則は、当たる日の翌日からの effectiveFrom・当たる日の前の日までの effectiveTo でも never-matches にならない", () => {
  const calendar = createCalendar({
    closedWeekdays: [],
    closedRecurringRules: [FIFTH_MONDAY],
  } as unknown as CalendarOptions);
  for (const d of ["2016-02-29", "2044-02-29", "2072-02-29"])
    assert.equal(calendar.isBusinessDay(d), false, d);
  for (const period of [
    { effectiveFrom: "2016-03-01" },
    { effectiveTo: "2072-02-28" },
    { effectiveFrom: "2016-03-01", effectiveTo: "2044-02-29" },
  ])
    assert.deepEqual(
      codes({ closedWeekdays: [], closedRecurringRules: [{ ...FIFTH_MONDAY, ...period }] }),
      [],
      JSON.stringify(period),
    );
  // The day after the last match up to the day before the next: the rule does match no day
  assert.deepEqual(
    codes({
      closedWeekdays: [],
      closedRecurringRules: [
        { ...FIFTH_MONDAY, effectiveFrom: "2016-03-01", effectiveTo: "2044-02-28" },
      ],
    }),
    ["never-matches closedRecurringRules[0]"],
  );
});

test("T6: 周期の最後の日（2028-12-31）・最初の日（2001-01-01）だけに当たる cycle の規則は、never-matches にならない", () => {
  for (const anchor of ["2028-12-31", "2001-01-01"]) {
    const o = {
      closedWeekdays: [],
      closedRecurringRules: [{ cycle: 10227, anchor, positions: [1] }],
    };
    assert.equal(createCalendar(o as CalendarOptions).isBusinessDay(anchor), false);
    assert.deepEqual(codes(o), [], anchor);
  }
});
