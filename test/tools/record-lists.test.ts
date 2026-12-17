// The check that the record lists of the inspection tools only get shorter (scripts/check-record-lists.ts; rule 2
// of chapter 4 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import { addedKeys, LISTS, rowsOf } from "../../scripts/check-record-lists.ts";

test("check-record-lists: rows（etc/input-forms.json は mismatches）を読み、基準にないキーの行だけを足した行とする", () => {
  assert.deepEqual(rowsOf('{"rows":[{"a":1}]}'), [{ a: 1 }]);
  assert.deepEqual(rowsOf('{"rules":{},"mismatches":[{"b":2}]}'), [{ b: 2 }]);
  assert.deepEqual(rowsOf("{}"), []);
  const keyOf = LISTS["etc/read-twice.json"]!;
  const base = [
    { entry: "e", place: "p", count: 2 },
    { entry: "e", place: "q", count: 2 },
  ];
  // A removed row and a changed count are not additions; a row with a new key is
  assert.deepEqual(addedKeys([{ entry: "e", place: "p", count: 3 }], base, keyOf), []);
  assert.deepEqual(addedKeys([...base, { entry: "f", place: "p", count: 2 }], base, keyOf), [
    "f p",
  ]);
});
