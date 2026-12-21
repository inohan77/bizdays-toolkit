import "./strict-warnings.ts";
/**
 * The promise inventory (docs/development-log.md, 0.32.9; RELEASING.md, "Checks that keep the promises of the diagnostics"): random
 * options over many dimensions, on which the two promises of the diagnostics are checked directly.
 *
 *   (1) removing all reported rules together (shadowed, never-matches, redundant, the out-of-range items of rules
 *       that are never used (isNeverUsedOutOfRange of test/support/promise-days.ts: told by the fields, not by the
 *       message); with asOf also expired) does not change the result of a day that could be judged before;
 *   (2) when no-business-day is reported, no day is a business day.
 *
 * The days compared are every day of the diagnostic range (test/support/promise-days.ts; never the scan ranges of
 * the diagnostics). The options come from the catalog (test/support/catalog.ts, the context "promise-inventory"
 * with years chosen per options) with providers of several lengths of supported years, outOfRangePolicy "throw"
 * and "ignore", unconfirmedHolidayPolicy "throw", rules counting business days, specific dates and effective
 * periods inside, across and outside the diagnostic range, schedule values that are objects and arrays, basis
 * calendars with rules and dates, the kind "national" of a provider other than the Japanese one, long runs of holidays, and calendars closed on every
 * weekday.
 * The library is loaded from src (so that scripts/check-promise-coverage.ts can measure which lines of
 * src/core/diagnose.ts the promise checks reach).
 *
 * The full set is the groups of GROUPS (the promise-inventory job of CI). Options found to break a promise are
 * printed as FINDING with what is needed to reproduce them, and make the exit code 1.
 *
 *   node scripts/promise-inventory.ts                  ... the full set (every group)
 *   node scripts/promise-inventory.ts --shard 1/4      ... the groups of one shard (CI splits the full set; the
 *                                                          groups of the ends are in every shard, 1 in 4 of
 *                                                          their options each)
 *   node scripts/promise-inventory.ts --every 100       ... builds every option but checks 1 in 100 (pnpm check)
 *   node scripts/promise-inventory.ts --dimensions     ... builds the options of the full set without running the
 *                                                          diagnostics and checks the cells against
 *                                                          etc/promise-dimensions.json (pnpm check)
 *   node scripts/promise-inventory.ts --group cal-1    ... one group (to reproduce a FINDING); several: --group cal-1,cal-2
 *   node scripts/promise-inventory.ts --claims         ... also the claims of scripts/promise-claims.ts (T1, T2, T4);
 *                                                          one of them: --complete (T1), --runs (T2), --related (T4);
 *                                                          --claims-only does not check the two promises
 *   --part 2/3 checks only the options whose number in the group leaves 1 when divided by 3 (CI splits a group).
 *   --verbose prints the count of every cell.
 * Exit code: 0 = pass, 1 = a FINDING, an empty run or a problem of the table of dimensions, 2 = wrong arguments.
 */

import { readFileSync } from "node:fs";
import { DIAGNOSTIC_YEARS } from "../src/core/diagnose.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import {
  combineCalendars,
  createCalendar,
  createCalendarFromSchedule,
  createSchedule,
} from "../src/index.ts";
import { jp } from "../src/jp/index.ts";
import { sg } from "../src/sg/index.ts";
import {
  CALENDAR_REF,
  CONTEXTS,
  picker,
  random,
  randomCalendarOptions,
  randomScheduleOptions,
  withoutHolidays,
  type Obj,
  type Picker,
} from "../test/support/catalog.ts";
import {
  compareRemoval,
  isNeverUsedOutOfRange,
  promiseDays,
  removablePaths,
  removePaths,
  resultsOf,
} from "../test/support/promise-days.ts";
import { checkComplete, checkRelated, checkRuns } from "./promise-claims.ts";
import {
  INVENTORY_GROUPS,
  PROVIDER_CLASSES,
  YEAR_CLASSES,
  cellKey,
  checkConditions,
  checkDimensions,
  hasCountingRule,
  periodClass,
  periodsOf,
  providerClass,
  yearClass,
  type DimensionTable,
  type InventoryGroup,
  type Years,
} from "./promise-parts.ts";

/** One group of the full set (the groups are in scripts/promise-parts.ts, shared with the coverage of the promises) */
type Group = InventoryGroup;

/** The full set: the groups of {@link INVENTORY_GROUPS} */
export const GROUPS: readonly Group[] = INVENTORY_GROUPS;
/**
 * The number of shards of CI (--shard i/4): the groups are dealt out in order, except the groups of the ends
 * (`ends`), whose options are dealt out by their number to every shard: each shard checks every condition of the
 * table (the ends make calendar-only and schedule-only conditions, and there is one group of each kind)
 */
const SHARDS = 4;

const RANGE: Years = DIAGNOSTIC_YEARS;
const pad4 = (y: number): string => String(y).padStart(4, "0");

// ------------------------------------------------------------
// Arguments
// ------------------------------------------------------------

const args = process.argv.slice(2);
const usage = (message: string): never => {
  console.error(message);
  console.error(
    "usage: node scripts/promise-inventory.ts [--shard <i>/<n>] [--group <name>[,<name>...]] [--every <n>] [--part <k>/<m>] [--claims] [--dimensions] [--verbose]",
  );
  process.exit(2);
};
const known = new Set([
  "--shard",
  "--group",
  "--every",
  "--part",
  "--claims",
  "--complete",
  "--runs",
  "--related",
  "--claims-only",
  "--dimensions",
  "--verbose",
]);
for (let i = 0; i < args.length; i++) {
  if (!known.has(args[i]!)) usage(`unknown argument ${args[i]!}`);
  if (["--shard", "--group", "--every", "--part"].includes(args[i]!)) i++;
}
const argValue = (name: string): string | undefined => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = args[i + 1];
  if (v === undefined) usage(`${name} needs a value`);
  return v;
};
const DIMENSIONS = args.includes("--dimensions");
const VERBOSE = args.includes("--verbose");
const ALL_CLAIMS = args.includes("--claims");
const CHECK = {
  complete: ALL_CLAIMS || args.includes("--complete"),
  runs: ALL_CLAIMS || args.includes("--runs"),
  related: ALL_CLAIMS || args.includes("--related"),
};
const CLAIMS = CHECK.complete || CHECK.runs || CHECK.related;
/** With --claims-only, the two promises are not checked (for the claims of one kind on many options) */
const CLAIMS_ONLY = args.includes("--claims-only");
if (CLAIMS_ONLY && !CLAIMS) usage("--claims-only needs --claims, --complete, --runs or --related");
const partText = argValue("--part") ?? "1/1";
const partMatch = /^(\d+)\/(\d+)$/.exec(partText);
if (!partMatch || Number(partMatch[1]) < 1 || Number(partMatch[1]) > Number(partMatch[2]))
  usage(`--part: invalid value ${partText}`);
const PART = { k: Number(partMatch![1]), m: Number(partMatch![2]) };
const everyText = argValue("--every") ?? "1";
const EVERY = Number(everyText);
if (!Number.isInteger(EVERY) || EVERY < 1) usage(`--every: invalid value ${everyText}`);
let groups = [...GROUPS];
/** The shard (1 to SHARDS) with --shard, or 0 */
let SHARD = 0;
const shardText = argValue("--shard");
if (shardText !== undefined) {
  const m = /^(\d+)\/(\d+)$/.exec(shardText);
  if (!m || Number(m[2]) !== SHARDS || Number(m[1]) < 1 || Number(m[1]) > SHARDS)
    usage(`--shard: invalid value ${shardText} (1/${SHARDS} to ${SHARDS}/${SHARDS})`);
  SHARD = Number(m![1]);
  groups = groups.filter((g, i) => g.ends === true || i % SHARDS === SHARD - 1);
}
const groupText = argValue("--group");
if (groupText !== undefined) {
  const names = groupText.split(",");
  for (const n of names)
    if (!GROUPS.some((g) => g.name === n)) usage(`--group: unknown group ${n}`);
  groups = groups.filter((g) => names.includes(g.name));
}
if (
  DIMENSIONS &&
  (shardText !== undefined || groupText !== undefined || EVERY !== 1 || CLAIMS || PART.m !== 1)
)
  usage("--dimensions builds the full set and takes no other argument");

// ------------------------------------------------------------
// The providers (the dimension of the supported years)
// ------------------------------------------------------------

/**
 * A home-made provider with a holiday on January 1 and, in odd years, one in May (unconfirmed from a year on).
 * @param id - The id.
 * @param from - The first supported year.
 * @param to - The last supported year.
 * @param unconfirmedFrom - The first year whose May holiday is unconfirmed.
 * @returns The provider.
 */
