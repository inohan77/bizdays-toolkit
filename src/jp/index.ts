/**
 * Holidays of Japan.
 *
 * @example
 * import { createCalendar } from "bizdays-toolkit";
 * import { jp } from "bizdays-toolkit/jp";
 * const calendar = createCalendar({ holidayProvider: jp });
 *
 * @example To look up holidays only, the functions of this module can be used directly
 * import { isHoliday } from "bizdays-toolkit/jp";
 * isHoliday("2026-11-23"); // true
 */

import type { DateInput } from "../core/input.ts";
import type { Holiday, HolidayProvider } from "../core/types.ts";
import {
  CONFIRMED_THROUGH,
  DATA_VERSION,
  SUPPORTED_YEARS,
  computeJapaneseHolidays,
  sharedCalendar,
  type JpHolidayKind,
} from "./rules.ts";

export type { JpHolidayKind, KnownJpHolidayKey, KnownJpHolidayKind } from "./rules.ts";

/**
 * A holiday of Japan.
 * @public
 */
export type JpHoliday = Holiday<JpHolidayKind>;

const cache = new Map<number, readonly JpHoliday[]>();

/**
 * The holiday provider of Japan (pass it as holidayProvider of createCalendar / createSchedule).
 * @public
 */
export const jp: HolidayProvider<JpHolidayKind> = Object.freeze({
  id: "JP",
  timeZone: "Asia/Tokyo",
  supportedYears: SUPPORTED_YEARS,
  dataVersion: DATA_VERSION,
  confirmedThrough: CONFIRMED_THROUGH,
  /**
   * The holidays of a year, computed once and cached.
   * @param year - A supported year.
   * @returns A frozen array of frozen holidays sorted by date.
   * @throws RangeError `invalid-argument` when the year is not an integer; `out-of-range` outside the supported
   *   years.
   */
  holidaysInYear(year: number): readonly JpHoliday[] {
    let list = cache.get(year);
    if (!list) {
      list = Object.freeze(computeJapaneseHolidays(year));
      cache.set(year, list);
    }
    return list;
  },
});

/**
 * Whether a day is a Japanese public holiday.
 * @param input - A date input; an instant (Date etc.) is read in Japan time.
 * @returns true for a holiday.
 * @throws RangeError `out-of-range` outside the supported years; `invalid-date`, `invalid-time`, TypeError
 *   `invalid-input` for an invalid input.
 * @public
 */
export function isHoliday(input: DateInput): boolean {
  return sharedCalendar(jp).isHoliday(input);
}

/**
 * The Japanese public holiday on a day.
 * @param input - A date input; an instant is read in Japan time.
 * @returns The holiday, or undefined.
 * @throws As {@link isHoliday}.
 * @public
 */
export function holidayOn(input: DateInput): JpHoliday | undefined {
  return sharedCalendar(jp).holidayOn(input);
}

/**
 * The Japanese public holidays of a year.
 * @param year - Integer within the supported years.
 * @returns A frozen array sorted by date.
 * @throws RangeError `invalid-argument` when not an integer; `out-of-range` outside the supported years.
 * @public
 */
export function holidaysInYear(year: number): readonly JpHoliday[] {
  return sharedCalendar(jp).holidaysInYear(year);
}

/**
 * The Japanese public holidays of a period.
 * @param from - First day.
 * @param to - Last day (inclusive).
 * @returns A frozen array sorted by date.
 * @throws RangeError `invalid-range` when `from` is after `to`; `out-of-range` outside the supported years;
 *   `invalid-date`, `invalid-time`, TypeError `invalid-input` for an invalid input.
 * @public
 */
export function holidaysBetween(from: DateInput, to: DateInput): readonly JpHoliday[] {
  return sharedCalendar(jp).holidaysBetween(from, to);
}
