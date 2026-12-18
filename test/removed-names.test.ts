// The old names renamed in 0.30.0 and the deprecated API, removed in 0.35.0 (CHANGELOG C-1 to C-3; 0.35.0 detailed
// design, chapter 3). Options written with an old name stop with the code written there: an old key is an unknown
// key, an old value is a wrong value, and "national" in kinds is an error with a provider whose ID is "JP". The
// migration functions are the only way to read the old names (test/migrate.test.ts, consistency 6).
import assert from "node:assert/strict";
import { test } from "node:test";
import * as root from "../src/index.ts";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
} from "../src/index.ts";
import * as diagnose from "../src/diagnose/index.ts";
import { diagnoseCalendar, migrateCalendarOptions } from "../src/diagnose/index.ts";
import * as jpModule from "../src/jp/index.ts";
import { jp } from "../src/jp/index.ts";
import * as providerModule from "../src/provider/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";
import * as ukModule from "../src/uk/index.ts";
import { england } from "../src/uk/index.ts";
import { RENAMED_KEYS } from "../src/core/migrate.ts";

type Obj = Record<string, unknown>;
const WEEK = ["c", "o", "o", "o", "o", "o", "c"] as const;
const calendar = createCalendar({ closedWeekdays: [0, 6] });
const other = createCalendar({ closedWeekdays: [0] });
const schedule = createSchedule({ weekdayValues: WEEK });
const holidays = [{ date: "2026-01-04", name: "N", nameEn: "N", kind: "k", confirmed: true }];

/** The code of the error thrown by the call ("ok" when it does not throw) */
const codeOf = (call: () => unknown): string => {
  try {
    call();
    return "ok";
  } catch (e) {
    return String((e as { code?: unknown }).code);
  }
};

/** Per place of the rename table: a call with a valid base and the extra keys, and the code of an unknown key */
const PLACES: Readonly<Record<string, { call: (extra: Obj) => unknown; code: string }>> = {
  source: { call: (x) => createCalendar(x as never), code: "invalid-option" },
  calendar: { call: (x) => createCalendar(x as never), code: "invalid-option" },
  schedule: {
    call: (x) => createSchedule({ weekdayValues: WEEK, ...x } as never),
    code: "invalid-option",
  },
  rule: {
    call: (x) => createCalendar({ closedRecurringRules: [{ weekday: 1, ...x }] } as never),
    code: "invalid-option",
  },
  combine: {
    call: (x) => combineCalendars([calendar, other], { open: "all", ...x } as never),
    code: "invalid-option",
  },
  fromSchedule: {
    call: (x) => createCalendarFromSchedule(schedule, (v) => v === "o", x as never),
    code: "invalid-option",
  },
  dueDate: {
    call: (x) =>
      calendar.dueDate("2026-01", { dayOfMonth: 1, convention: "following", ...x } as never),
    code: "invalid-argument",
  },
  substitute: {
    call: (x) =>
      withSubstituteDays(holidays, { directions: { 0: "next" }, kind: "s", ...x } as never),
    code: "invalid-argument",
  },
};

test("旧名のキー: どの場所でも、値があっても undefined でも、知らないキーとして書いてある code で止まる（C-1）", () => {
  for (const r of RENAMED_KEYS) {
    const place = PLACES[r.place]!;
    assert.equal(
      codeOf(() => place.call({})),
      "ok",
      `${r.place}: the base`,
    );
    for (const value of [1, undefined])
      assert.equal(
        codeOf(() => place.call({ [r.from]: value })),
        place.code,
        `${r.place}.${r.from} = ${String(value)}`,
      );
  }
  // The message is the one of any unknown key; the diagnostics add the suggestion
  assert.throws(() => createCalendar({ maxSearchDays: 10 } as never), {
    code: "invalid-option",
    message: 'maxSearchDays: "maxSearchDays" is not a known key',
  });
  const [found] = diagnoseCalendar({ closedRecurring: [] } as never);
  assert.equal(found!.severity, "error");
  assert.match(found!.message, /did you mean "closedRecurringRules"\?/);
  // holidaysInYear is read only to stop a provider given as the options: never offered as the key meant
  for (const options of [{ holidays: jp }, { holidaysIn: 1 }, { holidaysInYer: 1 }]) {
    const messages = [
      ...diagnoseCalendar(options as never),
      ...diagnose.diagnoseSchedule({ weekdayValues: [0, 1, 1, 1, 1, 1, 0], ...options } as never),
    ].map((d) => d.message);
    assert.ok(messages.length >= 2, JSON.stringify(options));
    for (const message of messages) assert.doesNotMatch(message, /holidaysInYear/, message);
  }
});

