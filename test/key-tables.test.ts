// The tables of known keys of the input boundary against the public types (0.35.0 detailed design, 4-5): a key of a
// type that the table lacks would be an error for a value the types accept, and a key of a table that the type
// lacks would be read although the types do not allow writing it. The types are read from etc/api.md (the record
// of the public API), with the members of the types they extend or name.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  ADJUST_OPTION_KEYS,
  BUSINESS_DAY_ON_OR_AFTER_OPTION_KEYS,
  CALENDAR_OPTION_KEYS,
  COMBINE_OPTION_KEYS,
  DUE_DATE_OPTION_KEYS,
  FROM_SCHEDULE_OPTION_KEYS,
} from "../src/core/calendar.ts";
import { DIAGNOSE_OPTION_KEYS } from "../src/core/diagnose.ts";
import { DATE_INPUT_KEYS } from "../src/core/input.ts";
import {
  ANNUAL_KEYS,
  ANNUAL_KEYS_WITH_VALUE,
  DATE_KEYS,
  DATE_KEYS_WITH_VALUE,
  HOLIDAY_POLICY_KEYS,
  RECURRING_RULE_KEYS,
  SCHEDULE_OPTION_KEYS,
} from "../src/core/schedule.ts";
import { HOLIDAY_KEYS } from "../src/core/types.ts";
import { RENAMED_HOLIDAY_KEYS, SUBSTITUTE_OPTION_KEYS } from "../src/provider/checks.ts";

const api = readFileSync(new URL("../etc/api.md", import.meta.url), "utf8");

/** The text of the declaration of a type of etc/api.md (the code block under its heading) */
function declaration(name: string): string {
  const m = new RegExp(`^### ${name} \\(@[^\n]*\n\n\`\`\`ts\n([\\s\\S]*?)\n\`\`\``, "m").exec(api);
  assert.ok(m, `${name} is not in etc/api.md`);
  return m[1]!;
}

/**
 * The property names of a type, with those of the types it extends or joins (recursively; the types of the
 * properties are not followed)
 */
function keysOf(name: string, seen = new Set<string>()): Set<string> {
  const out = new Set<string>();
  if (seen.has(name)) return out;
  seen.add(name);
  const text = declaration(name);
  for (const m of text.matchAll(/^ {4}readonly (\w+)\??:/gm)) out.add(m[1]!);
  // The other types named outside the properties (extends, intersections and unions of an alias)
  const outside = text
    .split("\n")
    .filter((line) => !/^ {4}readonly /.test(line))
    .join("\n")
    .replace(/^export (?:interface|type) \w+(?:<[^>]*>)?/, "");
  for (const [, other] of outside.matchAll(/\b([A-Z]\w+)\b/g))
    if (
      other !== undefined &&
      other !== "Exclude" &&
      new RegExp(`^### ${other} \\(`, "m").test(api)
    )
      for (const k of keysOf(other, seen)) out.add(k);
  return out;
}

/** Keys of a type that only undefined may have (`?: never`): not read, so not in a table */
const NEVER = new Set(["holidaysInYear"]);

const ROWS: readonly [
  types: readonly string[],
  table: readonly string[],
  untyped?: readonly string[],
][] = [
  [["CalendarOptions"], CALENDAR_OPTION_KEYS],
  [["ScheduleOptions"], SCHEDULE_OPTION_KEYS],
  [["AdjustOptions"], ADJUST_OPTION_KEYS],
  [["DueDateOptions"], DUE_DATE_OPTION_KEYS],
  [["BusinessDayOnOrAfterOptions"], BUSINESS_DAY_ON_OR_AFTER_OPTION_KEYS],
  [["CombineCalendarsOptions"], COMBINE_OPTION_KEYS],
  [["CalendarFromScheduleOptions"], FROM_SCHEDULE_OPTION_KEYS],
  [["DiagnoseOptions"], DIAGNOSE_OPTION_KEYS],
  [["WithSubstituteDaysOptions"], SUBSTITUTE_OPTION_KEYS],
  [["Holiday"], HOLIDAY_KEYS],
  [["SpecificDate", "DateRange"], DATE_KEYS],
  [["ScheduleSpecificDate", "ScheduleDateRange"], DATE_KEYS_WITH_VALUE],
  [["AnnualDate", "AnnualRange"], ANNUAL_KEYS],
  [["ScheduleAnnualDate", "ScheduleAnnualRange"], ANNUAL_KEYS_WITH_VALUE],
  [["RecurringRule"], RECURRING_RULE_KEYS],
  [["ScheduleRecurringRule"], [...RECURRING_RULE_KEYS, "value"]],
  [["ScheduleHolidayPolicy"], HOLIDAY_POLICY_KEYS],
  // The parts below the minute are dropped without being read (the guide); the types do not have them
  [
    ["TemporalDateLike", "TemporalDateTimeLike", "TemporalInstantLike"],
    DATE_INPUT_KEYS,
    ["second", "millisecond", "microsecond", "nanosecond"],
  ],
];

test("知っているキーの表: 公開の型のキーと表のキーが同じ（undefined しか許さないキーと、読まずに切り捨てるキーを除く）", () => {
  const problems: string[] = [];
  for (const [types, table, untyped = []] of ROWS) {
    const typed = new Set(types.flatMap((t) => [...keysOf(t)]).filter((k) => !NEVER.has(k)));
    for (const k of typed)
      if (!table.includes(k))
        problems.push(`${types.join("/")}.${k}: in the type, not in the table`);
    for (const k of table)
      if (!typed.has(k) && !untyped.includes(k))
        problems.push(`${types.join("/")}.${k}: in the table, not in the type`);
  }
  assert.deepEqual(problems, []);
});

test("知っているキーの表: renameSubstitute の戻り値は name と nameEn", () => {
  assert.deepEqual(RENAMED_HOLIDAY_KEYS, ["name", "nameEn"]);
});
