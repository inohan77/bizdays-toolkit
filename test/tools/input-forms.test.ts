// The parts of the record of input forms (test/support/input-forms.ts; T-6 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ARRAY_FORMS,
  FORMS,
  groupOf,
  outcomeOf,
  rulesOf,
  treatmentOf,
  typeKeys,
  typesWithMembers,
  typoOf,
} from "../support/input-forms.ts";

test("treatmentOf: 自分の項目・省いたときと比べて、効く・黙って無視・誤り・見分けられないを決める", () => {
  assert.equal(treatmentOf("ok 1", "ok 2", "ok 1"), "効く");
  assert.equal(treatmentOf("ok 1", "ok 2", "ok 2"), "黙って無視");
  assert.equal(treatmentOf("ok 1", "ok 2", "ok 2", true), "黙って無視（診断が知らせる）");
  assert.equal(treatmentOf("ok 1", "ok 2", "ok 3"), "ほかの結果");
  assert.equal(treatmentOf("ok 1", "ok 1", "ok 1"), "見分けられない");
  assert.equal(treatmentOf("ok 1", "ok 2", "誤り(invalid-option)"), "誤り(invalid-option)");
  assert.equal(treatmentOf("ok 1", "ok 2", "code のない例外(TypeError)"), "code のない例外");
});

test("outcomeOf: 値は JSON、ライブラリの誤りは code、ほかの例外はクラスで書く", () => {
  assert.equal(
    outcomeOf(() => ({ a: 1 })),
    'ok {"a":1}',
  );
  assert.equal(
    outcomeOf(() => {
      throw new TypeError("x");
    }),
    "code のない例外(TypeError)",
  );
});

test("typoOf・typeKeys: 知らないキーは知っているキーと重ならず、型のキーは never・非推奨・入れ子の型の項目を除く", () => {
  assert.equal(typoOf("closedWeekdays", ["closedWeekdays"]), "closedWeekday");
  assert.equal(typoOf("ab", ["ab", "a"]), "abx");
  const api = [
    "### T (@public)",
    "",
    "```ts",
    "export interface T {",
    "    readonly a?: number;",
    "    readonly b: never;",
    "    readonly c?: (h: H) => {",
    "        readonly inner: string;",
    "    };",
    "    readonly d: readonly [",
    "        number",
    "    ];",
    "    readonly old?: number;",
    "}",
    "```",
  ].join("\n");
  assert.deepEqual(typeKeys(api, ["T"], new Set(["T.old"])), ["a", "c", "d"]);
  assert.throws(() => typeKeys(api, ["U"], new Set()), /U is not in etc\/api.md/);
});

test("FORMS・ARRAY_FORMS: 渡し方ごとに、キーが自分の項目でなくなる・配列の読み方で値が変わる形を作る", () => {
  const base = { a: 1, b: 2 };
  const inherited = FORMS["継承した項目"]!(base, "a") as Record<string, unknown>;
  assert.equal(Object.hasOwn(inherited, "a"), false);
  assert.equal(inherited["a"], 1);
  const hidden = FORMS["列挙できない項目"]!(base, "a");
  assert.deepEqual(Object.keys(hidden), ["b"]);
  const proto = FORMS["プロトタイプの getter"]!(base, "a") as Record<string, unknown>;
  assert.equal(proto["a"], 1);
  assert.deepEqual(Object.keys(proto), ["b"]);
  assert.equal(Array.isArray(ARRAY_FORMS["別の実行環境の配列"]!([1])), true);
  assert.deepEqual([...ARRAY_FORMS["自前の Symbol.iterator"]!([1, 2])], []);
  assert.equal(ARRAY_FORMS["穴"]!([1]).length, 2);
  assert.equal(1 in ARRAY_FORMS["穴"]!([1]), false);
});

test("rulesOf・groupOf: 段（移行の関数は別）と渡し方ごとに多い扱いを決まりにし、違う行を返す", () => {
  const row = (entry: string, key: string, treatment: string) => ({
    entry,
    level: "L",
    key,
    form: "F",
    treatment,
  });
  const rows = [
    row("createCalendar", "a", "効く"),
    row("createCalendar", "b", "効く"),
    row("createCalendar", "c", "黙って無視"),
    row("migrateCalendarOptions", "a", "黙って無視"),
  ];
  assert.equal(groupOf(rows[3]!), "L（移行の関数）");
  const { rules, mismatches } = rulesOf(rows);
  assert.deepEqual(rules, { L: { F: "効く" }, "L（移行の関数）": { F: "黙って無視" } });
  assert.deepEqual(mismatches, [rows[2]]);
});

test("typesWithMembers: 項目を持つ非推奨でない型だけを、名前の順に返す", () => {
  const api = [
    "### B (@public)",
    "```ts",
    "export interface B {",
    "    readonly x: number;",
    "}",
    "```",
    "### Old (@public, @deprecated)",
    "```ts",
    "export interface Old {",
    "    readonly y: number;",
    "}",
    "```",
    "### A (@public)",
    "```ts",
    "export type A = string;",
    "```",
    "### C (@public)",
    "```ts",
    "export interface C {",
    "    readonly z?: string;",
    "}",
    "```",
  ].join("\n");
  assert.deepEqual(typesWithMembers(api), ["B", "C"]);
});
