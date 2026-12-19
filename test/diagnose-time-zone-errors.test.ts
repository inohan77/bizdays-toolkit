/**
 * time-zone-conflict in the diagnostics of options with errors (decisions.md #30; T16 of docs/development-log.md, 0.32.10): a rule
 * with an error gets no time-zone-conflict, and an error elsewhere does not hide the time-zone-conflict of a rule
 * without an error.
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, type ScheduleOptions } from "../src/index.ts";
import { diagnoseSchedule } from "../src/diagnose/index.ts";

/** A counting calendar in another time zone than the schedule ("UTC") */
const TOKYO = createCalendar({ timeZone: "Asia/Tokyo" });
const codes = (o: Record<string, unknown>): string[] =>
  diagnoseSchedule(o as unknown as ScheduleOptions<unknown>).map(
    (d) => `${d.severity} ${d.code} ${d.path}`,
  );
const schedule = (...recurringRules: Record<string, unknown>[]) => ({
  timeZone: "UTC",
  weekdayValues: ["a", "a", "a", "a", "a", "a", "a"],
  recurringRules,
});

test("T16: 誤りのある規則には time-zone-conflict を出さない（第 n 営業日の規則のどの誤りでも）", () => {
  const counting = { businessDayOfMonth: 1, calendar: TOKYO, value: "x" };
  const errors: [Record<string, unknown>, string][] = [
    [{ holidayOverlapPolicy: "after-holiday" }, "recurringRules[0].holidayOverlapPolicy"],
    [{ anchor: "2026-01-01" }, "recurringRules[0].anchor"],
    [{ weekStart: 1 }, "recurringRules[0].weekStart"],
    [{ positions: [1] }, "recurringRules[0].positions"],
    [{ kinds: ["regular"] }, "recurringRules[0].kinds"],
    [{ keys: ["k"] }, "recurringRules[0].keys"],
  ];
  for (const [extra, path] of errors) {
    const list = codes(schedule({ ...counting, ...extra }));
    assert.ok(
      list.some((d) => d.startsWith("error ") && d.endsWith(` ${path}`)),
      `${path}: ${list.join()}`,
    );
    assert.ok(!list.some((d) => d.includes("time-zone-conflict")), `${path}: ${list.join()}`);
  }
  // Without the error the same rule gets it
  assert.deepEqual(codes(schedule(counting)), [
    "error time-zone-conflict recurringRules[0].calendar",
  ]);
});

test("T16: ほかの場所に誤りがあっても、誤りのない規則の time-zone-conflict は出す（timeZone の誤りのときだけ出さない）", () => {
  const good = { businessDayOfMonth: 1, calendar: TOKYO, value: "x" };
  const bad = { dayOfMonth: 40, value: "y" };
  const list = codes(schedule(bad, good));
  assert.ok(list.includes("error time-zone-conflict recurringRules[1].calendar"), list.join());
  assert.ok(
    list.some((d) => d.startsWith("error ") && d.includes("recurringRules[0]")),
    list.join(),
  );
  // A wrong timeZone: the zone to compare with is not decided
  const zone = codes({ ...schedule(good), timeZone: "Nowhere/City" });
  assert.ok(!zone.some((d) => d.includes("time-zone-conflict")), zone.join());
  assert.ok(
    zone.some((d) => d.startsWith("error ") && d.endsWith(" timeZone")),
    zone.join(),
  );
});