test("診断の候補: 旧名そのものには改名の表の移り先だけ、同じ近さの候補は表の順にすべて、holidaysInYear は出さない", () => {
  const week = [0, 1, 1, 1, 1, 1, 0];
  const suggestion = (diagnostics: readonly { message: string }[], key: string): string => {
    const found = diagnostics.find((d) => d.message.startsWith(`${JSON.stringify(key)} is not`));
    assert.ok(found, `${key}: no diagnostic`);
    return /\((did you mean .*)\)$/.exec(found.message)?.[1] ?? "";
  };
  const calendarOf = (key: string) => suggestion(diagnoseCalendar({ [key]: 1 } as never), key);
  const scheduleOf = (key: string) =>
    suggestion(diagnose.diagnoseSchedule({ weekdayValues: week, [key]: 1 } as never), key);
  const ruleOf = (key: string) =>
    suggestion(
      diagnoseCalendar({ closedRecurringRules: [{ weekday: 1, [key]: 1 }] } as never),
      key,
    );
  // The 11 old names at the top of the options and the 2 of a rule: the new name alone
  let tried = 0;
  for (const r of RENAMED_KEYS) {
    const expected = `did you mean ${JSON.stringify(r.to)}?`;
    if (r.place === "source" || r.place === "calendar")
      assert.equal(calendarOf(r.from), expected, r.from);
    if (r.place === "source" || r.place === "schedule")
      assert.equal(scheduleOf(r.from), expected, r.from);
    if (r.place === "rule") assert.equal(ruleOf(r.from), expected, r.from);
    if (["source", "calendar", "schedule", "rule"].includes(r.place)) tried++;
  }
  assert.equal(tried, 13);
  // The schedule's old name holiday is a prefix of holidayProvider too, but only holidayPolicy is offered
  assert.equal(scheduleOf("holiday"), 'did you mean "holidayPolicy"?');
  // Several entries as near: all of them, in the order of the table of the known keys
  assert.equal(
    calendarOf("clos"),
    'did you mean "closedWeekdays", "closedAnnualDates", "closedDates" or "closedRecurringRules"?',
  );
  assert.equal(calendarOf("holi"), 'did you mean "holidayProvider" or "holidayPolicy"?');
  assert.equal(scheduleOf("holi"), 'did you mean "holidayProvider" or "holidayPolicy"?');
  assert.equal(ruleOf("week"), 'did you mean "weekday", "weekdays" or "weekStart"?');
  // holidaysInYear is never offered, for an old name or a typo
  for (const key of ["holidays", "holidaysIn", "holidaysInYer"]) {
    assert.doesNotMatch(calendarOf(key), /holidaysInYear/, key);
    assert.doesNotMatch(scheduleOf(key), /holidaysInYear/, key);
  }
});

test('旧名の値: holidayPolicy の "weekday" は値の誤り（C-1）', () => {
  assert.equal(
    codeOf(() => createSchedule({ weekdayValues: WEEK, holidayPolicy: "weekday" } as never)),
    "invalid-option",
  );
});

test('kinds の "national": ID が "JP" の提供元を含む設定で invalid-option、含まない設定では普通の種別（C-2）', () => {
  const rule = { holiday: true, kinds: ["national"] } as never;
  for (const holidayProvider of [jp, [jp, england]])
    assert.throws(
      () => createCalendar({ holidayProvider, timeZone: "UTC", closedRecurringRules: [rule] }),
      {
        code: "invalid-option",
        message:
          /closedRecurringRules\[0\]\.kinds\[0\]: the provider with ID "JP" has no holiday of kind "national"/,
      },
    );
  assert.equal(
    codeOf(() =>
      createSchedule({
        holidayProvider: jp,
        weekdayValues: WEEK,
        recurringRules: [{ ...(rule as object), value: "h" } as never],
      }),
    ),
    "invalid-option",
  );
  assert.equal(
    codeOf(() => createCalendar({ holidayProvider: england, closedRecurringRules: [rule] })),
    "ok",
  );
  // The migration function rewrites it for options with only the Japanese provider
  assert.deepEqual(
    migrateCalendarOptions({ holidayProvider: jp, closedRecurringRules: [rule] }).options,
    { holidayProvider: jp, closedRecurringRules: [{ holiday: true, kinds: ["regular"] }] },
  );
});

test("非推奨の API: 公開の名前・メソッド・返す項目・診断コードがない（C-3）", () => {
  const absent = (module: object, names: readonly string[], where: string) => {
    for (const name of names) assert.equal(name in module, false, `${where}: ${name}`);
  };
  absent(
    jpModule,
    ["toJapanDate", "toJapanDateTime", "dataVersion", "confirmedThrough", "getHoliday"],
    "jp",
  );
  absent(ukModule, ["dataVersion", "confirmedThrough"], "uk");
  absent(providerModule, ["substituteDays", "daysInMonth"], "provider");
  absent(root, ["toJapanDate"], "root");
  absent(diagnose, ["deprecated"], "diagnose");
  // The members of the table "0.35.0 で削除した API" of docs/migration.md (Calendar, Schedule, HolidayLookup)
  const lookup = ["outOfRange", "unconfirmedHolidays", "getHoliday"];
  absent(calendar, ["dayInfo", "businessDaysBetween", "listBusinessDays", ...lookup], "Calendar");
  absent(schedule, ["dayInfo", ...lookup], "Schedule");
  const day = calendar.dayInfoOn("2026-01-05");
  absent(day, ["businessDay", "rulePath"], "DayInfo");
  absent(schedule.dayInfoOn("2026-01-05"), ["rulePath"], "ScheduleDayInfo");
  // No diagnostic has the code deprecated-option (nor unknown-option, C-9)
  for (const options of [{ closedRecurring: [] }, { x: 1 }, { holidays: jp }])
    for (const d of diagnoseCalendar(options as never))
      assert.ok(!["deprecated-option", "unknown-option"].includes(d.code), JSON.stringify(d));
});
