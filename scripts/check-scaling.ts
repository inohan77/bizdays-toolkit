import "./strict-warnings.ts";
/**
 * Checks how the time grows with the size of the input, shape by shape (docs/development-log.md, 0.33.3; run by the bench job
 * of CI after the bench, not by pnpm check: it measures time). Each shape is measured at a size and at a larger
 * size, and the ratio of the times is compared with a threshold: a time that grows with the size gives about the
 * ratio of the sizes, one that grows with its square gives about the square of it. 0.33.2 missed a part of the slow
 * lookup of specific dates (docs/development-log.md, 0.33.3) because the bench compared only two shapes with the
 * previous version; a shape whose time grows too fast fails here
 * however fast the machine is (the two sizes are measured one after the other on the same runner).
 *
 * The ranges of the calendar shapes grow with the number of specific dates (from the first to the last date): with a
 * fixed range, "days × specific dates" grows only with the number of dates and the ratio stays near 4.
 *
 * Threshold and sizes (measured on the implementer's machine, Linux, 2 cores, Node.js 22.23.5; see the table in
 * docs/development-log.md, 0.33.3): sizes 4 times apart (depth + 4 for the combined calendars), so a linear growth
 * gives about 4 (1.4 for the depth) and a square one about 16. THRESHOLD is 8. A shape over it is measured once
 * more and fails only when it is over it again (confirmedVerdicts in scripts/scaling-parts.ts).
 * With --package of the dist of 0.33.2 (AC of 0.33.3) the run takes a few minutes: one run of the diagnostics of 8,000
 * dates takes 10 to 22 seconds there.
 * Shapes marked known grow faster than linearly in this version too; their ratio is printed, never a failure:
 * - one long range written last over all the specific dates: the lookup of a day goes through the group of all the
 *   dates in the written order (design decisions 16, 41)
 * - the diagnostics of the same shape: the redundancy check removes the dates one by one and goes through the group
 *   each time (design decisions 31)
 * - the diagnostics of a schedule with a removal chain of specific dates, and with overlapping annual ranges (found by
 *   the third security audit; design decisions 31; docs/development-log.md, 0.33.4)
 * - the diagnostics of a schedule whose counting basis has many recurring rules (the fourth security audit, finding 4:
 *   150,000 rules threw RangeError until 0.36.0; the time grows with the number of rules as in 0.35.1, the same
 *   audit's proposal 28, not a vulnerability: 30.7 seconds for 100,000 rules there; the diagnostics judge the days of the basis for every
 *   rule)
 *
 *   node scripts/check-scaling.ts [--package <dir>]
 *
 * --package measures <dir>/dist instead of the source (AC of 0.33.3: the tree of 0.33.2 fails).
 */

import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import {
  confirmedVerdicts,
  packageArgument,
  scalingVerdicts,
  timePerRun,
  type ScalingResult,
} from "./scaling-parts.ts";

const THRESHOLD = 8;

let packageDir: string | undefined;
try {
  packageDir = packageArgument(process.argv.slice(2));
} catch (e) {
  console.error(
    `${e instanceof Error ? e.message : String(e)}\nusage: node scripts/check-scaling.ts [--package <dir>]`,
  );
  process.exit(2);
}
const load = async <T>(dist: string, src: string): Promise<T> =>
  (await import(
    packageDir
      ? pathToFileURL(resolve(packageDir, "dist", dist)).href
      : new URL(src, import.meta.url).href
  )) as T;
const root = await load<typeof import("../src/index.ts")>("index.js", "../src/index.ts");
const { jp } = await load<typeof import("../src/jp/index.ts")>("jp/index.js", "../src/jp/index.ts");
const { diagnoseCalendar, diagnoseSchedule } = await load<
  typeof import("../src/diagnose/index.ts")
>("diagnose/index.js", "../src/diagnose/index.ts");
const { createCalendar, combineCalendars } = root;

