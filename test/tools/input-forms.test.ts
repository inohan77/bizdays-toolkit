// The parts of the record of input forms (test/support/input-forms.ts; T-6 of RELEASING.md, "品質の確認")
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
  // The message is not part of the treatment
  assert.equal(
    treatmentOf("ok 1", "ok 2", "誤り(invalid-date) Invalid date (x): undefined"),
    "誤り(invalid-date)",
  );
});

test("treatmentOf: 自分の項目でない渡し方は、省いたときと同じ戻り値か、同じ code と文なら「省いたときと同じ」（0.36.0）", () => {
  for (const form of ["継承した項目", "プロトタイプの getter", "列挙できない項目"]) {
    assert.equal(treatmentOf("ok 1", "ok 2", "ok 2", false, form), "省いたときと同じ");
    assert.equal(
      treatmentOf("ok 1", "誤り(invalid-date) a", "誤り(invalid-date) a", false, form),
      "省いたときと同じ",
    );
    // The same code with another message is not the same as left out
    assert.equal(
      treatmentOf("ok 1", "誤り(invalid-date) a", "誤り(invalid-date) b", false, form),
      "誤り(invalid-date)",
    );
    assert.equal(treatmentOf("ok 1", "ok 2", "ok 1", false, form), "効く");
    assert.equal(treatmentOf("ok 1", "ok 2", "ok 2", true, form), "黙って無視（診断が知らせる）");
  }
  // The own forms keep the earlier names
  assert.equal(treatmentOf("ok 1", "ok 2", "ok 2", false, "自分の getter"), "黙って無視");
  assert.equal(treatmentOf("ok 1", "誤り(x) a", "誤り(x) a", false, "Proxy"), "誤り(x)");
});

test("outcomeOf: 値は JSON、ライブラリの誤りは code と文、ほかの例外はクラスで書く", () => {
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
