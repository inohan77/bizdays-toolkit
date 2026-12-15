/**
 * Validation of a holiday's names in other languages (Holiday.names). Shared by the validation of provider data
 * (schedule.ts) and the substitute-day calculation (withSubstituteDays of bizdays-toolkit/provider). Kept apart
 * from errors.ts because the country providers do not use it.
 */

import { describeValue } from "./errors.ts";

/**
 * Copies and validates `Holiday.names` (names in other languages). The prototype is checked on the given object; each
 * entry is then read once into a copy, and the copy is checked and returned (the given object is not read again).
 * @param names - Expected: a plain object whose keys are BCP 47 language tags in canonical form and whose values are
 *   non-empty strings.
 * @returns A frozen copy when valid; otherwise the reason, as the end of an error message.
 * @internal
 */
export function copyNames(names: unknown): Readonly<Record<string, string>> | string {
  const isObject = typeof names === "object" && names !== null && !Array.isArray(names);
  const proto: unknown = isObject ? Object.getPrototypeOf(names) : undefined;
  const plain = isObject && (proto === null || Object.getPrototypeOf(proto) === null);
  // Only a copy is checked and returned: a value that is not a plain object is not read again (readNames(null)
  // gives the same reason)
  const copy = plain ? { ...(names as Record<string, string>) } : null;
  const read = readNames(copy);
  return typeof read === "string" ? read : Object.freeze(copy!);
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
  const isObject = typeof names === "object" && names !== null && !Array.isArray(names);
  const proto: unknown = isObject ? Object.getPrototypeOf(names) : undefined;
  if (!isObject || (proto !== null && Object.getPrototypeOf(proto) !== null)) {
    return "must be a plain object of { [language tag]: name }";
  }
  const entries: [string, unknown][] = Object.entries(names as object);
  for (const [tag, value] of entries) {
    let canonical: string | undefined;
    try {
      canonical = Intl.getCanonicalLocales(tag)[0];
    } catch {
      return `${describeValue(tag)} is not a BCP 47 language tag`;
    }
    if (canonical !== tag) {
      return `${describeValue(tag)} must be written in canonical form ${describeValue(canonical)}`;
    }
    if (typeof value !== "string" || value === "") {
      return `${describeValue(tag)} must be a non-empty string`;
    }
  }
  return entries as [string, string][];
}
