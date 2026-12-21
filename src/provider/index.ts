/**
 * Calendar calculations for people who implement a holiday provider (HolidayProvider) (bizdays-toolkit/provider).
 *
 * The holidays of many countries and regions can be written as "the nth weekday of a month" (US federal
 * holidays, ...) and "days from Easter" (many European countries). These two calculations, the length of a month
 * and the leap-year test are published as the implementation the library uses internally (the Easter calculation
 * is verified against the official data of the bundled providers). Use them with addDays and weekdayOf of the
 * root.
 * The substitution of holidays that fall on a weekend (withSubstituteDays) has the same definition as the
 * calculation of the bundled providers with substitute days, and tests confirm that it agrees with their
 * verified results (the implementation of the bundled providers itself is not replaced).
 * Kept in a subpath, apart from the bundled providers, so that nothing unneeded enters the application.
 *
 */

import {
  addDays,
  lengthOfMonth as daysInMonthOf,
  easterSunday as easterSundayOf,
  formatDate,
  isLeapYear as isLeapYearOf,
  nthWeekdayOfMonth as nthWeekdayOfMonthIn,
  weekdayOf,
  type DateString,
  type Weekday,
} from "../core/date.ts";
import { describeValue, rangeError } from "../core/errors.ts";
import { copyNames } from "../core/names.ts";
import type { Holiday, HolidayInput } from "../core/types.ts";
import {
  checkHolidays,
  checkMonth,
  checkOptions,
  checkYear,
  RENAMED_HOLIDAY_KEYS,
} from "./checks.ts";

export { createHolidayProvider } from "../core/holiday-provider.ts";

/**
 * Easter Sunday of a year (Gregorian calendar). Good Friday is 2 days before, Easter Monday 1 day after, Ascension
 * 39, Whit Monday 50 and Corpus Christi 60 days after (use addDays).
 * @param year - Integer from 1000 to 9999.
 * @returns "YYYY-MM-DD".
 * @throws RangeError `invalid-argument` for any other year.
 * @public
 */
export function easterSunday(year: number): DateString {
  checkYear(year);
  return easterSundayOf(year);
}

/**
 * The n-th given weekday of a month. Example: the third Monday of January is `nthWeekdayOfMonth(2026, 1, 1, 3)`; the
 * last Monday of May is `nthWeekdayOfMonth(2026, 5, 1, -1)`.
 * @param year - Integer from 1000 to 9999.
 * @param month - 1-12.
 * @param weekday - 0 (Sunday) to 6 (Saturday).
 * @param n - 1 to 5, or -1 for the last.
 * @returns "YYYY-MM-DD".
 * @throws RangeError `invalid-argument` for an invalid year, month or n, or when the month has no n-th such weekday
 *   (a fifth); `invalid-weekday` for an invalid weekday.
 * @public
 */
export function nthWeekdayOfMonth(
  year: number,
  month: number,
  weekday: Weekday,
  n: number,
): DateString {
  checkYear(year);
  checkMonth(month);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) {
    throw rangeError(
      "invalid-weekday",
      `weekday must be an integer from 0 (Sunday) to 6 (Saturday): ${describeValue(weekday)}`,
    );
  }
  if (!Number.isInteger(n) || n === 0 || n < -1 || n > 5) {
    throw rangeError(
      "invalid-argument",
      `n must be an integer from 1 to 5, or -1 (last): ${describeValue(n)}`,
    );
  }
  const days = daysInMonthOf(year, month);
  if (n === -1) {
    const last = formatDate(year, month, days);
    const offset = (weekdayOf(last) - weekday + 7) % 7;
    return formatDate(year, month, days - offset);
  }
  const first = ((weekday - weekdayOf(formatDate(year, month, 1)) + 7) % 7) + 1;
  if (first + (n - 1) * 7 > days) {
    throw rangeError(
      "invalid-argument",
      `${year}-${String(month).padStart(2, "0")} has no ${n}th weekday ${weekday}`,
    );
  }
  return nthWeekdayOfMonthIn(year, month, weekday, n);
}