/** The first n weekdays from 2001-01-01 (YYYY-MM-DD) */
function weekdays(n: number): string[] {
  const out: string[] = [];
  for (let t = Date.UTC(2001, 0, 1); out.length < n; t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

type DateEntry = string | { from: string; to: string };
/** The shapes of specific dates, made from n weekdays */
const DATE_SHAPES: Record<string, (d: string[]) => DateEntry[]> = {
  "no overlap": (d) => d,
  "one date written twice": (d) => [...d, d[0]!],
  "two ranges sharing a day": (d) => [
    ...d.slice(2),
    { from: d[0]!, to: d[1]! },
    { from: d[1]!, to: d[2]! },
  ],
  "one long range written last": (d) => [...d, { from: d[0]!, to: d.at(-1)! }],
};
const KNOWN = new Set(["one long range written last"]);

interface Shape {
  readonly name: string;
  readonly known: boolean;
  /** The run at the smaller and at the larger size */
  readonly sizes: readonly [() => unknown, () => unknown];
}

const shapes: Shape[] = [];
for (const [name, make] of Object.entries(DATE_SHAPES)) {
  const at = (n: number) => {
    const d = weekdays(n);
    const closedDates = make(d);
    return () => createCalendar({ closedDates }).diffBusinessDays(d[0]!, d.at(-1)!);
  };
  shapes.push({ name: `calendar, ${name}`, known: KNOWN.has(name), sizes: [at(4000), at(16000)] });
}
for (const [name, make] of Object.entries(DATE_SHAPES)) {
  // The known shape is quadratic in this version too: smaller sizes keep the run short
  const [small, large] = KNOWN.has(name) ? [250, 1000] : [2000, 8000];
  const at = (n: number) => {
    const options = {
      closedDates: make(weekdays(n)),
      closedRecurringRules: [{ businessDayOfMonth: 5 }],
    };
    return () => diagnoseCalendar(options as never);
  };
  shapes.push({
    name: `diagnostics, ${name}`,
    known: KNOWN.has(name),
    sizes: [at(small), at(large)],
  });
}
/**
 * The redundancy check of the diagnostics of a schedule, in two shapes known to grow faster than linearly (found by the
 * third security audit; design decisions 31; docs/development-log.md, 0.33.4). Both are measured at small sizes to keep the run short.
 * - a removal chain: each specific date can be removed only after the next one is, so each pass of the check
 *   removes one date and judges all the rest again (about the cube of the number of dates)
 * - overlapping annual ranges in July to December, shortest first: two passes, but each removal judges again the
 *   days of every range that decides them. At these sizes the constant part is large, and the ratio stays below the
 *   square of the factor 4 (16): 5.7 to 8.8 on the machines measured. The growth beyond the square shows at larger
 *   sizes (1,000 ranges took about 24 seconds in the audit), which would make the run long
 */
const DAY_MS = 86_400_000;
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const removalChain = (n: number) => {
  const base = Date.UTC(2001, 0, 1);
  const value = (k: number) => (k % 2 === 0 ? "A" : "B");
  const dates: { date?: string; from?: string; to?: string; value: string }[] = [
    { date: iso(base), value: value(0) },
  ];
  for (let k = 1; k < n; k++)
    dates.push({ from: iso(base + (k - 1) * DAY_MS), to: iso(base + k * DAY_MS), value: value(k) });
  return {
    weekdayValues: ["B", "B", "B", "B", "B", "B", "B"],
    recurringRules: [{ cycle: 2, anchor: iso(base), positions: [1], value: "A" }],
    dates,
  };
};
const overlappingAnnualRanges = (n: number) => {
  const monthDay = (i: number) => iso(Date.UTC(2001, 6, 1 + i)).slice(5);
  let seed = 1;
  const random = () => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  const seen = new Set<string>();
  const ranges: [number, number][] = [];
  while (ranges.length < n) {
    const a = Math.floor(random() * 184);
    const b = Math.floor(random() * 184);
    const [from, to] = [Math.min(a, b), Math.max(a, b)];
    if (from === to || seen.has(`${from}:${to}`)) continue;
    seen.add(`${from}:${to}`);
    ranges.push([from, to]);
  }
  ranges.sort((x, y) => x[1] - x[0] - (y[1] - y[0]) || x[0] - y[0]);
  return {
    weekdayValues: ["E", "W", "W", "W", "W", "W", "E"],
    annualDates: ranges.map(([from, to]) => ({
      from: monthDay(from),
      to: monthDay(to),
      value: "Z",
    })),
  };
};
for (const [name, make, small, large] of [
  ["removal chain of specific dates", removalChain, 200, 800],
  ["overlapping annual ranges", overlappingAnnualRanges, 30, 120],
] as const) {
  const at = (n: number) => {
    const options = make(n);
    return () => diagnoseSchedule(options as never);
  };
  shapes.push({
    name: `schedule diagnostics, ${name}`,
    known: true,
    sizes: [at(small), at(large)],
  });
}
/**
 * Combined calendars that share members, `depth` levels deep: each level combines the two calendars of the level
 * below in both orders. Each run asks a different day (a combined calendar keeps its last result)
 */
const diamond = (depth: number) => {
  let p = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
  let q = createCalendar({ holidayProvider: jp, closedWeekdays: [0] });
  for (let i = 0; i < depth; i++)
    [p, q] = [combineCalendars([p, q], { open: "all" }), combineCalendars([q, p], { open: "all" })];
  return p;
};
let day = 0;
const nextDay = () => new Date(Date.UTC(2026, 0, 1 + (day++ % 3650))).toISOString().slice(0, 10);
const METHODS: Record<string, (c: ReturnType<typeof createCalendar>) => unknown> = {
  isBusinessDay: (c) => c.isBusinessDay(nextDay()),
  dayInfoOn: (c) => c.dayInfoOn(nextDay()),
  holidayOn: (c) => c.holidayOn(nextDay()),
  holidaysBetween: (c) => {
    const from = nextDay();
    return c.holidaysBetween(from, from);
  },
  holidaysInYear: (c) => c.holidaysInYear(1955 + (day++ % 145)),
};
for (const [name, method] of Object.entries(METHODS)) {
  const at = (depth: number) => {
    const c = diamond(depth);
    return () => method(c);
  };
  shapes.push({
    name: `combined, ${name}, depth 10 and 14`,
    known: false,
    sizes: [at(10), at(14)],
  });
}

/**
 * The diagnostics of a schedule that counts business days on a calendar given as its basis (the fourth security
 * audit, finding 4): a basis with many recurring rules (150,000 rules threw RangeError until 0.36.0, as the list of
 * rules was spread into the arguments of a call; measured here at smaller sizes to keep the run short), and the
 * combined calendars above as the basis (depth 18 threw RangeError until 0.36.0; each shared calendar is now
 * followed once)
 */
const countingOn = (calendar: unknown) => () =>
  diagnoseSchedule(
    {
      timeZone: "Asia/Tokyo",
      weekdayValues: ["F", "W", "W", "W", "W", "W", "F"],
      recurringRules: [{ businessDayOfMonth: 1, calendar, value: "X" }],
    } as never,
    { asOf: "2026-01-01" } as never,
  );
const manyRules = (n: number) =>
  createCalendar({
    timeZone: "Asia/Tokyo",
    closedRecurringRules: Array.from({ length: n }, (_, i) => ({
      dayOfMonth: 1 + (i % 28),
      months: [1 + (i % 12)],
    })),
  } as never);
shapes.push({
  name: "schedule diagnostics, counting basis with many recurring rules",
  known: true,
  sizes: [countingOn(manyRules(2500)), countingOn(manyRules(10_000))],
});
shapes.push({
  name: "schedule diagnostics, combined counting basis, depth 14 and 18",
  known: false,
  sizes: [countingOn(diamond(14)), countingOn(diamond(18))],
});

const now = () => performance.now();
const measure = ({ name, known, sizes }: Shape): ScalingResult => ({
  name,
  known,
  small: timePerRun(sizes[0], now),
  large: timePerRun(sizes[1], now),
});
const results = shapes.map(measure);
// A shape over the threshold is measured once more and fails only when it is over it again
const verdicts = confirmedVerdicts(
  scalingVerdicts(results, THRESHOLD),
  (i) => (results[i] = measure(shapes[i]!)),
  THRESHOLD,
);
console.log(
  `node ${process.version}${packageDir ? ` (${packageDir})` : ""}; threshold ${THRESHOLD}`,
);
console.log("| shape | smaller (ms) | larger (ms) | ratio | first ratio | verdict |");
console.log("| --- | --- | --- | --- | --- | --- |");
for (const [i, v] of verdicts.entries()) {
  const r = results[i]!;
  console.log(
    `| ${v.name} | ${r.small.toFixed(3)} | ${r.large.toFixed(3)} | ${v.ratio.toFixed(1)} | ${v.first === undefined ? "" : v.first.toFixed(1)} | ${v.verdict} |`,
  );
}
const failed = verdicts.filter((v) => v.verdict === "fail");
if (failed.length > 0) {
  console.error(
    `${failed.length} shape(s) grew faster than ${THRESHOLD} times: ${failed.map((v) => v.name).join("; ")}`,
  );
  process.exitCode = 1;
}
