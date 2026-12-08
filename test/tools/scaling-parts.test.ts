/**
 * Parts of the check of the growth of the time (scripts/scaling-parts.ts).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  confirmedVerdicts,
  packageArgument,
  scalingVerdicts,
  timePerRun,
} from "../../scripts/scaling-parts.ts";

test("伸び方: 閾値以下の比は合格、超える比は失敗、既知の形は比を出すだけ", () => {
  const verdicts = scalingVerdicts(
    [
      { name: "linear", small: 10, large: 40, known: false },
      { name: "at threshold", small: 10, large: 60, known: false },
      { name: "square", small: 10, large: 160, known: false },
      { name: "known square", small: 10, large: 160, known: true },
    ],
    6,
  );
  assert.deepEqual(verdicts, [
    { name: "linear", ratio: 4, verdict: "ok" },
    { name: "at threshold", ratio: 6, verdict: "ok" },
    { name: "square", ratio: 16, verdict: "fail" },
    { name: "known square", ratio: 16, verdict: "known" },
  ]);
});

test("伸び方: 1 回の時間は、合わせて total 以上になるまで繰り返した平均の、最も小さい値", () => {
  // Runs of 30 ms, except the 9th to 16th calls of 25 ms: warm-up (call 1), then samples of 7 runs (210 ms),
  // 8 runs (200 ms: the loop stops at 200, not below it) and 7 runs
  let clock = 0;
  let calls = 0;
  const run = () => {
    calls++;
    clock += calls >= 9 && calls <= 16 ? 25 : 30;
  };
  assert.equal(
    timePerRun(run, () => clock, 200, 3),
    25,
  );
  assert.equal(calls, 1 + 7 + 8 + 7);
});

test("伸び方: 閾値を超えた形だけを測り直し、2 回とも超えたときだけ失敗にする", () => {
  const first = scalingVerdicts(
    [
      { name: "linear", small: 10, large: 40, known: false },
      { name: "noise", small: 10, large: 90, known: false },
      { name: "square", small: 10, large: 160, known: false },
      { name: "known", small: 10, large: 160, known: true },
    ],
    8,
  );
  const measured: number[] = [];
  const again = [
    undefined,
    { name: "noise", small: 10, large: 45, known: false },
    { name: "square", small: 10, large: 150, known: false },
  ];
  const verdicts = confirmedVerdicts(
    first,
    (i) => {
      measured.push(i);
      return again[i]!;
    },
    8,
  );
  assert.deepEqual(measured, [1, 2]);
  assert.deepEqual(verdicts, [
    { name: "linear", ratio: 4, verdict: "ok" },
    { name: "noise", ratio: 4.5, verdict: "ok", first: 9 },
    { name: "square", ratio: 15, verdict: "fail", first: 16 },
    { name: "known", ratio: 16, verdict: "known" },
  ]);
});

test("伸び方: --package の値がない・-- で始まる・2 度・知らない引数は止まり、黙ってソースを測らない", () => {
  assert.equal(packageArgument([]), undefined);
  assert.equal(packageArgument(["--package", "old"]), "old");
  for (const args of [
    ["--package"],
    ["--package", "--x"],
    ["--package", "a", "--package", "b"],
    ["old"],
    ["--pkg", "a"],
  ])
    assert.throws(() => packageArgument(args), Error, args.join(" "));
});