/**
 * Number of days in a month (28-31).
 * @param year - Integer from 1000 to 9999.
 * @param month - 1-12.
 * @returns The number of days.
 * @throws RangeError `invalid-argument` for an invalid year or month.
 * @public
 */
export function lengthOfMonth(year: number, month: number): number {
  checkYear(year);
  checkMonth(month);
  return daysInMonthOf(year, month);
}

/**
 * Whether a year is a leap year (Gregorian calendar).
 * @param year - Integer from 1000 to 9999.
 * @returns true for a leap year.
 * @throws RangeError `invalid-argument` for an invalid year.
 * @public
 */
export function isLeapYear(year: number): boolean {
  checkYear(year);
  return isLeapYearOf(year);
}

/**
 * Direction of a substitution. "next" is the first candidate after the day, "previous" the first one before it.
 * @public
 */
export type SubstituteDirection = "next" | "previous";

/**
 * Options of withSubstituteDays.
 * @public
 */
export interface WithSubstituteDaysOptions<Kind extends string> {
  /**
   * The weekdays to substitute and their directions (0 = Sunday ... 6 = Saturday). Only holidays on the listed
   * weekdays are substituted. Examples: Japan and Singapore { 0: "next" }, the UK { 6: "next", 0: "next" }, US
   * federal holidays { 6: "previous", 0: "next" }.
   * The substitute is the first day that is not an input holiday, not a substitute decided so far and not on a
   * weekday listed here
   */
  readonly directions: Readonly<Partial<Record<Weekday, SubstituteDirection>>>;
  /** Kind given to substitute days (Holiday.kind; e.g. "substitute", "observed") */
  readonly kind: Kind;
  /**
   * Names of a substitute day (`name`, and optionally `names`). When omitted, those of the original holiday are
   * inherited (the practice of GOV.UK and MOM). `names` not returned are inherited from the original holiday
   * (decisions.md #26).
   * To change them, give a function that takes the original holiday (e.g. Japan's substitute holiday name, the
   * US "(observed)")
   */
  readonly renameSubstitute?: (holiday: HolidayInput<Kind>) => {
    readonly name: string;
    readonly names?: Readonly<Record<string, string>> | undefined;
  };
  /**
   * Whether the original holiday (the day on a substituted weekday) stays in the result. "keep" (default) keeps
   * it (Japan, Singapore); "drop" leaves only the substitute (the GOV.UK list omits the weekend day)
   */
  readonly originalPolicy?: "keep" | "drop";
}

/**
 * Computes the substitute days for holidays that fall on given weekdays, and returns the input holidays plus the
 * substitutes, sorted by date. A tool for implementing providers.
 *
 * The holidays are processed in date order. For each holiday on a weekday listed in `directions`, the substitute is
 * the first day in that direction that is not an input holiday, not an earlier substitute and not on a listed
 * weekday. A substitute is never substituted again. It inherits `key`, `names` and `confirmed` of its holiday; its
 * `kind` is `options.kind`; its name is the holiday's unless `renameSubstitute` is given (`names` it returns
 * replace the holiday's).
 *
 * @example US federal holidays (Saturday to the Friday before, Sunday to the Monday after)
 * withSubstituteDays(federal, { directions: { 6: "previous", 0: "next" }, kind: "observed",
 *   renameSubstitute: (h) => ({ name: `${h.name} (observed)` }) });
 * @example Japanese substitute holidays (a Sunday holiday moves to the next day that is not a holiday)
 * withSubstituteDays(holidays, { directions: { 0: "next" }, kind: "substitute",
 *   renameSubstitute: () => ({ name: "振替休日", names: { en: "Substitute Holiday" } }) });
 * @param holidays - Holidays of one year, with valid and distinct dates.
 * @param options - `directions` (weekday → "next" | "previous"), `kind` of the substitutes, optional
 *   `renameSubstitute`, and `originalPolicy` ("keep", the default, keeps the holiday that was moved; "drop" returns
 *   only its substitute).
 * @returns A frozen array of frozen holidays (copies holding the six properties of Holiday as their own). A substitute can fall
 *   in the adjacent year (December 31 on a Sunday moves to January 1); a provider must return it for the year it
 *   falls in. Country-specific rules (a day between two holidays) are not included.
 * @throws RangeError `invalid-argument`, `invalid-date`, `invalid-weekday` for invalid arguments or an invalid result
 *   of `renameSubstitute`; `out-of-range` when a substitute falls outside the years 1000-9999.
 * @public
 * @see decisions.md #4, #26
 */
