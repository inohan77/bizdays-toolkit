// The parts of the command-line tools (scripts/cli-parts.ts, 0.36.0): the arguments are read strictly, and a cut list
// says how many lines it left out.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { firstOf, optionArguments } from "../../scripts/cli-parts.ts";

test("引数の読み方: 知っている名前と値の組だけを受け、知らない引数・値のない名前・2 回書いた名前は誤り", () => {
  assert.deepEqual(
    [...optionArguments(["--base", "a", "--head", "b"], ["--base", "--head"])],
    [
      ["--base", "a"],
      ["--head", "b"],
    ],
  );
  assert.equal(optionArguments([], ["--base"]).size, 0);
  for (const [args, message] of [
    [["--hed", "b"], /unknown argument: --hed/],
    [["a"], /unknown argument: a/],
    [["--base"], /--base needs a value/],
    [["--base", "--head", "b"], /--base needs a value/],
    [["--base", "a", "--base", "b"], /--base is given twice/],
  ] as const)
    assert.throws(() => optionArguments(args, ["--base", "--head"]), message, args.join(" "));
});

test("引数の読み方: bench.ts・data-compare.ts・result-compare.ts・check-scaling.ts は同じ関数で読む", () => {
  for (const file of ["bench.ts", "data-compare.ts", "result-compare.ts", "scaling-parts.ts"]) {
    const text = readFileSync(new URL(`../../scripts/${file}`, import.meta.url), "utf8");
    assert.match(text, /from "\.\/cli-parts\.ts"/, file);
    assert.doesNotMatch(text, /args\.indexOf\(/, file);
  }
});

test("一覧の切り方: 上限を超えた一覧は、切った件数の行を足す", () => {
  const lines = Array.from({ length: 103 }, (_, i) => `l${i}`);
  assert.deepEqual(firstOf(lines, 100).slice(-2), ["l99", "…（ほか 3 件）"]);
  assert.equal(firstOf(lines, 100).length, 101);
  assert.deepEqual(firstOf(["a", "b"], 2), ["a", "b"]);
  // result-compare.ts cuts every list with it
  const compare = readFileSync(new URL("../../scripts/result-compare.ts", import.meta.url), "utf8");
  assert.doesNotMatch(compare, /\.slice\(0, (?:100|LIMIT)\)/);
});
