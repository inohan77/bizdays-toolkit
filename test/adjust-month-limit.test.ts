/**
 * The search within the month of the modified conventions (decisions.md #41): checks adjust against a plain
 * implementation written here, with random closed periods, closed weekdays and searchDayLimit (seed fixed).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, type BusinessDayConvention, type Weekday } from "../src/index.ts";

const DAY = 86_400_000;
const dayOf = (date: string): number => Date.parse(`${date}T00:00:00Z`) / DAY;
const dateOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
const monthOf = (day: number): string => dateOf(day).slice(0, 7);

/** A small generator of numbers with a fixed seed (mulberry32) */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

type Outcome = { readonly value: string } | { readonly error: string };

/**
 * The plain implementation: in the convention's direction within the month for up to `limit` days; then in the
 * opposite direction to the end of the month without a limit, a business day farther than `limit` days throwing
 * ("in its month"); then across the month in the convention's direction for up to `limit` days.
 */
function plainAdjust(
  open: (day: number) => boolean,
  date: string,
  convention: BusinessDayConvention,
  limit: number,
): Outcome & { readonly path: string } {
  const start = dayOf(date);
  if (open(start)) return { value: date, path: "open" };
  const across = (step: number, path: string) => {
    for (let i = 0; i < limit; i++) {
      if (open(start + i * step)) return { value: dateOf(start + i * step), path };
    }
    return { error: `No business day found within ${limit} days from ${date}`, path };
  };
  if (convention === "following") return across(1, "across");
  if (convention === "preceding") return across(-1, "across");
  const step = convention === "modified-following" ? 1 : -1;
  const month = monthOf(start);
  const inMonth = `No business day found within ${limit} days from ${date} in its month`;
  for (let i = 0; monthOf(start + i * step) === month; i++) {
    if (i >= limit) return { error: inMonth, path: "limited" };
    if (open(start + i * step)) return { value: dateOf(start + i * step), path: "month" };
  }
  for (let i = 0; monthOf(start - i * step) === month; i++) {
    if (open(start - i * step)) {
      return i >= limit
        ? { error: inMonth, path: i === limit ? "opposite beyond (boundary)" : "opposite beyond" }
        : {
            value: dateOf(start - i * step),
            path: i === limit - 1 ? "opposite (boundary)" : "opposite",
          };
    }
  }
  const crossed = across(step, "whole month closed");
  return crossed;
}

test("modified の調整の月の中の探索: 乱数の設定で、ここに書いた素朴な実装と全件で一致する（種を固定）", () => {
  const next = random(20261204);
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const conventions: readonly BusinessDayConvention[] = [
    "following",
    "preceding",
    "modified-following",
    "modified-preceding",
  ];
  const paths = new Map<string, number>();
  let calls = 0;
  const base = dayOf("2026-01-01");
  for (let n = 0; n < 300; n++) {
    const closedDates = Array.from({ length: int(1, 8) }, () => {
      const from = base + int(0, 364);
      return { from: dateOf(from), to: dateOf(from + int(0, 39)) };
    });
    const closedWeekdays: Weekday[] = next() < 0.5 ? [] : [0, 6];
    const searchDayLimit = int(1, 40);
    const calendar = createCalendar({ closedWeekdays, closedDates, searchDayLimit });
    const open = (day: number) =>
      !(closedWeekdays as readonly number[]).includes(new Date(day * DAY).getUTCDay()) &&
      !closedDates.some((r) => dayOf(r.from) <= day && day <= dayOf(r.to));
    for (let k = 0; k < 20; k++) {
      // Half of the days near the ends of a closed period (where the search runs far)
      const near = closedDates[int(0, closedDates.length - 1)]!;
      const date =
        next() < 0.5
          ? dateOf(dayOf(next() < 0.5 ? near.from : near.to) + int(-2, 2))
          : dateOf(base + int(0, 400));
      const convention = conventions[int(0, 3)]!;
      const expected = plainAdjust(open, date, convention, searchDayLimit);
      let actual: Outcome;
      try {
        actual = { value: calendar.adjust(date, { convention }) };
      } catch (e) {
        assert.equal((e as { code?: unknown }).code, "no-business-day");
        actual = { error: (e as Error).message };
      }
      const { path, ...outcome } = expected;
      assert.deepEqual(
        actual,
        outcome,
        `${JSON.stringify({ closedWeekdays, closedDates, searchDayLimit })} ${date} ${convention}`,
      );
      paths.set(path, (paths.get(path) ?? 0) + 1);
      calls++;
    }
  }
  const counts = Object.fromEntries([...paths].sort());
  console.log(`modified の月の中の探索: 呼び出し ${calls}、${JSON.stringify(counts)}`);
  // The calls that 0.33.0 changes, a month closed entirely, and the boundaries must all be checked
  for (const path of [
    "opposite beyond",
    "opposite beyond (boundary)",
    "opposite (boundary)",
    "whole month closed",
  ]) {
    assert.ok((paths.get(path) ?? 0) > 0, `no call took the path "${path}"`);
  }
});
