// Rewriting saved options: migrateCalendarOptions, migrateScheduleOptions (0.30.0)
import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext, runInThisContext } from "node:vm";
import { createCalendar, createSchedule } from "../src/index.ts";
import {
  diagnoseCalendar,
  migrateCalendarOptions,
  migrateScheduleOptions,
} from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";

const stored = {
  holidays: jp,
  closedAnnual: [{ date: "12-31" }],
  closedRecurring: [
    { day: 25, onHolidayRule: "after-holiday" },
    { holiday: true, kinds: ["national"] },
  ],
  custom: { keep: true },
};

test("migrateCalendarOptions: 旧名のキーと値を書き換え、位置は元の設定の旧名で返す", () => {
  const { options, changes } = migrateCalendarOptions(stored);
  assert.deepEqual(changes, [
    { path: "holidays", from: "holidays", to: "holidayProvider" },
    { path: "closedAnnual", from: "closedAnnual", to: "closedAnnualDates" },
    { path: "closedRecurring", from: "closedRecurring", to: "closedRecurringRules" },
    { path: "closedRecurring[0].day", from: "day", to: "dayOfMonth" },
    { path: "closedRecurring[0].onHolidayRule", from: "onHolidayRule", to: "holidayOverlapPolicy" },
    { path: "closedRecurring[1].kinds[0]", from: "national", to: "regular" },
  ]);
  assert.equal((options as { holidayProvider?: unknown }).holidayProvider, jp, "提供元は同じ参照");
  assert.deepEqual(
    (options as Record<string, unknown>)["custom"],
    { keep: true },
    "知らないキーはそのまま",
  );
  assert.notEqual(
    (options as Record<string, unknown>)["custom"],
    stored.custom,
    "普通のオブジェクトは複製",
  );
  assert.ok(!Object.isFrozen(options));
  // Apart from the unknown key, the rewritten options are the options written with the new names (0.35.0 does not
  // read the old names, so the migration is the only way to read them)
  const { custom: _custom, ...known } = options as Record<string, unknown>;
  assert.deepEqual(known, {
    holidayProvider: jp,
    closedAnnualDates: [{ date: "12-31" }],
    closedRecurringRules: [
      { dayOfMonth: 25, holidayOverlapPolicy: "after-holiday" },
      { holiday: true, kinds: ["regular"] },
    ],
  });
  assert.deepEqual(
    diagnoseCalendar(known as never).filter((d) => d.severity === "error"),
    [],
  );
  assert.equal(createCalendar(known as never).isBusinessDay("2026-12-31"), false);
  // Applying it again changes nothing (options with new names only have empty changes)
  const again = migrateCalendarOptions(options);
  assert.deepEqual(again.changes, []);
  assert.deepEqual(again.options, options);
});

test("migrateCalendarOptions: 旧名と新しい名前の両方があるキーは書き換えず conflicting を返す", () => {
  const { options, changes } = migrateCalendarOptions({ closedAnnual: [], closedAnnualDates: [] });
  assert.deepEqual(changes, [
    { path: "closedAnnual", from: "closedAnnual", to: "closedAnnualDates", conflicting: true },
  ]);
  assert.deepEqual(Object.keys(options), ["closedAnnual", "closedAnnualDates"]);
  assert.throws(() => migrateCalendarOptions(null as never), /options must be a plain object/);
});

