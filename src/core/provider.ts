/**
 * Holiday providers: the validation of a provider and of the holidays it returns. One implementation, used by the
 * core when a calendar or schedule is made and a year is loaded, and by createHolidayProvider (holiday-provider.ts).
 * Kept apart from schedule.ts so that a country's module does not load the calendar.
 */

import { MAX_YEAR, MIN_YEAR } from "./constants.ts";
import { isValidDate, parseDate } from "./date.ts";
import { describeValue, escapeText, isBizdaysError, type IssueCollector } from "./errors.ts";
import { validateTimeZone } from "./input.ts";
import { checkLanguageTag, readNames } from "./names.ts";
import { HOLIDAY_KEY_PATTERN, HOLIDAY_KEYS, type Holiday, type HolidayProvider } from "./types.ts";

/**
 * Whether a value is a non-null object that is not an array.
 * @param value - Any value.
 * @returns true for such an object.
 * @internal
 */
export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * @internal The members of a holiday provider, read once when the provider was validated, holidaysInYear included
 * (a provider changed later does not change a calendar or schedule made with it; decisions.md #4, #24)
 */
export interface ProviderRecord<Kind extends string = string> {
  /** The provider as given (its holidaysInYear is called on it, so that `this` is the provider) */
  readonly provider: HolidayProvider<Kind>;
  readonly id: string;
  /** Normalized by validateTimeZone */
  readonly timeZone: string;
  /** A BCP 47 language tag in canonical form */
  readonly language: string;
  readonly supportedYears: { readonly from: number; readonly to: number };
  readonly dataVersion: string;
  readonly confirmedThrough?: number | undefined;
  /** Read once too; called with the provider as `this` */
  readonly holidaysInYear: HolidayProvider<Kind>["holidaysInYear"];
}

/**
 * Validates the shape of a holiday provider, reading each member once.
 * @param c - Receives one `invalid-provider` error.
 * @param path - Position.
 * @param p - Any value.
 * @returns The record of the provider when `p` has a non-empty string `id`, a valid `timeZone`, a `language` that is
 *   a BCP 47 language tag in canonical form, `supportedYears` `{ from, to }` of integers in 1000-9999 with
 *   from ≤ to, a string `dataVersion`, an optional integer `confirmedThrough` and a function `holidaysInYear`;
 *   otherwise undefined.
 * @internal
 */
export function validateProvider<Kind extends string>(
  c: IssueCollector,
  path: string,
  p: unknown,
): ProviderRecord<Kind> | undefined {
  const bad = (message: string): undefined => {
    c.error("invalid-provider", path, message);
    return undefined;
  };
  if (!isObject(p)) return bad("must be a holiday provider object");
  const id = p["id"];
  if (typeof id !== "string" || id === "") return bad('"id" must be a non-empty string');
  const zone = p["timeZone"];
  if (typeof zone !== "string") return bad('"timeZone" must be a string');
  let timeZone: string;
  try {
    timeZone = validateTimeZone(zone);
  } catch (error) {
    if (!isBizdaysError(error)) throw error;
    return bad(`"timeZone" is not a valid IANA time zone: ${describeValue(zone)}`);
  }
  const language = p["language"];
  if (typeof language !== "string") return bad('"language" must be a BCP 47 language tag');
  const wrongLanguage = checkLanguageTag(language);
  if (wrongLanguage !== undefined) return bad(`"language": ${wrongLanguage}`);
  const years = p["supportedYears"];
  const from: unknown = isObject(years) ? years["from"] : undefined;
  const to: unknown = isObject(years) ? years["to"] : undefined;
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    (from as number) < MIN_YEAR ||
    (to as number) > MAX_YEAR ||
    (from as number) > (to as number)
  ) {
    return bad(
      '"supportedYears" must be { from, to } with integer years in 1000-9999 and from <= to',
    );
  }
  const dataVersion = p["dataVersion"];
  if (typeof dataVersion !== "string") return bad('"dataVersion" must be a string');
  const confirmedThrough = p["confirmedThrough"];
  if (confirmedThrough !== undefined && !Number.isInteger(confirmedThrough)) {
    return bad('"confirmedThrough" must be an integer year');
  }
  const holidaysInYear = p["holidaysInYear"];
  if (typeof holidaysInYear !== "function") return bad('"holidaysInYear" must be a function');
  return Object.freeze({
    provider: p as unknown as HolidayProvider<Kind>,
    id,
    timeZone,
    language,
    supportedYears: Object.freeze({ from: from as number, to: to as number }),
    dataVersion,
    confirmedThrough: confirmedThrough as number | undefined,
    holidaysInYear: holidaysInYear as HolidayProvider<Kind>["holidaysInYear"],
  });
}

/**
 * @internal What {@link checkProviderHolidays} decided: the data a provider returned for a year is invalid
 */
export interface ProviderDataProblem {
  /** The message of the `invalid-provider-data` error */
  readonly message: string;
  /**
   * Whether the decision may be remembered: true when it comes from the data alone; false when it relies on an
   * exception of the runtime turned into the decision (the language tags of `names` ask Intl, whose error cannot be
   * told apart from a stack overflow; decisions.md #24)
   */
  readonly remembered: boolean;
}

/** @internal The most holidays a provider may return for one year (one per day) */
export const MAX_HOLIDAYS_IN_YEAR = 366;

