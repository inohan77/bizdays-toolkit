// Argument checks of the helpers for building holiday providers (src/provider/index.ts). They are in a module
// of their own so that unit tests can import them: a function exported from an entry file is public at run time.

import { MAX_YEAR, MIN_YEAR } from "../core/constants.ts";
import { isValidDate, parseDate, type Weekday } from "../core/date.ts";
import {
  copyArray,
  notOptionsValue,
  readKeys,
  readKnown,
  readOwnKeys,
  reportUnknownKeys,
} from "../core/boundary.ts";
import { describeValue, IssueCollector, rangeError } from "../core/errors.ts";
import { copyNames } from "../core/names.ts";
import { isOptionsObject } from "../core/options.ts";
import {
  HOLIDAY_KEY_PATTERN,
  HOLIDAY_KEYS,
  type Holiday,
  type HolidayInput,
} from "../core/types.ts";
import type { SubstituteDirection } from "./index.ts";

/**
 * Validates a year argument.
 * @throws RangeError `invalid-argument` unless it is an integer from 1000 to 9999.
 * @internal
 */
export function checkYear(year: unknown): asserts year is number {
  if (!Number.isInteger(year) || (year as number) < MIN_YEAR || (year as number) > MAX_YEAR) {
    throw rangeError(
      "invalid-argument",
      `year must be an integer from 1000 to 9999: ${describeValue(year)}`,
    );
  }
}

/**
 * Validates a month argument.
 * @throws RangeError `invalid-argument` unless it is an integer from 1 to 12.
 * @internal
 */
export function checkMonth(month: unknown): asserts month is number {
  if (!Number.isInteger(month) || (month as number) < 1 || (month as number) > 12) {
    throw rangeError(
      "invalid-argument",
      `month must be an integer from 1 to 12: ${describeValue(month)}`,
    );
  }
}

/** @internal The holidays given to {@link withSubstituteDays}, checked */
export interface CheckedHolidays<Kind extends string> {
  /**
   * The values read once and checked, as copies in the given order, with the six properties of Holiday (`names` a
   * frozen copy; `names` and `key` undefined when absent)
   */
  readonly copies: readonly Holiday<Kind>[];
  /** Copy → the object as given (passed to `renameSubstitute`. Not read again) */
  readonly given: ReadonlyMap<Holiday<Kind>, HolidayInput<Kind>>;
}

/**
 * Validates the `holidays` argument of {@link withSubstituteDays}. Each property of each holiday is read once; the
 * values read are checked and returned as a copy (decisions.md #26: the result is made from what was checked).
 * @param holidays - Expected: an array of Holiday objects of one year, without duplicate dates.
 * @returns The copies in the given order, and the object each copy was read from.
 * @throws RangeError `invalid-argument` when it is not an array, its `length` is not a non-negative integer or is
 *   over the limit, an item is not an object or has an unknown key, the items span several years, a date repeats, or
 *   name, kind, confirmed, key or names is invalid; `invalid-date` for an invalid date.
 * @see decisions.md #26
 * @internal
 */
export function checkHolidays<Kind extends string>(holidays: unknown): CheckedHolidays<Kind> {
  if (!Array.isArray(holidays)) {
    throw rangeError("invalid-argument", "holidays must be an array of Holiday");
  }
  const c = new IssueCollector();
  const list = copyArray(c, "holidays", holidays, "invalid-argument");
  c.throwFirstError();
  let year: number | undefined;
  const seen = new Set<string>();
  const copies: Holiday<Kind>[] = [];
  const given = new Map<Holiday<Kind>, HolidayInput<Kind>>();
  // A hole in an array is checked as one entry too
  list!.forEach((h: unknown, i) => {
    if (typeof h !== "object" || h === null) {
      throw rangeError("invalid-argument", `holidays[${i}] is not an object`);
    }
    reportUnknownKeys(c, `holidays[${i}]`, h, HOLIDAY_KEYS, "invalid-argument");
    c.throwFirstError();
    const { date, name, kind, confirmed, key, names } = readOwnKeys(h, HOLIDAY_KEYS);
    if (!isValidDate(date)) {
      throw rangeError("invalid-date", `holidays[${i}] has an invalid date ${describeValue(date)}`);
    }
    const y = parseDate(date).year;
    if (year === undefined) year = y;
    else if (y !== year) {
      // The first date as checked (the given array is not read again)
      throw rangeError(
        "invalid-argument",
        `holidays must be in one year: ${copies[0]!.date} and ${date}`,
      );
    }
    if (seen.has(date))
      throw rangeError("invalid-argument", `holidays has a duplicate date ${date}`);
    seen.add(date);
    if (typeof name !== "string" || typeof kind !== "string") {
      throw rangeError(
        "invalid-argument",
        `holidays[${i}] (${date}) must have string name and kind`,
      );
    }
    if (typeof confirmed !== "boolean") {
      throw rangeError("invalid-argument", `holidays[${i}] (${date}) must have boolean confirmed`);
    }
    if (key !== undefined && (typeof key !== "string" || !HOLIDAY_KEY_PATTERN.test(key))) {
      throw rangeError(
        "invalid-argument",
        `holidays[${i}] (${date}) key must match ${String(HOLIDAY_KEY_PATTERN)}: ${describeValue(key)}`,
      );
    }
    // The same validation as for provider data (decisions.md #26), on a copy
    const copied = names === undefined ? undefined : copyNames(names);
    if (typeof copied === "string")
      throw rangeError("invalid-argument", `holidays[${i}] (${date}) names: ${copied}`);
    // Every property is the copy's own (decisions.md #24)
    const copy: Holiday<Kind> = {
      date,
      name,
      names: copied,
      kind: kind as Kind,
      confirmed,
      key: key as string | undefined,
    };
    copies.push(copy);
    given.set(copy, h as HolidayInput<Kind>);
  });
  return { copies, given };
}

