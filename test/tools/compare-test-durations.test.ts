/** scripts/compare-test-durations.ts: the times of the top-level tests of a TAP log, and the rows of two logs */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { durationRows, testDurations } from "../../scripts/compare-test-durations.ts";

const LOG = [
  "2026-11-26T06:42:57.1234567Z TAP version 13",
  "2026-11-26T06:42:57.1234567Z # Subtest: a",
  "2026-11-26T06:42:57.1234567Z     # Subtest: inner",
  "2026-11-26T06:42:57.1234567Z     ok 1 - inner",
  "2026-11-26T06:42:57.1234567Z       ---",
  "2026-11-26T06:42:57.1234567Z       duration_ms: 999",
  "2026-11-26T06:42:57.1234567Z ok 1 - a",
  "2026-11-26T06:42:57.1234567Z   ---",
  "2026-11-26T06:42:57.1234567Z   duration_ms: 1500.5",
  "not ok 2 - b",
  "  ---",
  "  duration_ms: 20",
  "ok 3 - c # SKIP not now",
  "  ---",
  "  duration_ms: 0.1",
].join("\n");

describe("testDurations", () => {
  test("いちばん外のテストの duration_ms だけ（時刻の前置き・失敗・SKIP の印を除いた名前）", () => {
    assert.deepEqual(
      [...testDurations(LOG)],
      [
        ["a", 1500.5],
        ["b", 20],
        ["c", 0.1],
      ],
    );
  });
});

describe("durationRows", () => {
  test("両方にあるテストを、差の絶対値の大きい順に", () => {
    const a = new Map([
      ["x", 100],
      ["y", 50],
      ["only-a", 1],
    ]);
    const b = new Map([
      ["x", 90],
      ["y", 80],
      ["only-b", 1],
    ]);
    assert.deepEqual(durationRows(a, b), [
      ["y", 50, 80, 30],
      ["x", 100, 90, -10],
    ]);
  });
});
