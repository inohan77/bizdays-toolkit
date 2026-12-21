import type { DateString } from "./date.ts";

/** @internal Format of a holiday key (Holiday.key) */
export const HOLIDAY_KEY_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

/**
 * @internal Known keys of a holiday that a provider returns and that withSubstituteDays takes; an unknown key is an
 * error (docs/decisions.md #8). The result of renameSubstitute has its own table (RENAMED_HOLIDAY_KEYS of
 * src/provider/checks.ts)
 */
export const HOLIDAY_KEYS = ["date", "name", "names", "kind", "confirmed", "key"];

/**
 * One holiday as this library returns it (the holidays of a calendar or a schedule, of a provider made by
 * createHolidayProvider, and of withSubstituteDays). Every property is the object's own and is always present:
 * `names` and `key` are undefined when the holiday has none. The object and `names` are frozen.
 * @public
 */
export interface Holiday<Kind extends string = string> {
  /** Calendar date "YYYY-MM-DD" */
  readonly date: DateString;
  /** Name in the provider's language (HolidayProvider.language) */
  readonly name: string;
  /**
   * Names in other languages than the provider's, or undefined. Keys are BCP 47 language tags in canonical form
   * (e.g. "en", "cy", "zh-Hant"); the English name is `names.en`. A provider whose language is English has no
   * `names.en` (its English name is `name`). Bundled providers add only names that have an official source
   */
  readonly names: Readonly<Record<string, string>> | undefined;
  /** Kind (defined per country; JpHolidayKind for Japan) */
  readonly kind: Kind;
  /**
   * Whether the day is officially confirmed.
   * Example: Japan's equinox days are confirmed by the official gazette of the previous February, so later
   * years are false (predicted by calculation)
   */
  readonly confirmed: boolean;
  /**
   * Key of the holiday observed on the day, or undefined. Limited to /^[a-z0-9][a-z0-9-]*$/.
   * `name` copies the wording of the official data, whereas `key` is a stable identifier for pointing at a
   * holiday from a rule ({ holiday: true, keys: [...] }); the provider chooses it and keeps it across versions
   * (the same holiday keeps its key when its date moves or it is officially renamed).
   * A substitute day has the key of the original holiday. A day that carries no more than its kind (Japan's
   * citizens' holiday) and a one-off day (a special holiday) have none.
   * The same key can appear more than once in a year (a substitute day and its holiday; two substitute days)
   */
  readonly key: string | undefined;
}

/**
 * One holiday as a provider's calculation returns it (HolidayProvider.holidaysInYear, the input of
 * withSubstituteDays). The same properties as {@link Holiday}; `names` and `key` may be left out. Only the object's
 * own enumerable properties are read; any other key is an error.
 * @public
 */
export interface HolidayInput<Kind extends string = string> {
  /** As {@link Holiday.date} */
  readonly date: DateString;
  /** As {@link Holiday.name} */
  readonly name: string;
  /** As {@link Holiday.names}; must not have the provider's language as a key */
  readonly names?: Readonly<Record<string, string>> | undefined;
  /** As {@link Holiday.kind} */
  readonly kind: Kind;
  /** As {@link Holiday.confirmed} */
  readonly confirmed: boolean;
  /** As {@link Holiday.key} */
  readonly key?: string | undefined;
}

/**
 * A holiday provider (the rules of a country or region).
 *
 * Make one with createHolidayProvider (bizdays-toolkit/provider), which validates, freezes and caches the holidays of
 * each year; an object of this shape written by hand is accepted too. Pass it to createCalendar / createSchedule.
 * The data returned by holidaysInYear is validated the first time each year is used; wrong data throws with
 * code: "invalid-provider-data". The holidays a calendar returns are copies holding only the contract's properties
 * ({@link Holiday}).
 * In a long run of holidays, an "after-holiday" rule whose original day is more than 31 days before the day it
 * would move to is not moved, and judging the day after the run throws with code: "holiday-run-too-long" (the
 * original day is searched for at most 31 days back; rules for the days before and after a holiday apply
 * whatever the length of the run; write a long closure with closedDates / closedAnnualDates. decisions.md #24).
 *
 * The version in which a property may be added follows the classification table of RELEASING.md. From 1.0.0,
 * a property added in a minor version must be optional (a required one would be a type error in users'
 * providers).
 * @public
 */
export interface HolidayProvider<Kind extends string = string> {
  /**
   * ISO 3166-1 alpha-2 (country) or ISO 3166-2 (region) code or, for a region without a code, an own code of
   * the same shape (upper case). Examples: "JP", "US-CA", "FR-AM"
   */
  readonly id: string;
  /** Time zone in which the holidays are judged (IANA name). Example: "Asia/Tokyo" */
  readonly timeZone: string;
  /**
   * Language of the holidays' `name` (a BCP 47 language tag in canonical form). Example: "ja". A holiday's names in
   * other languages are in `names`, whose keys never include this language
   */
  readonly language: string;
  /** Supported years (both ends included) */
  readonly supportedYears: { readonly from: number; readonly to: number };
  /** Version of the reflected data (e.g. year and month of the reflected official gazette, "2026-02") */
  readonly dataVersion: string;
  /**
   * Officially confirmed through this year (later years may contain confirmed: false). Leave it out when every year is
   * confirmed; without it, whether a year is confirmed follows the confirmed of its holidays.
   */
  readonly confirmedThrough?: number | undefined;
  /** Holidays of the year (at most one per date; any order) */
  holidaysInYear(year: number): readonly HolidayInput<Kind>[];
}

/**
 * A holiday provider made by createHolidayProvider (bizdays-toolkit/provider), as every bundled provider is: a
 * {@link HolidayProvider} whose members are all its own (`confirmedThrough` is undefined when every year is
 * confirmed) and whose holidaysInYear returns validated {@link Holiday} objects (frozen, sorted by date, the same
 * frozen array for the same year). It can be passed wherever a HolidayProvider is accepted.
 * @public
 */
export interface CreatedHolidayProvider<
  Kind extends string = string,
> extends HolidayProvider<Kind> {
  /** As {@link HolidayProvider.confirmedThrough}; always present */
  readonly confirmedThrough: number | undefined;
  /**
   * Holidays of the year, sorted by date.
   * @param year - A year within supportedYears.
   * @returns The holidays of the year (a frozen array of frozen holidays).
   * @throws RangeError `invalid-argument` when the year is not an integer; `out-of-range` outside the supported
   *   years; `invalid-provider-data` when the definition's holidaysInYear returns invalid data.
   */
  holidaysInYear(year: number): readonly Holiday<Kind>[];
}
