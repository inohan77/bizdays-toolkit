// How the library treats a known key depending on how it is passed, arrays in other forms, and unknown keys (T-6 of
// RELEASING.md, "品質の確認"; test/support/input-forms.ts).
// The record (etc/input-forms.json) is the table of rules (for every level and form, the treatment most keys have)
// and the rows that differ from it. 0.34.2 reads the levels differently (the causes R1, R2 and R4 of test/support/record-lists.ts); 0.35.0
// rewrites the table of rules to "効く" for every known key in every form and "誤り" for unknown keys (except the
// migration functions and the names of a holiday), and the rows marked "remove" disappear. A row that stays has the
// reason. 0.36.0 reads only the own enumerable properties of the holidays and of the definition of
// createHolidayProvider: there the forms that are not own enumerable properties are "省いたときと同じ".
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type FormRow, observeForms, rulesOf } from "./support/input-forms.ts";
import { deprecatedKeys } from "./support/public-calls.ts";
import { listDifference, markProblems, type Marked } from "./support/record-lists.ts";

const LIST = "etc/input-forms.json";
const list = JSON.parse(readFileSync(new URL(`../${LIST}`, import.meta.url), "utf8")) as {
  rules: Record<string, Record<string, string>>;
  mismatches: (FormRow & Marked)[];
};

const { rows, problems, times } = observeForms(deprecatedKeys(new URL("../src/", import.meta.url)));
const { rules, mismatches } = rulesOf(rows);
const keyOf = (r: FormRow): string => `${r.entry} ${r.level} ${r.key} ${r.form}`;

test("入力の読み方: どの段の知っているキーにも、結果を変える見本の値か、確かめない理由がある", () => {
  console.log(`観測 ${rows.length} 行。length の大きい配列: ${times.join(", ")}`);
  assert.deepEqual(problems, []);
  // A value whose own and left-out results are the same tells nothing about the forms
  assert.deepEqual(
    rows.filter((r) => r.treatment === "見分けられない").map(keyOf),
    [],
    "見本の値で見分けられない行",
  );
});

test(`入力の読み方: 決まりの表は ${LIST} の rules と同じ`, () => {
  assert.deepEqual(rules, list.rules);
});

test(`入力の読み方: 決まりに合わない行は、どれも ${LIST} の mismatches にあり、扱いも同じ`, () => {
  const { added, stale, changed } = listDifference(
    new Map(mismatches.map((r) => [keyOf(r), r.treatment])),
    new Map(list.mismatches.map((r) => [keyOf(r), r.treatment])),
  );
  // The three are shown together (a stale row and a changed count of the same change are read side by side)
  assert.deepEqual({ added, changed, stale }, { added: [], changed: [], stale: [] });
});

test(`入力の読み方: ${LIST} の行には、原因の印と 0.35.0 での扱いがある`, () => {
  assert.deepEqual(markProblems(LIST, list.mismatches, keyOf), []);
});
