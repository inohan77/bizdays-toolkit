/**
 * The claims of the diagnostics that the promise inventory checks besides the two promises (scripts/promise-inventory.ts
 * with --complete, --runs and --related; RELEASING.md, "Checks that keep the promises of the diagnostics").
 *
 *   T1 (--complete): after the removal of the reported items, an element of an array of the options that can still be
 *       removed alone without changing a day of the promise meets one of the conditions under which decisions.md #31
 *       does not judge an element removable (COMPLETE_CONDITIONS). The sequential removal repeats until nothing more
 *       can be removed, so any other such element is an item the diagnostics missed.
 *   T2 (--runs): when the judgement of a day of the diagnostic range throws holiday-run-too-long, the diagnostics
 *       report holiday-run-too-long (decisions.md #24, #31).
 *   T4 (--related): the relatedPath of each redundant item is the one written in decisions.md #31, found with the
 *       public dayInfoOn: the one rule that decides, in the options without every reported item, every day the item
 *       decided in the options without the other reported items.
 *
 * The days are every day of the diagnostic range (test/support/promise-days.ts); nothing of the diagnostics' scan
 * ranges is read. The conditions are written from the options and the results of the days, without the diagnostics.
 */

import {
  compareRemoval,
  removablePaths,
  removePaths,
  resultsOf,
} from "../test/support/promise-days.ts";

type Obj = Record<string, unknown>;
type Item = {
  readonly code: string;
  readonly path: string;
  readonly message: string;
  readonly relatedPath?: string;
};
type Info = { readonly optionPath?: string };

/**
 * The conditions of T1, each with the sentence of decisions.md #31 it comes from (also listed in the design document of
 * 0.32.10). An element that can be removed alone and meets none of them is a FINDING.
 */
export const COMPLETE_CONDITIONS: Readonly<Record<string, string>> = Object.freeze({
  P1: "判定できない日は、取り除けるものとして判定しません（比べる日の全部で判定が例外を投げる）",
  P2: "診断の範囲に日が 1 日もない個別の日付・規則に出す out-of-range（取り除ける項目ではない）",
  P3: "判定できない日は、取り除けるものとして判定しません（要素の期間の全部の日で判定が例外を投げる）",
  P4a: "取り除いた後だけが判定できない日は、結果が変わったとみなします（取り除くと、前に例外だった日の結果が変わる）",
  P4b: "判定できない月にかかわる規則は、never-matches・redundant を出さず、逐次除去でも取り除きません（基準のカレンダーが期間の月と前後 6 日で例外を投げる）",
  P5: "毎年の月日・繰り返しの規則の判定は、個別の日付を除いて調べます（個別の日付を除くと取り除けない）",
  P7: "比べきれない値（入れ子が深すぎる値、読むと例外になる値）は、違う値とみなします",
});

/** The keys of the arrays whose elements the diagnostics can report (dates, annual dates, recurring rules) */
const ARRAY_KEYS: ReadonlySet<string> = new Set([
  "closedDates",
  "openDates",
  "closedAnnualDates",
  "closedRecurringRules",
  "openRecurringRules",
  "dates",
  "annualDates",
  "recurringRules",
]);
const isArrayKey = (key: string): boolean => ARRAY_KEYS.has(key);
/** The keys of the arrays of specific dates */
const DATE_KEY = /^(closedDates|openDates|dates)$/;
const DATE_TEXT = /^\d{4}-\d\d-\d\d$/;

/**
 * The paths of the elements of the arrays the diagnostics can report.
 * @param options - The options.
 * @returns Paths such as "closedRecurringRules[2]", in the order of the keys and the arrays.
 */
export function elementPaths(options: Obj): string[] {
  return Object.keys(options)
    .filter((k) => isArrayKey(k) && Array.isArray(options[k]))
    .flatMap((k) => (options[k] as unknown[]).map((_, i) => `${k}[${i}]`));
}

/**
 * The element at a path.
 * @param options - The options.
 * @param path - A path of {@link elementPaths}.
 * @returns The element.
 */