const custom = (id: string, from: number, to: number, unconfirmedFrom = 99999): Obj => ({
  id,
  timeZone: "UTC",
  language: "en",
  supportedYears: { from, to },
  dataVersion: "1",
  holidaysInYear: (y: number) => [
    { date: `${pad4(y)}-01-01`, name: "N", kind: "regular", confirmed: true },
    ...(y % 2
      ? [
          {
            date: `${pad4(y)}-05-0${1 + (y % 7)}`,
            name: "M",
            kind: "regular",
            confirmed: y < unconfirmedFrom,
          },
        ]
      : []),
  ],
});
/**
 * A provider with runs of holidays from May 1, with kinds mixed: 40 days in every fourth year (longer than an
 * "after-holiday" rule can reach back, so the rule cannot be moved: holiday-run-too-long), 12 days in other years
 * divisible by 3, 3 days in the rest
 */
const runs = (): Obj => ({
  id: "R",
  timeZone: "UTC",
  language: "en",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "1",
  holidaysInYear: (y: number) =>
    Array.from({ length: y % 4 === 0 ? 40 : y % 3 === 0 ? 12 : 3 }, (_, i) => {
      const t = new Date(Date.UTC(y, 4, 1 + i));
      return {
        date: `${y}-${String(t.getUTCMonth() + 1).padStart(2, "0")}-${String(t.getUTCDate()).padStart(2, "0")}`,
        name: "G",
        kind: i % 2 ? "regular" : "national",
        confirmed: true,
      };
    }),
});
/** [name, the provider (or providers), the common part of the supported years] */
const SOURCES: readonly [string, () => unknown, Years | null][] = [
  ["none", () => undefined, null],
  ["jp", () => jp, { from: 1955, to: 2099 }],
  ["sg", () => sg, { from: 2020, to: 2027 }],
  ["custom 1955-2099", () => custom("D", 1955, 2099, 2031), { from: 1955, to: 2099 }],
  ["custom 1960-2090", () => custom("I", 1960, 2090, 2031), { from: 1960, to: 2090 }],
  ["custom 2000-2100", () => custom("C", 2000, 2100, 2031), { from: 2000, to: 2100 }],
  ["custom 2200-2300", () => custom("O", 2200, 2300), { from: 2200, to: 2300 }],
  ["custom 1800-2400", () => custom("W", 1800, 2400, 2031), { from: 1800, to: 2400 }],
  ["custom 1000-9999", () => custom("H", 1000, 9999), { from: 1000, to: 9999 }],
  ["runs 2000-2100", runs, { from: 2000, to: 2100 }],
  [
    "two: 1800-2400 + 2000-2100",
    () => [custom("W", 1800, 2400), custom("C", 2000, 2100)],
    { from: 2000, to: 2100 },
  ],
  ["two: jp + 2000-2100", () => [jp, custom("C", 2000, 2100)], { from: 2000, to: 2099 }],
  ["runs two: runs + 2000-2100", () => [runs(), custom("C", 2000, 2100)], { from: 2000, to: 2100 }],
  [
    "two: 1800-2400 + 1700-2300",
    () => [custom("W", 1800, 2400), custom("V", 1700, 2300)],
    { from: 1800, to: 2300 },
  ],
];
/** The years from which dates and effective periods are made */
const YEARS: readonly [number, number][] = [
  [2026, 2026],
  [1960, 2095],
  [2029, 2035],
  [1995, 2001],
  [2090, 2099],
  [1950, 1957],
  [2097, 2102],
  [1850, 1860],
  [2150, 2160],
  [2390, 2399],
  [1801, 1803],
  [2298, 2300],
  [2600, 2610],
  [1001, 1003],
  [9990, 9998],
];
const DATE_YEARS = [
  2026, 2010, 1950, 1954, 1955, 2098, 2099, 2100, 2150, 1850, 2350, 1800, 2400, 2300, 2600, 1500,
  1000, 9999, 1899,
];
/** The years of options whose dates and effective periods all lie inside the diagnostic range */
const INSIDE_YEARS: readonly [number, number] = [1960, 2090];
const INSIDE_DATE_YEARS = [1960, 2010, 2026, 2050, 2090];

// ------------------------------------------------------------
// Building the options
// ------------------------------------------------------------

const DAY = 86_400_000;
const addDays = (d: string, n: number): string => {
  const t = new Date(Date.parse(`2000${d.slice(4)}T00:00:00Z`));
  t.setUTCFullYear(Number(d.slice(0, 4)));
  const r = new Date(t.getTime() + n * DAY);
  return `${pad4(r.getUTCFullYear())}-${String(r.getUTCMonth() + 1).padStart(2, "0")}-${String(r.getUTCDate()).padStart(2, "0")}`;
};

/** One set of options of the inventory, before the providers are put in */
interface Made {
  readonly source: (typeof SOURCES)[number];
  readonly policy: "-" | "throw" | "ignore";
  readonly unconfirmed: boolean;
  readonly options: Obj;
  readonly basisOptions: Obj;
  /** How the basis calendar of a schedule is made */
  readonly basisKind: "plain" | "combined" | "from schedule" | "caller code";
  /**
   * What the code of the caller inside a "caller code" basis (the isOpen of a calendar made from a schedule) throws
   * for the days of the months {@link callerThrowsIn} names: nothing, a TypeError, or the value null (code of the
   * caller may throw anything)
   */
  readonly basisThrows: "nothing" | "TypeError" | "null";
  /**
   * Whether the holiday provider of the caller inside a "caller code" basis returns holidays (the days
   * {@link callerHolidaysOf} names) instead of none
   */
  readonly basisHolidays: boolean;
  /**
   * The provider and the policies of the basis calendar: those of the schedule ("same"), or another provider
   * with its own policies (the supported years of the basis then differ from those of the schedule, and the
   * basis may throw out-of-range or unconfirmed-holiday where the schedule can be judged)
   */
  readonly basisSource:
    | "same"
    | readonly [name: string, policy: "throw" | "ignore", unconfirmed: boolean];
  readonly objValues: boolean;
  readonly asOf: string | undefined;
  /** The shape of the ends made in a group with `ends` (0.33.0), or undefined */
  readonly ends?: string;
}

/**
 * Builds one set of options.
 * @param p - The random picker of the group.
 * @param group - The group.
 * @returns The options and how to complete them.
 */
function build(p: Picker, group: Group): Made {
  const made = buildBase(p, group);
  return group.ends ? shapeEnds(p, group, made) : made;
}

/** Providers whose supported years do not overlap (every judgement throws with "throw"; decisions.md #31) */
const DISJOINT: (typeof SOURCES)[number] = [
  "two: 1960-2090 + 2200-2300",
  () => [custom("I", 1960, 2090), custom("O", 2200, 2300)],
  // No common year: taken as outside the diagnostic range
  { from: 2200, to: 2090 },
];
/**
 * A provider with a block of 46 holidays from `start` (longer than an "after-holiday" rule can be moved, so the
 * judgement of the day after it throws) and January 1 of every year.
 * @param start - The first day of the block.
 * @returns The provider.
 */
const longBlock = (start: string): Obj => {
  const block = new Set(Array.from({ length: 46 }, (_, i) => addDays(start, i)));
  return {
    id: "L",
    timeZone: "UTC",
    language: "en",
    supportedYears: { from: 1955, to: 2099 },
    dataVersion: "1",
    holidaysInYear: (y: number) =>
      // Sorted, and January 1 once when the block covers it
      [...new Set([`${pad4(y)}-01-01`, ...[...block].filter((d) => d.startsWith(`${pad4(y)}-`))])]
        .sort()
        .map((date) => ({
          date,
          name: "L",
          kind: "regular",
          confirmed: true,
        })),
  };
};
const ALL_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);

/**
 * Adds one of the shapes of the ends (0.33.0) to options of a group with `ends`, with asOf in 2026-2027:
 * providers whose supported years do not overlap; closed dates to the edges of the judgeable days (ending before
 * 9999-12-31, of a provider with "throw", or with the days between them closed by a rule); rules ending soon after
 * asOf that match few days (February 29, months, holidays, the day after holidays, "after-holiday", nth business
 * days with specific dates or with a combined basis, one made from a schedule or one whose contents cannot be read,
 * annual dates), also past the years
 * whose holidays are confirmed; rules at the edges of the judgeable days (Singapore with "throw": asOf from
 * 2020-01-01, or a rule on the day before a holiday ending on 2027-12-31); a block of 46 holidays with an "after-holiday" rule on its first day; and, for schedules,
 * holidayPolicy not written (half of them without recurring rules).
 * The shapes are taken in turn (7 for calendars, 5 for schedules: numbers prime to the 4 shards of CI, among
 * which the options are dealt out by their number, so that every shard makes every shape).
 * @param p - The random picker of the group.
 * @param group - The group.
 * @param made - The options built as in the other groups.
 * @returns The options with the shape.
 */
