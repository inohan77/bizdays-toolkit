/**
 * Validation of a holiday's names in other languages (Holiday.names) and of a provider's language
 * (HolidayProvider.language). Shared by the validation of providers and their data (provider.ts, used by the core
 * and by createHolidayProvider) and the substitute-day calculation (withSubstituteDays of bizdays-toolkit/provider).
 */

import { describeValue } from "./errors.ts";

/**
 * Whether a value is a plain object: a non-array object whose prototype is null, or whose prototype's prototype is
 * null (Object.prototype of this realm or of another realm).
 * @param value - Any value.
 * @returns true for a plain object.
 * @internal
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === null || Object.getPrototypeOf(proto) === null;
}

/** The language tags that {@link checkLanguageTag} found canonical; cleared at 1,000 entries */
const canonicalTags = new Set<string>();

/**
 * Checks that a string is a BCP 47 language tag in canonical form (the keys of Holiday.names and
 * HolidayProvider.language).
 * @param tag - A string.
 * @returns undefined when valid; otherwise the reason, as the end of an error message.
 * @internal
 */
export function checkLanguageTag(tag: string): string | undefined {
  // A tag that passed is not given to Intl again (a provider's data repeats the same few tags for every holiday)
  if (canonicalTags.has(tag)) return undefined;
  let canonical: string | undefined;
  try {
    canonical = Intl.getCanonicalLocales(tag)[0];
  } catch {
    return `${describeValue(tag)} is not a BCP 47 language tag`;
  }
  if (canonical !== tag) {
    return `${describeValue(tag)} must be written in canonical form ${describeValue(canonical)}`;
  }
  // The bound only limits the memory, as for the time zone names of input.ts: another value gives the same results
  if (canonicalTags.size >= 1000) canonicalTags.clear();
  canonicalTags.add(tag);
  return undefined;
}

/**
 * Copies and validates `Holiday.names` (names in other languages). The prototype is checked on the given object; each
 * entry is then read once into a copy, and the copy is checked and returned (the given object is not read again).
 * @param names - Expected: a plain object whose keys are BCP 47 language tags in canonical form and whose values are
 *   non-empty strings.
 * @returns A frozen copy when valid; otherwise the reason, as the end of an error message.
 * @internal
 */
export function copyNames(names: unknown): Readonly<Record<string, string>> | string {
  // Only a copy is checked and returned: a value that is not a plain object is not read again (readNames(null)
  // gives the same reason)
  const copy = isPlainObject(names) ? { ...names } : null;
  const read = readNames(copy);
  return typeof read === "string" ? read : Object.freeze(copy as Record<string, string>);
}

/**
 * Reads the entries of `Holiday.names` once and validates them (the reading of a provider's data reads each value
 * once and keeps what it checked. decisions.md #4).
 * @param names - As for {@link copyNames}.
 * @returns The entries when valid; otherwise the reason, as the end of an error message.
 * @internal
 */
export function readNames(names: unknown): [string, string][] | string {
  // A plain object (one from another realm is accepted). An object with inherited entries is rejected
  if (!isPlainObject(names)) {
    return "must be a plain object of { [language tag]: name }";
  }
  const entries: [string, unknown][] = Object.entries(names);
  for (const [tag, value] of entries) {
    const wrong = checkLanguageTag(tag);
    if (wrong !== undefined) return wrong;
    if (typeof value !== "string" || value === "") {
      return `${describeValue(tag)} must be a non-empty string`;
    }
  }
  return entries as [string, string][];
}
