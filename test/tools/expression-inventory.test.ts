// The parts of the expression list (scripts/expression-inventory.ts; T-3 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import { instrumentSource, reachedOf, type Site } from "../../scripts/expression-inventory.ts";

test("instrumentSource: テンプレートの ${…}・比べの両辺・文字列の +・String(・Number(・.join( を __s で包み、関数の名前と式を記録する", () => {
  const sites: Site[] = [];
  const text = instrumentSource(
    [
      "export function f(a: number, b: string[]): string {",
      "  if (a < 1) return `x${a}`;",
      '  return "y" + b.join(",") + String(a) + Number(b[0]);',
      "}",
      "const g = (o: object) => `${String(o)}`;",
    ].join("\n"),
    "sample.ts",
    sites,
  );
  assert.deepEqual(
    sites.map((s) => `${s.function} ${s.kind} ${s.expression}`),
    [
      // An inner expression is visited (and numbered) before the expression that wraps it
      "f compare a",
      "f compare 1",
      "f template a",
      "f join b",
      'f concat b.join(",")',
      "f String a",
      "f concat String(a)",
      "f Number b[0]",
      "f concat Number(b[0])",
      "g String o",
      "g template String(o)",
    ],
  );
  assert.match(text, /^declare const __s/);
  assert.match(text, /__s\(a, 0\) < __s\(1, 1\)/);
  assert.doesNotMatch(text, /__s\("y"/);
});

test("reachedOf: 利用者のオブジェクトが届いた式だけを、関数と式の文の順に、同じ式は 1 行にして返す", () => {
  const site = (id: number, fn: string, expression: string): Site => ({
    id,
    file: "sample.ts",
    function: fn,
    kind: "template",
    expression,
  });
  const sites = [site(0, "b", "v"), site(1, "a", "w"), site(2, "a", "w"), site(3, "c", "z")];
  assert.deepEqual(
    reachedOf(sites, { "0": 1, "1": 2, "2": 1, "passed 3": 1 }).map(
      (r) => `${r.function} ${r.expression}`,
    ),
    ["a w", "b v"],
  );
});