function shapeEnds(p: Picker, group: Group, made: Made): Made {
  const cal = group.kind === "calendar";
  const options: Obj = { ...made.options };
  const RK = cal ? "closedRecurringRules" : "recurringRules";
  const val = (): Obj => (cal ? {} : { value: p.pick(["A", "B", "closed"]) });
  const append = (key: string, items: unknown[]): void => {
    options[key] = [...((options[key] as unknown[] | undefined) ?? []), ...items];
  };
  let asOf = `${p.pick([2026, 2027])}-${String(p.int(1, 12)).padStart(2, "0")}-${String(p.int(1, 28)).padStart(2, "0")}`;
  const ymd = (from: number, to: number): string =>
    `${pad4(p.int(from, to))}-${String(p.int(1, 12)).padStart(2, "0")}-${String(p.int(1, 28)).padStart(2, "0")}`;
  const shapes = cal
    ? [
        "disjoint providers",
        "dates to the edges",
        "dates to the edges of supported years (throw)",
        "rules between dates to the edges",
        "rules ending soon after asOf",
        "rules ending soon at the edges of the judgeable days",
        "long block of holidays",
      ]
    : [
        "disjoint providers",
        "rules ending soon after asOf",
        "rules ending soon at the edges of the judgeable days",
        "long block of holidays",
        "holidayPolicy not written",
      ];
  const ends = shapes[endsShapes++ % shapes.length]!;
  let { source, policy, unconfirmed, basisKind, basisThrows, basisHolidays, basisSource } = made;
  switch (ends) {
    case "disjoint providers":
      source = DISJOINT;
      policy = "throw";
      break;
    case "dates to the edges":
      delete options["openDates"];
      options["closedDates"] = [
        { from: p.pick(["1000-01-01", "1955-01-01", "1950-03-01"]), to: ymd(1955, 2099) },
        ...(p.chance(0.7)
          ? [{ from: ymd(1955, 2099), to: p.pick(["2099-12-31", "2120-06-30", "9999-12-31"]) }]
          : []),
      ];
      break;
    case "dates to the edges of supported years (throw)":
      delete options["openDates"];
      source = SOURCES.find((s) => s[0] === "sg")!;
      policy = "throw";
      options["closedDates"] = [
        { from: "2020-01-01", to: ymd(2020, 2027) },
        ...(p.chance(0.7) ? [{ from: ymd(2020, 2027), to: "2027-12-31" }] : []),
      ];
      break;
    case "rules between dates to the edges": {
      delete options["openDates"];
      const y = p.int(1960, 2090);
      options["closedRecurringRules"] = [{ dayOfMonth: ALL_DAYS, effectiveTo: `${pad4(y)}-12-31` }];
      options["closedDates"] = [
        {
          from: `${pad4(y + p.pick([1, 1, 2]))}-01-01`,
          to: p.pick(["2099-12-31", "2150-12-31", "9999-12-31"]),
        },
      ];
      break;
    }
    case "rules ending soon after asOf": {
      // Most end within 60 days, before the month the rules name (about 3 months after asOf), so that they
      // match no day; the others end up to about 2.5 years later, past the confirmed years of Japan (2027)
      let end = addDays(asOf, p.chance(0.6) ? p.int(0, 60) : p.int(0, 900));
      const month = Number(addDays(asOf, 90).slice(5, 7));
      if (source[0] === "none" && p.chance(0.5)) {
        source = SOURCES.find((s) => s[0] === "jp")!;
        policy = "throw";
      }
      // The forms in turn (schedules take the two nth-business-day forms, with the kinds of basis, more often)
      const forms = cal
        ? [0, 1, 2, 3, 4, 5, 6, 7, 8]
        : [6, 7, 0, 1, 6, 7, 2, 3, 6, 7, 4, 5, 6, 7, 8];
      const form = forms[endsForms++ % forms.length]!;
      if (form === 8) {
        // An annual date (February 29, December 31 or a day of a month) without effectiveFrom
        const md = ["02-29", "12-31", `${String(month).padStart(2, "0")}-15`][endsAnnual++ % 3]!;
        append(cal ? "closedAnnualDates" : "annualDates", [
          { from: md, to: md, effectiveTo: end, ...val() },
        ]);
        break;
      }
      const rule: Obj = [
        { dayOfMonth: 29, months: [2] },
        { dayOfMonth: 31, months: [p.pick([1, 3, 5, 7, 8, 10, 12])] },
        { weekday: p.int(0, 6), nth: 5, months: [month] },
        { holiday: true, months: [month] },
        { dayAfterHoliday: true, months: [month] },
        {
          dayOfMonth: p.int(1, 28),
          months: [month],
          holidayOverlapPolicy: "after-holiday",
          ...(p.chance(0.5) ? { skipWeekdays: [0, 6] } : {}),
        },
        { businessDayOfMonth: p.pick([1, 23, -1]), months: [month] },
        { businessDayOfWeek: p.pick([1, -1]), weekStart: 1, months: [month] },
      ][form]!;
      if (
        (rule["holiday"] === true || rule["dayAfterHoliday"] === true) &&
        endsHolidays++ % 2 === 1
      ) {
        // Every other rule that follows holidays ends in 2028, past the confirmed years of Japan: not reported
        source = SOURCES.find((s) => s[0] === "jp")!;
        policy = "throw";
        end = `2028-${String(month).padStart(2, "0")}-01`;
      }
      if (rule["businessDayOfMonth"] !== undefined || rule["businessDayOfWeek"] !== undefined) {
        if (cal) {
          // A specific date near asOf: the count is checked with and without the specific dates
          append("closedDates", [addDays(asOf, p.int(0, 60))]);
        } else {
          rule["calendar"] = CALENDAR_REF;
          // In turn, a combined basis, a basis made from a schedule, and a basis with a holiday provider of the
          // caller that returns no holiday or some holidays (both never throw here): whether their holidays are
          // confirmed is read from their parts. Within 60 days, so that the holidays of the schedule are confirmed
          // through the end
          const turn = endsBases++ % 4;
          basisKind = (["combined", "from schedule", "caller code", "caller code"] as const)[turn]!;
          if (basisKind === "caller code") {
            basisThrows = "nothing";
            basisHolidays = turn === 3;
          }
          end = addDays(asOf, p.int(0, 60));
          // The provider of Japan, also for the basis: a basis with other providers often makes the months
          // unjudgeable, and the rule is then not examined
          source = SOURCES.find((s) => s[0] === "jp")!;
          policy = "throw";
          basisSource = "same";
          unconfirmed = false;
        }
      }
      append(RK, [{ ...rule, effectiveTo: end, ...val() }]);
      break;
    }
    case "rules ending soon at the edges of the judgeable days": {
      // The supported years of Singapore with "throw" (2020-2027). Half with asOf on its first days (2020-01-01 is
      // a holiday): the block of holidays before asOf reaches the first judgeable day. The others with a rule on
      // the day before a holiday that ends on its last day: the judgement of 2027-12-31 looks up 2028-01-01,
      // outside the supported years, and throws
      source = SOURCES.find((s) => s[0] === "sg")!;
      policy = "throw";
      if (p.chance(0.5)) {
        asOf = addDays("2020-01-01", p.int(0, 2));
        append(RK, [
          {
            dayOfMonth: p.int(1, 28),
            months: [p.int(1, 6)],
            holidayOverlapPolicy: "after-holiday",
            ...(p.chance(0.5) ? { skipWeekdays: [0, 6] } : {}),
            effectiveTo: addDays(asOf, p.int(0, 200)),
            ...val(),
          },
        ]);
      } else {
        asOf = addDays("2027-12-31", -p.int(0, 20));
        append(RK, [{ dayBeforeHoliday: true, months: [12], effectiveTo: "2027-12-31", ...val() }]);
      }
      break;
    }
    case "long block of holidays": {
      // Every other one ends on the first day of the block, more than 31 days before asOf, with the block to the
      // day before asOf (expired is not reported); the others at random
      const e1 = endsBlocks++ % 2 === 1;
      const start = addDays(asOf, -(e1 ? p.int(33, 46) : p.int(0, 50)));
      source = ["long block 1955-2099", () => longBlock(start), { from: 1955, to: 2099 }];
      policy = p.pick(["throw", "ignore"]);
      append(RK, [
        {
          dayOfMonth: Number(start.slice(8)),
          months: [Number(start.slice(5, 7))],
          holidayOverlapPolicy: "after-holiday",
          effectiveTo: e1 ? start : addDays(asOf, p.int(-45, 60)),
          ...val(),
        },
      ]);
      if (!cal) options["holidayPolicy"] = { value: "H" };
      break;
    }
    case "holidayPolicy not written":
      delete options["holidayPolicy"];
      // Half without recurring rules: no rule uses holidays, so holidays-ignored is reported (with the rules of
      // the other groups, a rule that uses holidays is common)
      if (p.chance(0.5)) delete options["recurringRules"];
      if (source[0] === "none") source = SOURCES.find((s) => s[0] === "jp")!;
      if (policy === "-") policy = "throw";
      break;
  }
  return {
    ...made,
    options,
    source,
    policy,
    unconfirmed,
    basisKind,
    basisThrows,
    basisHolidays,
    basisSource,
    asOf,
    ends,
  };
}