const elementAt = (options: Obj, path: string): unknown => {
  const m = /^(\w+)\[(\d+)\]$/.exec(path)!;
  return (options[m[1]!] as unknown[])[Number(m[2])];
};

/**
 * The first and the last day of an element: the date or period of a specific date, the effective period of a rule.
 * @param path - The path (tells a specific date from a rule).
 * @param element - The element.
 * @returns "YYYY-MM-DD" days ("0000-00-00" and "9999-99-99" for no start and no end), or undefined when a property
 *   cannot be read.
 */
export function periodOf(path: string, element: unknown): { from: string; to: string } | undefined {
  const text = (v: unknown): string | null =>
    typeof v === "string" && DATE_TEXT.test(v) ? v : null;
  let from = "0000-00-00";
  let to = "9999-99-99";
  try {
    if (DATE_KEY.test(path.slice(0, path.indexOf("[")))) {
      if (typeof element === "string") return { from: element, to: element };
      const e = element as { date?: unknown; from?: unknown; to?: unknown };
      from = text(e.date) ?? text(e.from) ?? from;
      to = text(e.date) ?? text(e.to) ?? to;
    } else if (typeof element === "object" && element !== null) {
      const e = element as { effectiveFrom?: unknown; effectiveTo?: unknown };
      from = text(e.effectiveFrom) ?? from;
      to = text(e.effectiveTo) ?? to;
    }
  } catch {
    return undefined;
  }
  return { from, to };
}

/**
 * Whether every property of a value can be read within a depth (what the diagnostics need to compare it).
 * @param value - The value.
 * @param depth - The depth still allowed.
 * @returns false when a read throws or the value is nested deeper than 1,000 levels.
 */
export function readable(value: unknown, depth = 1000, seen = new Set<object>()): boolean {
  if (typeof value !== "object" || value === null) return true;
  if (depth === 0) return false;
  if (seen.has(value)) return true;
  seen.add(value);
  try {
    Object.getPrototypeOf(value);
    for (const key of Reflect.ownKeys(value)) {
      const d = Object.getOwnPropertyDescriptor(value, key);
      if (d && "get" in d && d.get) d.get.call(value);
      if (!readable((value as Record<PropertyKey, unknown>)[key], depth - 1, seen)) return false;
    }
  } catch {
    return false;
  }
  return true;
}

/**
 * The basis calendars of the rules of the options (the `calendar` of an element).
 * @param options - The options.
 * @returns The distinct objects with an isBusinessDay function.
 */
function basesOf(options: Obj): { isBusinessDay: (d: string) => unknown }[] {
  const bases = new Set<{ isBusinessDay: (d: string) => unknown }>();
  for (const path of elementPaths(options)) {
    let c: unknown;
    try {
      c = (elementAt(options, path) as { calendar?: unknown } | null)?.calendar;
    } catch {
      c = undefined;
    }
    if (c && typeof (c as { isBusinessDay?: unknown }).isBusinessDay === "function")
      bases.add(c as { isBusinessDay: (d: string) => unknown });
  }
  return [...bases];
}

/**
 * The days that cannot be judged because of a basis calendar: every day of a month in which a basis throws, and the
 * 6 days on both sides of a day on which it throws.
 * @param options - The options.
 * @param days - The days of the promise.
 * @returns One flag per day.
 */
export function basisUnjudgeable(options: Obj, days: readonly string[]): Uint8Array {
  const marked = new Uint8Array(days.length);
  const bases = basesOf(options);
  if (bases.length === 0) return marked;
  const thrown = new Uint8Array(days.length);
  const months = new Set<string>();
  for (const b of bases)
    for (let i = 0; i < days.length; i++) {
      if (thrown[i]) continue;
      try {
        b.isBusinessDay(days[i]!);
      } catch {
        thrown[i] = 1;
        months.add(days[i]!.slice(0, 7));
      }
    }
  for (let i = 0; i < days.length; i++) {
    if (months.has(days[i]!.slice(0, 7))) marked[i] = 1;
    if (thrown[i])
      for (let j = Math.max(0, i - 6); j <= Math.min(days.length - 1, i + 6); j++) marked[j] = 1;
  }
  return marked;
}

