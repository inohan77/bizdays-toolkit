/**
 * UK bank holidays (England, Wales, Scotland, Northern Ireland).
 *
 * There is one provider per region. GOV.UK has England and Wales as one division (England and Wales), but this
 * library has separate providers (the dates are currently the same; users' code need not change if they ever
 * diverge).
 *
 * @example
 * import { createCalendar } from "bizdays-toolkit";
 * import { scotland } from "bizdays-toolkit/uk";
 * const calendar = createCalendar({ holidayProvider: scotland, closedWeekdays: [0, 6] });
 */

import type { CreatedHolidayProvider, Holiday } from "../core/types.ts";
import { createUkProvider, withWelsh, type UkHolidayKind } from "./rules.ts";

export type { KnownUkHolidayKey, KnownUkHolidayKind, UkHolidayKind } from "./rules.ts";

/**
 * A UK holiday.
 * @public
 */
export type UkHoliday = Holiday<UkHolidayKind>;

/**
 * Provider of the bank holidays of England (England and Wales of GOV.UK).
 * @public
 */
export const england: CreatedHolidayProvider<UkHolidayKind> = createUkProvider(
  "GB-ENG",
  "england-and-wales",
);

/**
 * Provider of the bank holidays of Wales (England and Wales of GOV.UK). Holidays that have a name in the Welsh
 * version of GOV.UK get the Welsh name (names.cy); special holidays without an official name do not.
 * @public
 */
export const wales: CreatedHolidayProvider<UkHolidayKind> = createUkProvider(
  "GB-WLS",
  "england-and-wales",
  withWelsh,
);

/**
 * Provider of the bank holidays of Scotland.
 * @public
 */
export const scotland: CreatedHolidayProvider<UkHolidayKind> = createUkProvider(
  "GB-SCT",
  "scotland",
);

/**
 * Provider of the bank holidays of Northern Ireland.
 * @public
 */
export const northernIreland: CreatedHolidayProvider<UkHolidayKind> = createUkProvider(
  "GB-NIR",
  "northern-ireland",
);