/**
 * Builds one set of options as in the groups without `ends`.
 * @param p - The random picker of the group.
 * @param group - The group.
 * @returns The options and how to complete them.
 */
function buildBase(p: Picker, group: Group): Made {
  const cal = group.kind === "calendar";
  // The cell is chosen first (each value of a dimension equally often), then options of that cell are built
  // (a class without a source is not chosen; the check of the dimensions then finds its cells empty)
  const providerTarget = p.pick(
    PROVIDER_CLASSES.filter((c) => SOURCES.some((s) => providerClass(s[2], RANGE) === c)),
  );
  const source = p.pick(SOURCES.filter((s) => providerClass(s[2], RANGE) === providerTarget));
  const counting = p.chance(0.5);
  const yearsTarget = p.pick(YEAR_CLASSES);
  const name = source[0];
  const policy = name === "none" ? "-" : p.pick<"throw" | "ignore">(["throw", "ignore"]);
  const unconfirmed = p.chance(name === "none" ? 0.1 : 0.35);
  const inside = yearsTarget === "inside" || yearsTarget === "no items";
  const base = {
    ...CONTEXTS["promise-inventory"],
    years: inside ? INSIDE_YEARS : p.pick(YEARS),
    effectiveYears: inside ? INSIDE_YEARS : p.pick(YEARS),
    ...(!inside && p.chance(0.4) ? { wideDates: true } : {}),
  };
  // Without a provider, no rule tied to holidays is made from the catalog
  const ctx = name === "none" ? withoutHolidays(base) : base;
  const options: Obj = { ...(cal ? randomCalendarOptions(p, ctx) : randomScheduleOptions(p, ctx)) };
  if (name === "none") delete options["holidayPolicy"];
  const DK = cal ? ["closedDates", "openDates"] : ["dates"];
  const RK = cal ? ["closedRecurringRules", "openRecurringRules"] : ["recurringRules"];
  const val = (): Obj => (cal ? {} : { value: p.pick(["A", "B", "closed"]) });
  const append = (key: string, items: unknown[], front = false): void => {
    const old = (options[key] as unknown[] | undefined) ?? [];
    options[key] = front ? [...items, ...old] : [...old, ...items];
  };
  if (counting) {
    // A rule counting business days (on the own options; for a schedule, on the basis calendar), a day or
    // weekday rule before it, and specific dates in many years
    append(RK[0 + (RK.length > 1 && p.chance(0.5) ? 1 : 0)]!, [
      {
        ...p.pick<Obj>([
          { businessDayOfMonth: p.pick([1, 2, 3, -1, -2, 20, 23]) },
          { businessDayOfWeek: p.pick([1, 2, 5, 6, -1]), weekStart: p.pick([0, 1]) },
        ]),
        ...val(),
        ...(cal ? {} : { calendar: CALENDAR_REF }),
      },
    ]);
    if (p.chance(0.5))
      append(
        RK[0]!,
        [
          {
            ...p.pick<Obj>([{ weekday: p.int(0, 6) }, { dayOfMonth: p.pick([1, 2, 3, -1]) }]),
            ...val(),
          },
        ],
        true,
      );
    const date = (): Obj => {
      const y = p.pick(inside ? INSIDE_DATE_YEARS : DATE_YEARS);
      const d = `${pad4(y)}-${String(p.int(1, 12)).padStart(2, "0")}-${String(p.int(1, 28)).padStart(2, "0")}`;
      const to = p.chance(0.6) ? d : addDays(d, p.pick([1, 4, 30, 400]));
      return {
        from: d,
        to: to > "9999-12-31" || to.length > 10 ? d : to,
        ...(cal ? {} : { value: "X" }),
      };
    };
    if (p.chance(0.8))
      for (const k of DK)
        if (k === DK[0] || p.chance(0.4)) append(k, [date(), ...(p.chance(0.3) ? [date()] : [])]);
  }
  const objValues = !cal && p.chance(0.4);
  const basisOptions: Obj = p.chance(0.6)
    ? { ...randomCalendarOptions(p, { ...ctx, wideDates: !inside }) }
    : { closedWeekdays: [0, 6] };
  if (name === "none") delete basisOptions["holidayPolicy"];
  for (const k of ["closedRecurringRules", "openRecurringRules"])
    if (basisOptions[k])
      basisOptions[k] = (basisOptions[k] as Obj[]).filter(
        (r) => !("businessDayOfMonth" in r) || p.chance(0.5),
      );
  // A rule tied to holidays without a provider matches no day
  if (name === "none" && p.chance(0.15)) append(RK[0]!, [{ holiday: true, ...val() }]);
  // With the runs of holidays, a rule on May 1 moved after the run cannot be moved (the run lasts 40 days)
  if (name.startsWith("runs"))
    append(RK[0]!, [
      { dayOfMonth: 1, months: [5], holidayOverlapPolicy: "after-holiday", ...val() },
    ]);
  // With only the Japanese provider, two holiday rules make the diagnostics compare their kinds (the first rule names
  // "regular": the Japanese provider has no kind "national", so a rule naming it would match no holiday)
  if (name === "jp" && p.chance(0.6))
    append(RK[0]!, [
      { holiday: true, kinds: ["regular"], ...val() },
      { holiday: true, kinds: p.pick([["regular"], ["regular", "substitute"]]), ...val() },
    ]);
  if (name !== "none" && p.chance(0.5))
    append(RK[0]!, [
      {
        ...p.pick<Obj>([
          // "national" is a kind of the provider "R" (runs); the Japanese provider has none
          {
            holiday: true,
            kinds: p.pick(
              name.includes("jp")
                ? [["regular"]]
                : [["national"], ["national", "regular"], ["regular"]],
            ),
          },
          { weekday: p.int(0, 6), holidayOverlapPolicy: "after-holiday" },
          { weekday: p.int(1, 5), holidayOverlapPolicy: "after-holiday", skipWeekdays: [0, 6] },
        ]),
        ...val(),
      },
    ]);
  // A calendar closed on every weekday (no-business-day is reported unless something opens a day of the range),
  // half of them with a rule that opens the day after holidays
  if (cal && p.chance(name.startsWith("runs") ? 0.4 : 0.12)) {
    options["closedWeekdays"] = [0, 1, 2, 3, 4, 5, 6];
    if (name !== "none" && p.chance(0.5))
      append("openRecurringRules", [
        p.pick<Obj>([
          { weekday: p.int(0, 6), holidayOverlapPolicy: "after-holiday" },
          { dayOfMonth: 1, months: [5], holidayOverlapPolicy: "after-holiday" },
        ]),
      ]);
  }
  if (!counting)
    for (const k of RK)
      if (Array.isArray(options[k]))
        options[k] = (options[k] as Obj[]).filter(
          (r) => !("businessDayOfMonth" in r) && !("businessDayOfWeek" in r),
        );
  shapeYears(p, options, yearsTarget, cal);
  const basisKind = cal
    ? "plain"
    : p.pick<Made["basisKind"]>([
        "plain",
        "plain",
        "plain",
        "combined",
        "from schedule",
        "caller code",
      ]);
  const asOf = group.asOf
    ? `${p.pick([2026, 2030, 2010, 2099, 2150, 1850])}-${String(p.int(1, 12)).padStart(2, "0")}-15`
    : undefined;
  // Chosen in turn, not with the picker (the options made so far stay the same)
  const foreign = basisKind === "caller code" ? foreignBases++ % 4 : -1;
  const basisThrows = foreign === 1 ? "TypeError" : foreign === 2 ? "null" : "nothing";
  const basisHolidays = foreign === 3;
  // Half of the bases have the provider and the policies of the schedule; the others take the providers in
  // turn, with "throw" (and unconfirmed holidays thrown) or "ignore"
  const turn = basisSources++;
  const other = SOURCES[(turn >> 2) % SOURCES.length]![0];
  const basisSource: Made["basisSource"] =
    turn % 4 < 2 ? "same" : [other, turn % 4 === 2 ? "throw" : "ignore", turn % 4 === 2];
  return {
    source,
    policy,
    unconfirmed,
    options,
    basisOptions,
    basisKind,
    basisThrows,
    basisHolidays,
    basisSource,
    objValues,
    asOf,
  };
}