/** What T1 needs to judge the options */
export interface CompleteInput {
  readonly options: Obj;
  readonly list: readonly Item[];
  readonly days: readonly string[];
  /** Makes the judgement of a day for options (isBusinessDay or valueOn) */
  readonly judgeOf: (o: Obj) => (d: string) => unknown;
}

/** One element that T1 found */
export interface CompleteResult {
  /** Elements removable alone after the removal, per condition (or "none") */
  readonly conditions: Readonly<Record<string, number>>;
  /** The elements that meet no condition */
  readonly none: readonly string[];
  /** Elements whose removal alone could not be judged (the options cannot be created without them) */
  readonly cannot: number;
  /** The elements examined */
  readonly checked: number;
}

/**
 * T1: the elements that can still be removed alone after the removal of every reported item, and the condition each
 * one meets.
 * @param input - The options, their diagnostics, the days and the judgement.
 * @returns The counts per condition and the elements that meet none.
 */
export function checkComplete(input: CompleteInput): CompleteResult {
  const { options, list, days, judgeOf } = input;
  const reported = removablePaths(options, list);
  const reduced = removePaths(options, reported);
  const base = resultsOf(judgeOf(reduced), days);
  const allThrow = base.every((v) => v.startsWith("E:"));
  const marked = basisUnjudgeable(options, days);
  const conditions: Record<string, number> = {};
  const none: string[] = [];
  let cannot = 0;
  let checked = 0;
  const seen = new Map<string, number>();
  for (const path of elementPaths(options)) {
    if (reported.includes(path)) continue;
    const key = path.slice(0, path.indexOf("["));
    const at = seen.get(key) ?? 0;
    seen.set(key, at + 1);
    const here = `${key}[${at}]`;
    checked++;
    let after: string[];
    try {
      after = resultsOf(judgeOf(removePaths(reduced, [here])), days);
    } catch {
      cannot++;
      continue;
    }
    const diff = compareRemoval(base, after);
    if (diff.changed.length > 0 || diff.throws.length > 0) continue;
    const condition = conditionOf(path, here, {
      options,
      reduced,
      base,
      days,
      judgeOf,
      allThrow,
      marked,
      outside: diff.outside,
    });
    conditions[condition] = (conditions[condition] ?? 0) + 1;
    if (condition === "none") none.push(path);
  }
  return { conditions, none, cannot, checked };
}

/**
 * The first condition of {@link COMPLETE_CONDITIONS} that an element removable alone meets.
 * @returns The name of the condition, or "none".
 */
function conditionOf(
  path: string,
  here: string,
  s: {
    options: Obj;
    reduced: Obj;
    base: readonly string[];
    days: readonly string[];
    judgeOf: (o: Obj) => (d: string) => unknown;
    allThrow: boolean;
    marked: Uint8Array;
    outside: number;
  },
): string {
  if (s.allThrow) return "P1";
  const element = elementAt(s.options, path);
  const period = periodOf(path, element);
  if (period === undefined || !readable(element)) return "P7";
  let inPeriod = 0;
  let thrown = 0;
  let basis = 0;
  for (let i = 0; i < s.days.length; i++) {
    const d = s.days[i]!;
    if (d < period.from || d > period.to) continue;
    inPeriod++;
    if (s.base[i]!.startsWith("E:")) thrown++;
    if (s.marked[i]) basis++;
  }
  if (inPeriod === 0) return "P2";
  if (thrown === inPeriod) return "P3";
  if (s.outside > 0) return "P4a";
  if (basis > 0) return "P4b";
  if (!DATE_KEY.test(path.slice(0, path.indexOf("[")))) {
    const bare: Obj = { ...s.reduced };
    for (const k of ["closedDates", "openDates", "dates"]) if (k in bare) bare[k] = [];
    try {
      const b0 = resultsOf(s.judgeOf(bare), s.days);
      const b1 = resultsOf(s.judgeOf(removePaths(bare, [here])), s.days);
      const d = compareRemoval(b0, b1);
      if (d.changed.length > 0 || d.throws.length > 0) return "P5";
    } catch {
      return "P5";
    }
  }
  return "none";
}

