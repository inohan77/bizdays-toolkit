/**
 * createHolidayProvider (published by bizdays-toolkit/provider; the bundled providers are made with it). Kept apart
 * from provider.ts, whose checks the core loads, so that the root entry does not carry it.
 */

import { describeValue, escapeText, IssueCollector, rangeError } from "./errors.ts";
import { isOptionsObject } from "./options.ts";
import { checkProviderHolidays, validateProvider } from "./provider.ts";
import type { CreatedHolidayProvider, Holiday, HolidayProvider } from "./types.ts";

/** @internal The keys of the definition given to {@link createHolidayProvider} */
export const PROVIDER_DEFINITION_KEYS = [
  "id",
  "timeZone",
  "language",
  "supportedYears",
  "dataVersion",
  "confirmedThrough",
  "holidaysInYear",
];

/**
 * Makes a holiday provider from its definition: the provider members and a function that computes the holidays of a
 * year. The provider validates the holidays with the same checks as a calendar, and caches each year.
 *
 * The definition is read once: it must be a plain object (as an options object: one made by a class or in another
 * realm, or without a prototype, too. decisions.md #8), only its own enumerable keys are read, and an unknown key is
 * an error. Write the members as own properties of the definition: a `holidaysInYear` written as a method of a class
 * is not read. The returned provider is frozen and has all seven members as its own properties
 * (`confirmedThrough` undefined when not given); its `holidaysInYear(year)` throws `invalid-argument` for a year that is
 * not an integer and `out-of-range` outside `supportedYears`, and otherwise calls the definition's `holidaysInYear`
 * once per year (with the definition as `this`), validates what it returns, and returns the holidays as frozen
 * {@link Holiday} objects (every property present and own; `names` and `key` undefined when absent) in a frozen array
 * sorted by date. Only a year that passed the checks is cached; what the function throws is passed on unchanged.
 *
 * @example
 * const myCountry = createHolidayProvider({
 *   id: "XX", timeZone: "UTC", language: "en", supportedYears: { from: 2020, to: 2030 }, dataVersion: "2026-01",
 *   holidaysInYear: (year) => [{ date: `${year}-01-01`, name: "New Year's Day", kind: "regular", confirmed: true }],
 * });
 * @param definition - `id`, `timeZone`, `language` (the language of `name`, a BCP 47 language tag in canonical form),
 *   `supportedYears`, `dataVersion`, optional `confirmedThrough`, and `holidaysInYear(year)` returning
 *   {@link HolidayInput} objects.
 * @returns The provider (pass it as holidayProvider of createCalendar / createSchedule).
 * @throws RangeError `invalid-argument` when the definition is not a plain object or has an unknown key;
 *   `invalid-provider` when a member is invalid (as when a calendar validates a provider).
 * @public
 * @see decisions.md #24, #26, #27
 */
export function createHolidayProvider<Kind extends string>(
  definition: HolidayProvider<Kind>,
): CreatedHolidayProvider<Kind> {
  if (!isOptionsObject(definition)) {
    throw rangeError(
      "invalid-argument",
      `the definition of a holiday provider must be a plain object: ${describeValue(definition)}`,
    );
  }
  const keys = Object.keys(definition);
  const unknown = keys.find((k) => !PROVIDER_DEFINITION_KEYS.includes(k));
  if (unknown !== undefined) {
    throw rangeError(
      "invalid-argument",
      `the definition of a holiday provider has an unknown key ${describeValue(unknown)}`,
    );
  }
  // Own keys only, each read once, into a record without a prototype (decisions.md #4)
  const own: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const k of keys) own[k] = definition[k as keyof typeof definition];
  const c = new IssueCollector();
  const record = validateProvider<Kind>(c, "definition", own);
  c.throwFirstError();
  const { id, timeZone, language, supportedYears, dataVersion, confirmedThrough } = record!;
  const compute = record!.holidaysInYear;
  const cache = new Map<number, readonly Holiday<Kind>[]>();
  const holidaysInYear = (year: number): readonly Holiday<Kind>[] => {
    if (!Number.isInteger(year)) {
      throw rangeError(
        "invalid-argument",
        `Invalid year: ${describeValue(year)} (expected an integer)`,
      );
    }
    if (year < supportedYears.from || year > supportedYears.to) {
      throw rangeError(
        "out-of-range",
        `Holidays for ${escapeText(id)} are supported for ${supportedYears.from}-${supportedYears.to}; requested ${year}`,
      );
    }
    const cached = cache.get(year);
    if (cached !== undefined) return cached;
    const read = checkProviderHolidays<Kind>(record!, year, () =>
      Reflect.apply(compute, definition, [year]),
    );
    if (!Array.isArray(read)) throw rangeError("invalid-provider-data", read.message);
    const list = Object.freeze(read.sort((a, b) => (a.date < b.date ? -1 : 1)));
    cache.set(year, list);
    return list;
  };
  return Object.freeze({
    id,
    timeZone,
    language,
    supportedYears,
    dataVersion,
    confirmedThrough,
    holidaysInYear,
  });
}