/**
 * Makes the dates and effective periods of options fit a class of years (yearClass of scripts/promise-parts.ts):
 * "no items" removes them; "inside" removes those not inside the diagnostic range; "straddle" removes those
 * outside it; and every class but "no items" adds one item of its own class when none is left.
 * @param p - The random picker.
 * @param options - The options (changed in place).
 * @param target - The class of years to make.
 * @param cal - Whether the options are of a calendar (otherwise of a schedule).
 */
function shapeYears(
  p: Picker,
  options: Obj,
  target: (typeof YEAR_CLASSES)[number],
  cal: boolean,
): void {
  const DK = cal ? ["closedDates", "openDates"] : ["dates"];
  const RK = cal
    ? ["closedRecurringRules", "openRecurringRules", "closedAnnualDates"]
    : ["recurringRules", "annualDates"];
  const keep = (c: "inside" | "straddle" | "outside"): boolean =>
    target === "outside" || (target === "straddle" ? c !== "outside" : c === "inside");
  for (const k of DK) {
    if (!Array.isArray(options[k])) continue;
    options[k] =
      target === "no items"
        ? []
        : (options[k] as unknown[]).filter((d) => {
            const [[from, to]] = periodsOf({ dates: [d] }) as [[string, string]];
            return keep(periodClass(from, to, RANGE));
          });
  }
  for (const k of RK) {
    if (!Array.isArray(options[k])) continue;
    options[k] = (options[k] as Obj[]).map((r) => {
      const period = periodsOf({ recurringRules: [r] })[0];
      if (
        period === undefined ||
        (target !== "no items" && keep(periodClass(period[0], period[1], RANGE)))
      )
        return r;
      const { effectiveFrom: _from, effectiveTo: _to, ...rest } = r;
      return rest;
    });
  }
  if (target === "no items" || yearClass(options, RANGE) === target) return;
  const value = cal ? {} : { value: "X" };
  const added =
    target === "inside"
      ? p.pick<Obj>([
          { from: "2026-03-02", to: "2026-03-06" },
          { from: "1955-01-01", to: "1955-01-10" },
        ])
      : target === "straddle"
        ? p.pick<Obj>([
            { from: "2099-12-20", to: "2100-01-10" },
            { from: "1954-12-25", to: "1955-01-05" },
          ])
        : p.pick<Obj>([
            { from: "2206-05-01", to: "2206-05-01" },
            { from: "1940-08-01", to: "1940-08-31" },
          ]);
  const key = DK[p.int(0, DK.length - 1)]!;
  options[key] = [...((options[key] as unknown[] | undefined) ?? []), { ...added, ...value }];
}

/** The number of "caller code" bases made so far in the group (decides what the next one throws) */
let foreignBases = 0;
/** The number of options built so far in the group (decides the provider of the next basis) */
let basisSources = 0;
/** The number of options with a shape of the ends built so far in the group (decides the next shape) */
let endsShapes = 0;
/** The number of basis calendars of the shapes of the ends built so far in the group (decides the next kind) */
let endsBases = 0;
/** The numbers of rules ending soon, annual dates, rules that follow holidays and long blocks built so far */
let endsForms = 0;
let endsAnnual = 0;
let endsHolidays = 0;
let endsBlocks = 0;
/**
 * The provider and the policies of the basis calendar of a schedule.
 * @param made - What was built.
 * @param sourceOptions - The provider and the policies of the schedule.
 * @returns The options to merge into the options of the basis.
 */
function basisSourceOptions(made: Made, sourceOptions: Obj): Obj {
  if (made.basisSource === "same") return sourceOptions;
  const [name, policy, unconfirmed] = made.basisSource;
  if (name === "none") return {};
  const source = SOURCES.find((s) => s[0] === name)!;
  return {
    holidayProvider: source[1](),
    timeZone: "UTC",
    ...(policy === "ignore" ? { outOfRangePolicy: "ignore" } : {}),
    ...(unconfirmed ? { unconfirmedHolidayPolicy: "throw" } : {}),
  };
}
/**
 * Whether a month is one in which the code of the caller inside a throwing basis throws: 1 month in 7, counted from
 * year 0 (so every month of the year and both ends of the diagnostic range occur; the months of 0.33.5's bases that
 * could not be read).
 * @param year - A year.
 * @param month - A month (1-12).
 * @returns Whether the basis throws for the days of the month.
 */
const callerThrowsIn = (year: number, month: number): boolean => (year * 12 + month) % 7 === 3;
/**
 * The months in which a throwing basis throws, as the date ranges of a schedule with the value "T" (1800-2300: wider
 * than every day the inventory judges; outside it the basis never throws).
 */
const CALLER_THROWING_MONTHS: readonly { from: string; to: string; value: string }[] = (() => {
  const out: { from: string; to: string; value: string }[] = [];
  for (let y = 1800; y <= 2300; y++)
    for (let m = 1; m <= 12; m++)
      if (callerThrowsIn(y, m)) {
        const mm = String(m).padStart(2, "0");
        const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
        out.push({ from: `${y}-${mm}-01`, to: `${y}-${mm}-${last}`, value: "T" });
      }
  return out;
})();
/**
 * The holidays of a year returned by the holiday provider of the caller inside a basis that has holidays: the
 * first day of 1 month in 7, counted from year 0 (so every month of the year occurs).
 * @param year - A year.
 * @returns The dates.
 */
const callerHolidaysOf = (year: number): string[] =>
  Array.from({ length: 12 }, (_, i) => i + 1)
    .filter((m) => (year * 12 + m) % 7 === 3)
    .map((m) => `${year}-${String(m).padStart(2, "0")}-01`);

/** Nesting deeper than the diagnostics can compare (they treat such values as different) */
const DEEP = 20_000;
/**
 * Schedule values that are objects and arrays (the diagnostics compare plain objects and arrays by content and
 * other objects by identity): a plain object, an array, an object that refers to itself, an object without a
 * prototype, a Date, an object holding the same object twice (or two equal objects), and an array nested DEEP
 * times.
 * @param v - A value as built ("A", "B", "C", "closed", "X", ...).
 * @returns The value to put into the options (a new object each time).
 */
const toObjectValue = (v: unknown): unknown => {
  switch (v) {
    case "T":
      // A value whose reading throws: a getter that throws
      return Object.defineProperty({ k: "T" }, "boom", {
        enumerable: true,
        get: () => {
          throw new TypeError("unreadable value");
        },
      });
    case "P":
      // A value whose reading throws: a proxy whose prototype cannot be read
      return new Proxy(
        { k: "P" },
        {
          getPrototypeOf: () => {
            throw new TypeError("unreadable value");
          },
        },
      );
    case "A":
      return { k: "A", n: [1, 2] };
    case "B":
      return ["B", { deep: { x: 1 } }];
    case "C": {
      const self: Obj = { k: "C" };
      self["self"] = self;
      return self;
    }
    case "H":
      return Object.assign(Object.create(null) as Obj, { k: "H" });
    case "S": {
      // The same object under two keys
      const one = { k: "S" };
      return { x: one, y: one };
    }
    case "E":
      // Two equal objects (compared object by object). Removing a rule whose value is "S" on a day whose value
      // becomes "E" compares one object of the first value with two of the second (the record of pairs on the
      // way: sameValueIn)
      return { x: { k: "S" }, y: { k: "S" } };
    case "X":
      return new Date(Date.UTC(2026, 0, 1));
    case "D": {
      let deep: unknown = "D";
      for (let i = 0; i < DEEP; i++) deep = [deep];
      return deep;
    }
    default:
      return v;
  }
};

/**
 * Puts the providers, the basis calendar and the object values into options.
 * @param made - The options as built.
 * @param kind - The kind of options.
 * @returns The options to diagnose and evaluate.
 */