export function withSubstituteDays<Kind extends string>(
  holidays: readonly HolidayInput<Kind>[],
  options: WithSubstituteDaysOptions<Kind>,
): readonly Holiday<Kind>[] {
  // The result is made from the checked copies only (the given holidays are not read again. decisions.md #26);
  // renameSubstitute receives the holiday as given
  const { copies: input, given } = checkHolidays<Kind>(holidays);
  const {
    directions: rules,
    kind,
    renameSubstitute: name,
    originalPolicy: original,
  } = checkOptions<Kind>(options);
  const sorted = [...input].sort((a, b) => (a.date < b.date ? -1 : 1));
  const taken = new Set<DateString>(sorted.map((h) => h.date));
  // Holidays returned as given are the frozen copies, with the same properties as substitute days (names in other
  // languages are frozen copies not shared with the input: everything returned is frozen. decisions.md #4)
  const result: Holiday<Kind>[] = sorted
    .filter((h) => original !== "drop" || rules[weekdayOf(h.date)] === undefined)
    .map((h) => Object.freeze(h));
  for (const h of sorted) {
    const direction = rules[weekdayOf(h.date)];
    if (direction === undefined) continue;
    const step = direction === "next" ? 1 : -1;
    let day = addDays(h.date, step);
    while (taken.has(day) || rules[weekdayOf(day)] !== undefined) day = addDays(day, step);
    taken.add(day);
    let newName = h.name;
    let newNames = h.names;
    if (name !== undefined) {
      const named = name(given.get(h)!);
      // The names returned by the caller's function are checked too (so that a mistake does not surface only after
      // the result is used as a provider. decisions.md #26); the values checked are the values used
      const isObject = typeof named === "object" && named !== null;
      // An unknown key of the result is an error, and its value is not read (docs/decisions.md #8). Only the own
      // enumerable keys are read (an inherited name is not taken. decisions.md #24)
      const own = isObject && !Array.isArray(named) ? Object.keys(named) : [];
      const unknown = own.find((k) => !RENAMED_HOLIDAY_KEYS.includes(k));
      if (unknown !== undefined)
        throw rangeError(
          "invalid-argument",
          `options.renameSubstitute must return { name, names? } (for ${h.date}): ${describeValue(unknown)} is not a known key`,
        );
      // name is read first, and names only when name is a string
      const read: unknown = own.includes("name") ? named!.name : undefined;
      if (typeof read !== "string") {
        // The message shows only what was read (decisions.md #6): the name read, or what kind of value came back (with
        // the own keys listed above). An object is not read again for the message (no getter, toJSON or trap of a
        // Proxy runs)
        const shown = !isObject
          ? describeValue(named)
          : Array.isArray(named)
            ? "an array"
            : read === undefined
              ? `an object without name (its keys: ${describeValue(own)})`
              : `{"name":${describeValue(read)}}`;
        throw rangeError(
          "invalid-argument",
          `options.renameSubstitute must return { name, names? } with a string name (for ${h.date}): ${shown}`,
        );
      }
      newName = read;
      const names: unknown = own.includes("names") ? named!.names : undefined;
      if (names !== undefined) {
        // The same validation as for provider data (decisions.md #26), on a copy
        const copied = copyNames(names);
        if (typeof copied === "string")
          throw rangeError(
            "invalid-argument",
            `options.renameSubstitute must return valid names (for ${h.date}): ${copied}`,
          );
        newNames = copied;
      }
    }
    // Every property is the substitute's own (decisions.md #24)
    result.push(
      Object.freeze({
        date: day,
        name: newName,
        names: newNames,
        kind,
        confirmed: h.confirmed,
        key: h.key,
      }),
    );
  }
  // The returned array is frozen too (everything returned is frozen. decisions.md #4)
  return Object.freeze(result.sort((a, b) => (a.date < b.date ? -1 : 1)));
}