test("移行: 旧名と新しい名前のどちらかが明示的な undefined なら衝突にせず、値のあるほうを新しい名前で残す（キーの順番によらない）。changes の要素も凍結する（decisions.md の 4 番・6 番）", () => {
  const show = (v: unknown): string =>
    JSON.stringify(v, (_k, x: unknown) => (x === undefined ? "<undefined>" : x));
  const cases: [string, Record<string, unknown>, Record<string, unknown>][] = [
    [
      "旧名に値・後ろに新しい名前の undefined",
      { closedAnnual: ["12-31"], closedAnnualDates: undefined },
      { closedAnnualDates: ["12-31"] },
    ],
    [
      "新しい名前の undefined・後ろに旧名に値",
      { closedAnnualDates: undefined, closedAnnual: ["12-31"] },
      { closedAnnualDates: ["12-31"] },
    ],
    [
      "旧名の undefined・後ろに新しい名前に値",
      { closedAnnual: undefined, closedAnnualDates: ["12-31"] },
      { closedAnnualDates: ["12-31"] },
    ],
    [
      "新しい名前に値・後ろに旧名の undefined",
      { closedAnnualDates: ["12-31"], closedAnnual: undefined },
      { closedAnnualDates: ["12-31"] },
    ],
  ];
  for (const [label, options, expected] of cases) {
    const { options: out, changes } = migrateCalendarOptions(options as never);
    assert.equal(show(out), show(expected), label);
    assert.deepEqual(
      changes.map((c) => ({ ...c })),
      [{ path: "closedAnnual", from: "closedAnnual", to: "closedAnnualDates" }],
      label,
    );
    // The rewritten options are read with the new name: 12-31 is closed
    assert.equal(createCalendar(out).isBusinessDay("2026-12-31"), false, label);
    assert.deepEqual(
      diagnoseCalendar(out).map((d) => d.code),
      [],
      label,
    );
  }
  // With a value on both sides it is a conflict as before (not rewritten)
  const conflict = migrateCalendarOptions({
    closedAnnual: ["12-31"],
    closedAnnualDates: ["12-30"],
  } as never);
  assert.deepEqual(
    conflict.changes.map((c) => ({ ...c })),
    [{ path: "closedAnnual", from: "closedAnnual", to: "closedAnnualDates", conflicting: true }],
  );
  assert.deepEqual(Object.keys(conflict.options), ["closedAnnual", "closedAnnualDates"]);
  // The array and elements of changes are frozen (options is meant to be saved again and is not)
  for (const result of [
    migrateCalendarOptions({ closedAnnual: [], maxSearchDays: 10 } as never),
    migrateScheduleOptions({ weekdayValues: [1, 1, 1, 1, 1, 1, 1], holiday: "weekday" } as never),
  ]) {
    assert.ok(result.changes.length > 0);
    assert.ok(Object.isFrozen(result.changes));
    for (const change of result.changes) assert.ok(Object.isFrozen(change), change.path);
  }
});

test('migrateScheduleOptions: holiday の "weekday" は holidayPolicy の "ignore"、値は同じ参照', () => {
  const value = { open: "10:00" };
  const { options, changes } = migrateScheduleOptions<unknown>({
    weekly: [value, value, value, value, value, value, value],
    holiday: "weekday",
    recurring: [{ day: -1, value }],
  });
  assert.deepEqual(changes, [
    { path: "weekly", from: "weekly", to: "weekdayValues" },
    { path: "holiday", from: "holiday", to: "holidayPolicy" },
    { path: "recurring", from: "recurring", to: "recurringRules" },
    { path: "recurring[0].day", from: "day", to: "dayOfMonth" },
    { path: "holiday", from: "weekday", to: "ignore" },
  ]);
  assert.equal(options.recurringRules![0]!.value, value, "スケジュールの値は複製しない");
  assert.equal(options.weekdayValues[0], value, "曜日ごとの値も複製しない");
  assert.equal(createSchedule(options).valueOn("2026-10-31"), value);
});

test("移行: 別の実行環境で作った設定も、入れ子の規則まで同じ実行環境の設定と同じに書き換え、入力の規則を共有しない（decisions.md の 8 番）", () => {
  // [name, function, expression of the options, key of the rule list after rewriting, key of the old-name rule list]
  const cases: [
    string,
    (o: object) => { options: object; changes: unknown },
    string,
    string,
    string,
  ][] = [
    [
      "migrateCalendarOptions",
      migrateCalendarOptions,
      "({ closedRecurring: [{ day: 1 }, { weekday: 1, nth: 2 }], maxSearchDays: 100 })",
      "closedRecurringRules",
      "closedRecurring",
    ],
    [
      "migrateScheduleOptions",
      migrateScheduleOptions,
      '({ weekly: ["c", "o", "o", "o", "o", "o", "c"], holiday: "weekday", recurring: [{ day: -1, value: { open: "10:00" } }] })',
      "recurringRules",
      "recurring",
    ],
  ];
  for (const [name, migrate, source, to, from] of cases) {
    // The same expression is evaluated in this realm and in another one
    const local = runInThisContext(source) as Record<string, unknown>;
    const foreign = runInNewContext(source) as Record<string, unknown>;
    const a = migrate(local);
    const b = migrate(foreign);
    assert.equal(JSON.stringify(b.options), JSON.stringify(a.options), name);
    assert.deepEqual(b.changes, a.changes, name);
    const before = (foreign[from] as Record<string, unknown>[])[0]!;
    const after = (b.options as Record<string, Record<string, unknown>[]>)[to]![0]!;
    assert.notEqual(after, before, `${name}: 規則は複製する`);
    if ("value" in before)
      assert.equal(after["value"], before["value"], `${name}: スケジュールの値は複製しない`);
  }
});

const nationalAfter = (options: Record<string, unknown>): unknown =>
  (
    migrateCalendarOptions({
      ...options,
      closedRecurringRules: [{ holiday: true, kinds: ["national"] }],
    } as never).options as { readonly closedRecurringRules: readonly { readonly kinds: unknown }[] }
  ).closedRecurringRules[0]!.kinds;