function complete(made: Made, kind: Group["kind"]): Obj {
  const { source, policy, unconfirmed, objValues } = made;
  const provider = source[1]();
  const sourceOptions: Obj =
    source[0] === "none"
      ? {}
      : {
          holidayProvider: provider,
          timeZone: "UTC",
          ...(policy === "ignore" ? { outOfRangePolicy: "ignore" } : {}),
        };
  const o: Obj = {
    ...made.options,
    ...sourceOptions,
    ...(unconfirmed ? { unconfirmedHolidayPolicy: "throw" } : {}),
  };
  if (kind === "schedule") {
    const plain = createCalendar({
      ...made.basisOptions,
      ...basisSourceOptions(made, sourceOptions),
    } as never);
    const basis =
      made.basisKind === "combined"
        ? combineCalendars(
            [plain, createCalendar({ closedWeekdays: [0], ...sourceOptions } as never)],
            { open: "all" },
          )
        : made.basisKind === "from schedule"
          ? createCalendarFromSchedule(
              createSchedule({
                weekdayValues: ["closed", "open", "open", "open", "open", "open", "closed"],
                // The same rule twice: the basis then meets the calendar plain twice, as a shared nesting does
                // (holidaysConfirmedThrough examines a calendar met again once; the days do not change)
                recurringRules: [
                  { businessDayOfMonth: -1, calendar: plain, value: "closed" },
                  { businessDayOfMonth: -1, calendar: plain, value: "closed" },
                ],
                ...sourceOptions,
              } as never),
              (v) => v === "open",
            )
          : made.basisKind === "caller code"
            ? // A basis made by this library that runs code of the caller, as a member of a combination: the
              // isOpen of a calendar made from a schedule, which throws for the days of the months callerThrowsIn
              // names (the same at every call: those days cannot be judged, before and after a removal), or a
              // holiday provider of the caller that returns some holidays
              combineCalendars(
                [
                  plain,
                  made.basisThrows !== "nothing"
                    ? createCalendarFromSchedule(
                        createSchedule({
                          timeZone: plain.timeZone,
                          weekdayValues: ["o", "o", "o", "o", "o", "o", "o"],
                          dates: CALLER_THROWING_MONTHS,
                        } as never),
                        (v: unknown) => {
                          if (v !== "T") return true;
                          if (made.basisThrows === "TypeError") throw new TypeError("caller code");
                          // eslint-disable-next-line no-throw-literal -- what code of the caller may do
                          throw null;
                        },
                      )
                    : createCalendar({
                        timeZone: plain.timeZone,
                        holidayProvider: {
                          id: "CALLER",
                          timeZone: plain.timeZone,
                          language: "en",
                          dataVersion: "1",
                          supportedYears: { from: 1000, to: 9999 },
                          holidaysInYear: (year: number) =>
                            made.basisHolidays
                              ? callerHolidaysOf(year).map((date) => ({
                                  date,
                                  name: "c",
                                  kind: "caller",
                                  confirmed: true,
                                }))
                              : [],
                        },
                      } as never),
                ],
                { open: "all" },
              )
            : plain;
    if (Array.isArray(o["recurringRules"]))
      o["recurringRules"] = (o["recurringRules"] as Obj[]).map((r) =>
        r["calendar"] === CALENDAR_REF ? { ...r, calendar: basis } : r,
      );
    if (objValues) {
      for (const k of ["recurringRules", "dates", "annualDates"])
        if (Array.isArray(o[k]))
          o[k] = (o[k] as Obj[]).map((r, i) => {
            // Some values of rules and dates become the other kinds of objects. The deeply nested value is
            // given only to a specific date of one day (writing such a value as the result of every day would
            // take much memory and time)
            const oneDay = k === "dates" && (r["date"] !== undefined || r["from"] === r["to"]);
            const choices = oneDay ? ["D"] : ["C", "T", "S", "P", "H", "X", r["value"]];
            return {
              ...r,
              value: toObjectValue(
                r["value"] === "closed" ? r["value"] : choices[i % choices.length],
              ),
            };
          });
      // A later date of three days around it with a deeply nested value too: removing the date of one day
      // makes the diagnostics compare the two values
      const oneDay = ((o["dates"] as Obj[] | undefined) ?? []).find(
        (r) => r["value"] !== "closed" && (r["date"] !== undefined || r["from"] === r["to"]),
      );
      if (oneDay) {
        const d = (oneDay["date"] ?? oneDay["from"]) as string;
        o["dates"] = [
          ...(o["dates"] as Obj[]),
          { from: addDays(d, -1), to: addDays(d, 1), value: toObjectValue("D") },
        ];
      }
      o["weekdayValues"] = (o["weekdayValues"] as unknown[]).map((v, i) =>
        toObjectValue(v === "closed" ? v : ["A", "E", "B", "S", "C", "T", "P"][i]),
      );
      const hp = o["holidayPolicy"];
      if (typeof hp === "object" && hp !== null && "value" in hp)
        o["holidayPolicy"] = { value: toObjectValue((hp as Obj)["value"]) };
    }
  }
  return o;
}

/** The options as JSON (providers and calendars by name) to reproduce a FINDING */
const describe = (made: Made, group: Group, run: number): string =>
  JSON.stringify({
    group: group.name,
    run,
    provider: made.source[0],
    policy: made.policy,
    unconfirmed: made.unconfirmed,
    asOf: made.asOf,
    objValues: made.objValues,
    basisKind: made.basisKind,
    basisThrows: made.basisThrows,
    basisHolidays: made.basisHolidays,
    basisSource: made.basisSource,
    options: made.options,
    basisOptions: group.kind === "schedule" ? made.basisOptions : undefined,
  });

// ------------------------------------------------------------
// The conditions of the specification
// ------------------------------------------------------------

/**
 * The conditions the specification of the diagnostics names (docs/decisions.md #30, #31 and the parts of #16,
 * #17 and #24 they refer to), found in options and in the result of the diagnostics. A full run counts the
 * options per condition and compares the names with the list of etc/promise-dimensions.json (checkConditions): a
 * sentence of the specification whose inputs the inventory does not make is not checked by it.
 * @param options - The options passed to the diagnostics.
 * @param made - What was built.
 * @param cal - Whether the options are of a calendar.
 * @param list - The result of the diagnostics.
 * @returns The names of the conditions that hold.
 */
