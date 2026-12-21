/**
 * Numbers that more than one file of the library uses with the same meaning (a number used by one file is named
 * in that file; a table of known keys stays next to the type or the function that reads it).
 * @see decisions.md #1
 */

/** @internal The first year the library accepts (dates, months, years and supported years) */
export const MIN_YEAR = 1000;
/** @internal The last year the library accepts */
export const MAX_YEAR = 9999;
/** @internal The default of `searchDayLimit`: the days a search for a business day or a closed day looks at */
export const DEFAULT_SEARCH_DAY_LIMIT = 3660;
/**
 * @internal The days searched back for the start of a run of holidays (a year and a day): the detection of an
 * original day that was out of reach, and how far the days a rule looks at can leave the supported years
 */
export const HOLIDAY_RUN_SCAN_DAYS = 367;
/** @internal Milliseconds in a day (a day of the calendar, without a change of offset) */
export const MS_PER_DAY = 86_400_000;