test('移行の kinds の "national" の書き換えは、作成と同じく、holidayProvider の null を旧名の holidays に読み替えない（decisions.md の 6 番）', () => {
  assert.deepEqual(nationalAfter({ holidayProvider: jp }), ["regular"]);
  assert.deepEqual(nationalAfter({ holidays: jp }), ["regular"]);
  // null is not read as "only the Japanese provider" (wrong options that throw at creation)
  assert.deepEqual(nationalAfter({ holidayProvider: null, holidays: jp }), ["national"]);
});

test('移行の kinds の "national" の書き換えは、作成と同じく、holidayProvider の配列の穴を飛ばさない（decisions.md の 6 番）', () => {
  assert.deepEqual(nationalAfter({ holidayProvider: [jp, jp] }), ["regular"]);
  const holed: unknown[] = [jp];
  holed.length = 2;
  holed.push(jp);
  assert.deepEqual(nationalAfter({ holidayProvider: holed }), ["national"]);
});

test("移行: 深い入れ子（2 万段）も、自分の __proto__ のキーも写す。__proto__ の中身は設定として読まない（0.33.2）", () => {
  let nested: Record<string, unknown> = {};
  for (let i = 0; i < 20000; i++) nested = { a: nested };
  for (const migrate of [migrateCalendarOptions, migrateScheduleOptions] as const) {
    const deep = migrate({ custom: nested } as never).options as Record<string, unknown>;
    assert.notEqual(deep["custom"], nested);
    const parsed = JSON.parse(
      '{"__proto__":{"holidayProvider":{"id":"JP"}},"closedRecurringRules":[{"holiday":true,"kinds":["national"]}],"recurringRules":[{"holiday":true,"kinds":["national"],"value":1}]}',
    ) as object;
    const { options, changes } = migrate(parsed as never);
    assert.deepEqual(changes, []);
    assert.equal(Object.hasOwn(options, "__proto__"), true);
    assert.equal(Object.getPrototypeOf(options), Object.prototype);
  }
});

test("移行: 写す部分に循環があれば invalid-argument（0.33.2。0.33.1 はコードのない RangeError）", () => {
  const self: Record<string, unknown> = { closedWeekdays: [0] };
  self["self"] = self;
  const list: unknown[] = [];
  list.push({ inner: [list] });
  const rule: Record<string, unknown> = { weekday: 1 };
  rule["me"] = rule;
  const cases: [string, object][] = [
    ["一番上", self],
    ["未知のキーの中の配列", { custom: list }],
    ["規則の中", { closedRecurringRules: [rule], recurringRules: [rule] }],
  ];
  for (const migrate of [migrateCalendarOptions, migrateScheduleOptions] as const) {
    for (const [label, options] of cases) {
      assert.throws(
        () => migrate(options as never),
        {
          name: "RangeError",
          code: "invalid-argument",
          message: "options must not contain a cycle",
        },
        label,
      );
    }
  }
});

test("移行: 0.33.1 と同じ結果の形（同じ規則を 2 回並べた配列、提供元の中の循環、weekdayValues の要素を通る循環）と、何か所から指す値の共有（0.33.2）", () => {
  // The same rule object twice: each position is rewritten and reported on its own
  const day = { day: 5 };
  const twice = migrateCalendarOptions({ closedRecurring: [day, day] });
  assert.deepEqual(twice.options.closedRecurringRules, [{ dayOfMonth: 5 }, { dayOfMonth: 5 }]);
  assert.deepEqual(
    twice.changes.map((c) => c.path),
    ["closedRecurring", "closedRecurring[0].day", "closedRecurring[1].day"],
  );
  // A cycle inside a provider is not entered (the provider is shared, not copied)
  const provider: Record<string, unknown> = { ...jp };
  provider["self"] = provider;
  assert.equal(
    migrateCalendarOptions({ holidayProvider: provider }).options.holidayProvider,
    provider,
  );
  // The elements of weekdayValues are not copied, so a cycle through them is kept
  const value: Record<string, unknown> = { open: true };
  value["self"] = value;
  const weekly = migrateScheduleOptions({
    weekdayValues: [value, value, value, value, value, value, value],
  });
  assert.equal(weekly.options.weekdayValues![0], value);
  // A value reached from several places is copied once and its copy is shared (0.33.1 copied each place: 20
  // levels took about half a second, 24 ended the process)
  let shared: Record<string, unknown> = { leaf: [1] };
  for (let i = 0; i < 20; i++) shared = { a: shared, b: shared };
  const copied = migrateCalendarOptions({ custom: shared }).options as unknown as {
    custom: { a: unknown; b: unknown };
  };
  assert.notEqual(copied.custom, shared);
  assert.equal(copied.custom.a, copied.custom.b);
});