/**
 * T2: whether the diagnostics report holiday-run-too-long when a day of the range throws it.
 * @param list - The diagnostics.
 * @param results - The results of the days of the range for the options (resultsOf).
 * @returns The number of days that throw it, whether the diagnostics report it, and the index of the first such day
 *   (-1 when none).
 */
export function checkRuns(
  list: readonly Item[],
  results: readonly string[],
): { readonly days: number; readonly reported: boolean; readonly first: number } {
  return {
    days: results.filter((v) => v === "E:holiday-run-too-long").length,
    reported: list.some((d) => d.code === "holiday-run-too-long"),
    first: results.indexOf("E:holiday-run-too-long"),
  };
}

/** One redundant item whose relatedPath differs from the one T4 finds */
export interface RelatedDifference {
  readonly path: string;
  readonly actual: string | null;
  readonly expected: readonly (string | null)[];
}

/**
 * T4: the relatedPath of the redundant items of array elements, against the one found with dayInfoOn.
 * @param options - The options.
 * @param list - The diagnostics (with relatedPath).
 * @param days - The days of the promise.
 * @param make - Creates the calendar or schedule of options.
 * @param counting - Whether the options have a rule that counts the options' own business days: then the annual
 *   dates and recurring rules may also point to the rule that decides their days without the specific dates (the
 *   proviso of decisions.md #31), which is accepted too.
 * @returns The number of items compared and those that differ.
 */
export function checkRelated(
  options: Obj,
  list: readonly (Item & { readonly relatedPath?: string })[],
  days: readonly string[],
  make: (o: Obj) => { dayInfoOn: (d: string) => Info },
  counting: boolean,
): { readonly compared: number; readonly differences: readonly RelatedDifference[] } {
  const reported = removablePaths(options, list);
  const items = list.filter((d) => d.code === "redundant" && /^\w+\[\d+\]$/.test(d.path));
  const differences: RelatedDifference[] = [];
  /** The deciding path of every day, written with the paths of the original options */
  const deciders = (o: Obj, gone: readonly string[]): string[] => {
    const back = new Map<string, string>();
    for (const key of Object.keys(o).filter((k) => isArrayKey(k) && Array.isArray(o[k]))) {
      let at = 0;
      (options[key] as unknown[]).forEach((_, i) => {
        if (!gone.includes(`${key}[${i}]`)) back.set(`${key}[${at++}]`, `${key}[${i}]`);
      });
    }
    const made = make(o);
    return days.map((d) => {
      try {
        const p = made.dayInfoOn(d).optionPath;
        return p === undefined ? "-" : (back.get(p) ?? p);
      } catch {
        return "E";
      }
    });
  };
  const withoutDates = (o: Obj): Obj => {
    const out: Obj = { ...o };
    for (const k of ["closedDates", "openDates", "dates"]) if (k in out) out[k] = [];
    return out;
  };
  const expectedOf = (strip: boolean, path: string): string | null => {
    const others = reported.filter((p) => p !== path);
    const pick = (o: Obj): Obj => (strip ? withoutDates(o) : o);
    const before = deciders(pick(removePaths(options, others)), others);
    const after = deciders(pick(removePaths(options, reported)), reported);
    const by = new Set<string>();
    let decided = 0;
    before.forEach((p, i) => {
      if (p !== path) return;
      decided++;
      by.add(after[i]!);
    });
    const [only] = by;
    return decided > 0 && by.size === 1 && only!.endsWith("]") ? only! : null;
  };
  for (const d of items) {
    const actual = d.relatedPath ?? null;
    const expected = [expectedOf(false, d.path)];
    if (counting && !DATE_KEY.test(d.path.slice(0, d.path.indexOf("["))))
      expected.push(expectedOf(true, d.path));
    if (!expected.includes(actual)) differences.push({ path: d.path, actual, expected });
  }
  return { compared: items.length, differences };
}
