// The check that the record lists of the inspection tools only get shorter (scripts/check-record-lists.ts; rule 2
// of chapter 4 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import { addedKeys, baseText, LISTS, rowsOf } from "../../scripts/check-record-lists.ts";
import { inGitWorkTree } from "../../scripts/git-work-tree.ts";
import { skipWhen } from "../support/skip.ts";

// Built by joining parts, so that check-package does not take them for references to files of the repository
const LIST = ["etc", "a.json"].join("/");
const MISSING = ["etc", "no-such-list.json"].join("/");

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

test("check-record-lists: 基準にファイルがない一覧は新しい一覧、git が基準を読めない一覧は読めない（失敗）として分ける", () => {
  const run =
    (lsTree: string | undefined, show: string | undefined) =>
    (args: readonly string[]): string | undefined =>
      args[0] === "ls-tree" ? lsTree : show;
  assert.equal(baseText(LIST, "origin/main", run("", undefined)), "new");
  assert.equal(baseText(LIST, "origin/main", run(undefined, undefined)), "unreadable");
  assert.equal(baseText(LIST, "origin/main", run(`${LIST}\n`, undefined)), "unreadable");
  assert.equal(baseText(LIST, "origin/main", run(`${LIST}\n`, '{"rows":[]}')), '{"rows":[]}');
});

test(
  "check-record-lists: 本物の git で、存在しない基準は読めない（失敗）、今の木（HEAD）にない一覧は新しい",
  { skip: skipWhen("no-git", !inGitWorkTree()) },
  () => {
    assert.equal(baseText("etc/read-twice.json", "no-such-ref-0123456789"), "unreadable");
    assert.equal(baseText(MISSING, "HEAD"), "new");
  },
);
