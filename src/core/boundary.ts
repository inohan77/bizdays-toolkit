/**
 * The input boundary (docs/decisions.md #6 and #8): the values the caller passes are read here once, into
 * records, and the rest of the library uses only the records.
 *
 * - A known key is read once with an ordinary read (inherited properties, getters on the prototype and
 *   non-enumerable properties included). `undefined` means omitted, and the record has no property for it.
 * - An unknown key is an own enumerable string key (Object.keys) that is not in the table of the place. It is an
 *   error, and its value is not read (also when it is undefined).
 * - An array is copied by one part: `length` is read once and must be a non-negative integer not above the limit,
 *   then each index is read once. Symbol.iterator, Symbol.species and the array's own methods are not used.
 */

import { describeValue, type IssueCollector, type KnownErrorCode } from "./errors.ts";

/**
 * The most elements of an array read at the boundary: the number of days from 1000-01-01 to 9999-12-31 (no list of
 * days or rules has a reason to be longer).
 * @internal
 */
export const MAX_ARRAY_LENGTH = 3_287_182;

/** @internal A record read at the boundary (no property for an omitted or undefined value) */
export type Read = Record<string, unknown>;

/**
 * Records an error for every own enumerable string key of `value` that is not in `known` (or `accepted`), without
 * reading its value.
 * @param c - Receives the errors (with the key and the known keys, for the suggestions of the diagnostics).
 * @param path - Position of `value` ("" for the whole options).
 * @param value - The object given.
 * @param known - The table of the known keys of the place.
 * @param code - The code of the error of the place.
 * @param accepted - Keys that are not errors but never offered as a suggestion (not keys to write).
 * @returns Whether an unknown key was found.
 * @internal
 */
export function reportUnknownKeys(
  c: IssueCollector,
  path: string,
  value: object,
  known: readonly string[],
  code: KnownErrorCode,
  accepted: readonly string[] = [],
): boolean {
  let found = false;
  for (const key of Object.keys(value)) {
    if (known.includes(key) || accepted.includes(key)) continue;
    found = true;
    c.issues.push({
      severity: "error",
      code,
      path: path ? `${path}.${key}` : key,
      message: `${describeValue(key)} is not a known key`,
      unknownKey: key,
      knownKeys: known,
    });
  }
  return found;
}

/**
 * Reads the given keys of a data object (a holiday, the result of renameSubstitute): only its own enumerable keys,
 * each once; an inherited or non-enumerable property is never read (decisions.md #24).
 * @param value - The object given.
 * @param keys - The keys, in the order they are read.
 * @returns A record of the keys the object has with a value that is not undefined (a null-prototype object).
 * @internal
 */
export function readOwnKeys(value: object, keys: readonly string[]): Read {
  const own = Object.keys(value);
  const out: Read = Object.create(null) as Read;
  for (const key of keys) {
    if (!own.includes(key)) continue;
    const v = (value as Read)[key];
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * Reads the given keys of an object once each.
 * @param value - The object given.
 * @param keys - The keys, in the order they are read.
 * @param kept - Keys whose presence is decided by `in` on `value` (an undefined value is kept; a schedule's `value`).
 * @returns A record without the omitted keys (a null-prototype object, so that no key is inherited).
 * @internal
 */
export function readKeys(
  value: object,
  keys: readonly string[],
  kept: readonly string[] = [],
): Read {
  const out: Read = Object.create(null) as Read;
  for (const key of keys) {
    if (kept.includes(key)) {
      if (key in value) out[key] = (value as Read)[key];
      continue;
    }
    const v = (value as Read)[key];
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/**
 * Reads the known keys of an object once each, after reporting its unknown keys.
 * @param c - Receives the errors of unknown keys.
 * @param path - Position of `value`.
 * @param value - The object given.
 * @param known - The table of the known keys of the place, in the order they are read.
 * @param code - The code of the error of an unknown key.
 * @param kept - As {@link readKeys}.
 * @returns As {@link readKeys}.
 * @internal
 */
export function readKnown(
  c: IssueCollector,
  path: string,
  value: object,
  known: readonly string[],
  code: KnownErrorCode,
  kept: readonly string[] = [],
): Read {
  reportUnknownKeys(c, path, value, known, code);
  return readKeys(value, known, kept);
}

/**
 * Copies an array: `length` is read once, then every index once (a hole is read as undefined).
 * @param c - Receives the error of a wrong `length`.
 * @param path - Position of the array.
 * @param value - An array (Array.isArray is true; a Proxy of an array included).
 * @param code - The code of the error.
 * @returns The copy; undefined after recording an error (the elements are not read).
 * @internal
 */
export function copyArray(
  c: IssueCollector,
  path: string,
  value: readonly unknown[],
  code: KnownErrorCode,
): unknown[] | undefined {
  const length: unknown = value.length;
  if (typeof length !== "number" || !Number.isInteger(length) || length < 0) {
    c.error(code, path, "must be an array whose length is a non-negative integer");
    return undefined;
  }
  if (length > MAX_ARRAY_LENGTH) {
    c.error(code, path, `must have at most ${MAX_ARRAY_LENGTH} elements (got ${length})`);
    return undefined;
  }
  const out: unknown[] = [];
  for (let i = 0; i < length; i++) out.push(value[i]);
  return out;
}

/**
 * Records the error of a holiday provider, a calendar or a schedule given as settings or options: they all have
 * `holidaysInYear`, which is read once, before the unknown keys, because a provider written as a class has it on its
 * prototype, not as its own key (decisions.md #8).
 * @param c - Receives the error.
 * @param options - The settings or options object.
 * @param what - What the object is, for the message ("options" for the settings, "dueDate options", ...).
 * @param code - The code of the place (the code of its unknown keys).
 * @param hint - Added to the message (the settings say where a provider goes).
 * @returns Whether the error was recorded.
 * @internal
 */
export function notOptionsValue(
  c: IssueCollector,
  options: object,
  what: string,
  code: KnownErrorCode,
  hint = "",
): boolean {
  if ((options as Read)["holidaysInYear"] === undefined) return false;
  c.error(
    code,
    "",
    `a holiday provider, a calendar or a schedule cannot be the ${what} (it has "holidaysInYear")${hint}`,
  );
  return true;
}

/**
 * Reads the options of a calendar or a schedule. `holidaysInYear`, which a holiday provider, a calendar and a
 * schedule all have, is a key that only undefined may have: it is read first, before the unknown keys
 * ({@link notOptionsValue}; decisions.md #8).
 * @param c - Receives the errors.
 * @param options - The options object.
 * @param known - The table of the known keys (without `holidaysInYear`).
 * @returns The record; undefined when the options are a provider, a calendar or a schedule (only that error is
 *   recorded).
 * @internal
 */
export function readOptions(
  c: IssueCollector,
  options: object,
  known: readonly string[],
): Read | undefined {
  if (
    notOptionsValue(
      c,
      options,
      "options",
      "invalid-option",
      '; pass a holiday provider in "holidayProvider"',
    )
  )
    return undefined;
  // holidaysInYear (undefined here) is not an error, but never the key a typo or an old name meant: it is not offered
  reportUnknownKeys(c, "", options, known, "invalid-option", ["holidaysInYear"]);
  return readKeys(options, known);
}
