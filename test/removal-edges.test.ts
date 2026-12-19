/**
 * The removal check of the promise (decisions.md #31: the reported rules can be removed together) on options whose
 * effective periods touch the ends of the diagnostic range, down to one day at an end (T3 of docs/development-log.md, 0.32.10),
 * and, on small random options whose dates and rules overlap, the removal check and the completeness of the
 * sequential removal of scripts/promise-claims.ts (T5). The days compared are every day of the diagnostic range
 * (test/support/promise-days.ts).
 * SMALL_OVERLAP_FULL=1 runs the full set of T5 (CI); otherwise 1 in 300 of it (1 in 100 until 0.32.10; reduced
 * after 0.32.10 to make room in the time limit of pnpm check, the full set running in the removal-edges jobs of CI). With SMALL_OVERLAP_FULL=1,
 * SMALL_OVERLAP_PART=k/m runs only the options whose number leaves k - 1 when divided by m (CI splits the full set
 * into jobs of 10 minutes at most).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, createSchedule } from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { checkComplete } from "../scripts/promise-claims.ts";
import {
  compareRemoval,
  promiseDays,
  removablePaths,
  removePaths,
  resultsOf,
} from "./support/promise-days.ts";
import { flagEnv } from "./support/env.ts";

type Obj = Record<string, unknown>;
const days = promiseDays();
const judgeOf =
  (calendar: boolean) =>
  (o: Obj): ((d: string) => unknown) => {
    if (calendar) {
      const c = createCalendar(o as never);
      return (d) => c.isBusinessDay(d);
    }
    const s = createSchedule(o as never);
    return (d) => s.valueOn(d);
  };
const diagnose = (calendar: boolean, o: Obj) =>
  calendar ? diagnoseCalendar(o as never) : diagnoseSchedule(o as never);

/** The first day that the removal of the reported items changes, or undefined */
const removalChange = (calendar: boolean, o: Obj): string | undefined => {
  const paths = removablePaths(o, diagnose(calendar, o));
  if (paths.length === 0) return undefined;
  const judge = judgeOf(calendar);
  const diff = compareRemoval(
    resultsOf(judge(o), days),
    resultsOf(judge(removePaths(o, paths)), days),
  );
  const i = diff.changed[0] ?? diff.throws[0];
  return i === undefined ? undefined : `${days[i]!} removed ${JSON.stringify(paths)}`;
};

const ALL_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const W7 = ["a", "a", "a", "a", "a", "a", "a"];
/** Effective periods at the ends of the diagnostic range, down to one day */
const PERIODS: [string | null, string | null][] = [
  ["2099-12-31", null],
  [null, "1955-01-01"],
  ["2099-12-30", null],
  [null, "1955-01-02"],
  ["1955-01-01", "1955-01-01"],
  ["2099-12-31", "2099-12-31"],
  ["2099-12-25", "2100-01-05"],
  ["1954-12-25", "1955-01-01"],
  ["2030-06-15", "2030-06-15"],
  ["2001-01-01", "2001-01-01"],
  ["2028-12-31", "2028-12-31"],
];

