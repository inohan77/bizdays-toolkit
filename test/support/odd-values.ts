// Values of every kind, for the unit tests that a function returns, or throws only errors of this library, whatever
// the input. A seeded set: the same in every run. etc/unit-tests.json names these tests as the check of three
// rethrows of runtime errors.
import { random } from "./catalog.ts";

/** Characters of the random strings: digits, the separators of dates, times and time zones, letters, others */
const CHARACTERS = "0123456789-T:+Z/ aAzZ_.é日";

/** The number of values of {@link oddValues} (a test checks it, so a reason can name it) */
export const ODD_VALUE_COUNT = 5_300;

/**
 * Values that are not date strings (20: 17 that are not strings and 3 time zone strings), date strings with wrong
 * and edge years, months and days (280), and random strings of 1 to 14 characters (5,000).
 * @returns The values, in a fixed order.
 */
export function oddValues(): unknown[] {
  const rand = random(20261211);
  const values: unknown[] = [
    undefined,
    null,
    true,
    0,
    -1,
    1.5,
    Number.NaN,
    Infinity,
    10n,
    Symbol("s"),
    {},
    { year: 2026, month: 1, day: 1 },
    [],
    ["2026-01-01"],
    new Date(0),
    new Date(Number.NaN),
    () => 0,
    "Asia/Tokyo",
    "UTC",
    "+09:00",
  ];
  for (const year of [990, 999, 1000, 2024, 2025, 9999, 10000, 10009])
    for (const month of [0, 1, 2, 12, 13])
      for (const day of [0, 1, 28, 29, 30, 31, 32])
        values.push(
          `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
        );
  for (let i = 0; i < 5000; i++) {
    const length = 1 + Math.floor(rand() * 14);
    let text = "";
    for (let j = 0; j < length; j++) text += CHARACTERS[Math.floor(rand() * CHARACTERS.length)];
    values.push(text);
  }
  return values;
}
