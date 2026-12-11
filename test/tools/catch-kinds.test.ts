// The kinds of the catch clauses of src (scripts/catch-kinds-parts.ts, etc/catch-kinds.json; decisions.md
// #30): the table matches the clauses of this tree, and the judgement of checkKinds on made-up clauses
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkKinds, findCatches, type CatchClause } from "../../scripts/catch-kinds-parts.ts";

const clause = (fn: string, first: string, last = first, returns = 0): CatchClause => ({
  file: "src/core/date.ts",
  fn,
  first,
  last,
  returns,
  line: 1,
  lines: [2],
  sameLineAsTry: false,
});

test("catch 節の種類: この木の src の catch 節は、どれも etc/catch-kinds.json に種類がある", () => {
  const kinds = JSON.parse(readFileSync("etc/catch-kinds.json", "utf8"));
  assert.deepEqual(checkKinds(findCatches("."), kinds), []);
});

test("catch 節の種類: 種類のない節・古い行・知らない種類・空の理由・文のない expected と decision を見つける", () => {
  const ok = { kind: "expected", why: "w" };
  assert.deepEqual(
    checkKinds([clause("f", "expectedOnly(error);", "return;")], {
      "src/core/date.ts|f|expectedOnly(error);": ok,
    }),
    [],
  );
  const found = checkKinds(
    [
      clause("a", "return false;"),
      clause("b", "return false;"),
      clause("c", "x();", "throw error;"),
      clause("d", "y();", "return;"),
      clause("e", "z();"),
    ],
    {
      "src/core/date.ts|b|return false;": ok,
      "src/core/date.ts|c|x();": { kind: "decision", why: "w" },
      "src/core/date.ts|d|y();": { kind: "decision", why: " " },
      "src/core/date.ts|e|z();": { kind: "other", why: "w" },
      "src/core/date.ts|gone|return;": ok,
    },
  );
  assert.deepEqual(
    found.map((p) => p.split(":")[0]),
    [
      "種類がない（etc/catch-kinds.json に足す）",
      '"expected" なのに、受けないものを投げ直す文で始まらない',
      '"decision" なのに、最初の文がこの呼び出しの印で返す文でないか、最後の文が throw error; でないか、ほかに return がある',
      "理由が空",
      '"decision" なのに、最初の文がこの呼び出しの印で返す文でないか、最後の文が throw error; でないか、ほかに return がある',
      '知らない種類 "other"',
      "表にあるのに見つからない（古い行）",
    ],
  );
});

test("catch 節の種類: 同じ鍵の節が 2 つあれば失敗し、atEdge の形は投げ直す文まで同じでなければ expected にならない", () => {
  const ok = { kind: "expected", why: "w" };
  const twice = [
    clause("f", "expectedOnly(error);", "return;"),
    clause("f", "expectedOnly(error);", "return;"),
  ];
  assert.deepEqual(
    checkKinds(twice, { "src/core/date.ts|f|expectedOnly(error);": ok }).map(
      (p) => p.split(":")[0],
    ),
    ["同じ鍵の節が 2 つ以上ある（表で見分けられない）"],
  );
  const forms = (first: string) =>
    checkKinds([clause("g", first, "return;")], { [`src/core/date.ts|g|${first}`]: ok });
  assert.deepEqual(forms("if (!atEdge(n, error, window)) throw error;"), []);
  assert.deepEqual(forms("if (!atEdge(n, error, window) && !isLostShift(error)) throw error;"), []);
  assert.equal(forms("if (!atEdge(n, error, window)) return false;").length, 1);
  assert.equal(forms("expectedOnly(error); // and more").length, 1);
});

test("catch 節の種類: decision はこの呼び出しの印で返す最初の文と、投げ直す最後の文と、1 つだけの return を持つ", () => {
  const decision = { kind: "decision", why: "w" };
  const one = (c: CatchClause, entry: { kind: string; why: string }) =>
    checkKinds([c], { [`src/core/date.ts|${c.fn}|${c.first}`]: entry });
  // A kind that is not used is not accepted (0.34.0 removed "rethrow": no clause had it)
  assert.equal(
    one(clause("r", "mark(error);", "throw error;"), { kind: "rethrow", why: "w" }).length,
    1,
  );
  const first = "if (error === stop) return problem!;";
  assert.deepEqual(one(clause("d", first, "throw error;", 1), decision), []);
  assert.equal(one(clause("d", first, "throw error;", 2), decision).length, 1);
  assert.equal(one(clause("d", first, "return problem;", 1), decision).length, 1);
  assert.equal(
    one(clause("d", "if (error === other) return problem!;", "throw error;", 1), decision).length,
    1,
  );
});