test("T3: 有効期間が診断の範囲の端の 1 日だけの規則を含む設定でも、出た規則をまとめて取り除いて結果が変わらない", () => {
  let checked = 0;
  const found: string[] = [];
  for (const [f, t] of PERIODS) {
    const p = { ...(f ? { effectiveFrom: f } : {}), ...(t ? { effectiveTo: t } : {}) };
    const options: [string, boolean, Obj][] = [
      ["every day of the month", true, { closedRecurringRules: [{ dayOfMonth: ALL_DAYS, ...p }] }],
      [
        "weekdays",
        true,
        { closedRecurringRules: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, ...p })) },
      ],
      [
        "annual",
        true,
        {
          closedAnnualDates: [
            { date: "12-31", ...p },
            { date: "01-01", ...p },
            { from: "12-29", to: "01-03", ...p },
          ],
        },
      ],
      [
        "with a rule over the whole range",
        true,
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [
            { dayOfMonth: 15 },
            { dayOfMonth: ALL_DAYS, ...p },
            { dayOfMonth: 31, months: [12], ...p },
            { dayOfMonth: 1, months: [1], ...p },
          ],
        },
      ],
      [
        "open over closed",
        true,
        {
          closedWeekdays: [0, 1, 2, 3, 4, 5, 6],
          openRecurringRules: [{ dayOfMonth: ALL_DAYS, ...p }],
        },
      ],
      [
        "own counting",
        true,
        {
          closedWeekdays: [0, 6],
          closedRecurringRules: [
            { businessDayOfMonth: 1, ...p },
            { businessDayOfMonth: -1, ...p },
            { dayOfMonth: ALL_DAYS, ...p },
          ],
        },
      ],
      [
        "schedule",
        false,
        {
          weekdayValues: W7,
          recurringRules: [
            { dayOfMonth: ALL_DAYS, value: "x", ...p },
            { dayOfMonth: 31, months: [12], value: "y", ...p },
          ],
          annualDates: [{ date: "01-01", value: "z", ...p }],
        },
      ],
    ];
    for (const [name, calendar, o] of options) {
      if (removablePaths(o, diagnose(calendar, o)).length > 0) checked++;
      const change = removalChange(calendar, o);
      if (change) found.push(`${name} ${f}..${t}: ${change}`);
    }
  }
  assert.deepEqual(found, []);
  // The check is not empty: items are reported and removed
  assert.ok(checked >= 40, String(checked));
});

/** A seeded random generator (mulberry32) */
const randomOf = (seed: number) => {
  let s = seed;
  return (n: number): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
};

/**
 * Small options whose elements overlap: dates in January to March 2027 and at the ends of the diagnostic range, the
 * same values on purpose, rules counting business days in half of them.
 */
function smallOverlap(rnd: (n: number) => number): [boolean, Obj] {
  const pick = <T>(a: readonly T[]): T => a[rnd(a.length)]!;
  const day = (): string =>
    rnd(8)
      ? `2027-${pick(["01", "01", "02", "03"])}-${String(pick([1, 2, 3, 4, 5, 8, 15, 28])).padStart(2, "0")}`
      : pick(["1955-01-01", "1955-01-03", "2099-12-31", "2099-12-28", "2100-01-02", "1954-12-31"]);
  const date = (): string | { from: string; to: string } => {
    if (rnd(3)) return day();
    const a = day();
    const b = day();
    return a <= b ? { from: a, to: b } : { from: b, to: a };
  };
  const period = (): Obj =>
    rnd(4) ? {} : rnd(2) ? { effectiveFrom: day() } : { effectiveTo: day() };
  const rule = (counting: boolean): Obj => {
    const k = rnd(counting ? 9 : 6);
    const base: Obj =
      k === 0
        ? { weekday: rnd(7) }
        : k === 1
          ? { dayOfMonth: pick([1, 2, 3, 4, 5, 15, 28, 31]) }
          : k === 2
            ? { dayOfMonth: pick([1, 2, 3]), months: [pick([1, 2, 3, 12])] }
            : k === 3
              ? { weekday: rnd(7), nth: pick([1, 2, 5, -1]) }
              : k === 4
                ? { cycle: pick([2, 3, 7]), anchor: day(), positions: [1] }
                : k === 5
                  ? { dayOfMonth: [1, 2, 3, 15, 28] }
                  : k === 6
                    ? { businessDayOfMonth: pick([1, 2, 3, -1, 20]) }
                    : k === 7
                      ? { businessDayOfWeek: pick([1, 2, -1, 5, 6]), weekStart: pick([0, 1]) }
                      : { businessDayOfMonth: [1, 2, 3] };
    return { ...base, ...period() };
  };
  const counting = rnd(2) === 0;
  const n = (max: number): number => rnd(max + 1);
  if (rnd(3))
    return [
      true,
      {
        closedWeekdays: pick([[0, 6], [], [0], [1, 4]]),
        closedDates: Array.from({ length: n(5) }, date),
        openDates: Array.from({ length: n(4) }, date),
        closedAnnualDates: Array.from({ length: n(3) }, () =>
          pick(["01-01", "01-02", "01-03", "12-31", { from: "12-29", to: "01-03" }, "02-15"]),
        ),
        closedRecurringRules: Array.from({ length: 1 + n(3) }, () => rule(counting)),
        openRecurringRules: Array.from({ length: n(3) }, () => rule(counting)),
      },
    ];
  const v = (): string => pick(["a", "a", "b", "c"]);
  return [
    false,
    {
      weekdayValues: Array.from({ length: 7 }, () => pick(["a", "a", "b"])),
      dates: Array.from({ length: n(6) }, () => {
        const d = date();
        return typeof d === "string" ? { date: d, value: v() } : { ...d, value: v() };
      }),
      annualDates: Array.from({ length: n(3) }, () => ({
        date: pick(["01-01", "01-02", "01-03", "12-31", "02-15"]),
        value: v(),
      })),
      recurringRules: Array.from({ length: 1 + n(4) }, () => ({ ...rule(false), value: v() })),
    },
  ];
}

