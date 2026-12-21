# Holidays of other countries and regions

<p><b>English</b> | <a href="./providers.ja.md">日本語</a></p>

How to write a holiday provider for a country or region that is not bundled (Japan, the UK, France and Singapore are; see the [guide](./guide.md#bundled-holiday-providers)), and the calendar arithmetic that `bizdays-toolkit/provider` exposes for it.

## Writing a holiday provider

Make a provider with `createHolidayProvider` of `bizdays-toolkit/provider` and pass it as `holidayProvider`. You write the members of the provider and a function that computes the holidays of a year; the provider checks the members when it is made, checks the holidays of each year with the same checks as a calendar, and keeps each year it computed. The bundled providers are made with it. Several providers give their union (if their time zones differ, `timeZone` is required).

```ts
import { createCalendar } from "bizdays-toolkit";
import { createHolidayProvider } from "bizdays-toolkit/provider";

const myCountry = createHolidayProvider({
  id: "XX",
  timeZone: "Europe/Paris",
  language: "fr",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "2026-10",
  holidaysInYear: (year) => [
    {
      date: `${year}-12-25`,
      name: "Noël",
      names: { en: "Christmas Day" },
      kind: "public",
      confirmed: true,
    },
  ],
});
const calendar = createCalendar({ holidayProvider: myCountry, closedWeekdays: [0, 6] });
```

`language` is the language of `name` (a canonical BCP 47 language tag such as `"fr"`, `"en"` or `"zh-Hant"`), and `names` holds the names in other languages, keyed by their language tags (English in `names.en`). A provider whose `language` is English has no `names.en`. With `language`, code that wants a name in one language can read `name` when the provider's `language` is that language and `names` otherwise, whatever the provider.

The definition is a plain object whose own keys are read once, when the provider is made; an unknown key is an `invalid-argument`, and an invalid member (an `id` that is not a string, a `language` that is not a canonical tag, and so on) an `invalid-provider`. Write `holidaysInYear` as a property of the definition: a method of a class is not read. The provider is frozen, and its `holidaysInYear` returns frozen holidays that have all six keys (`date`, `name`, `names`, `kind`, `confirmed`, `key`; `names` and `key` are `undefined` when the holiday has none) in a frozen array sorted by date. An object that implements `HolidayProvider` itself still works as a `holidayProvider` (see [What a provider must do](#what-a-provider-must-do-and-how-errors-are-handled)).

Most holidays of other countries are an nth weekday of a month (the US federal holidays) or a fixed number of days from Easter Sunday (much of Europe). `bizdays-toolkit/provider` exposes the calendar arithmetic the bundled providers use for these, so a provider does not have to reimplement and verify it: `nthWeekdayOfMonth(year, month, weekday, n)` (`n` is 1–5 or -1 for the last), `easterSunday(year)` (Gregorian; verified against the official data of the bundled providers), `lengthOfMonth(year, month)`, `isLeapYear(year)` and `withSubstituteDays` (below). Combine them with `addDays` and `weekdayOf` from the root.

```ts
import { addDays, createCalendar } from "bizdays-toolkit";
import { createHolidayProvider, easterSunday, nthWeekdayOfMonth } from "bizdays-toolkit/provider";

const bavaria = createHolidayProvider({
  id: "DE-BY",
  timeZone: "Europe/Berlin",
  language: "de",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "example",
  holidaysInYear: (year) => {
    const easter = easterSunday(year);
    const day = (date: string, name: string, english: string) => ({
      date,
      name,
      names: { en: english },
      kind: "public" as const,
      confirmed: true,
    });
    return [
      day(addDays(easter, -2), "Karfreitag", "Good Friday"),
      day(addDays(easter, 1), "Ostermontag", "Easter Monday"),
      day(addDays(easter, 60), "Fronleichnam", "Corpus Christi"),
    ];
  },
});
createCalendar({ holidayProvider: bavaria }).isHoliday("2026-06-04"); // true (Corpus Christi)
nthWeekdayOfMonth(2026, 11, 4, 4); // "2026-11-26" (the 4th Thursday of November: Thanksgiving Day)
nthWeekdayOfMonth(2026, 5, 1, -1); // "2026-05-25" (the last Monday of May: Memorial Day)
```

Holidays that fall on a weekend are often moved to another day (振替休日 in Japan, a substitute day in the UK, the day in lieu in Singapore, the observed day of a US federal holiday). `withSubstituteDays(holidays, options)` adds the substitute days to a year's holidays with the same definition the bundled providers use: for each holiday on a weekday listed in `directions`, the substitute is the first day in the given direction that is not one of the input holidays, not an already assigned substitute day and not itself a weekday listed in `directions` (so two holidays on one weekend are pushed forward in date order, as Christmas Day and Boxing Day are). A substitute day keeps the original's `key`, `names` and `confirmed`, takes `kind` from the options and, unless `renameSubstitute` is given, the original's names (as on GOV.UK and the Singapore gazette). `originalPolicy: "drop"` leaves the weekend day itself out, as GOV.UK does. Tests check that this function reproduces the substitute days of the bundled Japanese (2007 onwards), UK and Singapore providers. Rules specific to one country, such as Japan's citizens' holiday between two holidays, are not included. A substitute day can move into the next or the previous year (a holiday on Sunday, December 31 moves to January 1 of the next year; with `"previous"`, a holiday on Saturday, January 1 moves to December 31 of the previous year). Since `holidaysInYear` returns only the dates of the requested year, a provider returns each substitute day as part of the year it falls in. `renameSubstitute` returns the `name` of the substitute day and, optionally, its `names`; when it returns no `names`, the substitute day keeps the `names` of the original holiday.

```ts
import { withSubstituteDays } from "bizdays-toolkit/provider";

const federal = [
  {
    date: "2026-07-04",
    name: "Independence Day",
    kind: "federal",
    confirmed: true,
  },
];
// US federal holidays: a Saturday is observed on the Friday before, a Sunday on the Monday after
withSubstituteDays(federal, {
  directions: { 6: "previous", 0: "next" },
  kind: "observed",
  renameSubstitute: (h) => ({ name: `${h.name} (observed)` }),
}).map((h) => `${h.date} ${h.kind}`);
// ["2026-07-03 observed", "2026-07-04 federal"]

// Japan and Singapore: only a Sunday holiday moves, to the next day that is not a holiday
withSubstituteDays(federal, { directions: { 0: "next" }, kind: "substitute" }).length; // 1 (July 4, 2026 is a Saturday)
// The UK: Saturday and Sunday both move, and GOV.UK lists only the substitute day
withSubstituteDays(federal, {
  directions: { 6: "next", 0: "next" },
  kind: "substitute",
  originalPolicy: "drop",
}).map((h) => h.date);
// ["2026-07-06"]
```

A holiday has only the keys of the contract: `date`, `name`, `kind`, `confirmed`, and the optional `key` and `names`. Any other key of a holiday that a provider returns is an `invalid-provider-data`, and of a holiday passed to `withSubstituteDays` an `invalid-argument` (so that a misspelled optional key is not dropped silently); `renameSubstitute` returns only `name` and `names`. Only the own enumerable keys of a holiday are read (a key on its prototype or a key that is not enumerable is read as absent). A key of `names` that is the provider's `language` is an `invalid-provider-data` (the name in that language is `name`). The keys of `names` (language tags) are not limited. A provider returns at most 366 holidays for a year.

A provider may give each holiday a stable identifier in `key` (lowercase letters, digits and hyphens, matching `/^[a-z0-9][a-z0-9-]*$/`), so that rules can select individual holidays with `{ holiday: true, keys: [...] }`. The bundled providers derive it once from the English name at the time: lowercase, spaces become hyphens, apostrophes, a leading "The" and anything in parentheses are removed, and a trailing "Day" or "bank holiday" is dropped (`coming-of-age`, `respect-for-the-aged`, `early-may`, `battle-of-the-boyne`). Four keys differ from the rule, because the result would otherwise be a plural or a common word: `boxing-day`, `labour-day` and `national-day` keep the trailing "Day", and `new-year` drops the possessive "s" as well (the rule would give `new-years`). A key never changes afterwards, even when the official name or date changes; a substitute day carries the original holiday's key, and one-off holidays and Japan's citizens' holidays have none. Only the format is checked; the same key may appear several times in a year. See [Holiday keys](./guide.md#holiday-keys) in the guide for the bundled keys.

Holidays can carry names in other languages in `names`. The keys are canonical BCP 47 language tags (`"en"`, `"zh-Hant"`, `"ko"` and so on). The bundled Japanese and French holidays have their English names in `names.en`; among the UK providers, only Wales has names (Welsh, in `names.cy`); the other UK providers and Singapore, whose `language` is English, have none. Only the officially sourced names are bundled. If you need more, make a provider from the bundled one.

```ts
import { jp } from "bizdays-toolkit/jp";
import { createHolidayProvider } from "bizdays-toolkit/provider";

const zhHant: Record<string, string> = { "2026-01-01": "元日" /* … your own translations */ };
const jpWithNames = createHolidayProvider({
  ...jp,
  holidaysInYear: (year) =>
    jp.holidaysInYear(year).map((h) => {
      const name = zhHant[h.date];
      return name === undefined ? h : { ...h, names: { ...h.names, "zh-Hant": name } };
    }),
});
createCalendar({ holidayProvider: jpWithNames }).holidayOn("2026-01-01")?.names;
// { en: "New Year's Day", "zh-Hant": "元日" }
```

### What a provider must do, and how errors are handled

- A calendar reads the members of the provider (`id`, `timeZone`, `language`, `supportedYears`, `confirmedThrough` and the function `holidaysInYear`) once, when it is made, and keeps the provider object itself (its `providers` returns it). Changing the provider afterwards changes nothing, and a spy or stub put on `holidaysInYear` later is not called: to use new data, make the calendar again. `holidaysInYear` is called with the provider as `this`, so a provider written as a class works. Each member of each holiday it returns (`names` and `key` included) is read once too
- `holidaysInYear` must return the same result for the same year every time (no change of result or exception by the number of calls or the time). With a provider that breaks this (that starts throwing, or whose results change), the results of evaluations and diagnostics are not defined. For example, a provider that returns invalid data once and correct data afterwards stays an `invalid-provider-data` for that year until the calendar is made again (see the next item)
- Errors in the returned data (a malformed date, a duplicated date, an item that is not an object or a hole in the array, and so on): evaluations that use that year throw `invalid-provider-data`. The calendar remembers this for the year and does not call the provider again for it (an error in `names` is checked again each time, because the check of language tags asks the runtime). Creating a calendar does not call `holidaysInYear`, so it succeeds even when the data is wrong; a year's data is checked when an evaluation first uses that year. To check every year up front, run the option diagnostics. Combined calendars throw if any of their calendars throws (whatever the order of the calendars). Option diagnostics check every supported year in the diagnostic range (see the guide) and return an `error` with `invalid-provider-data`
- An exception thrown by `holidaysInYear`, or while its result is read (a getter or a `Proxy` that throws): evaluations and combined calendars that use that year rethrow it unchanged (its `code`, if any, is the provider's), and the next evaluation calls the provider again (only that provider: the years read from the others are kept). Option diagnostics return an `error` with `invalid-provider-data` (the `message` is the exception's message), whatever its `code`: an `out-of-range` of another calendar that the provider asks is an error of this provider
- A year outside the supported years of a provider, with `outOfRangePolicy: "throw"`: `out-of-range` is thrown before any provider is called, whatever the order of the providers
- Long runs of holidays: an `"after-holiday"` rule is moved to the first day after the run only when the rule's own day is at most 31 days before that day (with `skipWeekdays`, the skipped weekdays count too), because the library looks at most 31 days back for the day a rule was moved from. In a run longer than that, a rule's day that falls more than 31 days before the first day after the run cannot be moved. So that the closed day is not silently lost, evaluating that first day throws `holiday-run-too-long` (as do searches that pass it and calculations over a range that contains it, such as `diffBusinessDays`), and the option diagnostics report the rule with a `warning` of the same code (until 0.31.9 the rule was silently not moved and did not appear at all). The same code is thrown when a run goes on for more than a year, because the day to move cannot be determined. Rules for the day before or after a holiday are not affected: they match the day before the run and the day after it, however long the run is. Write a long closure (school holidays, a factory shutdown) with `closedDates` or `closedAnnualDates` rather than as holidays. The longest run in the bundled providers is 8 days (Japan, 2019), far from 31 even with weekends
- `confirmedThrough` (optional): the last year whose holidays are officially confirmed. Later years may contain predicted holidays (`confirmed: false`). Leave it out when every year is confirmed. Without it, the diagnostics (`no-more-matches`) decide whether a year is confirmed from the `confirmed` of its holidays
- Unconfirmed holidays (`confirmed: false`): option diagnostics always use unconfirmed holidays as they are, so they do not report them even with `unconfirmedHolidayPolicy: "throw"`. List the days an evaluation would throw on with `holidaysBetween`
