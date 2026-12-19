// The check that the record lists of the inspection tools only get shorter (scripts/check-record-lists.ts)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addedKeys,
  baseText,
  compareLists,
  LISTS,
  rowsOf,
} from "../../scripts/check-record-lists.ts";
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

test("check-record-lists: 基準にあって今の木にない一覧は失敗（行が 0 の一覧もファイルを残す）。基準にも今の木にもない一覧は通る", () => {
  const lists = Object.keys(LISTS);
  const empty = '{"rows":[]}';
  const all = compareLists(
    "origin/main",
    () => empty,
    () => empty,
  );
  assert.deepEqual(all.problems, []);
  assert.equal(all.counts.length, lists.length);
  const removed = lists[0]!;
  const gone = compareLists(
    "origin/main",
    (file) => (file === removed ? undefined : empty),
    () => empty,
  );
  assert.deepEqual(gone.problems, [
    `${removed}: the list is in origin/main and not in the tree (a list with no rows keeps its file)`,
  ]);
  const neither = compareLists(
    "origin/main",
    (file) => (file === removed ? undefined : empty),
    (file) => (file === removed ? "new" : empty),
  );
  assert.deepEqual(neither.problems, []);
  assert.ok(neither.counts.includes(`${removed} absent`));
  const unreadable = compareLists(
    "origin/main",
    () => empty,
    () => "unreadable",
  );
  assert.equal(unreadable.problems.length, lists.length);
});

test(
  "check-record-lists: 本物の git で、存在しない基準は読めない（失敗）、今の木（HEAD）にない一覧は新しい",
  { skip: skipWhen("no-git", !inGitWorkTree()) },
  () => {
    assert.equal(baseText("etc/read-twice.json", "no-such-ref-0123456789"), "unreadable");
    assert.equal(baseText(MISSING, "HEAD"), "new");
  },
);