const SMALL_RUNS = 3000;
/** In pnpm check: 1 in this many of the full set */
const EXTRACT = 300;
/** In pnpm check, these runs too: the trials that found a change of src/core/diagnose.ts that the smaller sample alone did not find, in the measurement after 0.32.10 (docs/development-log.md) */
const T5_KEPT: ReadonlySet<number> = new Set([100, 1900, 2000]);
const FULL = flagEnv("SMALL_OVERLAP_FULL");
const partText = process.env["SMALL_OVERLAP_PART"] ?? "1/1";
const partMatch = /^(\d+)\/(\d+)$/.exec(partText);
if (!partMatch || Number(partMatch[1]) < 1 || Number(partMatch[1]) > Number(partMatch[2]))
  throw new Error(`SMALL_OVERLAP_PART must be k/m with 1 <= k <= m: ${partText}`);
const PART = { k: Number(partMatch[1]), m: Number(partMatch[2]) };
if (!FULL && PART.m !== 1) throw new Error("SMALL_OVERLAP_PART needs SMALL_OVERLAP_FULL=1");

test(`T5: 個別の日付と規則が重なる小さい設定の乱数で、出た規則をまとめて取り除いて結果が変わらず、取り除ける要素が残らない（${FULL ? (PART.m === 1 ? "全件" : `全件の ${PART.k}/${PART.m}`) : `${EXTRACT} 件に 1 件と決めた試行`}）`, () => {
  const rnd = randomOf(20261129);
  const found: string[] = [];
  let checked = 0;
  let removed = 0;
  for (let run = 0; run < SMALL_RUNS; run++) {
    const [calendar, o] = smallOverlap(rnd);
    if (!FULL && run % EXTRACT !== 0 && !T5_KEPT.has(run)) continue;
    if (run % PART.m !== PART.k - 1) continue;
    let list: ReturnType<typeof diagnose>;
    try {
      judgeOf(calendar)(o);
      list = diagnose(calendar, o);
    } catch {
      continue;
    }
    if (list.some((d) => d.severity === "error")) continue;
    checked++;
    if (removablePaths(o, list).length > 0) removed++;
    const change = removalChange(calendar, o);
    if (change) found.push(`#${run} removal: ${change}`);
    const complete = checkComplete({ options: o, list, days, judgeOf: judgeOf(calendar) });
    for (const path of complete.none) found.push(`#${run} T1: ${path} ${JSON.stringify(o)}`);
  }
  assert.deepEqual(found.slice(0, 5), []);
  // The check is not empty
  assert.ok(
    checked >= (FULL ? Math.floor(2500 / PART.m) : 8) &&
      removed >= (FULL ? Math.floor(1000 / PART.m) : 3),
    `${checked} ${removed}`,
  );
});
