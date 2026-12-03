// The strict random checks of no-more-matches and expired (0.33.0. decisions.md #30): removing the reported rules
// changes no day from asOf on, also a day that throws with the rules and gives a result without them. The promise
// inventory compares only days that could be judged before and does not find such a change (test/support/
// ends-random.ts). Without DIAGNOSE_ENDS_FULL=1 a part of the settings is checked; CI checks all of them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { flagEnv } from "./support/env.ts";
import { checkLongBlocks, checkRuleShapes, type EndsCheck } from "./support/ends-random.ts";

/** Every random setting is checked (DIAGNOSE_ENDS_FULL=1; the diagnose-ends job of CI) */
const FULL = flagEnv("DIAGNOSE_ENDS_FULL");
const note = FULL ? "（全件）" : "（抜き出し。全件は DIAGNOSE_ENDS_FULL=1）";

const expectHolds = (label: string, result: EndsCheck): void => {
  console.log(
    `${label}: 設定 ${result.settings}、出た ${result.reported} ${JSON.stringify(result.counts)}、変わった日 ${result.findings.length}${note}`,
  );
  assert.deepEqual(result.findings.slice(0, 3), []);
  assert.ok(result.reported > 0, "出た項目が 0 件");
};

test('no-more-matches と expired の厳しい確かめ: 祝日の続き（31 日より長いものを含む）のそばの "after-holiday" の規則', () => {
  for (const seed of FULL ? [1, 7] : [1])
    expectHolds(`祝日の続き（種 ${seed}）`, checkLongBlocks(FULL ? 1000 : 40, seed));
});

test("no-more-matches の厳しい確かめ: 11 の形の規則（営業日カレンダーとスケジュール、提供元 5 通り、asOf のそばの個別の日付）", () => {
  for (const seed of FULL ? [20261203, 7] : [20261203])
    expectHolds(`規則の形（種 ${seed}）`, checkRuleShapes(FULL ? 1500 : 50, seed));
});
