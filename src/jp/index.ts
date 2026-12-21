/**
 * Holidays of Japan.
 *
 * @example
 * import { createCalendar } from "bizdays-toolkit";
 * import { jp } from "bizdays-toolkit/jp";
 * const calendar = createCalendar({ holidayProvider: jp });
 * calendar.isHoliday("2026-11-23"); // true
 */

import { createHolidayProvider } from "../core/holiday-provider.ts";
import type { CreatedHolidayProvider, Holiday } from "../core/types.ts";
import {
  CONFIRMED_THROUGH,
  DATA_VERSION,
  SUPPORTED_YEARS,
  computeJapaneseHolidays,
  type JpHolidayKind,
} from "./rules.ts";

export type { JpHolidayKind, KnownJpHolidayKey, KnownJpHolidayKind } from "./rules.ts";

/**
 * A holiday of Japan.
 * @public
 */
export type JpHoliday = Holiday<JpHolidayKind>;

/**
 * The holiday provider of Japan (pass it as holidayProvider of createCalendar / createSchedule). The names are in
 * Japanese (language "ja"); the English name is `names.en`.
 * @public
 */
export const jp: CreatedHolidayProvider<JpHolidayKind> = createHolidayProvider<JpHolidayKind>({
  id: "JP",
  timeZone: "Asia/Tokyo",
  language: "ja",
  supportedYears: SUPPORTED_YEARS,
  dataVersion: DATA_VERSION,
  confirmedThrough: CONFIRMED_THROUGH,
  holidaysInYear: computeJapaneseHolidays,
});