export interface CheckedOptions<Kind extends string> {
  readonly directions: Readonly<Partial<Record<Weekday, SubstituteDirection>>>;
  readonly kind: Kind;
  readonly renameSubstitute?: (holiday: HolidayInput<Kind>) => {
    readonly name: string;
    readonly names?: Readonly<Record<string, string>> | undefined;
  };
  readonly originalPolicy?: "keep" | "drop";
}

/**
 * Validates the options of {@link withSubstituteDays}.
 * @param options - The options as given.
 * @returns The options with `directions` reduced to the weekdays that have a direction (undefined entries dropped).
 * @throws RangeError `invalid-argument` when options or `directions` is not a plain object, options is a holiday
 *   provider, a calendar or a schedule (it has `holidaysInYear`), options has an unknown key, a direction is not
 *   "next" or "previous", all seven weekdays have a direction, `kind` is not a non-empty string, `renameSubstitute` is not a
 *   function, or `originalPolicy` is not "keep" or "drop"; `invalid-weekday` for a key that is not 0-6.
 * @see decisions.md #6, #8, #13
 * @internal
 */
export function checkOptions<Kind extends string>(options: unknown): CheckedOptions<Kind> {
  if (!isOptionsObject(options)) {
    throw rangeError("invalid-argument", "options must be an object");
  }
  const c = new IssueCollector();
  // A value whose error is recorded is not read further (decisions.md #6): a provider, a calendar or a schedule given
  // as the options stops before its known keys are read
  if (notOptionsValue(c, options, "options", "invalid-argument")) c.throwFirstError();
  const o = readKnown(c, "options", options, SUBSTITUTE_OPTION_KEYS, "invalid-argument");
  c.throwFirstError();
  const { directions: rules, kind, renameSubstitute: name, originalPolicy: original } = o;
  // Only a plain object is accepted (a Map or an array is not silently taken as empty. decisions.md #8)
  if (!isOptionsObject(rules)) {
    throw rangeError(
      "invalid-argument",
      `options.directions must be an object of { [weekday]: "next" | "previous" }: ${describeValue(rules)}`,
    );
  }
  // A key that is not a weekday is an error before any value is read (invalid-weekday, as before 0.35.0); the
  // weekdays are read once each, inherited ones included. A weekday whose value is undefined equals omission
  // (decisions.md #6)
  for (const weekday of Object.keys(rules)) {
    if (!WEEKDAY_KEYS.includes(weekday)) {
      throw rangeError(
        "invalid-weekday",
        `options.directions has a weekday that is not 0 (Sunday) to 6 (Saturday): ${describeValue(weekday)}`,
      );
    }
  }
  const entries = Object.entries(readKeys(rules, WEEKDAY_KEYS));
  for (const [weekday, direction] of entries) {
    if (direction !== "next" && direction !== "previous") {
      throw rangeError(
        "invalid-argument",
        `options.directions[${weekday}] must be "next" or "previous": ${describeValue(direction)}`,
      );
    }
  }
  // With a direction for every weekday there is no substitute day (stopped at the entry; the same idea as
  // skipWeekdays. decisions.md #13)
  if (entries.length === 7) {
    throw rangeError(
      "invalid-argument",
      "options.directions must leave at least one weekday without a direction (there would be no day to move a holiday to)",
    );
  }
  if (typeof kind !== "string" || kind === "") {
    throw rangeError("invalid-argument", "options.kind must be a non-empty string (Holiday.kind)");
  }
  if (name !== undefined && typeof name !== "function") {
    throw rangeError(
      "invalid-argument",
      "options.renameSubstitute must be a function (holiday) => { name, names? }",
    );
  }
  if (original !== undefined && original !== "keep" && original !== "drop") {
    throw rangeError("invalid-argument", 'options.originalPolicy must be "keep" or "drop"');
  }
  return { ...o, directions: Object.fromEntries(entries) } as unknown as CheckedOptions<Kind>;
}

/** @internal Known keys of the options of withSubstituteDays */
export const SUBSTITUTE_OPTION_KEYS = ["directions", "kind", "renameSubstitute", "originalPolicy"];
/** Known keys of `directions` (the weekdays) */
const WEEKDAY_KEYS = ["0", "1", "2", "3", "4", "5", "6"];
/** @internal Known keys of the result of renameSubstitute */
export const RENAMED_HOLIDAY_KEYS = ["name", "names"];
