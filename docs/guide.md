# bizdays-toolkit guide

<p><b>English</b> | <a href="./guide.ja.md">日本語</a></p>

The full guide to bizdays-toolkit: the bundled holiday providers, business-day calendars, recurring rules, due dates, schedules, inputs, errors and option diagnostics. The [README](../README.md) is the short version; [providers.md](./providers.md) covers writing a holiday provider for another country or region. Every code example in this guide is run in CI and the results in the comments are checked.

- [Bundled holiday providers](#bundled-holiday-providers)
- [Business-day calendars](#business-day-calendars)
- [Recurring rules](#recurring-rules)
- [Combining calendars](#combining-calendars)
- [Common recipes](#common-recipes)
- [Month-based due dates and date adjustment](#month-based-due-dates-and-date-adjustment)
- [Day-by-day values (e.g. store hours)](#day-by-day-values-eg-store-hours)
- [A business-day calendar from a schedule](#a-business-day-calendar-from-a-schedule)
- [Date and date-time inputs](#date-and-date-time-inputs)
- [Outside the supported years](#outside-the-supported-years)
- [Unconfirmed holidays](#unconfirmed-holidays)
- [Errors](#errors)
- [Option diagnostics](#option-diagnostics)

## Bundled holiday providers

The four countries differ in how a holiday on a weekend is handled and in whether later years are predicted:

| Country   | A holiday on a weekend                                      | Substitute days                                                                                      | Predictions (`confirmed: false`)                   | `confirmedThrough`            |
| --------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------------------- |
| Japan     | Returned (Saturday and Sunday)                              | For a Sunday holiday, the next day (since 1973-04-12; from 2007, the next day that is not a holiday) | The equinox days after `confirmedThrough`          | Yes                           |
| UK        | **Not returned**: only the substitute day is (as on GOV.UK) | For a Saturday or Sunday holiday, the next weekday that is not a holiday                             | All bank holidays after `confirmedThrough`         | Yes                           |
| France    | Returned (Saturday and Sunday)                              | None                                                                                                 | None (the dates follow from the law)               | No                            |
| Singapore | Returned (Saturday and Sunday)                              | For a Sunday holiday only, the next day that is not a holiday                                        | None (later years are outside the supported years) | Yes (the last supported year) |

So a rule such as `{ holiday: true, weekdays: [6] }` (holidays on a Saturday) never matches with the UK providers, and the diagnostics report it as `never-matches`.

### Japan

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const japan = createCalendar({ holidayProvider: jp });
japan.isHoliday("2026-11-23"); // true
japan.holidayOn("2026-09-22");
// { date: "2026-09-22", name: "国民の休日", names: { en: "Citizens' Holiday" }, kind: "citizens", confirmed: true, key: undefined }
japan.holidaysInYear(2027);

// Instants (Date) are evaluated in Japan time (the time zone of jp)
japan.isHoliday(new Date("2026-11-22T15:30:00Z")); // true (Nov 23 in Japan time)
```

`kind` is one of `regular` (national holiday), `substitute` (substitute holiday), `citizens` (citizens' holiday, a day between two holidays) and `special` (holidays for imperial ceremonies and similar events).

`confirmed` tells whether the date is officially fixed. The vernal and autumnal equinox days are fixed in the Official Gazette in February of the previous year, so later years are predictions from an approximation formula (`confirmed: false`).

Every holiday the library returns (from a calendar or from a bundled provider) has the same six keys: `date`, `name`, `names`, `kind`, `confirmed` and `key`, with `names` and `key` `undefined` when the holiday has none. `name` is in the provider's `language` (`"ja"` for `jp`, `"en"` for the UK providers and `sg`, `"fr"` for the French providers), and `names` holds the names in other languages: the English name of a Japanese or French holiday is `names.en`.

### UK bank holidays

```ts
import { createCalendar } from "bizdays-toolkit";
import { england, northernIreland, scotland, wales } from "bizdays-toolkit/uk";

const edinburgh = createCalendar({ holidayProvider: scotland, closedWeekdays: [0, 6] });
edinburgh.isBusinessDay("2026-01-02"); // false (2nd January)
edinburgh.addBusinessDays("2026-06-12", 1); // "2026-06-16" (June 15 is the World Cup bank holiday)

scotland.holidaysInYear(2026)[0];
// { date: "2026-01-01", name: "New Year’s Day", names: undefined, kind: "regular", confirmed: true, key: "new-year" }
wales.holidaysInYear(2026)[0]?.names; // { cy: "Dydd Calan" }

// Across several regions, use the union (a holiday in any of them is a holiday)
const ukWide = createCalendar({ holidayProvider: [england, scotland, northernIreland] });
```

| Provider          | ID       | GOV.UK division   | Notes                                            |
| ----------------- | -------- | ----------------- | ------------------------------------------------ |
| `england`         | `GB-ENG` | England and Wales |                                                  |
| `wales`           | `GB-WLS` | England and Wales | Welsh names (`names.cy`) where GOV.UK has them   |
| `scotland`        | `GB-SCT` | Scotland          | 2nd January, St Andrew’s Day and others          |
| `northernIreland` | `GB-NIR` | Northern Ireland  | St Patrick’s Day, Battle of the Boyne and others |

- `kind` is one of `regular` (an annual bank holiday, including years when a proclamation moved it), `substitute` (a substitute day for a bank holiday on a Saturday or Sunday) and `special` (a one-off bank holiday by proclamation, such as a jubilee or a state funeral). A substitute day has the name of the original holiday, as on GOV.UK
- England and Wales are one division on GOV.UK and currently have the same dates, but they are separate providers, so your code keeps working if they ever differ
- Supported years are 1974–2099. Years after the last year GOV.UK has published (`confirmedThrough`, currently 2029) are predictions from the rules (`confirmed: false`). One-off bank holidays are unknown until announced, so predicted years never contain them
- 2000–2011 predate GOV.UK's data. For those years the authority is the list the government published at the time (DTI and BERR, directgov, the Scottish Executive and Government, nidirect; as archived by the Wayback Machine), checked day by day against the Royal Proclamations and the Northern Ireland Orders in The Gazette (the sources are listed in [docs/sources/uk-bank-holidays-2000-2011.md](./sources/uk-bank-holidays-2000-2011.md)). Three days in Scotland (4 January 2010, 27 December 2010 and 4 January 2011) appear in every government list of the time but in no proclamation, so by the letter of the 1971 Act they were not bank holidays; the providers follow the government lists and return them as substitute days.
- 1974–1999 predate the web: no government list survives, so for those years the Royal Proclamations and Northern Ireland Orders in The Gazette are the authority (Hansard written answers are the second source where they exist, and never differ). Every holiday in those years is either a day fixed by Schedule 1 of the 1971 Act or a day appointed in a proclamation recorded in [docs/sources/uk-bank-holidays-1974-1999.md](./sources/uk-bank-holidays-1974-1999.md); the few days for which no proclamation could be found (the Northern Ireland Orders of 1986–1990, which are in issues of The Gazette that are not online; the 1987 annual proclamation, which was not found and was due when some issues of The London Gazette are not online; and the Northern Ireland Order of 1975, which was not found) are kept by rule and listed as `unverified` in the fixture. The lower bound is 1974 because New Year's Day has been proclaimed each year in England, Wales and Northern Ireland since 1974 (Early May since 1978, Scotland's spring bank holiday since 1978); the providers encode these starts, not changes to the Act. Names follow the lists of the time, which assign substitute days differently from today's GOV.UK in a few years (in 2004, 27 December is Boxing Day and 28 December Christmas Day; in 2000 and 2005 in Scotland, 3 January is 2nd January and 4 January New Year's Day)
- Local holidays set by Scottish councils are not included. Whether a bank holiday is a day off depends on the employment contract and similar arrangements
- One-off bank holidays may be announced only about ten days ahead. Differences from GOV.UK are watched daily and released as patch versions

### French public holidays

```ts
import { createCalendar } from "bizdays-toolkit";
import { alsaceMoselle, metropole } from "bizdays-toolkit/fr";

const paris = createCalendar({ holidayProvider: metropole, closedWeekdays: [0, 6] });
paris.isBusinessDay("2026-05-14"); // false (Ascension Day)
paris.addBusinessDays("2026-05-22", 1); // "2026-05-26" (May 25 is Whit Monday, Lundi de Pentecôte)
metropole.holidaysInYear(2026)[1];
// { date: "2026-04-06", name: "Lundi de Pâques", names: { en: "Easter Monday" }, kind: "regular", confirmed: true, key: "easter-monday" }
alsaceMoselle.holidaysInYear(2026).length; // 13 (the 11 national holidays plus Good Friday and December 26)

// A company that makes Whit Monday a working day (the "journée de solidarité"): the day stays a public holiday
const company = createCalendar({
  holidayProvider: metropole,
  closedWeekdays: [0, 6],
  openRecurringRules: [
    { holiday: true, keys: ["pentecost-monday"], name: "Journée de solidarité" },
  ],
});
company.isBusinessDay("2026-05-25"); // true
```

| Provider        | ID      | Zone on data.gouv.fr | Holidays                                                                              |
| --------------- | ------- | -------------------- | ------------------------------------------------------------------------------------- |
| `metropole`     | `FR`    | Métropole            | The 11 holidays of the Labour Code (article L3133-1)                                  |
| `alsaceMoselle` | `FR-AM` | Alsace-Moselle       | The 11 plus Good Friday (`good-friday`) and December 26 (`saint-stephens`, local law) |

- The 11 national holidays are 8 fixed dates (January 1, May 1, May 8, July 14, August 15, November 1, November 11, December 25) and 3 days counted from Easter Sunday (Easter Monday, Ascension Day at +39 days, Whit Monday at +50 days). There are no substitute days: a holiday on a weekend is simply a weekend. `kind` is always `regular`
- `name` is the French name as written on data.gouv.fr (`1er mai`, `Lundi de Pentecôte`; the providers' `language` is `"fr"`), `names.en` an English rendering, and `key` the stable identifier (`labour-day`, `pentecost-monday`, …; see [Holiday keys](#holiday-keys))
- When two holidays fall on the same day (Ascension Day on May 1 in 2008, and on May 8 in 2059, 2070, 2081 and 2092), the provider returns one holiday for that day with the name and key of the Easter-based holiday, as the data.gouv.fr JSON does, so `keys: ["labour-day"]` does not match May 1, 2008
- Whit Monday is a working day in many companies (the _journée de solidarité_), but it remains a public holiday by law, so the provider returns it as a holiday; write the exception as a holiday rule with `keys: ["pentecost-monday"]`, as above. Whether a holiday is a day off is the user's decision, as everywhere in this library
- Supported years are 2000–2099. The dates follow from the law, not from a yearly publication, so every year is `confirmed: true` and the providers have no `confirmedThrough`; a change to the Labour Code would be shipped as a patch version. The dates are verified against the "Jours fériés en France" dataset on data.gouv.fr (DINUM; JSON exports for the two zones, 20 years back and 5 years ahead, currently 2006–2031). Differences are watched daily
- `FR-AM` is this library's identifier for Alsace-Moselle (the departments of Bas-Rhin, Haut-Rhin and Moselle), which has no single ISO 3166-2 code. The overseas departments and territories, whose holidays and time zones differ, are not bundled

### Singapore public holidays

```ts
import { createCalendar } from "bizdays-toolkit";
import { sg } from "bizdays-toolkit/sg";

const singapore = createCalendar({ holidayProvider: sg, closedWeekdays: [0, 6] });
singapore.isBusinessDay("2026-08-10"); // false (National Day falls on a Sunday; Monday is the holiday in lieu)
singapore.addBusinessDays("2026-02-16", 1); // "2026-02-19" (Chinese New Year on February 17 and 18)
sg.holidaysInYear(2026).find((h) => h.kind === "substitute");
// { date: "2026-06-01", name: "Vesak Day", names: undefined, kind: "substitute", confirmed: true, key: "vesak" }
```

- `sg` (ID `SG`, time zone `Asia/Singapore`) is one provider; Singapore has no regional holidays. `kind` is `regular` (an annual public holiday), `substitute` (the day after a public holiday that falls on a Sunday, which the Holidays Act makes a public holiday; it has the name of the original holiday) or `special` (a one-off holiday declared by the Government, such as Polling Day). A public holiday on a Saturday has no substitute day
- Chinese New Year, Hari Raya Puasa, Hari Raya Haji, Vesak Day and Deepavali follow the lunar, Islamic and Hindu calendars, so they cannot be computed from rules. The dates are the ones gazetted by the Ministry of Manpower (MOM), year by year, and the substitute days follow the rule of the Holidays Act. Supported years are the years MOM has gazetted (currently 2020–2027; `confirmedThrough` is the same as the last supported year). Later years are not predicted and are outside the supported years (`out-of-range`), so `sg` never returns `confirmed: false`
- The dates are verified against the "Singapore Public Holidays" collection on data.gov.sg (MOM). Where that data differs from the gazetted dates (2022: the revised Hari Raya dates and two missing substitute days), the gazetted dates are used. Differences from data.gov.sg are watched daily and released as patch versions

### Holiday keys

Each bundled holiday that recurs every year has a stable identifier in `key`, so that a rule can select individual holidays with `{ holiday: true, keys: [...] }`, or the days after or before them with `{ dayAfterHoliday: true, keys: [...] }` and `{ dayBeforeHoliday: true, keys: [...] }` (see [Recurring rules](#recurring-rules)) without depending on the official name, which follows the source data and may change in a patch version. A key never changes, even when the holiday's date or official name does (the Emperor's Birthday is `emperors-birthday` on April 29, December 23 and February 23 alike; Health and Sports Day and Sports Day are both `sports`). A substitute day carries the key of the original holiday, so `keys: ["coming-of-age"]` selects Coming of Age Day and its substitute; add `kinds: ["regular"]` for the day itself only. One-off holidays (imperial ceremonies, proclaimed UK bank holidays, Singapore's Polling Day) and Japan's citizens' holidays have no key; select them with `kinds` or `dates`.

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

// A florist: closed on holidays, except the two equinox days (the middle of the higan weeks)
const florist = createCalendar({
  holidayProvider: jp,
  openRecurringRules: [
    { holiday: true, keys: ["vernal-equinox", "autumnal-equinox"], name: "彼岸は営業" },
  ],
});
florist.isBusinessDay("2026-03-20"); // true (Vernal Equinox Day)
florist.isBusinessDay("2026-05-04"); // false (Greenery Day)
jp.holidaysInYear(2020).find((h) => h.date === "2020-02-24")?.key; // "emperors-birthday" (a substitute holiday)
```

| Provider               | Keys                                                                                                                                                                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `jp`                   | `new-year`, `coming-of-age`, `national-foundation`, `emperors-birthday`, `vernal-equinox`, `showa`, `constitution-memorial`, `greenery`, `childrens`, `marine`, `mountain`, `respect-for-the-aged`, `autumnal-equinox`, `sports`, `culture`, `labor-thanksgiving` |
| `england` … (UK)       | `new-year`, `2nd-january`, `st-patricks`, `good-friday`, `easter-monday`, `early-may`, `spring`, `battle-of-the-boyne`, `summer`, `st-andrews`, `christmas`, `boxing-day`                                                                                         |
| `metropole` … (France) | `new-year`, `easter-monday`, `labour-day`, `victory-in-europe`, `ascension`, `pentecost-monday`, `bastille`, `assumption`, `all-saints`, `armistice`, `christmas`; Alsace-Moselle adds `good-friday`, `saint-stephens`                                            |
| `sg`                   | `new-year`, `chinese-new-year`, `good-friday`, `labour-day`, `hari-raya-puasa`, `vesak`, `hari-raya-haji`, `national-day`, `deepavali`, `christmas`                                                                                                               |

The types `KnownJpHolidayKey`, `KnownUkHolidayKey`, `KnownSgHolidayKey` and `KnownFrHolidayKey` list them for editor completion. Keys are derived once from the English name, spelled as the provider spells it (`labor-thanksgiving` in Japan, `labour-day` in Singapore), and never change afterwards. A provider you write can give its holidays keys too; the rule the bundled providers follow is in [Writing a holiday provider](./providers.md#writing-a-holiday-provider).

## Business-day calendars

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const shipping = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0], // Sunday (0 = Sunday … 6 = Saturday)
  closedAnnualDates: [{ from: "12-31", to: "01-03", name: "New Year closure" }],
  closedDates: [{ from: "2027-08-12", to: "2027-08-16", name: "Summer closure" }],
  openDates: ["2026-12-27"], // a specific open day
  holidayPolicy: "closed", // closed on holidays ("open": open / "ignore": not used)
});

shipping.isBusinessDay("2026-11-23"); // false (Labor Thanksgiving Day)
shipping.addBusinessDays("2026-12-30", 1); // "2027-01-04"
shipping.diffBusinessDays("2026-09-01", "2026-10-01"); // business days from (inclusive) to (exclusive)

// Orders before 14:00 ship today, later orders on the next business day
shipping.businessDayOnOrAfter(new Date(), { cutoff: "14:00" }); // the input must carry a time of day

shipping.dayInfoOn("2027-01-01");
// { date: "2027-01-01", weekday: 5, open: false, reason: "closed-annual", name: "New Year closure", holiday: {…}, optionPath: "closedAnnualDates[0]" }
shipping.daysBetween("2026-12-30", "2027-01-04").map((d) => d.open); // [true, false, false, false, false, true]
```

`cutoff` takes `"HH:mm"` or `"HH:mm:ss"`. The time of the input is taken to the minute (seconds are dropped) and compared at the start of that minute: with `cutoff: "14:00:30"`, an input at 14:00 is before the cutoff and an input at 14:01 is after it; with `"14:00"` or `"14:00:00"`, an input at 14:00 is after it.

`daysBetween(from, to)` returns `dayInfoOn` for every day in the period (both ends included). `businessDatesBetween` and `holidaysBetween` include both ends too; only `diffBusinessDays(from, to)` counts from `from` (inclusive) to `to` (exclusive), so that `diffBusinessDays(a, b) + diffBusinessDays(b, c)` equals `diffBusinessDays(a, c)` and, when `a` is a business day, `diffBusinessDays(a, addBusinessDays(a, n))` is `n` (the inverse of `addBusinessDays`). From a closed day, `addBusinessDays` counts the next business day as 1 (so `+0` and `+1` give the same day, as `n = 0` is `businessDayOnOrAfter`), while `diffBusinessDays` does not count the closed start, so the two differ by one there.

`createCalendar` and `createSchedule` validate the options when they are created, so the usual pattern is to create them once and reuse them. Creating is also cheap (well under a millisecond for a calendar or a schedule with Japanese holidays), so creating one per request is not a problem in practice.

An option written as `undefined` is the same as an option left out, at every level (the options, each rule, each specific or annual date, and the options of methods such as `dueDate`, and of `combineCalendars`), so options can be built with conditions such as `skipWeekdays: shop.skipsWeekend ? [0, 6] : undefined`. The one exception is `value` in a schedule: `value: undefined` is the value `undefined`. A key the library does not know is an error even when its value is `undefined` (below).

The library reads each key it knows once, with an ordinary read: a key on the prototype (a getter there too) or a key that is not enumerable takes effect like an own key. Any other own enumerable key is an error, and its value is not read: `invalid-option` in the options of a calendar or a schedule, the objects inside them and the options of `combineCalendars` and `createCalendarFromSchedule`; `invalid-argument` in the options of a method, of `withSubstituteDays` and the second argument of the diagnostics. A key written by mistake does not fail later, it gives another answer, so it stops here; remove your own keys (notes, IDs) before you pass options, and give each method its own options (do not pass the options of `dueDate` to `adjust`). A holiday provider, a calendar or a schedule passed as the options (`createCalendar(jp)`) is an `invalid-option`: pass the provider in `holidayProvider`. Arrays are read by their indexes once each (their own `Symbol.iterator` and methods are not used); an array whose `length` is not a non-negative integer, or longer than 3,287,182 elements, is an error of its place. In an environment where a key the library knows was added to `Object.prototype`, it takes effect as if written in every options object (the library does not guard against such changes to the built-in objects).

Each day is decided in this order of priority (top first).

1. `openDates` (specific open days)
2. `closedDates` (specific closed days)
3. `closedAnnualDates` (annual closures)
4. On a holiday of the providers (whatever the `holidayPolicy`, `"ignore"` included): `openRecurringRules` and `closedRecurringRules` rules with `holidayOverlapPolicy: "over-holiday"` (applied even on holidays), and holiday rules (`{ holiday: true }`)
5. Holidays (according to `holidayPolicy`; `"open"` makes them business days even on closed weekdays)
6. `openRecurringRules` and `closedRecurringRules` (the default `"under-holiday"`, and the days moved to by `"after-holiday"`)
7. `closedWeekdays` (closed weekdays)
8. Otherwise a business day

This order is fixed. Only the relation between a recurring rule and holidays can be chosen per rule with `holidayOverlapPolicy` (next section). On a day that is not a holiday of the providers, levels 4 and 6 are one level: every recurring rule is applied there, whatever its `holidayOverlapPolicy` (`openRecurringRules` first, each in array order).

## Recurring rules

Recurring closed and open days such as "closed on the 3rd Wednesday", "closed on the 2nd and 4th Saturdays", "closed every other Wednesday", "stocktaking on the last day of the month", "closed on Mondays (on the next non-holiday if Monday is a holiday)", "open on substitute holidays", "closed on the day after a holiday" or "late opening on the day before a holiday" go in `closedRecurringRules` and `openRecurringRules`.

```ts
const museum = createCalendar({
  holidayProvider: jp,
  holidayPolicy: "open", // open on holidays
  closedRecurringRules: [
    { weekday: 1, name: "Closed on Mondays", holidayOverlapPolicy: "after-holiday" }, // on a holiday, closed on the next non-holiday instead
    {
      weekday: 3,
      nth: 3,
      months: [2, 8],
      name: "Closed on the 3rd Wednesday in February and August",
    },
    { dayOfMonth: -1, name: "Stocktaking", holidayOverlapPolicy: "over-holiday" }, // closed even on holidays
    { dayAfterHoliday: true, name: "Closed on the day after a holiday" },
  ],
});

museum.isBusinessDay("2026-10-12"); // true (open on Monday, Sports Day)
museum.dayInfoOn("2026-10-13");
// { date: "2026-10-13", weekday: 2, open: false, reason: "closed-recurring",
//   name: "Closed on Mondays", shiftedFrom: "2026-10-12", optionPath: "closedRecurringRules[0]" }
museum.dayInfoOn("2026-02-12").name; // "Closed on the day after a holiday" (National Foundation Day is February 11)
museum.isBusinessDay("2026-05-07"); // false (the day after the May 3–6 run of holidays)
```

| Pattern                                                       | Meaning                                                                                                                                                                                  |
| ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{ weekday: 1 }`                                              | Every Monday                                                                                                                                                                             |
| `{ weekday: 3, nth: 3 }`                                      | The 3rd Wednesday. `nth` is 1–5 or -1 (last); an array such as `[2, 4]` gives several                                                                                                    |
| `{ weekday: 3, interval: 2, anchor: "2026-01-07" }`           | Every other Wednesday: the Wednesdays an even number of weeks from `anchor` (2 to 469,597 weeks; see below)                                                                              |
| `{ dayOfMonth: 20 }`                                          | The 20th of every month. `dayOfMonth` is 1–31 or -1 (last day); an array gives several                                                                                                   |
| `{ businessDayOfMonth: -1 }`                                  | The nth business day of the month (1–31, -1 the last, -2 the one before, …; an array gives several), counted without recurring rules (see below)                                         |
| `{ businessDayOfWeek: -1, weekStart: 1 }`                     | The nth business day of the week starting on `weekStart` (1–7, -1 the last, …; an array gives several), counted like `businessDayOfMonth` (see below)                                    |
| `{ holiday: true, kinds: ["substitute"] }`                    | Holidays, optionally narrowed to the given kinds (`Holiday.kind`) or keys (`keys`, `Holiday.key`); judged before `holidayPolicy` (see below)                                             |
| `{ dayAfterHoliday: true }`                                   | The day after a holiday: the first non-holiday after a holiday or a run of holidays (holidays of the provider only); `kinds`, `keys` and `skipWeekdays` narrow and extend it (see below) |
| `{ dayBeforeHoliday: true }`                                  | The day before a holiday: the non-holiday just before a holiday or a run of holidays (holidays of the provider only); `kinds`, `keys` and `skipWeekdays` as for the day after            |
| `{ cycle: 6, anchor: "2026-01-05", positions: [5, 6] }`       | A cycle of days: days 5 and 6 of every 6 days, counting `anchor` as day 1 (shift work such as four days on, two days off; see below)                                                     |
| `months: [8, 12]`                                             | Narrows any pattern to these months                                                                                                                                                      |
| `effectiveFrom: "2027-04-01"`, `effectiveTo: "…"`             | The period the rule is in effect (both ends included). Outside it, the rule is as if it were not written (see below)                                                                     |
| `holidayOverlapPolicy: "after-holiday", skipWeekdays: [0, 6]` | Moves the rule past the given weekdays as well as holidays: "June 15, or the next weekday when it falls on a weekend or holiday" (see below)                                             |

- **The nth weekday** is the nth occurrence of that weekday in the month (days 1–7 hold the 1st). It is not the weekday in the nth row of a printed calendar
- **Days that do not exist in a month** (`nth: 5` or `dayOfMonth: 31` in a month without one) do not match. Use `dayOfMonth: -1` for the last day
- **Every other week** (`interval: 2`) is not the same as the 1st and 3rd weekdays (`nth: [1, 3]`): a month with five Wednesdays shifts the latter by a week. `interval` is the number of weeks (an integer from 2 to 469,597; a longer one does not repeat within the dates 1000-01-01 to 9999-12-31) and `anchor` is a date on the same weekday that the cycle passes through; the rule matches that date and every `interval` weeks before and after it. Stores announce "every other Wednesday from January 7", so copy that date. To start at the anchor rather than also matching earlier dates, add `effectiveFrom`. `interval` cannot be combined with `nth`
- **Holiday rules** (`{ holiday: true }`) write exceptions to the default holiday handling: "open on holidays from April 2027" is `openRecurringRules: [{ holiday: true, effectiveFrom: "2027-04-01" }]` with `holidayPolicy: "closed"` kept for the past, "open on substitute holidays and citizens' holidays" is `openRecurringRules: [{ holiday: true, kinds: ["substitute", "citizens"] }]`, and "special hours on the May holidays" in a schedule is `recurringRules: [{ holiday: true, months: [5], value: … }]`. `kinds` narrows to those `Holiday.kind` values (see the provider's list; with `holidayProvider: jp` the editor completes them), `keys` to individual holidays by their `Holiday.key` ("open on the equinox days" is `{ holiday: true, keys: ["vernal-equinox", "autumnal-equinox"] }`; see [Holiday keys](#holiday-keys)), `weekdays` to those weekdays ("morning hours on a Saturday holiday" is `{ holiday: true, weekdays: [6], value: … }`), `months` to those months; omit them for all holidays. The rule is judged at the "over the holiday" step, before `holidayPolicy`, and also with `holidayPolicy: "ignore"`. Its days are holidays, so `holidayOverlapPolicy` cannot be set on it (`invalid-option`); `holiday` still shows the holiday
- **The day after a holiday** is never itself a holiday, so `holidayOverlapPolicy` cannot be set on such a rule (it is an `invalid-option`). "Holidays" are those of the holiday provider, not annual closures. A rule of this kind matches no day without a holiday provider. `weekdays` narrows it to those weekdays: a museum "closed on the day after a holiday, except when that day is a Saturday or Sunday" is `{ dayAfterHoliday: true, weekdays: [1, 2, 3, 4, 5] }` (opening the weekend with `openRecurringRules` instead would override every other weekend closure)
- **The nth business day of the month** (`{ businessDayOfMonth: n }`) writes "closed for stocktaking on the last business day of the month", "no appointments on the 1st and 5th business days of a quarter" or, in a schedule, "shorter hours on the last business day" as a rule, where `{ dayOfMonth: -1 }` (the calendar's last day) or `{ weekday: 5, nth: -1 }` (the last Friday) would be days off by several days. Business days are counted on the calendar's options **without its recurring rules**: specific dates, annual closures, holidays (as `holidayPolicy` treats them) and `closedWeekdays`, so a year-end closure such as `closedAnnualDates: [{ from: "12-31", to: "01-03" }]` makes December 30 the last business day of December 2026, and a Saturday 31st makes October 30. Recurring rules are left out of the count because the rule itself is one of them (counting them would make the definition circular), so a closed weekday written as `{ weekday: 0 }` in `closedRecurringRules` is still counted; write regular closed weekdays as `closedWeekdays`, and the diagnostics report such a setup as `counting-basis`. The methods `nthBusinessDayOfMonth` and `lastBusinessDayOfMonth` return the actual business days after all rules, so with `{ businessDayOfMonth: -1 }` closed, `lastBusinessDayOfMonth` is the day before. The rule matches no day in a month with fewer business days than `n` (`never-matches` for an `n` no month reaches). `holidayOverlapPolicy` is `"under-holiday"` by default or `"over-holiday"`; `"after-holiday"` is an `invalid-option`. With `holidayPolicy: "open"`, holidays are counted and an nth business day can be a holiday: by default the holiday step decides that day first (as for a weekday rule), so "closed on the first business day even when it is a holiday" is written with `holidayOverlapPolicy: "over-holiday"`, which does nothing (and is reported as `redundant`) when holidays are closed. In a schedule there is no notion of a business day, so the rule names the calendar to count on: `{ businessDayOfMonth: -1, calendar: branch, value: … }` (required, a calendar made by `createCalendar`, `combineCalendars` or `createCalendarFromSchedule`, same time zone as the schedule, counted on that calendar's actual business days; a copy such as `{ ...branch }`, another object of the same shape, a schedule, or a calendar of another copy of this library is an `invalid-option`; in a calendar, `calendar` is an `invalid-option`)
- **The nth business day of the week** (`{ businessDayOfWeek: n, weekStart }`) is the same rule for a week: "shipping stops for the weekly stocktaking on the last business day of the week" moves to Thursday when Friday is a holiday and to Monday when the year-end closure starts on Tuesday, which neither `{ weekday: 5 }` nor the rules around holidays can write. The week is the 7 days from `weekStart` (0 = Sunday … 6 = Saturday); it is required because the first day of the week differs between regions and trades. `n` is 1–7 or -1 to -7, and counting, `calendar` and `holidayOverlapPolicy` work exactly as for `businessDayOfMonth`; `months` narrows by the month of the matching day, so a week across two months is counted as one week

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const warehouse = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-29", to: "01-03", name: "Year-end closure" }],
  closedRecurringRules: [{ businessDayOfWeek: -1, weekStart: 1, name: "Weekly stocktaking" }],
});
warehouse.isBusinessDay("2026-10-30"); // false (Friday, the last business day of the week)
warehouse.isBusinessDay("2026-03-19"); // false (March 20, Friday, is the Vernal Equinox Day)
warehouse.isBusinessDay("2026-12-28"); // false (the year-end closure starts on the 29th)
```

- **Which settings a pattern accepts is checked by TypeScript** as well as at run time: the rules on holidays and around them take no `holidayOverlapPolicy`, a cycle and the nth business day of the month or week take `"under-holiday"` or `"over-holiday"` only, `skipWeekdays` is written only with `holidayOverlapPolicy: "after-holiday"` on a weekday or day-of-month rule, and the nth business day rules take `calendar` only in a schedule, where it is required
- **Skipping weekdays when moving a rule** (`skipWeekdays` with `holidayOverlapPolicy: "after-holiday"` on a weekday or day-of-month rule; on the day after or before a holiday it has its own meaning, below) adds weekdays to the days the rule moves past. Without it, a Monday rule can land on a Saturday after a run of holidays (and a Friday rule does so whenever Friday is a holiday), so "the next weekday" in the strict sense is `skipWeekdays: [6]` (`[0, 6]` to avoid Sundays too); and "the company anniversary on June 15, or the next business day when it falls on a weekend or holiday" cannot be written at all (a Saturday June 15 is already closed, and the rule does not move). With `skipWeekdays: [0, 6]`, a rule whose day is a holiday or one of those weekdays moves to the first later day that is neither; `shiftedFrom` is the original day, and the effective period is judged on the original day. The rule's own weekday cannot be in `skipWeekdays`
- **The day before a holiday** (`{ dayBeforeHoliday: true }`) is the mirror image: the day whose next day is a holiday and which is not a holiday itself, so before a run of holidays it is only the day before the run (in May 2026 it is Saturday May 2; May 4 and 5 are holidays themselves). The same rules apply (`weekdays`, `months`, effective periods, no `holidayOverlapPolicy`, no match without a provider). It writes "eve-of-holiday rates" in a schedule, "open until 2 a.m. on the day before a holiday" (`weekdays: [1, 2, 3, 4, 5]` keeps weekends as usual), or an earlier shipping cutoff on the day before a holiday (put the cutoff time in a schedule and pass `cutoffs.valueOn(date)` as `cutoff`)
- **Narrowing the day after or before a holiday** (`kinds`, `keys`): `{ dayBeforeHoliday: true, keys: ["chinese-new-year"] }` is the eve of Chinese New Year in Singapore, a date that moves every year. The filters are applied to the holiday next to the day (for the day before a holiday, the first holiday of the run), so before Golden Week `keys: ["childrens"]` does not match May 2 (the next day is Constitution Memorial Day). `{ dayAfterHoliday: true, kinds: ["substitute"] }` is the day after a substitute holiday
- **The last weekday before a holiday** (`skipWeekdays` on the day after or before a holiday): without it, the day before a Monday holiday is a Sunday, which is useless for most UK bank holidays and Japan's Monday holidays. With `skipWeekdays: [0, 6]`, the rule matches the day before (or after) a block of holidays and those weekdays that contains at least one holiday: the Friday before a Monday holiday, or the Tuesday after Good Friday to Easter Monday. An ordinary weekend without a holiday is not a block. `kinds` and `keys` then look at the holiday in the block closest to the day. Only the given weekdays are skipped, not the calendar's own closed days; every weekday cannot be skipped
- **A cycle of days** (`{ cycle, anchor, positions }`) writes rules that do not follow the week or the month: shift work such as four days on and two days off, or an inspection every 10 days. `cycle` is the length in days (2 to 3,287,182, the number of days from 1000-01-01 to 9999-12-31; a longer cycle does not repeat), `anchor` is day 1, and `positions` lists the days of the cycle the rule matches (1 to `cycle`, not all of them). Like `interval`, the rule also matches days before `anchor`; add `effectiveFrom` to start there. `holidayOverlapPolicy` is `"under-holiday"` by default or `"over-holiday"`; `"after-holiday"` is an `invalid-option`. Shift work usually runs regardless of holidays, so set `holidayPolicy: "ignore"` and `closedWeekdays: []`
- Among recurring rules, the one written first in the array wins, and `openRecurringRules` wins over `closedRecurringRules`. The day after Labor Thanksgiving Day on a Monday (2026-11-23) is both the day the Monday rule moves to and the day after a holiday; the rule written first decides, and `dayInfoOn` shows which
- The array order applies within a level of the priority list above: on a holiday, every `"over-holiday"` rule (level 4) comes before every `"under-holiday"` rule (level 6), even with `holidayPolicy: "ignore"`, whatever the order in the array

```ts
// A bank branch: no appointments on the last business day of the month; a company anniversary moved past weekends
const branch = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-31", to: "01-03" }],
  closedRecurringRules: [
    { businessDayOfMonth: -1, name: "No appointments on the last business day" },
    {
      dayOfMonth: 15,
      months: [6],
      name: "Company anniversary",
      holidayOverlapPolicy: "after-holiday",
      skipWeekdays: [0, 6],
    },
  ],
});
branch.isBusinessDay("2026-10-30"); // false (October 31 is a Saturday, so the 30th is the last business day)
branch.isBusinessDay("2026-12-30"); // false (closed from December 31, so the 30th is the last business day)
branch.lastBusinessDayOfMonth("2026-10"); // "2026-10-29" (the actual last business day, after the rule)
branch.dayInfoOn("2030-06-17").shiftedFrom; // "2030-06-15" (June 15, 2030 is a Saturday)

// A schedule counts on a calendar you name
const hours = createSchedule({
  holidayProvider: jp,
  weekdayValues: [null, "9-17", "9-17", "9-17", "9-17", "9-17", null],
  recurringRules: [
    { businessDayOfMonth: -1, calendar: branch, value: "9-15", name: "Closing work" },
  ],
});
hours.valueOn("2026-10-29"); // "9-15" (the branch's last business day of October)
```

```ts
// A production line on four days on, two days off
const lineA = createCalendar({
  holidayProvider: jp,
  holidayPolicy: "ignore", // the shifts run regardless of holidays
  closedWeekdays: [],
  closedRecurringRules: [{ cycle: 6, anchor: "2026-01-05", positions: [5, 6], name: "Team A off" }],
});
lineA.isBusinessDay("2026-01-09"); // false (day 5 of the cycle)
lineA.addBusinessDays("2026-01-08", 1); // "2026-01-11"

// An earlier cutoff on the last weekday before a bank holiday
const cutoffs = createSchedule({
  holidayProvider: england,
  weekdayValues: [null, "16:00", "16:00", "16:00", "16:00", "16:00", null],
  recurringRules: [{ dayBeforeHoliday: true, skipWeekdays: [0, 6], value: "12:00" }],
});
cutoffs.valueOn("2026-05-22"); // "12:00" (the Friday before the Spring bank holiday on May 25)
cutoffs.valueOn("2026-05-15"); // "16:00"
```

**Effective periods** (`effectiveFrom`, `effectiveTo`) let one calendar represent a change of rules and still reproduce past dates. They go on recurring rules and on annual closures (`closedAnnualDates` in object form).

```ts
const shop = createCalendar({
  holidayProvider: jp,
  closedRecurringRules: [
    { weekday: 1, name: "Closed on Mondays", effectiveTo: "2027-03-31" },
    { weekday: 2, name: "Closed on Tuesdays", effectiveFrom: "2027-04-01" },
    { weekday: 3, interval: 2, anchor: "2026-01-07", name: "Closed every other Wednesday" },
  ],
  closedAnnualDates: [
    { from: "08-13", to: "08-16", name: "Summer closure", effectiveTo: "2026-12-31" },
  ],
});

shop.isBusinessDay("2027-03-29"); // false (Monday, before the change)
shop.isBusinessDay("2027-04-06"); // false (Tuesday, after the change)
shop.addBusinessDays("2027-03-30", 3); // "2027-04-03" (counts across the change; March 31 is an every-other-week Wednesday)
shop.isBusinessDay("2027-08-13"); // true (the summer closure ended in 2026)
```

- Outside its period a rule is simply not applied; the order of priority does not change. A rule with only `effectiveFrom` or only `effectiveTo` is open-ended on the other side
- An `"after-holiday"` rule is judged by the date it would originally apply to: if that date is within the period, the rule is moved to the next non-holiday even when that day is outside the period
- Changing the closed weekday is written as two weekly rules with periods, as above, rather than with `closedWeekdays` (which has no period)

**What happens on a holiday** (`holidayOverlapPolicy`) is chosen per rule.

| Value                       | Meaning                                                                   | How a store would announce it                           |
| --------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------- |
| `"under-holiday"` (default) | Under the holiday: follows the holiday handling (`holidayPolicy`)         | "Closed on the 3rd Wednesday (open if it is a holiday)" |
| `"over-holiday"`            | Over the holiday: applies even on holidays                                | "Closed on the 3rd Wednesday (holidays included)"       |
| `"after-holiday"`           | After the holiday: not applied on holidays, moved to the next non-holiday | "Closed on Mondays (the next non-holiday if a holiday)" |

- With `holidayPolicy: "ignore"` (holidays not used), `"under-holiday"` rules also apply on holidays
- The day an `"after-holiday"` rule moves to is the first non-holiday on or after that day, a Saturday included (add `skipWeekdays` to move past weekends too). After a run of holidays (such as Golden Week) it is the day after the run. Specific open or closed days and annual closures on that day take priority. `dayInfoOn()` for a moved day includes the original date as `shiftedFrom`
- The "holidays" used for moving are only those of the holiday provider (such as `jp`), not annual closures
- `dayInfoOn()` for a day decided by `openDates`, `closedDates`, `closedAnnualDates`, `openRecurringRules` or `closedRecurringRules` (including the day a rule moved to) includes `optionPath`, the position of that rule in the options in the same form as the diagnostics' `path` (such as `"closedRecurringRules[0]"`), so rules with the same `name` can be told apart. Days decided by holidays or `closedWeekdays` have no `optionPath`

In a schedule, the same patterns with a `value` go in `recurringRules`.

```ts
const hours = createSchedule<Hours>({
  holidayProvider: jp,
  weekdayValues: [sunday, weekday, weekday, weekday, weekday, weekday, weekday],
  recurringRules: [
    { weekday: 1, value: null, name: "Closed on Mondays", holidayOverlapPolicy: "after-holiday" },
    { dayOfMonth: -1, value: { open: "10:00", close: "17:00" }, name: "Short hours at month end" },
    {
      dayBeforeHoliday: true,
      value: { open: "10:00", close: "23:00" },
      name: "Late on the eve of a holiday",
    },
  ],
});
hours.valueOn("2026-05-02"); // { open: "10:00", close: "23:00" } (the day before the May 3–6 holidays)
hours.dayInfoOn("2026-05-04").reason; // "weekday" (a holiday in the run is not the day before a holiday)
```

## Combining calendars

`combineCalendars` makes one calendar out of several: the days on which **all** of them are open (`open: "all"`), or on which **any** of them is open (`"any"`). The result is an ordinary calendar, so business-day arithmetic, `adjust`, `dueDate` and the rest work on the combination. Pass two or more distinct calendars made by `createCalendar`, `combineCalendars` or `createCalendarFromSchedule`: a single calendar, the same calendar twice, a copy such as `{ ...calendar }`, another object of the same shape, a schedule, or a calendar of another copy of this library (two versions of it in the dependency tree, or its entry points bundled separately) is an `invalid-argument` (when you build the array, remove duplicates first, for example with `[...new Set(calendars)]`, and then handle the case of one element separately).

```ts
import { combineCalendars, createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const company = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-29", to: "01-03", name: "New Year closure" }],
});
const bank = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-31", to: "01-03", name: "Bank holiday period" }],
});

// A remittance is processed only on days when both the company and the bank are open
const remittance = combineCalendars([company, bank], { open: "all" });
remittance.addBusinessDays("2026-12-28", 2); // "2027-01-05"
remittance.dayInfoOn("2026-12-29");
// { date: "2026-12-29", weekday: 2, open: false, reason: "closed-annual", name: "New Year closure", optionPath: "closedAnnualDates[0]", decidedBy: 0, decidedByPath: [0] }

// Any of several stores is open
const anyStore = combineCalendars([company, bank], { open: "any" });
anyStore.isBusinessDay("2026-12-29"); // true
```

- `dayInfoOn` reports `reason`, `name`, `shiftedFrom` and `optionPath` from the first calendar whose result equals the combined result, and the index of that calendar in `decidedBy` (`optionPath` is a position in that calendar's options). With `"all"`, a closed day is explained by the first calendar that is closed, and an open day by calendar 0 (all are open). With `"any"` it is the other way round
- `decidedByPath` is the list of indexes down to the calendar that decided, outermost first, so that `optionPath` can be traced from the result alone when combined calendars are combined again: `[0]` for a plain combination (the same as `decidedBy`), `[0, 1]` for calendar 1 inside calendar 0. `decidedBy` stays the outer index
- `holiday`, `isHoliday`, `holidaysInYear` and so on ask every calendar and, for each date, take the holiday of the earlier calendar (within a calendar, of its earlier provider). A wrapped provider (such as `jp` with some kinds filtered out) is a different provider from the one it wraps, so combining a calendar with a wrapped `jp` and one with `jp` itself keeps the business-day results but still shows the filtered-out holidays in `holiday`. Each calendar applies its own policies, so a combined calendar throws only on a day when one of its calendars throws. `outOfRangePolicy` and `unconfirmedHolidayPolicy` of a combined calendar are a summary: `"throw"` if any calendar throws.
- All calendars must share a time zone (`time-zone-conflict` otherwise). Aliases of one time zone such as `"UTC"` and `"Etc/UTC"` are the same time zone on a runtime with Temporal, and can conflict on a runtime without it (see [Date and date-time inputs](#date-and-date-time-inputs)); writing the same spelling in every calendar works everywhere. The time zone of each calendar is the one it was made with, already in the form Intl returns, and is returned in that form. Passing fewer than two calendars, or the same calendar twice, is an `invalid-argument`. `searchDayLimit` (default 3660) can be given in the options
- A combined calendar can be combined again. Option diagnostics work on options, not on calendars, so diagnose each calendar's options separately

Combining options instead would not work: a specific open day (`openDates`) in one set of options would override closures in the other, and wrapping one calendar as a holiday provider of the other would turn its closures into "holidays" (`isHoliday` would be true, and `holidayPolicy: "open"` would open on them).

## Common recipes

**Treat citizens' holidays (days between two holidays) as business days**: make a provider from `jp` that filters by kind.

```ts
import { jp } from "bizdays-toolkit/jp";
import { createHolidayProvider } from "bizdays-toolkit/provider";

const jpWithoutCitizensHoliday = createHolidayProvider({
  ...jp,
  holidaysInYear: (year) => jp.holidaysInYear(year).filter((h) => h.kind !== "citizens"),
});
const calendar = createCalendar({
  holidayProvider: jpWithoutCitizensHoliday,
  closedWeekdays: [0, 6],
});
```

**Split special days kept in one list**: dates (`"YYYY-MM-DD"`) go in `dates` and annual dates (`"MM-DD"`) in `annualDates`.

```ts
type Hours = { open: string; close: string } | null;
const regular: Hours = { open: "10:00", close: "19:00" };
const specialDays: { date: string; value: Hours }[] = [
  { date: "2026-12-31", value: { open: "10:00", close: "17:00" } },
  { date: "01-01", value: null },
];
const special = createSchedule<Hours>({
  weekdayValues: [regular, regular, regular, regular, regular, regular, regular],
  dates: specialDays.filter((d) => d.date.length === 10),
  annualDates: specialDays.filter((d) => d.date.length === 5),
});
special.valueOn("2027-01-01"); // null
```

**Which business day of the month a date is**: count the business days from the first of the month up to (and excluding) the date, then add one. `diffBusinessDays` excludes `to`, so the date itself is the `+ 1`. This is the inverse of `nthBusinessDayOfMonth`.

```ts
import { monthOf } from "bizdays-toolkit";

const calendar = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
const businessDayIndex = (date: string): number =>
  calendar.isBusinessDay(date) ? calendar.diffBusinessDays(`${monthOf(date)}-01`, date) + 1 : 0;
businessDayIndex("2026-10-07"); // 5 (the 5th business day of October)
businessDayIndex("2026-10-03"); // 0 (Saturday: not a business day)
calendar.nthBusinessDayOfMonth("2026-10", 5); // "2026-10-07"
```

**The next closed day and why**: `nextClosedDay` and `previousClosedDay` return the next or previous day that is not a business day (they search up to `searchDayLimit` days, and throw a `RangeError` with code `no-closed-day` if there is none), and `dayInfoOn` tells why the day is closed.

```ts
const calendar = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
calendar.nextClosedDay("2026-10-05"); // "2026-10-10"
calendar.dayInfoOn(calendar.nextClosedDay("2026-10-05")).reason; // "closed-weekday"
calendar.dayInfoOn(calendar.nextClosedDay("2026-10-11")).reason; // "holiday" (Sports Day, October 12)
calendar.previousClosedDay("2026-10-13"); // "2026-10-12"
```

**Business days of Japanese banks**: banks are closed on weekends, holidays and December 31 to January 3, so a bank calendar is three lines. Combine it with your own calendar for a remittance date (see "Combining calendars").

```ts
const bank = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-31", to: "01-03", name: "Bank holiday period" }],
});
bank.isBusinessDay("2026-12-30"); // true
bank.nextBusinessDay("2026-12-30"); // "2027-01-04"
```

**Build per-store calendars from shared options**: options are plain objects, so spread and extend them.

```ts
const base = {
  holidayProvider: jp,
  closedWeekdays: [0],
  closedAnnualDates: [{ from: "12-31", to: "01-03" }],
} as const;
const shibuya = createCalendar({ ...base, openDates: ["2026-12-27"] });
const yokohama = createCalendar({ ...base, closedRecurringRules: [{ weekday: 3, nth: 3 }] });
```

## Month-based due dates and date adjustment

Dates that fall on closed days are adjusted to business days with the convention you choose. The nth business day of a month and due dates such as "the nth of every month (next business day if closed)" are also available.

```ts
import { closingMonth, createCalendar, monthOf } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const calendar = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  closedAnnualDates: [{ from: "12-31", to: "01-03", name: "New Year closure" }],
});

calendar.adjust("2026-10-31", { convention: "following" }); // "2026-11-02" (Oct 31 is a Saturday)
calendar.adjust("2026-10-31", { convention: "modified-following" }); // "2026-10-30" (the month would change, so backwards)

calendar.firstBusinessDayOfMonth("2027-01"); // "2027-01-04"
calendar.lastBusinessDayOfMonth("2026-12"); // "2026-12-30"
calendar.nthBusinessDayOfMonth("2026-10", 5); // "2026-10-07" (-1 is the last, -2 the second to last)

// Paid on the 10th of every month (next business day if closed)
calendar.dueDate("2026-10", { dayOfMonth: 10, convention: "following" }); // "2026-10-13" (Oct 12 is Sports Day)

// Closing on the 20th, paid at the end of the next month (previous business day if closed)
const billing = closingMonth("2026-10-21", 20); // "2026-11" (Oct 21 to Nov 20 belongs to November)
calendar.dueDate(monthOf(billing, 1), { dayOfMonth: -1, convention: "preceding" }); // "2026-12-30"
```

**Adjustment conventions** (`convention`, required)

| Convention             | On a closed day                                                      |
| ---------------------- | -------------------------------------------------------------------- |
| `"following"`          | The next business day                                                |
| `"preceding"`          | The previous business day                                            |
| `"modified-following"` | The next business day, or the previous one if the month would change |
| `"modified-preceding"` | The previous business day, or the next one if the month would change |

- On a business day, every convention returns the same day
- Whether the month changes is judged against **the month of the date before adjustment**. For `dueDate` it is the date after mapping to the last day of the month (for example, payment on the 31st in February uses the last day of February, and `"modified-following"` adjusts within February)
- With `modified-…`, if the month has no business day in the opposite direction either (the whole month is closed), the date is adjusted in the original direction even though the month changes
- With `modified-…`, a business day found within the month in the opposite direction is returned only within `searchDayLimit` days (counting the day adjusted as the first); a farther one throws `no-business-day` (the message ends with "in its month")
- There is no "nearest business day" (nearest), because the tie-breaking rule for equal distances differs by industry

**Month helpers** (root functions; business days are not considered)

- `monthOf(input, offset?)`: the month `offset` months after (before, if negative) a date or a month `"YYYY-MM"`
- `closingMonth(date, closingDayOfMonth)`: the month a date belongs to when months are closed on `closingDayOfMonth` (1–31, `-1` for the last day). The day after a closing day up to the next closing day belongs to the month of the next closing day. If the closing day does not exist in a month (closing on the 31st in February), the last day is used
- `closingPeriod(input, closingDayOfMonth)`: the inverse: the period `{ from, to }` (both ends included) that belongs to the month, from the day after the previous closing day to the closing day. Given a date, the period that date belongs to. The result has the shape of a date range, so it can go straight into `closedDates` or `businessDatesBetween`

```ts
closingPeriod("2026-11", 20); // { from: "2026-10-21", to: "2026-11-20" }
closingPeriod("2026-03", 31); // { from: "2026-03-01", to: "2026-03-31" } (closing on the 31st in February means the 28th)
const { from, to } = closingPeriod("2026-11-05", 20); // the period "2026-11-05" belongs to
const office = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
office.businessDatesBetween(from, to).length; // 22 (business days in the November period)
```

**Closing days that move to a business day**: when the contract says "closed on the 20th, or the previous business day if the 20th is not one", use the calendar's `closingMonth(date, closingDayOfMonth, { convention })` and `closingPeriod(input, closingDayOfMonth, { convention })`. Each month's closing day (the last day when it does not exist) is adjusted with the `convention` of `adjust` (required, no default), and a date belongs to the first month whose adjusted closing day is on or after it. The root functions keep closing on calendar days.

```ts
const office = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
// September 20, 2026 is a Sunday: with "preceding" the September closing day is Friday the 18th
office.closingMonth("2026-09-19", 20, { convention: "preceding" }); // "2026-10" (the 19th is after the September closing)
closingMonth("2026-09-19", 20); // "2026-09" (closing on calendar days)
office.closingPeriod("2026-10", 20, { convention: "preceding" }); // { from: "2026-09-19", to: "2026-10-20" }
```

A month whose adjusted closing day is the same day as the previous month's (a long closure for renovation that spans two closing days, say) has no period of its own: `closingMonth` never returns that month, and `closingPeriod` for that month throws `no-business-day`. The days up to that closing day belong to an earlier month and the days after it to a later month. With `"preceding"` the two closing days move back to before the closure, so the days of the closure belong to a later month; with `"following"` they move past the closure, so the earlier month's period becomes longer. (`"modified-preceding"` and `"modified-following"` move a closing day out of its month only when the month has no business day, and then in the direction of the convention without `modified-`.) `closingMonth(date, …)` tells the month of a day.

The `dayOfMonth` of `dueDate` also maps days that do not exist in a month (such as February 30) to the last day. Recurring rules (`{ dayOfMonth: 31 }`) and annual dates do not match such days, so they behave differently: a due date must always fall somewhere in its month. An annual date that exists in no year (such as `"11-31"`) throws `invalid-annual-date` when the calendar or schedule is created, and `"02-29"` matches only in leap years: it is not moved to February 28 or March 1 in other years, and in those years a range ending on it covers only the days between (`{ from: "02-20", to: "02-29" }` ends on February 28).

## Day-by-day values (e.g. store hours)

`createSchedule` returns any value per day from weekday, holiday and specific-date rules. The value type is up to you, so it also fits booking slots, delivery fee classes and more.

```ts
import { createSchedule } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

type Hours = { open: string; close: string } | null; // null means closed
const weekday = { open: "10:00", close: "21:00" };
const sunday = { open: "10:00", close: "19:00" };

const storeHours = createSchedule<Hours>({
  holidayProvider: jp,
  weekdayValues: [sunday, weekday, null, weekday, weekday, weekday, weekday], // [Sun, Mon, …, Sat]; closed on Tuesdays
  holidayPolicy: { sameAs: 0 }, // Sunday hours on holidays ("ignore": by weekday / { value: … }: a fixed value)
  annualDates: [{ date: "01-01", value: null, name: "Closed on New Year's Day" }], // annual dates (ranges too)
  dates: [{ date: "2026-12-31", value: { open: "10:00", close: "17:00" }, name: "New Year's Eve" }],
});

storeHours.valueOn("2026-11-03"); // { open: "10:00", close: "19:00" } (Culture Day uses Sunday hours)
storeHours.dayInfoOn("2027-01-01");
// { date: "2027-01-01", weekday: 5, value: null, reason: "annual", name: "Closed on New Year's Day", holiday: {…}, optionPath: "annualDates[0]" }

// Holidays in a period with their hours: filter daysBetween by holiday
storeHours
  .daysBetween("2026-11-01", "2026-11-30")
  .filter((d) => d.holiday)
  .map((d) => d.date); // ["2026-11-03", "2026-11-23"]

// Holidays not overridden by specific or annual dates (New Year's Day is closed by the annual rule)
storeHours
  .daysBetween("2026-12-28", "2027-01-11")
  .filter((d) => d.holiday && d.reason !== "date" && d.reason !== "annual")
  .map((d) => d.date); // ["2027-01-11"]
```

`holidayPolicy` defaults to `"ignore"`: with a holiday provider but no `holidayPolicy`, holidays do not affect the values (a holiday gets its weekday's value). This differs from a business-day calendar, where holidays are closed by default, so write `holidayPolicy` when holidays should have their own value. The diagnostics report a schedule with a holiday provider, no `holidayPolicy` and no rule that uses holidays as `holidays-ignored` (`info`); write `holidayPolicy: "ignore"` to keep the behaviour without the item.

`reason` is the rule that decided the value, and `optionPath` (for `dates`, `annualDates` and `recurringRules`) its position in the options. With `holidayPolicy: "ignore"` (holidays follow the weekday rule), a holiday has `reason: "weekday"`, so check `holiday` to know whether a day is a holiday. Filtering by `holiday` alone also keeps holidays whose value is set by `dates` or `annualDates` (such as special hours on New Year's Day). To list only holidays that follow the holiday handling, also exclude `reason` `"date"` and `"annual"`, as in the last example: `holiday` tells whether the day is a holiday, and `reason` tells which rule decided the value.

Values are decided in the order `dates` (specific dates and ranges) → `annualDates` (annual dates and ranges) → `recurringRules` (`"over-holiday"`; only on a holiday of the providers, whatever the `holidayPolicy`) → holidays → `recurringRules` (default and moved days; on a day that is not a holiday of the providers, every rule in array order) → `weekdayValues` (weekday). When rules of the same type overlap, the one written first in the array wins.

Checking a time range such as "is the store open now" is left to your app, because industries differ (opening past midnight, breaks and so on). With `civilOf` you get the civil date and time in the time zone, and the check is short.

```ts
const { date, time } = storeHours.civilOf(new Date()); // { date: "2026-10-14", time: "16:30" } (Japan time)
const hours = storeHours.valueOn(date);
const isOpen = hours !== null && hours.open <= time && time < hours.close;
```

For inputs that always carry a time (a `Date`, Temporal `Instant`, `ZonedDateTime` or `PlainDateTime`, or a `"YYYY-MM-DDTHH:mm"` string), `time` is typed as `string`, so no `null` check is needed. `civilOf` is also on business-day calendars, and the same conversion is available as `toDateTimeParts(input, timeZone)` in the root.

## A business-day calendar from a schedule

When the schedule (store hours, say) is the real configuration, `createCalendarFromSchedule(schedule, isOpen)` makes a business-day calendar from it, so you do not write a second set of rules to keep in sync. `isOpen` decides from the value alone whether the day is a business day; the result is an ordinary calendar with business-day arithmetic, `adjust`, `dueDate` and the rest.

```ts
import { createCalendarFromSchedule } from "bizdays-toolkit";

const hours = createSchedule<Hours>({
  holidayProvider: jp,
  weekdayValues: [
    null,
    weekday,
    weekday,
    weekday,
    weekday,
    weekday,
    { open: "10:00", close: "17:00" },
  ],
  holidayPolicy: { sameAs: 0 },
  annualDates: [
    { from: "12-31", to: "01-03", value: null, name: "New Year closure" },
    { date: "01-04", value: { open: "11:00", close: "15:00" }, name: "First day of the year" },
  ],
});
const calendar = createCalendarFromSchedule(hours, (v) => v !== null);
calendar.addBusinessDays("2026-12-29", 2); // "2027-01-04"
calendar.dayInfoOn("2027-01-04");
// { date: "2027-01-04", weekday: 1, open: true, reason: "open-annual", name: "First day of the year", optionPath: "annualDates[1]" }
```

- `isOpen` must be a pure function of the value: it receives only the value (not the date), and the calendar calls it repeatedly while searching for business days, so a function that looks at the date, the time or outside state would make the result change from call to call. Conditions that depend on the date belong in the schedule's rules (`dates`, `recurringRules`)
- `isOpen` must return a boolean. Returning anything else, such as `1` or `"open"`, throws a `RangeError` with code `invalid-argument`: when the calendar is created (it calls `isOpen` with the weekday values and the holiday value of `holidayPolicy: { value }`) or when a day with another value is evaluated
- `dayInfoOn` maps the schedule's `reason` to the calendar's: `date` → `"open-date"`/`"closed-date"`, `annual` → `"open-annual"`/`"closed-annual"`, `recurring` → `"open-recurring"`/`"closed-recurring"`, `holiday` → `"holiday"` (whether or not the holiday is open, as with `holidayPolicy: "open"`), `weekday` → `"open-weekday"`/`"closed-weekday"`. `"open-annual"` exists only for calendars made this way, since `closedAnnualDates` of `createCalendar` only closes. `name`, `holiday`, `shiftedFrom` and `optionPath` are the schedule's
- Holidays, the time zone and `outOfRangePolicy` are the schedule's. Diagnose the schedule's options with `diagnoseSchedule`; the calendar itself is not diagnosed. `searchDayLimit` (default 3660) can be given in the options
- Use `createCalendar` when you only need open or closed; use this when you have a schedule anyway

## Date and date-time inputs

Every method accepts the following inputs. Returned dates are always `"YYYY-MM-DD"` strings.

| Input                                                | Treated as                                                        |
| ---------------------------------------------------- | ----------------------------------------------------------------- |
| `"2026-11-23"`                                       | A civil date                                                      |
| `"2026-11-23T10:00"`                                 | A date and time in the calendar's time zone (wall clock)          |
| `"2026-11-22T15:30:00Z"`, `"2026-11-23T00:30+09:00"` | An instant, converted to a civil date in the calendar's time zone |
| `Date`                                               | An instant                                                        |
| Temporal `PlainDate`, `PlainDateTime`                | A civil date or date and time (no dependency on Temporal)         |
| Temporal `Instant`, `ZonedDateTime`                  | An instant                                                        |

The offset of a date-time string is `Z` (or `z`), ±HH:MM or ±HHMM; ±HH is an `invalid-time` (the `timeZone` option accepts it). The separator between the date and the time is `T` or `t` (ISO 8601 and RFC 3339). The `DateTimeInput` type describes only the upper-case `T`, so with a lower-case `t` the `time` returned by `civilOf` is typed `string | null`. A space (`"2026-11-23 10:00"`) is an `invalid-time` error. Temporal objects are recognized by their shape, so the package does not depend on Temporal. An object given as a date may have only `year`, `month`, `day`, `hour`, `minute`, `calendarId` and `epochMilliseconds`, and the parts below the minute (`second`, `millisecond`, `microsecond`, `nanosecond`), which are dropped; any other own key (such as `timeZone`) is an `invalid-input` (Temporal objects have no own keys). With `hour` or `minute` alone, the other is 0. CI also checks real Temporal objects in the runtimes that provide Temporal (the CI log shows whether each runtime had it).

The calendar's time zone is the `timeZone` option, then the holiday provider's time zone, then `"UTC"`. `calendar.timeZone` (and `schedule.timeZone`) returns the name that the runtime's `Intl` reports for that time zone, which can differ from the spelling you wrote and from one runtime to another: `"Asia/Kolkata"` is returned as `"Asia/Calcutta"` on Node.js and as `"Asia/Kolkata"` on Bun. Whether two time zones are the same (the calendars of a combination, the holiday providers of one set of options, and a schedule and the counting calendar of its nth-business-day rule) is decided as follows. The same name is the same time zone. Different names are compared with the runtime's `Temporal` when it has one, so aliases of one time zone (`"UTC"` and `"Etc/UTC"`, `"Asia/Kolkata"` and `"Asia/Calcutta"`, `"Japan"` and `"Asia/Tokyo"`) are the same time zone on every runtime with Temporal. On a runtime without Temporal, different names are different time zones, so aliases are the same only where `Intl` turns them into one name (Node.js and Cloudflare Workers do; Safari without Temporal does not, and aliases are a `time-zone-conflict` there). Writing the same spelling wherever time zones must match works on every runtime (for a calendar combined with one that uses `jp`, the provider's own `"Asia/Tokyo"`). The name `timeZone` returns is for display, not for comparing time zones. An offset from UTC (`"+09:00"`, `"+0900"` or `"+09"`) is also accepted as a time zone and is returned as `"+09:00"`; other forms such as `"UTC+9"` are an `invalid-time-zone`, and an offset and a named time zone are different time zones (`"+09:00"` and `"Asia/Tokyo"` are a `time-zone-conflict`).

**From a civil date and time to an instant**: `toInstant(date, time, timeZone)` and `calendar.instantOf(date, time)` (also on schedules) go the other way from `civilOf`: a civil date `"YYYY-MM-DD"` and a time `"HH:mm"` or `"HH:mm:ss"` become a `Date` for that instant in the time zone. Only a date string is accepted (a `Date` would be ambiguous about which day it means), and the result is a `Date`, which is one line from an ISO string (`.toISOString()`) or a Temporal `Instant` (`Temporal.Instant.fromEpochMilliseconds(d.getTime())`). The offset from UTC is used to the minute: in a time zone and period whose offset is not a whole number of minutes (local mean time before standard time was adopted, or Liberia until 1972), the result can be up to 59 seconds off, and a time with seconds may not come back to the same minute through `civilOf`.

```ts
import { toInstant } from "bizdays-toolkit";

toInstant("2026-11-23", "10:00", "Asia/Tokyo").toISOString(); // "2026-11-23T01:00:00.000Z"
const store = createCalendar({ holidayProvider: jp, closedWeekdays: [0] });
const opensAt = store.instantOf(store.nextBusinessDay(store.today()), "10:00"); // the next opening, as a Date
```

Around daylight-saving changes the result follows Temporal's default (`disambiguation: "compatible"`): a time that does not exist (in the UK, 01:00–01:59 on the last Sunday of March) is moved forward by the length of the gap, and a time that occurs twice (01:00–01:59 on the last Sunday of October) is the earlier one.

```ts
import { england } from "bizdays-toolkit/uk";

const uk = createCalendar({ holidayProvider: england });
uk.instantOf("2026-03-29", "01:30").toISOString(); // "2026-03-29T01:30:00.000Z" (02:30 BST; 01:30 does not exist)
uk.instantOf("2026-10-25", "01:30").toISOString(); // "2026-10-25T00:30:00.000Z" (the first 01:30, still BST)
```

**Checking that an input is a date string**: `isValidDate(input)` returns `true` when `input` is a date string (`"YYYY-MM-DD"`, an existing day in the years 1000 to 9999). Any other value (a `Date`, a date-time string, a number, a day that does not exist) gives `false`; it throws nothing of its own (an error of the runtime, such as a stack overflow when the caller's stack is already deep, passes through). Use it to check a value from a form or stored data before passing it to the date-only functions such as `addDays`.

```ts
import { isValidDate } from "bizdays-toolkit";

isValidDate("2026-02-28"); // true
isValidDate("2026-02-30"); // false (the day does not exist)
isValidDate("2026-02-28T09:00"); // false (a date-time string)
isValidDate(new Date()); // false
```

## Outside the supported years

Evaluating a date outside the holiday provider's supported years (1955–2099 for Japan, 1974–2099 for the UK, 2000–2099 for France, 2020–2027 for Singapore) throws a `RangeError`. To treat such dates as having no holidays, set `outOfRangePolicy: "ignore"`. Dates themselves are limited to the years 1000–9999: a calculation that leaves them (such as `addDays("9999-12-31", 1)` or a search past them) throws `out-of-range` even with `outOfRangePolicy: "ignore"`, and so do an instant (a `Date` or a Temporal `Instant`) outside those years and a year outside them passed to `holidaysInYear`, with or without a holiday provider. Evaluating a day inside those years also throws `out-of-range` when the evaluation needs a day outside them: the neighbouring day of `dayAfterHoliday`, `dayBeforeHoliday` and `skipWeekdays`, the days an `"after-holiday"` rule looks back on, the week of `businessDayOfWeek`, and the start of a closing period, near 1000-01-01 and 9999-12-31. This holds without a holiday provider and with `outOfRangePolicy: "ignore"` too, because the days outside do not exist as dates (they do not merely have no holidays). The option diagnostics do not throw for these days and return no `error` for options that can be created. The rules that look at a neighbouring day (`dayAfterHoliday`, `dayBeforeHoliday`, `skipWeekdays` and the days an `"after-holiday"` rule looks back on) also throw when that day is outside the supported years, and so does the nth business day of the week (`businessDayOfWeek`) when its week runs past them, since the result would depend on unknown holidays (with Singapore's provider, the last December 31 with a rule on the day before New Year's Day, and the last week of December of the last supported year and the first week of 2020 with a `businessDayOfWeek` rule, for example). A schedule's nth-business-day rule throws in a month outside the supported years of its counting calendar (`calendar`), because that calendar throws (it follows the counting calendar's `outOfRangePolicy`). With `"ignore"`, days outside the supported years have no holidays. The option diagnostics evaluate days outside the supported years with the options' own `outOfRangePolicy`: with `"ignore"`, those days have no holidays; with `"throw"`, an evaluation that looks at such a day throws `out-of-range` as it does for you, and the diagnostics treat that day as a day they cannot judge. Only a few checks (such as whether a rule tied to holidays can ever match) treat days outside as having no holidays. However, on a day where the counting calendar of a schedule's nth-business-day rule throws (for a monthly rule, the days of that month; for an nth business day of the week, the seven days of a week that touches that month; whatever it throws), the diagnostics cannot judge the rules and report nothing about how the rules relate (such as `redundant`) for the rules whose effective period contains that day. This is on the safe side, so a diagnostic that would be certain may also be left out (for example, a rule for the nth business day of the week whose first or last week reaches into a month outside the supported years is left out unless its effective period stops before that week)

## Unconfirmed holidays

Years after the provider's `confirmedThrough` may contain predicted holidays (`confirmed: false`): the Japanese equinox days, whose dates are published in the Official Gazette every February for the next year, and UK bank holidays after the last year GOV.UK has published. By default the predictions are used. With `unconfirmedHolidayPolicy: "throw"` (next to `outOfRangePolicy`, on calendars and schedules), any evaluation that looks up an unconfirmed holiday throws a `RangeError` with `code: "unconfirmed-holiday"`, so that a result which would depend on a prediction, such as a due date in a five-year repayment schedule or a date written into a contract, is never produced silently. "Any evaluation" includes the days a search passes through (`addBusinessDays`, `adjust`, `dueDate`, `closingMonth` and so on) and the days a `dayAfterHoliday` or `dayBeforeHoliday` rule looks at (the neighbouring day, or with `skipWeekdays` the days from there across the skipped weekdays up to the nearest holiday), and all the days of the month for an nth-business-day rule (`businessDayOfMonth`; for `businessDayOfWeek`, the months the days of the week belong to) when the count depends on holidays, not only the day asked about. The count follows the calendar it is made on. A calendar counts on its own options without its recurring rules, so its count looks up holidays only when its `holidayPolicy` is not `"ignore"` (a holiday-based rule does not make the count look them up). A schedule's nth-business-day rule counts on its `calendar`, which throws according to that calendar's own `holidayPolicy` and `unconfirmedHolidayPolicy`, not the schedule's. So the error says only that the evaluation looked up a predicted holiday; the result itself may not depend on it. `holidaysInYear` and `holidaysBetween` never throw for an unconfirmed holiday (they still throw `out-of-range` and `invalid-provider-data`), so they are the way out: after catching the error, list the days that are affected.

```ts
import { createCalendar, isBizdaysError } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

const strict = createCalendar({
  holidayProvider: jp,
  closedWeekdays: [0, 6],
  unconfirmedHolidayPolicy: "throw",
});
try {
  strict.dueDate("2028-03", { dayOfMonth: 20, convention: "following" });
} catch (e) {
  if (isBizdaysError(e) && e.code === "unconfirmed-holiday") {
    // Recompute after the Official Gazette of February 2028; these are the days involved
    strict
      .holidaysBetween("2028-01-01", "2028-12-31")
      .filter((h) => !h.confirmed)
      .map((h) => h.date); // ["2028-03-20", "2028-09-22"]
  }
}
```

- It matters only when the results depend on holidays. With `holidayPolicy: "ignore"` (in a calendar or a schedule), no holiday-based rule (`holiday`, `dayAfterHoliday`, `dayBeforeHoliday`, `"after-holiday"`) and no rule judged on top of holidays (`"over-holiday"`), the results do not depend on holidays, so business-day checks, counting the nth business day and searches (`isBusinessDay`, `valueOn`, `addBusinessDays` and so on) do not throw (up to 0.30.5 they did). `dayInfoOn` and `daysBetween` still look up the holiday they report and throw. Option diagnostics flag such options as `redundant`
- Combined calendars throw if any of their calendars throws, whatever the order of the calendars (every calendar is checked on each day, even when an earlier one already decides the result); a calendar made from a schedule follows the schedule.
- The option catches holidays that are predicted, not holidays that are unknown: a one-off UK bank holiday announced later is absent from the predictions, and Singapore has no predictions at all (later years are `out-of-range`)

## Errors

Invalid options and inputs throw a `RangeError` with a `code` (only `invalid-input`, an input of an unsupported kind, is a `TypeError`). Messages may change, so branch on `code`.

<!-- example: allow-diagnostics invalid-date -->

```ts
import { createCalendar, isBizdaysError } from "bizdays-toolkit";

try {
  createCalendar({ closedDates: ["2026-12-32"] });
} catch (error) {
  if (isBizdaysError(error) && error.code === "invalid-date") {
    // An invalid date (the message includes the location in the options, "closedDates[0].date")
  }
}
```

An error in the options of a calendar or a schedule (the object that the function creating it validates, including options that are not an object; a `Date`, a `Map` or an array is not taken as an object) is an `invalid-option`; the option diagnostics report the same codes. An error in any other argument, including the options of a method, is an `invalid-argument`. Functions that rewrite saved options without validating them treat a value they cannot read as a wrong argument.

An error thrown by your own code while the library reads options or arguments (a getter or a `Proxy`) is passed on unchanged, from the diagnostics too. An `Error` without `code` whose `name` is `"BizdaysInternalError"` (the type `InternalErrorName`) is a defect of this library, from evaluations and the diagnostics alike; please report it. Errors of the runtime, such as a stack overflow when the caller's stack is already deep, pass through unchanged, except while the library asks the runtime whether an input is valid (a time zone with `Intl` or Temporal, a `Date`, a language tag of holiday names): there such an error cannot be told from a wrong input and gives the error of that input (such as `invalid-time-zone`). An error of the runtime, or of the value's `toJSON` or getters, while `JSON.stringify` writes a value into the message of an error already found only makes the message show the value in a simpler form (messages are not part of the contract); an error thrown before that, while the kind of the value is read (a `Symbol.toStringTag` getter or a Proxy), is passed on.

Codes: `invalid-date`, `invalid-input`, `invalid-month`, `invalid-annual-date`, `invalid-time`, `invalid-range`, `invalid-weekday`, `invalid-time-zone`, `invalid-argument`, `invalid-option`, `time-zone-conflict`, `out-of-range`, `unconfirmed-holiday`, `invalid-provider`, `invalid-provider-data`, `holiday-run-too-long`, `no-business-day`, `no-closed-day`. Future versions may add codes.

## Option diagnostics

`diagnoseCalendar` and `diagnoseSchedule` from `bizdays-toolkit/diagnose` examine options and return a list of problems. They never throw for a problem in the options (an empty array means no problems); the only errors they throw themselves are a wrong second argument (see `asOf` below) and a defect of this library (an `Error` without `code` whose `name` is `"BizdaysInternalError"`, the type `InternalErrorName`: compare `error.name === "BizdaysInternalError"`; please report it). An error thrown by your code while the options are read (a getter or a `Proxy`) is passed on unchanged. An error of the runtime, such as a stack overflow when the caller's stack is already deep, passes through unchanged, except while the code of a holiday provider runs (its call and the reading of the data it returned): there it cannot be told from an error of the provider and is reported as `invalid-provider-data`. Nor does it pass through while the diagnostics compare values or ask a counting calendar: there it is taken as different values or as a month that cannot be judged, so with a deep stack the list can have fewer items (such as `redundant`). While a time zone is checked, it is taken as a wrong or different time zone (`invalid-time-zone`, `time-zone-conflict`). Calendars made by `bizdays-toolkit` are accepted only by the same copy of the library: if you bundle `bizdays-toolkit` and `bizdays-toolkit/diagnose` separately, options with a calendar from one bundle are an `invalid-option` in the diagnostics of the other, though they can be created.

```ts
import { diagnoseCalendar } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

diagnoseCalendar({
  holidayProvider: jp,
  closedWeekdays: [0],
  closedRecurringRules: [
    { weekday: 3, nth: 3, name: "Closed on the 3rd Wednesday" },
    { weekday: 3, nth: 3, months: [8], name: "3rd Wednesday in August" }, // covered by the previous rule
    { weekday: 0, name: "Closed on Sundays" }, // same as the closed weekday
  ],
  closedDates: ["2100-01-05"], // outside the supported years of Japanese holidays (1955–2099)
  closeAnnualDates: ["12-31"], // a typo
});
// [
//   { severity: "error", code: "invalid-option", path: "closeAnnualDates", message: '… (did you mean "closedAnnualDates"?)' },
// ]
```

With an error, only the errors are returned. Without the typo, the same options give:

```ts
import { diagnoseCalendar } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

diagnoseCalendar({
  holidayProvider: jp,
  closedWeekdays: [0],
  closedRecurringRules: [
    { weekday: 3, nth: 3, name: "Closed on the 3rd Wednesday" },
    { weekday: 3, nth: 3, months: [8], name: "3rd Wednesday in August" }, // covered by the previous rule
    { weekday: 0, name: "Closed on Sundays" }, // same as the closed weekday
  ],
  closedDates: ["2100-01-05"], // outside the supported years of Japanese holidays (1955–2099)
});
// [
//   { severity: "warning", code: "out-of-range", path: "closedDates[0]", relatedPath: "holidayProvider", message: "…" },
//   { severity: "warning", code: "shadowed", path: "closedRecurringRules[1]", relatedPath: "closedRecurringRules[0]", message: "…" },
//   { severity: "info", code: "redundant", path: "closedRecurringRules[2]", message: "…" },
// ]
```

| `severity` | `code`                       | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `error`    | The same codes as exceptions | Errors that make `createCalendar` or `createSchedule` throw, unknown keys included (`invalid-option`; if a close known key exists, `message` suggests it). Creation stops at the first one; diagnostics return them all                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `error`    | `invalid-provider-data`      | Errors in the data returned by a holiday provider. Creating a calendar or a schedule does not call the provider: a year's data is checked when an evaluation first uses that year. Diagnostics check every supported year in the diagnostic range (below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `warning`  | `shadowed`                   | A rule fully covered by an earlier rule of the same type (`relatedPath`) and never used                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `warning`  | `never-matches`              | A recurring rule that matches no day (such as `{ dayOfMonth: 30, months: [2] }`, a 5th Wednesday with an effective period that has none, or `dayAfterHoliday` without a holiday provider)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `warning`  | `out-of-range`               | A specific date, or the effective period of a rule, outside the supported years of the holiday provider (`relatedPath`), or without a day in the diagnostic range (below; no `relatedPath`). With `path: "holidayProvider"`: holiday providers whose supported years have no year in common, with `outOfRangePolicy: "throw"`, so evaluating any day throws; the rule and date checks are then skipped (the `error` with the same code and path is a provider that threw during an evaluation)                                                                                                                                                                                                                                                                                       |
| `warning`  | `no-business-day`            | No business day at all (calendars only; no business day in the years that can be evaluated, named in `message`). Checked over the years below with specific dates removed, unless there are `openDates`; with an nth business day rule counted on the calendar's own business days, the months and weeks at both ends of each specific date are also checked with the dates kept, because a closed date moves the nth business day of its month. Closed dates that run to an end of the days that can be evaluated (the diagnostic range, narrowed to the supported years of a `"throw"` provider) are kept: a business day can only lie between them, and the days between them are checked (by the rules, unless an nth business day rule counts the calendar's own business days) |
| `warning`  | `holiday-run-too-long`       | A day of an `"after-holiday"` rule cannot be moved past a run of holidays longer than 31 days (`relatedPath` is the holiday provider when there is only one). Evaluating the first day after the run throws the same code; write a long closure with `closedDates` or `closedAnnualDates`, not as holidays                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `info`     | `redundant`                  | A rule whose removal changes nothing (covered by a combination of earlier rules, same as a closed weekday, the same value as the weekday in a schedule, and so on), or `unconfirmedHolidayPolicy: "throw"` in options whose results do not use holidays (`relatedPath`: the rule that decides instead)                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `info`     | `counting-basis`             | An nth business day rule (`businessDayOfMonth` or `businessDayOfWeek`) together with a weekly weekday rule whose effective period overlaps it in the same options and that treats its weekday differently from `closedWeekdays` (closes a weekday not in `closedWeekdays`, or opens one in it): that weekday is counted as `closedWeekdays` treats it (one per weekday rule; see [Recurring rules](#recurring-rules))                                                                                                                                                                                                                                                                                                                                                                |
| `info`     | `expired`                    | Only with `asOf` (below): a rule or date that ended before the given day                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `info`     | `no-more-matches`            | Only with `asOf` (below): a recurring rule or annual date whose effective period ends within the diagnostic range but that matches no day from the given day to that end                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `info`     | `holidays-ignored`           | Schedules only: a holiday provider, no `holidayPolicy` and no rule that uses holidays, so holidays take the weekday values (see [Day-by-day values](#day-by-day-values-eg-store-hours)). Write `holidayPolicy: "ignore"` to keep this without the item                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

- Branch on `code`. `message` is in English and its wording may change. Future versions may add codes
- When there is an `error`, the rule relation checks (`shadowed`, `redundant` and so on) are skipped
- `shadowed` compares only rules of the same type (specific dates, annual dates, recurring rules). The order of evaluation is fixed, so rules unused across types are found as `redundant`. Specific open days (`openDates`) and specific closed days (`closedDates`) are of the same type, and a closed day covered by an earlier open day is `shadowed`
- `shadowed` for recurring rules also considers `holidayOverlapPolicy`. For example, an `"under-holiday"` rule does not cover an `"over-holiday"` rule on the same days (the later rule applies on holidays)
- `shadowed` for `dayAfterHoliday` and `dayBeforeHoliday` rules is checked only against rules of the same kind (by `kinds`, `keys`, `weekdays`, `months`, period and the same `skipWeekdays`), because which days they match depend on the holidays of each year; overlap with weekday rules is found as `redundant`. `shadowed` for `cycle` rules is checked only against other `cycle` rules: an earlier rule covers a later one when the later cycle is a multiple of the earlier one and every day of the later rule falls on a day of the earlier one
- `shadowed` for rules with effective periods also requires the earlier rule's period to contain the later rule's period, and for `interval` rules the earlier rule's cycle to contain the later one (a weekly rule covers an every-other-week rule; two every-other-week rules with opposite phases do not cover each other)
- The **diagnostic range** is the years 1955–2099. The rule relation checks (`shadowed`, `never-matches`, `redundant`, `no-business-day`) and the check of a holiday provider's data (`invalid-provider-data`) examine the days of the diagnostic range only, and what they report is about those days only: evaluating a calendar accepts the years 1000–9999, but nothing is checked outside the diagnostic range. A specific date, or a rule with an effective period, that has no day in the diagnostic range is not examined and is reported as `out-of-range` (usually a mistyped year; if the year is intended, the rule works as written). When a rule or a specific date also has days outside the diagnostic range and the report was decided from the days inside it alone, `message` ends with the years checked
- `redundant` compares the results with and without the rule day by day, on the days of the diagnostic range that can be judged (with `outOfRangePolicy: "throw"` and a holiday provider: the part of the provider's supported years in the diagnostic range). Specific dates are checked over their range; annual dates and recurring rules are checked with specific dates removed (when the options have an nth business day rule counted on their own business days, specific dates change the count, so the month and the six days around it at both ends of each specific date are also checked with the dates kept, and for annual dates every day of the months and weeks whose results the removal could change is checked; such a rule is reported as `never-matches` only when it matches no day in either case, and a rule used only on days inside a long specific date range is not reported, as in options without such a rule). Years with holidays (the supported years of the holiday providers, including those of the counting calendar of a schedule's nth-business-day rule) are checked day by day. Days without holidays repeat: every combination of weekday and date occurs within 28 years (longer with `interval` or `cycle` rules: 56 years for every other week), so one such cycle is checked from 2001 without a provider, and on each side of every point from which the results can change: both ends of each rule's effective period, both ends of an `"ignore"` provider's supported years, and, for the counting calendar of a schedule's nth-business-day rule, both ends of its rules' effective periods, of its specific dates and of its holiday providers' supported years (combined calendars and calendars made from schedules are followed inside). When a cycle is longer than the diagnostic range, every day of the diagnostic range is checked. The holiday providers inside a counting calendar and the `isOpen` of a calendar made from a schedule are your code: during one diagnosis the first answer for each month is used, even if they later answer differently or throw. A counting calendar with a `"throw"` holiday provider throws outside its supported years, so a schedule without a provider that counts on a calendar with a narrower provider gets few `redundant` items for its annual dates and recurring rules in the years the provider does not support; give the schedule the same provider to have the supported years checked instead. `message` names the years checked. Schedule values are compared by content for arrays and plain objects, and by identity otherwise (such as `Date`); values that cannot be compared (nested too deeply, or throwing when read) count as different
- The reported rules can be removed all together: `redundant` is judged one rule at a time (annual dates and recurring rules in array order, then specific dates), each time with the rules already reported removed, and the pass is repeated until no other rule can be removed. If you write the same rule twice, only the later one is reported (as `shadowed`). `relatedPath` of `redundant` is the rule that decides the days instead when all reported rules are removed, set only when one rule decides all of them (not when a closed weekday or the holiday handling decides some of them). The days are those the rule decided with the specific dates kept, so a rule whose matching days are all covered by specific dates gets no `relatedPath`; with an nth business day rule counted on the calendar's own business days, annual dates and recurring rules are judged in the checked years without specific dates, so it can name a rule even for years a long specific date range covers. With `outOfRangePolicy: "throw"`, remove together with them the annual dates and recurring rules reported as `out-of-range` with `relatedPath` (the holiday provider whose supported years their effective period is outside; the message says "so this rule is never used"). With `outOfRangePolicy: "ignore"`, the same rules get an `out-of-range` with the same `path` and `relatedPath`, but the rule is used (the days outside the supported years are judged without holidays; the message says "holidays are not considered for these dates"), so it is not removable: tell the two apart by the `outOfRangePolicy` you passed (`"throw"` when omitted), not by the message. An `out-of-range` item without `relatedPath` (no day in the diagnostic range) and the `out-of-range` items of specific dates are not removable. The promise is about the days that can be judged before the removal: a day that already throws (for example `out-of-range` at the ends of the supported years) can be judged after it. With `unconfirmedHolidayPolicy: "throw"`, a rule is not reported as `redundant` when removing it makes a day throw `unconfirmed-holiday` (the remaining rules would look up an unconfirmed holiday on that day)
- `redundant` is not reported, even when removing the rule would change no result, in these cases (so a rule can still be removable after the reported rules are removed): (1) every day it is compared on cannot be judged, or every day of its period cannot (outside the supported years with `outOfRangePolicy: "throw"`, an unconfirmed holiday with `unconfirmedHolidayPolicy: "throw"`, a day of an `"after-holiday"` rule that cannot be moved past a run of holidays); (2) removing it changes the result of a day that could not be judged before; (3) the counting calendar (`calendar`) of an nth-business-day rule throws in a month of its period (or within 6 days of it); (4) the specific date or rule has no day in the diagnostic range (it is reported as `out-of-range` instead); (5) an annual date or recurring rule can be removed only because specific dates cover its days (they are judged with specific dates removed); (6) its schedule value cannot be compared (nested too deeply, or throwing when read)
- With `outOfRangePolicy: "throw"`, a rule whose effective period is outside the supported years of a holiday provider gets only `out-of-range`, whatever kind of rule it is (no `never-matches` or `shadowed`: the cause is the supported years); the message says what happens first (looking up the dates throws, so the rule is never used) and then how to fix it: move the effective period of the rule into the supported years, or use `outOfRangePolicy: "ignore"` to treat the days outside the supported years as days without holidays. An nth business day rule, or a holiday-based rule with a provider whose supported years reach beyond the diagnostic range, that matches no day in the range gets `never-matches` with the years checked when its effective period goes on outside the range, because it can match a day there
- A rule that opens days can be reported together with the closed rule it covers: without closed weekdays, an open date that covers a closed date is `redundant` once the `shadowed` closed date is removed, because it only opens days that are open anyway
- With Japanese holidays, checking every day takes from tens of milliseconds to about a second (longer with more rules). Use it in tests or at startup, not per request. As a development and test tool, it lives in a subpath so it stays out of your app's main bundle

**Options written by someone you do not trust**: the time of an evaluation grows with the size of the options (the number of rules and specific dates) and with the number of days a range or search method examines (`searchDayLimit`, the length of the range, the `n` of `addBusinessDays`). When a process that also serves other users handles options written by someone you do not trust (the users of a store, for example):

- Put a limit on the size of the options (the bytes of the JSON or the length of the arrays), and use small values for `searchDayLimit` and for the length of the ranges and the `n` you accept (even with the default of 3,660 days, 20,000 rules make one search take over a second). Range methods also use memory in proportion to the days (`daysBetween` returns one object per day)
- The time also depends on the shape of the options: when specific dates are linked by sharing days (one long range covering many dates, or short ranges linked like a chain), range methods take time in proportion to the days times the linked dates
- A limit on the size does not protect the diagnostics: depending on the shape, even small options take long (measured examples: 125 overlapping annual ranges, about 5 KB, took about a second; a chain of 1,600 specific dates where each can be removed only after the next one, about 83 KB, took about 10 seconds; eight rules whose values are arrays of 1,000 elements took about 2.6 seconds). Run the diagnostics of untrusted options in a separate process with a time limit
- The diagnostics help you notice mistaken options; they do not protect you (options closed on all seven weekdays get `no-business-day`, but not if one distant day is open, and the search takes the same time). The protection of the evaluation is the limits on the size and on `searchDayLimit`

**Finding rules that have ended** (`asOf`): options accumulate over the years, for example in a multi-store service that stores each store's options as JSON. Pass `{ asOf: "YYYY-MM-DD" }` as the second argument and every rule with an `effectiveTo` before that day, and every specific date or range that ends before it, is returned as `info` with code `expired` (independent of `redundant`: these rules did affect the past). A rule with `holidayOverlapPolicy: "after-holiday"` can still close or open a day after its `effectiveTo` (a Monday rule ending on a Monday holiday moves to the Tuesday after), so it becomes `expired` only once more than 31 days have passed since `effectiveTo` (31 days is the furthest a day can be moved; after a run of holidays longer than that, evaluating the day after the run throws, and the rule is not reported while such a run starting on or before `effectiveTo` lasts until the day before `asOf`). Similarly, when an nth-business-day rule counts the business days of the calendar itself, a specific date or an annual date changes that count, so it becomes `expired` only after the end of its month (with `businessDayOfMonth`) or six days after its end (with `businessDayOfWeek`). A rule whose effective period has not ended yet but that matches no day from `asOf` to its end (February 29 with `effectiveTo: "2027-12-31"`, from `asOf: "2026-03-01"`) is returned as `info` with code `no-more-matches`. Only rules ending within the diagnostic range are checked, rules based on holidays and nth-business-day rules only when the holidays are confirmed through that end, and an `"after-holiday"` rule is matched on its original day from the start of the run of holidays before `asOf`. Without `asOf` nothing is returned as `expired` or `no-more-matches`, so a test such as `assert.deepEqual(diagnoseCalendar(options), [])` does not drift with the date. `asOf` takes only a date string (a `Date` would need a time zone); other values throw `invalid-date`, a second argument that is not an object throws `invalid-argument`, and so does an unknown key in it.

```ts
import { diagnoseCalendar } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

diagnoseCalendar(
  {
    holidayProvider: jp,
    closedRecurringRules: [
      { weekday: 1, name: "Closed on Mondays", effectiveTo: "2027-03-31" },
      { weekday: 2, name: "Closed on Tuesdays", effectiveFrom: "2027-04-01" },
    ],
    closedDates: ["2026-02-10"],
  },
  { asOf: "2028-01-01" },
).map((d) => [d.code, d.path]); // [["expired", "closedDates[0]"], ["expired", "closedRecurringRules[0]"]]
```

Keeping options safe with a test:

```ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseCalendar } from "bizdays-toolkit/diagnose";
import { shippingOptions } from "../src/calendar.ts";

test("the shipping calendar options have no problems", () => {
  assert.deepEqual(diagnoseCalendar(shippingOptions), []);
});
```

### Options saved before 0.30.0

Version 0.30.0 renamed keys and values to follow one set of naming rules (`closedAnnual` → `closedAnnualDates`, `holidays` → `holidayProvider`, the rule `day` → `dayOfMonth` and so on; the full list is in the migration guide). Since 0.35.0 an old name is an error like any unknown key; `migrateCalendarOptions` and `migrateScheduleOptions` are the only way to read options saved with them. They rewrite saved options to the new names without validating them, and return what they changed with the old positions:

```ts
import { migrateCalendarOptions } from "bizdays-toolkit/diagnose";

const { options, changes } = migrateCalendarOptions({
  closedAnnual: [{ date: "12-31" }],
  closedRecurring: [{ day: 25 }],
});
options; // { closedAnnualDates: [{ date: "12-31" }], closedRecurringRules: [{ dayOfMonth: 25 }] }
changes.map((c) => c.path); // ["closedAnnual", "closedRecurring", "closedRecurring[0].day"]
```

Keys are copied as own keys, so options with an own key `"__proto__"` (as `JSON.parse` makes from text containing it) give a result with that own key. `Object.assign` or an assignment to another object would change that object's prototype; copy the result with a spread (`{ ...options }`) or `JSON.stringify` instead.

Saved options rarely contain the holiday provider (it is an object with functions). The Japanese kind `"national"` (now `"regular"`) is rewritten only when every holiday provider in the options has the ID `"JP"`, so add the provider you attach when loading before migrating, and take it out again before saving. Without a provider, `"national"` is left as it is and is not listed in `changes`. With other providers as well, it is not rewritten either, since `"regular"` would also match their holidays (see the migration guide for how to write such options):

```ts
import { migrateCalendarOptions } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

const stored = '{"closedRecurring":[{"holiday":true,"kinds":["national"]}]}'; // saved before 0.30.0
const migrated = migrateCalendarOptions({ ...JSON.parse(stored), holidayProvider: jp });
const { holidayProvider, ...toSave } = migrated.options; // take the provider out before saving
toSave; // { closedRecurringRules: [{ holiday: true, kinds: ["regular"] }] }
```

Old names that were not rewritten are errors when you diagnose the migrated options (the diagnostics return them as `error`). When you migrate saved options in bulk, run the diagnostics afterwards and check that no error and no `never-matches` is left. `"national"` in options with a provider whose ID is `"JP"` and other providers has to be rewritten by hand: it is a kind like any other, so it matches no holiday and the diagnostics report the rule as `never-matches`:

```ts
import { diagnoseCalendar, migrateCalendarOptions } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";
import { england } from "bizdays-toolkit/uk";

const { options } = migrateCalendarOptions({
  holidayProvider: [jp, england],
  timeZone: "Asia/Tokyo",
  holidayPolicy: "open",
  closedRecurring: [{ holiday: true, kinds: ["national"] }],
});
diagnoseCalendar(options).map((d) => `${d.code} ${d.path}`); // ["never-matches closedRecurringRules[0]"]
```