function conditionsOf(
  options: Obj,
  made: Made,
  cal: boolean,
  list: readonly {
    severity: string;
    code: string;
    path: string;
    message: string;
    relatedPath?: string;
  }[],
): Set<string> {
  const found = new Set<string>();
  const rules = (cal ? ["closedRecurringRules", "openRecurringRules"] : ["recurringRules"]).flatMap(
    (k) => (Array.isArray(options[k]) ? (options[k] as Obj[]) : []),
  );
  const annual = Array.isArray(options[cal ? "closedAnnualDates" : "annualDates"])
    ? (options[cal ? "closedAnnualDates" : "annualDates"] as unknown[])
    : [];
  const dates = (cal ? ["closedDates", "openDates"] : ["dates"]).flatMap((k) =>
    Array.isArray(options[k]) ? (options[k] as unknown[]) : [],
  );
  // The result
  for (const d of list) {
    found.add(`result: ${d.code}`);
    if (d.code === "redundant")
      found.add(
        d.relatedPath === undefined
          ? "result: redundant without relatedPath"
          : "result: redundant with relatedPath",
      );
    if (isNeverUsedOutOfRange(options, d))
      found.add("result: out-of-range of a rule that is never used");
    if (d.code === "out-of-range" && d.message.includes("the years the diagnostics examine"))
      found.add("result: out-of-range of an item without a day in the diagnostic range");
    if (d.message.includes(" only)")) found.add("result: a message with the years examined");
    if (/^(?:closedDates|openDates|dates)\[/.test(d.path) && d.code === "redundant")
      found.add("result: redundant specific date");
  }
  // The rules
  for (const entry of annual)
    found.add(typeof entry === "string" ? "annual date: a string" : "annual date: an object");
  for (const r of [
    ...rules,
    ...(annual.filter((a) => typeof a === "object" && a !== null) as Obj[]),
  ]) {
    for (const key of [
      "weekday",
      "dayOfMonth",
      "businessDayOfMonth",
      "businessDayOfWeek",
      "cycle",
      "holiday",
      "dayAfterHoliday",
      "dayBeforeHoliday",
    ])
      if (key in r) found.add(`rule: ${key}`);
    if (r["holidayOverlapPolicy"] !== undefined)
      found.add(`rule: holidayOverlapPolicy ${String(r["holidayOverlapPolicy"])}`);
    if (r["skipWeekdays"] !== undefined) found.add("rule: skipWeekdays");
    if (r["interval"] !== undefined) found.add("rule: interval");
    if (r["kinds"] !== undefined) found.add("rule: kinds");
    if (r["keys"] !== undefined) found.add("rule: keys");
    if (r["months"] !== undefined) found.add("rule: months");
    if (r["weekdays"] !== undefined) found.add("rule: weekdays");
    const from = r["effectiveFrom"] !== undefined;
    const to = r["effectiveTo"] !== undefined;
    if (from && !to) found.add("rule: effective period open at the end");
    if (!from && to) found.add("rule: effective period open at the start");
    if (from && to) found.add("rule: effective period closed");
    if ("businessDayOfMonth" in r || "businessDayOfWeek" in r)
      found.add(
        r["calendar"] === undefined
          ? "counting rule on the own options"
          : "counting rule on another calendar",
      );
  }
  // The specific dates
  for (const d of dates) {
    const [[from, to]] = periodsOf({ dates: [d] }) as [[string, string]];
    found.add(from === to ? "date: one day" : "date: a period");
    if (to >= "9000-01-01" || from <= "1100-01-01")
      found.add("date: reaches an end of the calendar dates");
    found.add(`date: ${periodClass(from, to, RANGE)} the diagnostic range`);
  }
  if (cal && Array.isArray(options["openDates"]) && (options["openDates"] as unknown[]).length > 0)
    found.add("date: openDates");
  // The provider and the policies
  found.add(options["holidayProvider"] === undefined ? "provider: none" : "provider: present");
  if (options["holidayProvider"] !== undefined) {
    found.add(`provider: ${providerNameOf(options["holidayProvider"])}`);
  }
  if (options["outOfRangePolicy"] !== undefined)
    found.add(`policy: outOfRangePolicy ${String(options["outOfRangePolicy"])}`);
  if (options["unconfirmedHolidayPolicy"] !== undefined)
    found.add(`policy: unconfirmedHolidayPolicy ${String(options["unconfirmedHolidayPolicy"])}`);
  if (options["holidayPolicy"] !== undefined)
    found.add(
      `policy: holidayPolicy ${typeof options["holidayPolicy"] === "object" ? "object" : String(options["holidayPolicy"])}`,
    );
  if (made.asOf !== undefined) found.add("asOf");
  if (made.ends !== undefined) found.add(`ends: ${made.ends}`);
  if (
    list.some(
      (d) => d.code === "out-of-range" && d.path === "holidayProvider" && d.severity === "warning",
    )
  )
    found.add("result: out-of-range at holidayProvider");
  // The basis of a schedule
  if (!cal && rules.some((r) => r["calendar"] !== undefined)) {
    found.add(`basis: ${made.basisKind}`);
    if (made.basisThrows !== "nothing") found.add(`basis: throws ${made.basisThrows}`);
    if (made.basisHolidays) found.add("basis: caller code with holidays");
    if (made.basisSource === "same")
      found.add("basis: the provider and the policies of the schedule");
    else {
      const [name, policy, unconfirmed] = made.basisSource;
      found.add(name === "none" ? "basis: no provider" : `basis: another provider, ${policy}`);
      if (name !== "none" && name !== made.source[0])
        found.add("basis: supported years differ from those of the schedule");
      if (unconfirmed && name !== "none") found.add("basis: unconfirmedHolidayPolicy throw");
    }
  }
  if (!cal) for (const kind of valueKindsOf(options)) found.add(`value: ${kind}`);
  return found;
}

/**
 * The name of the provider (or the two providers) of options, read from the providers (docs/development-log.md, 0.32.10): the names of {@link SOURCES}. The providers of the inventory are told apart by their ID and supported
 * years (JP and SG are the bundled ones, R is the provider with runs of holidays).
 * @param provider - The holidayProvider option.
 * @returns The name.
 */
function providerNameOf(provider: unknown): string {
  const part = (p: unknown): { id: string; years: string } => {
    const { id, supportedYears } = p as { id: string; supportedYears: Years };
    return { id, years: `${supportedYears.from}-${supportedYears.to}` };
  };
  const single = (p: { id: string; years: string }): string =>
    p.id === "JP"
      ? "jp"
      : p.id === "SG"
        ? "sg"
        : p.id === "R"
          ? `runs ${p.years}`
          : p.id === "L"
            ? `long block ${p.years}`
            : `custom ${p.years}`;
  if (!Array.isArray(provider)) return single(part(provider));
  const [a, b] = (provider as unknown[]).map(part) as [
    { id: string; years: string },
    { id: string; years: string },
  ];
  if (a.id === "R") return `runs two: runs + ${b.years}`;
  return `two: ${a.id === "JP" ? "jp" : a.years} + ${b.years}`;
}

/** Nesting deeper than this is the condition "nested too deeply to compare" (the inventory makes DEEP levels) */
const DEEP_CONDITION = 1000;

/**
 * The kind of an object value of a schedule, read from the value (docs/development-log.md, 0.32.10): the
 * names of {@link VALUE_KINDS}. Whether a value is a proxy cannot be told in JavaScript, so a value whose
 * prototype cannot be read (Object.getPrototypeOf throws) is "a proxy whose reading throws"; a value with an own
 * accessor property is "a getter that throws". Then: a Date, a value nested deeper than DEEP_CONDITION, an object
 * that refers to itself, the same object twice or two objects with equal contents, an object without a
 * prototype, and otherwise a plain object or an array.
 * @param value - A value of the options.
 * @returns The name, or undefined for a value that is not an object.
 */
function valueKindOf(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  let proto: unknown;
  try {
    proto = Object.getPrototypeOf(value);
  } catch {
    return VALUE_KINDS["P"]!;
  }
  if (Object.values(Object.getOwnPropertyDescriptors(value)).some((d) => d.get !== undefined))
    return VALUE_KINDS["T"]!;
  if (value instanceof Date) return VALUE_KINDS["X"]!;
  // The objects inside, walked without recursion (a value may be nested DEEP levels)
  let depth = 0;
  let selfRef = false;
  let twice = false;
  const seen = new Set<object>();
  const contents = new Set<string>();
  const stack: { node: object; path: Set<object>; level: number }[] = [
    { node: value, path: new Set([value]), level: 0 },
  ];
  while (stack.length > 0) {
    const { node, path, level } = stack.pop()!;
    depth = Math.max(depth, level);
    if (depth > DEEP_CONDITION) return VALUE_KINDS["D"]!;
    for (const child of Object.values(node)) {
      if (typeof child !== "object" || child === null) continue;
      if (path.has(child)) {
        selfRef = true;
        continue;
      }
      if (seen.has(child)) twice = true;
      seen.add(child);
      if (level < 3) {
        // JSON.stringify may throw for a value nested very deeply; such a value is found by its depth
        let text: string | undefined;
        try {
          text = JSON.stringify(child);
        } catch {
          text = undefined;
        }
        if (text !== undefined) {
          if (contents.has(text)) twice = true;
          contents.add(text);
        }
      }
      stack.push({ node: child, path: new Set([...path, child]), level: level + 1 });
    }
  }
  if (selfRef) return VALUE_KINDS["C"]!;
  if (twice) return VALUE_KINDS["S"]!;
  if (proto === null) return VALUE_KINDS["H"]!;
  return VALUE_KINDS["A"]!;
}

/**
 * The kinds of the object values of schedule options: the values of weekdayValues, of the rules, dates and annual
 * dates, and of holidayPolicy.
 * @param options - Schedule options.
 * @returns The names of {@link valueKindOf}.
 */
function valueKindsOf(options: Obj): Set<string> {
  const values: unknown[] = Array.isArray(options["weekdayValues"])
    ? [...(options["weekdayValues"] as unknown[])]
    : [];
  for (const k of ["recurringRules", "dates", "annualDates"])
    if (Array.isArray(options[k]))
      for (const r of options[k] as unknown[])
        if (typeof r === "object" && r !== null) values.push((r as Obj)["value"]);
  const hp = options["holidayPolicy"];
  if (typeof hp === "object" && hp !== null) values.push((hp as Obj)["value"]);
  const out = new Set<string>();
  for (const v of values) {
    const kind = valueKindOf(v);
    if (kind !== undefined) out.add(kind);
  }
  return out;
}
/**
 * The values of the comparison of schedule values (decisions.md #31 names plain objects and arrays, objects without
 * a prototype, other objects such as a Date, values nested too deeply and values whose reading throws; the
 * comparison of contents must also handle an object that refers to itself and the same object twice): letter of
 * the value the inventory makes → name of the condition ({@link valueKindOf} reads the name from the value)
 */
const VALUE_KINDS: Readonly<Record<string, string>> = {
  A: "a plain object or an array",
  B: "a plain object or an array",
  C: "an object that refers to itself",
  H: "an object without a prototype",
  S: "the same object twice, or two equal objects",
  E: "the same object twice, or two equal objects",
  X: "a Date",
  D: "nested too deeply to compare",
  T: "a getter that throws",
  P: "a proxy whose reading throws",
};

// ------------------------------------------------------------
// The run
// ------------------------------------------------------------

const stats: Record<string, number> = {};
const bump = (key: string, n = 1): void => {
  stats[key] = (stats[key] ?? 0) + n;
};
const cells = new Map<string, number>();
/** The number of options checked per condition of the specification ({@link conditionsOf}) */
const conditions: Record<string, number> = {};
const findings: string[] = [];
/** The counts of the claims (--claims), printed at the end */
const claims: Record<string, number> = {};
const claim = (key: string, n = 1): void => {
  claims[key] = (claims[key] ?? 0) + n;
};
/**
 * The claims of scripts/promise-claims.ts on one set of options: T2 on every set, T1 and T4 on the sets without asOf
 * (redundant, holiday-run-too-long and relatedPath do not depend on asOf; decisions.md #30).
 */
function checkClaims(
  options: Obj,
  made: Made,
  group: Group,
  run: number,
  list: readonly { severity: string; code: string; path: string; message: string }[],
  days: readonly string[],
  judgeOf: (o: Obj) => (d: string) => unknown,
  cal: boolean,
): void {
  const where = describe(made, group, run);
  const runs = CHECK.runs
    ? checkRuns(list, resultsOf(judgeOf(options), days))
    : { days: 0, reported: true, first: -1 };
  if (runs.days > 0) {
    claim("T2 options with a day that throws holiday-run-too-long");
    if (!runs.reported)
      finding(
        "T2: a day throws holiday-run-too-long but the diagnostics do not report it",
        `${days[runs.first]!} ${where}`,
      );
  }
  if (made.asOf !== undefined) return;
  if (CHECK.complete) {
    const complete = checkComplete({ options, list, days, judgeOf });
    claim("T1 options checked");
    claim("T1 elements checked", complete.checked);
    for (const [c, n] of Object.entries(complete.conditions)) claim(`T1 removable alone: ${c}`, n);
    for (const path of complete.none)
      finding(
        "T1: an element can be removed alone after the removal of the reported items, and no condition of decisions.md #31 holds",
        `${path} ${where}`,
      );
  }
  if (!CHECK.related) return;
  const related = checkRelated(
    options,
    list,
    days,
    (o) => (cal ? createCalendar(o as never) : createSchedule(o as never)) as never,
    hasCountingRule(made.options),
  );
  claim("T4 redundant items compared", related.compared);
  for (const d of related.differences)
    finding(
      "T4: the relatedPath of redundant differs from the one decisions.md #31 gives",
      `${d.path} actual ${String(d.actual)} expected ${d.expected.map(String).join(" or ")} ${where}`,
    );
}
const finding = (type: string, detail: string): void => {
  bump(`FINDING ${type}`);
  findings.push(`FINDING ${type}: ${detail}`);
};

for (const group of groups) {
  // The counters that choose shapes in turn start again in every group, like the random numbers: a group makes
  // the same options whether it runs in the full set, in a shard (--shard) or alone (--group), so a FINDING of
  // one shard of CI can be reproduced with --group
  foreignBases = 0;
  basisSources = 0;
  endsShapes = 0;
  endsBases = 0;
  endsForms = 0;
  endsAnnual = 0;
  endsHolidays = 0;
  endsBlocks = 0;
  const cal = group.kind === "calendar";
  const p = picker(
    random(
      group.seed * 104729 + (cal ? 11 : 12) + (group.asOf ? 100 : 0) + (group.ends ? 1000 : 0),
    ),
  );
  for (let run = 0; run < group.runs; run++) {
    const made = build(p, group);
    let options: Obj;
    try {
      options = complete(made, group.kind);
      // Options that cannot be created are not part of the promise (the consistency tests compare the
      // diagnostics with creation)
      if (cal) createCalendar(options as never);
      else createSchedule(options as never);
    } catch {
      bump("options that cannot be created (skipped)");
      continue;
    }
    bump("options");
    const key = cellKey({
      kind: group.kind,
      provider: providerClass(made.source[2], RANGE),
      policy: made.policy,
      counting: hasCountingRule(made.options) ? "counting rule" : "no counting rule",
      years: yearClass(made.options, RANGE),
    });
    cells.set(key, (cells.get(key) ?? 0) + 1);
    if (
      DIMENSIONS ||
      run % EVERY !== 0 ||
      run % PART.m !== PART.k - 1 ||
      (SHARD !== 0 && group.ends === true && run % SHARDS !== SHARD - 1)
    )
      continue;
    bump("options checked");
    // Without asOf, the second argument is omitted, or an object without asOf
    const asOfArg = made.asOf === undefined ? (run % 2 ? {} : undefined) : { asOf: made.asOf };
    let list: readonly { severity: string; code: string; path: string; message: string }[];
    try {
      list = cal
        ? diagnoseCalendar(options as never, asOfArg)
        : diagnoseSchedule(options as never, asOfArg);
    } catch (error) {
      finding("the diagnostics throw", `${String(error)} ${describe(made, group, run)}`);
      continue;
    }
    // Options that can be created have no error (decisions.md #30). The consistency tests compare this on the
    // options of the catalog; the objects made here only (bases that throw, values whose reading throws) are
    // compared here
    const errors = list.filter((d) => d.severity === "error");
    if (errors.length > 0)
      finding(
        "an error is reported for options that can be created",
        `${errors[0]!.code} ${errors[0]!.path} ${describe(made, group, run)}`,
      );
    for (const c of conditionsOf(options, made, cal, list))
      conditions[c] = (conditions[c] ?? 0) + 1;
    const days = promiseDays(made.asOf);
    const judgeOf = (o: Obj): ((d: string) => unknown) => {
      if (cal) {
        const c = createCalendar(o as never);
        return (d) => c.isBusinessDay(d);
      }
      const s = createSchedule(o as never);
      return (d) => s.valueOn(d);
    };
    if (CLAIMS) checkClaims(options, made, group, run, list, days, judgeOf, cal);
    if (CLAIMS_ONLY) continue;
    const nbd = cal && list.some((d) => d.code === "no-business-day");
    const paths = removablePaths(options, list, made.asOf !== undefined);
    if (!nbd && paths.length === 0) continue;
    const before = resultsOf(judgeOf(options), days);
    if (nbd) {
      bump("no-business-day checked");
      const i = before.indexOf("true");
      if (i >= 0)
        finding(
          "no-business-day is reported but a day is a business day",
          `${days[i]!} ${describe(made, group, run)}`,
        );
    }
    if (paths.length === 0) continue;
    bump("removal checked");
    bump("items removed", paths.length);
    let after: string[];
    try {
      after = resultsOf(judgeOf(removePaths(options, paths)), days);
    } catch (error) {
      finding(
        "the options cannot be created after the removal",
        `${JSON.stringify(paths)} ${String(error)} ${describe(made, group, run)}`,
      );
      continue;
    }
    const diff = compareRemoval(before, after);
    if (diff.outside > 0) bump("removals that changed a day outside the promise (allowed)");
    for (const [type, list] of [
      ["the removal changes a value", diff.changed],
      ["the removal makes a day throw", diff.throws],
    ] as const)
      if (list.length > 0)
        finding(
          type,
          `${days[list[0]!]!} ${before[list[0]!]!} -> ${after[list[0]!]!} removed ${JSON.stringify(paths)} ${describe(made, group, run)}`,
        );
  }
}

if (!DIMENSIONS && VERBOSE)
  for (const key of Object.keys(conditions).sort())
    console.log(`condition: ${conditions[key]!} ${key}`);
const zeroOrdered = (o: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
console.log(
  `groups: ${groups.map((g) => g.name).join(", ")}${EVERY > 1 ? ` (1 in ${EVERY} checked)` : ""}`,
);
console.log(`counts: ${JSON.stringify(zeroOrdered(stats))}`);
if (CLAIMS) console.log(`claims: ${JSON.stringify(zeroOrdered(claims))}`);
if (VERBOSE)
  for (const [key, n] of [...cells].sort(([a], [b]) => a.localeCompare(b)))
    console.log(`cell ${key}: ${n}`);

const problems: string[] = [];
if (DIMENSIONS) {
  const table = JSON.parse(readFileSync("etc/promise-dimensions.json", "utf8")) as DimensionTable;
  problems.push(...checkDimensions(cells, table));
  console.log(
    `cells: ${cells.size} made, ${Object.keys(table.excluded).length} excluded in etc/promise-dimensions.json`,
  );
} else {
  for (const f of findings) console.log(f);
  // An empty run is no pass: the checks must really remove items (and, in the full set, meet no-business-day)
  if (!CLAIMS_ONLY && (stats["removal checked"] ?? 0) === 0)
    problems.push("no options were removed and compared");
  // The full set: every option of every group, with the two promises checked (a part of --part, or a run of
  // --claims-only, is not the full set: it does not meet every condition and does not check no-business-day)
  const full = EVERY === 1 && groupText === undefined && PART.m === 1 && !CLAIMS_ONLY;
  if (
    full &&
    groups.some((g) => g.kind === "calendar") &&
    (stats["no-business-day checked"] ?? 0) === 0
  )
    problems.push("no options with no-business-day were checked");
  // The conditions the specification names must all have been made (every shard of the full set makes them)
  if (full)
    problems.push(
      ...checkConditions(
        conditions,
        JSON.parse(readFileSync("etc/promise-dimensions.json", "utf8")) as DimensionTable,
      ),
    );
  if (findings.length > 0) problems.push(`${findings.length} FINDING(s)`);
}
if (problems.length > 0) {
  for (const p of problems) console.error(`NG   ${p}`);
  process.exit(1);
}
console.log(
  DIMENSIONS
    ? "OK   promise dimensions: every cell that is not excluded is made"
    : `OK   promise inventory: ${stats["options checked"] ?? 0} options checked, 0 FINDING`,
);