/**
 * Calls a provider for a year and validates what it returned. Only the own enumerable properties of each item are
 * read, each once (an item is data: an inherited property is not read. decisions.md #4, #24). A decision of this
 * library is returned, not thrown, so that nothing thrown by the provider or while its data is read (a getter, a
 * Proxy, a stack overflow) can be taken for it.
 * @param provider - The provider's `id` (for the message) and `language` (which `names` must not have).
 * @param year - The year asked for.
 * @param call - Calls the provider's holidaysInYear for the year.
 * @param mark - Called with whatever is thrown, before it is passed on (a calendar records it as the provider's).
 * @returns New frozen holidays in the given order, each with the six properties of {@link Holiday} as its own
 *   (`names` and `key` undefined when absent; `names` a frozen copy); or the problem when `list` is not an array, its
 *   `length` is not a non-negative integer or is over {@link MAX_HOLIDAYS_IN_YEAR}, or an item is not an object, has
 *   an unknown key, has a date outside the year, repeats a date, has an invalid property, or has a name in the
 *   provider's language in `names`.
 * @throws Whatever `call` throws, and whatever is thrown while what it returned is read (passed on unchanged).
 * @internal
 */
export function checkProviderHolidays<Kind extends string>(
  provider: { readonly id: string; readonly language: string },
  year: number,
  call: () => unknown,
  mark?: (error: unknown) => void,
): Holiday<Kind>[] | ProviderDataProblem {
  /** Thrown to leave the reading once a decision is made; a new object per call, so only this call's decision */
  const stop = {};
  let problem: ProviderDataProblem | undefined;
  // Typed on the declaration, so that a call narrows the types after it. `remembered` has no default: each check
  // says whether its decision comes from the data alone
  const fail: (message: string, remembered: boolean) => never = (message, remembered) => {
    problem = {
      message: `Holiday provider ${escapeText(provider.id)} returned invalid data for ${year}: ${message}`,
      remembered,
    };
    throw stop;
  };
  try {
    const list = call();
    if (!Array.isArray(list)) fail("holidaysInYear must return an array", true);
    // The array is read at the boundary: its length once, then every index once (a hole is an undefined item)
    const length: unknown = (list as unknown[]).length;
    if (typeof length !== "number" || !Number.isInteger(length) || length < 0)
      fail("holidaysInYear must return an array whose length is a non-negative integer", true);
    if ((length as number) > MAX_HOLIDAYS_IN_YEAR)
      fail(
        `holidaysInYear must return at most ${MAX_HOLIDAYS_IN_YEAR} holidays (got ${length as number})`,
        true,
      );
    const items: unknown[] = [];
    for (let i = 0; i < (length as number); i++) items.push((list as unknown[])[i]);
    const seen = new Set<string>();
    return items.map((given: unknown, i) => {
      if (!isObject(given)) fail(`item ${i} is not an object`, true);
      const item = given;
      // An unknown key is an error, and its value is not read (docs/decisions.md #8)
      const own = Object.keys(item);
      const unknown = own.find((k) => !HOLIDAY_KEYS.includes(k));
      if (unknown !== undefined)
        fail(`item ${i} has an unknown key ${describeValue(unknown)}`, true);
      // Each own key once, by an ordinary read, straight into a variable (a key the item does not have is not read:
      // an inherited value is not taken. decisions.md #24). This runs for every holiday of every year a calendar
      // loads, so no record of the keys is built first
      const read = (key: string): unknown => (own.includes(key) ? item[key] : undefined);
      const date = read("date");
      const name = read("name");
      const names = read("names");
      const kind = read("kind");
      const confirmed = read("confirmed");
      const key = read("key");
      if (!isValidDate(date) || parseDate(date).year !== year) {
        fail(`item ${i} has an invalid date ${describeValue(date)}`, true);
      }
      if (seen.has(date)) fail(`duplicate date ${date}`, true);
      seen.add(date);
      if (typeof name !== "string" || typeof kind !== "string") {
        fail(`item ${i} (${date}) must have string name and kind`, true);
      }
      if (typeof confirmed !== "boolean") {
        fail(`item ${i} (${date}) must have boolean confirmed`, true);
      }
      let copied: Readonly<Record<string, string>> | undefined;
      if (names !== undefined) {
        const entries = readNames(names);
        // Not remembered, whatever the problem of names: the check asks Intl for the language tags, and an error of Intl
        // cannot be told apart from a stack overflow (decisions.md #24)
        if (typeof entries === "string") fail(`item ${i} (${date}) names: ${entries}`, false);
        // The name in the provider's language is `name`; the same name is not kept in two places (decisions.md #24)
        if (entries.some(([tag]) => tag === provider.language))
          fail(
            `item ${i} (${date}) names: has the provider's language ${describeValue(provider.language)} (that name is "name")`,
            true,
          );
        copied = Object.freeze(Object.fromEntries(entries));
      }
      if (key !== undefined && (typeof key !== "string" || !HOLIDAY_KEY_PATTERN.test(key))) {
        fail(
          `item ${i} (${date}) key must match ${String(HOLIDAY_KEY_PATTERN)}: ${describeValue(key)}`,
          true,
        );
      }
      // Every property is the holiday's own, in the order of the JSON form of earlier versions
      return Object.freeze({
        date,
        name,
        names: copied,
        kind: kind as Kind,
        confirmed,
        key,
      });
    });
  } catch (error) {
    if (error === stop) return problem!;
    mark?.(error);
    throw error;
  }
}
