import "./strict-warnings.ts";
/**
 * Checks the numbers in the prose of the documents (docs/development-log.md, 0.32.10; RELEASING.md, "品質の確認").
 * Every number of the prose (outside code spans and fenced code blocks; scripts/doc-check-parts.ts) has a row in
 * etc/doc-numbers.json, found by the text around it, with its kind:
 *   - "fact": a value of the implementation or of the data; the row names a fact of FACTS below, and the number must
 *     equal it;
 *   - "count": a counting word, the number of an item of a list, the number of a decision or a step;
 *   - "example": a value of an example (a date, a time, a value given to show how something works);
 *   - "record": a value measured or decided at a time (a version, a time, a count of a past release), with nothing to
 *     compare it with.
 * A number without a row, and a row without a number, fail: a document whose numbers change is a change of the table,
 * read as a diff (RELEASING.md, "表を変えるとき").
 *
 *   node scripts/check-doc-numbers.ts            ... check
 *   node scripts/check-doc-numbers.ts --facts    ... print the facts and their values
 * Exit code: 0 = pass, 1 = a problem.
 */

import { copyArray, MAX_ARRAY_LENGTH } from "../src/core/boundary.ts";
import { IssueCollector } from "../src/core/errors.ts";
import { toCivil } from "../src/core/input.ts";
import { loadProviderYear } from "../src/core/schedule.ts";
import { MAX_HOLIDAYS_IN_YEAR, validateProvider } from "../src/core/provider.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { CONVENTIONS } from "../src/core/calendar.ts";
import { DIAGNOSTIC_YEARS } from "../src/core/diagnose.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { addDays, closingMonth, createCalendar, isValidDate } from "../src/index.ts";
import { jp } from "../src/jp/index.ts";
import { england, northernIreland, scotland, wales } from "../src/uk/index.ts";
import { sg } from "../src/sg/index.ts";
import { alsaceMoselle, metropole } from "../src/fr/index.ts";
import { easterSunday, withSubstituteDays } from "../src/provider/index.ts";
import {
  currentPart,
  HISTORY_DOCUMENTS,
  proseLines,
  proseNumbers,
  PROSE_DOCUMENTS,
} from "./doc-check-parts.ts";
import { markProblems } from "../test/support/record-lists.ts";

/** The calendar of Japan with the default options (bizdays-toolkit/jp has no functions of its own from 0.36.0) */
const jpCalendar = createCalendar({ holidayProvider: jp });

const TABLE = "etc/doc-numbers.json";
/** The rows of the kind "record" whose form does not fit their reason */
const FORMS_LIST = "etc/doc-number-forms.json";
type Kind = "fact" | "count" | "example" | "record";
/** One row of the table: the text around the number, its kind, and the fact or the reason */
export interface NumberRow {
  readonly at: string;
  readonly kind: Kind;
  readonly fact?: string;
  readonly reason?: string;
}

const messageOf = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return (e as Error).message;
  }
  return "";
};
const numberIn = (text: string, re: RegExp): number => {
  const m = re.exec(text);
  if (!m) throw new Error(`a fact could not be read: ${re} in ${text}`);
  return Number(m[1]);
};
/** Whether an option is accepted (the options can be created) */
const accepts = (rule: Record<string, unknown>): boolean => {
  try {
    createCalendar({ closedRecurringRules: [rule] } as never);
    return true;
  } catch {
    return false;
  }
};
/** The largest integer n for which `make(n)` is accepted, from `from` up */
const largest = (from: number, make: (n: number) => Record<string, unknown>): number => {
  let n = from;
  while (accepts(make(n + 1))) n++;
  return n;
};
/** The largest integer n for which `make(n)` is accepted, found by doubling from `from` and then halving */
const largestFar = (from: number, make: (n: number) => Record<string, unknown>): number => {
  let low = from;
  let high = from * 2;
  while (accepts(make(high))) [low, high] = [high, high * 2];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (accepts(make(middle))) low = middle;
    else high = middle;
  }
  return low;
};
/** 1 when `make(1)` is accepted and `make(0)` is not (the values start at 1), otherwise NaN */
const startsAtOne = (make: (n: number) => Record<string, unknown>): number =>
  accepts(make(1)) && !accepts(make(0)) ? 1 : Number.NaN;
/** The smallest integer n for which `make(n)` is accepted, from `from` down */
const smallest = (from: number, make: (n: number) => Record<string, unknown>): number => {
  let n = from;
  while (accepts(make(n - 1))) n--;
  return n;
};
const ci = readFileSync(".github/workflows/ci.yml", "utf8");
const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
const engines = (JSON.parse(readFileSync("package.json", "utf8")) as { engines: { node: string } })
  .engines.node;
const closedLabel = messageOf(() =>
  createCalendar({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6] }).nextBusinessDay("2026-01-01"),
);
const patternLabel = diagnoseCalendar({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6] })[0]!.message;
const intervalLabel = diagnoseCalendar({
  closedWeekdays: [0, 6],
  closedRecurringRules: [{ weekday: 0, interval: 2, anchor: "2026-01-04" }],
})[0]!.message;
const frYear = (p: typeof metropole, y: number) => p.holidaysInYear(y);
const daysAfterEaster = (key: string): number => {
  const h = frYear(metropole, 2026).find((x) => x.key === key)!;
  return (Date.parse(h.date) - Date.parse(easterSunday(2026))) / 86_400_000;
};

/**
 * The first and the last year of a fixture of the official data: the years with 5 dates or more ("YYYY-MM-DD"; a year
 * with fewer dates is a note about a neighbouring year, such as 1999-12-31 in the lists of 2000-2011)
 */
const fixtureYears = (file: string): [number, number] => {
  const count = new Map<number, number>();
  for (const m of readFileSync(`test/fixtures/${file}`, "utf8").matchAll(/"(\d{4})-\d\d-\d\d/g))
    count.set(Number(m[1]), (count.get(Number(m[1])) ?? 0) + 1);
  const years = [...count].filter(([, n]) => n >= 5).map(([y]) => y);
  return [Math.min(...years), Math.max(...years)];
};
/** The longest run of consecutive days of the Japanese provider: holidays, or holidays and weekends */
const longestJpRun = (withWeekends: boolean): number => {
  let best = 0;
  let run = 0;
  for (
    let t = Date.UTC(jp.supportedYears.from, 0, 1);
    t <= Date.UTC(jp.supportedYears.to, 11, 31);
    t += 86_400_000
  ) {
    const d = new Date(t);
    const date = d.toISOString().slice(0, 10);
    const off =
      jpCalendar.holidayOn(date) !== undefined ||
      (withWeekends && (d.getUTCDay() === 0 || d.getUTCDay() === 6));
    run = off ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
};
/** A number of the record of the 0.32.10 survey in the development log ("2,562" is read as 2562) */
const devLog = readFileSync("docs/development-log.md", "utf8");
const recordIn = (re: RegExp, group = 1): number => {
  const m = re.exec(devLog);
  if (!m) throw new Error(`a fact could not be read: ${re} in docs/development-log.md`);
  return Number(m[group]!.replaceAll(",", ""));
};
const SURVEY =
  /変更は ([\d,]+) か所のうち (\d+) か所でどの検査も失敗せず、うち (\d+) か所は入力によって/;
const NAMES_SURVEY = /API の名前は、1 文字の変更で (\d+) か所のうち (\d+) か所が失敗しなかった/;

/**
 * The numbers of the dates of a claim, as one value of {@link FACTS} (year, month and day, each once; a number of the
 * documents must be one of them), or "" when the claim does not hold: then every number of the claim fails. Used for
 * the claims of the documents about the dates the providers return (0.32.10: before, these numbers were rows of the
 * kind "count" with a reason that said they were not facts)
 */
const numbersOf = (holds: boolean, dates: readonly string[]): string =>
  holds
    ? [...new Set(dates.flatMap((d) => d.split("-").map((part) => String(Number(part)))))].join(",")
    : "";
/** The date ("MM-DD" or the full date) of a holiday of a provider in a year, by key */
const keyDate = (
  p: { holidaysInYear: (y: number) => readonly { date: string; key?: string | undefined }[] },
  year: number,
  key: string,
): string | undefined => p.holidaysInYear(year).find((h) => h.key === key)?.date;
/** The years of a range in which `f` holds */
const yearsWhere = (from: number, to: number, f: (y: number) => boolean): number[] => {
  const out: number[] = [];
  for (let y = from; y <= to; y++) if (f(y)) out.push(y);
  return out;
};
/** The first year from `from` in which a provider returns a holiday with the key, in May */
const firstMayKey = (p: typeof england, key: string, from: number): number =>
  yearsWhere(from, from + 30, (y) => keyDate(p, y, key)?.slice(5, 7) === "05")[0] ?? Number.NaN;
const proclamations = JSON.parse(
  readFileSync("test/fixtures/uk-1974-1999-proclamations.json", "utf8"),
) as { unverified: { division: string; date: string }[] };
const governmentLists = JSON.parse(
  readFileSync("test/fixtures/uk-2000-2011-government-lists.json", "utf8"),
) as { knownDifferences: { division: string; date: string }[] };
/** The days of Scotland of the government lists that no proclamation appoints, if the provider returns them */
const scotlandListedOnly = governmentLists.knownDifferences
  .filter((d) => d.division === "scotland")
  .map((d) => d.date);
const scotlandListedReturned = scotlandListedOnly.every((date) =>
  scotland
    .holidaysInYear(Number(date.slice(0, 4)))
    .some((h) => h.date === date && h.kind === "substitute"),
);
const unverifiedYears = proclamations.unverified.map((u) => Number(u.date.slice(0, 4)));
const niOrderYears = proclamations.unverified
  .filter((u) => u.division === "northern-ireland" && u.date >= "1980")
  .map((u) => Number(u.date.slice(0, 4)));
/** The French national holidays on the same date in 2026 and 2027 (the fixed dates) */
const frFixed = frYear(metropole, 2026)
  .map((h) => h.date.slice(5))
  .filter((md) => frYear(metropole, 2027).some((h) => h.date.slice(5) === md));
/** The years of 2000-2099 in which Ascension Day is on a date ("MM-DD") */
const ascensionOn = (md: string): number[] =>
  yearsWhere(
    metropole.supportedYears.from,
    metropole.supportedYears.to,
    (y) => keyDate(metropole, y, "ascension")?.endsWith(md) === true,
  );
/**
 * The data.gov.sg dates of a year, and the years in which they differ from the dates the provider returns (the
 * provider follows the gazette)
 */
const sgData = (
  JSON.parse(readFileSync("test/fixtures/datagovsg-public-holidays.json", "utf8")) as {
    years: Record<string, { date: string }[]>;
  }
).years;
const sgDataDates = (y: number): Set<string> => new Set((sgData[y] ?? []).map((h) => h.date));
const sgDiffYears = Object.keys(sgData)
  .map(Number)
  .filter((y) => {
    const data = sgDataDates(y);
    const ours = sg.holidaysInYear(y).map((h) => h.date);
    return data.size !== ours.length || ours.some((d) => !data.has(d));
  });
/** The substitute days the provider returns that are missing in the data of a year */
const sgMissing = (y: number): number =>
  sg.holidaysInYear(y).filter((h) => h.kind === "substitute" && !sgDataDates(y).has(h.date)).length;
/** The dates ("MM-DD") of the Emperor's Birthday over the supported years of the Japanese provider */
const emperorsBirthdays = [
  ...new Set(
    yearsWhere(jp.supportedYears.from, jp.supportedYears.to, () => true).flatMap((y) =>
      jp
        .holidaysInYear(y)
        .filter((h) => h.key === "emperors-birthday" && h.kind === "regular")
        .map((h) => h.date.slice(5)),
    ),
  ),
];
/** The years in which the longest run of the Japanese provider is: holidays, or holidays and weekends */
const longestJpRunYears = (withWeekends: boolean): string => {
  const longest = longestJpRun(withWeekends);
  return yearsWhere(jp.supportedYears.from, jp.supportedYears.to, (y) => {
    let run = 0;
    let best = 0;
    for (let t = Date.UTC(y, 0, 1); t <= Date.UTC(y, 11, 31); t += 86_400_000) {
      const d = new Date(t);
      const off =
        jpCalendar.holidayOn(d.toISOString().slice(0, 10)) !== undefined ||
        (withWeekends && (d.getUTCDay() === 0 || d.getUTCDay() === 6));
      run = off ? run + 1 : 0;
      best = Math.max(best, run);
    }
    return best === longest;
  }).join(",");
};
const jpRules = readFileSync("src/jp/rules.ts", "utf8");
const diagnoseSource = readFileSync("src/core/diagnose.ts", "utf8");
/** The tests whose sample in pnpm check RELEASING.md states (the full sets run in CI) */
const oracleTest = readFileSync("test/diagnose-oracle.test.ts", "utf8");
const sitesSupport = readFileSync("test/support/sites.ts", "utf8");
const removalEdgesTest = readFileSync("test/removal-edges.test.ts", "utf8");
const removalSample = readFileSync("test/support/removal-sample.ts", "utf8");
const fileRetry = readFileSync("scripts/file-retry.ts", "utf8");
const removalTest = readFileSync("test/removal.test.ts", "utf8");
const removalBasisTest = readFileSync("test/removal-basis.test.ts", "utf8");
const propertiesTest = readFileSync("test/diagnose-properties.test.ts", "utf8");
/** The numbers of a kept set of trials of a sample (`const NAME: ReadonlySet<number> = new Set([1, 2]);`), as a list fact */
const keptOf = (text: string, name: string): string => {
  const m = new RegExp(
    `^const ${name}: ReadonlySet<number> = new Set\\(\\[([\\d, ]+)\\]\\);$`,
    "m",
  ).exec(text);
  if (!m) throw new Error(`a fact could not be read: the kept trials ${name}`);
  return m[1]!.replaceAll(" ", "");
};
/** The time (Japan time, HH:MM) of the schedule of data-watch.yml (cron is in UTC; Japan is 9 hours ahead) */
const dataWatchTime = (() => {
  const m = /cron: "(\d+) (\d+) \* \* \*"/.exec(
    readFileSync(".github/workflows/data-watch.yml", "utf8"),
  );
  if (!m) throw new Error("a fact could not be read: the cron of data-watch.yml");
  return `${String((Number(m[2]) + 9) % 24).padStart(2, "0")}:${m[1]!.padStart(2, "0")}`;
})();
/** The TypeScript versions the type definitions are checked with: the CI matrix (not prereleases) and the development one */
const typeScriptVersions = [
  ...[...ci.matchAll(/- version: "(\d+\.\d+)\.\d+"/g)].map((m) => m[1]!),
  (
    JSON.parse(readFileSync("package.json", "utf8")) as { devDependencies: { typescript: string } }
  ).devDependencies.typescript.replace(/^\D*(\d+\.\d+).*$/, "$1"),
].join(",");

/**
 * The facts of one date of a claim, by part ("<name>, year" and so on, and the date itself for a date written in full),
 * each "" when the claim does not hold. A part of its own, so that +1 on one number of a date does not give another
 * number of the same claim (May 4 → 5, the month) (0.32.10)
 */
const dateFacts = (name: string, holds: boolean, date: string): Record<string, string> => {
  const [y, m, d] = date.split("-").map(Number);
  return {
    [`${name}, year`]: holds ? String(y) : "",
    [`${name}, month`]: holds ? String(m) : "",
    [`${name}, day`]: holds ? String(d) : "",
    [`${name}, date`]: holds ? date : "",
  };
};
/** The days of a month that a calendar closes */
const closedDaysOf = (options: Record<string, unknown>, from: string, to: string): string[] => {
  const calendar = createCalendar(options as never);
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (!calendar.isBusinessDay(d)) out.push(d);
  return out;
};
/** The last business day of a month of a calendar (counted back from the last day) */
const lastBusinessDay = (options: Record<string, unknown>, last: string): string => {
  const calendar = createCalendar(options as never);
  let d = last;
  while (!calendar.isBusinessDay(d)) d = addDays(d, -1);
  return d;
};
const goldenWeek2026 = closedDaysOf(
  { holidayProvider: jp, closedRecurringRules: [{ dayBeforeHoliday: true, months: [5] }] },
  "2026-05-01",
  "2026-05-31",
);
const jp2026 = new Map(jp.holidaysInYear(2026).map((h) => [h.date, h]));
const childrensEve2026 = closedDaysOf(
  { holidayProvider: jp, closedRecurringRules: [{ dayBeforeHoliday: true, keys: ["childrens"] }] },
  "2026-04-25",
  "2026-05-10",
).filter((d) => !jp2026.has(d));
/** The substitute day withSubstituteDays gives for one holiday, moved to the next or the previous day */
const substituteOf = (date: string, direction: "next" | "previous"): string | undefined =>
  withSubstituteDays([{ date, name: "祝日", kind: "regular", confirmed: true } as never], {
    directions: { [new Date(`${date}T00:00:00Z`).getUTCDay()]: direction },
    kind: "substitute",
  } as never).find((h) => h.kind === "substitute")?.date;
/**
 * The minute of an input that is before a cutoff with seconds ("14:00:30": 14:00 is before it, 14:01 after it) and
 * after a cutoff without seconds ("14:00": 14:00 is after it): the input is taken to the minute and compared at the
 * start of that minute (the guide). "14:00,14:01" when the API answers so, otherwise ""
 */
const cutoffMinutes = (() => {
  const calendar = createCalendar({ timeZone: "UTC" } as never);
  const on = (time: string, cutoff: string): string =>
    calendar.businessDayOnOrAfter(new Date(`2026-11-30T${time}:45Z`), { cutoff });
  return on("14:00", "14:00:30") === "2026-11-30" &&
    on("14:01", "14:00:30") === "2026-12-01" &&
    on("14:00", "14:00") === "2026-12-01" &&
    on("14:00", "14:00:00") === "2026-12-01"
    ? ["14:00", "14:01"]
    : ["", ""];
})();
const yearEnd = { closedWeekdays: [0, 6], closedAnnualDates: [{ from: "12-31", to: "01-03" }] };
/** The local "HH:MM" of an instant in Europe/London */
const londonTime = (iso: string): string =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(iso));
/**
 * The local times that do not exist (the last Sunday of March 2026) and that occur twice (the last Sunday of October
 * 2026) in the United Kingdom: "01:00,01:59" when the clocks go forward from 01:00 to 02:00 and back from 02:00 to
 * 01:00 at 01:00 UTC
 */
const ukShiftTimes =
  londonTime("2026-03-29T00:59:00Z") === "00:59" &&
  londonTime("2026-03-29T01:00:00Z") === "02:00" &&
  londonTime("2026-10-25T00:59:00Z") === "01:59" &&
  londonTime("2026-10-25T01:00:00Z") === "01:00"
    ? "01:00,01:59"
    : "";

/** The facts the documents may state, with their values from the implementation and the data */
const inputSource = readFileSync("src/core/input.ts", "utf8");
const jobTimeParts = readFileSync("scripts/job-time-parts.ts", "utf8");
const checkSize = readFileSync("scripts/check-size.ts", "utf8");
/** The number of values of a matrix key of a job of ci.yml (`part: ["1", ..., "10"]` → 10) */
const matrixLength = (job: string, key: string): number => {
  const start = ci.indexOf(`\n  ${job}:\n`);
  const next = /\n {2}[a-z][\w-]*:\n/g;
  next.lastIndex = start + 1;
  const end = start < 0 ? -1 : (next.exec(ci)?.index ?? ci.length);
  const m = new RegExp(`^\\s+${key}: \\[([^\\]]*)\\]`, "m").exec(
    start < 0 ? "" : ci.slice(start, end),
  );
  if (!m) throw new Error(`a fact could not be read: the ${key} of ${job} in ci.yml`);
  return m[1]!.split(",").length;
};
/** The fraction digits of the seconds a date-time string accepts (by trying the lengths 0-12) */
const fractionDigits = (() => {
  const calendar = createCalendar({ timeZone: "UTC" });
  const accepted = (n: number): boolean => {
    try {
      calendar.isBusinessDay(`2026-01-05T00:00:00${n === 0 ? "." : "." + "1".repeat(n)}`);
      return true;
    } catch {
      return false;
    }
  };
  const lengths = Array.from({ length: 13 }, (_, n) => n).filter(accepted);
  const most = Math.max(...lengths);
  return {
    fewest: Math.min(...lengths),
    most,
    rejectedFrom: accepted(most + 1) ? Number.NaN : most + 1,
  };
})();
/** Whether `closingMonth` accepts a closing day */
const acceptsClosingDay = (day: number): boolean => {
  try {
    closingMonth("2026-01-10", day);
    return true;
  } catch {
    return false;
  }
};
const smallestClosingDay = acceptsClosingDay(1) && !acceptsClosingDay(0) ? 1 : Number.NaN;
const largestClosingDay = acceptsClosingDay(31) && !acceptsClosingDay(32) ? 31 : Number.NaN;
/** The last day is written as -1: -1 is accepted and -2 is not (the number after the sign) */
const lastClosingDay = acceptsClosingDay(-1) && !acceptsClosingDay(-2) ? 1 : Number.NaN;

export /** An array of `n` holes (cheap to make and to copy) */
function sparse(n: number): unknown[] {
  const list: unknown[] = [];
  list.length = n;
  return list;
}

/**
 * The longest array the input boundary copies (a sparse array of that length is copied, one longer is an error)
 * @returns The length.
 */
function longestArray(): number {
  const accepts = (n: number): boolean =>
    copyArray(new IssueCollector(), "", sparse(n), "invalid-option") !== undefined;
  const n = MAX_ARRAY_LENGTH;
  if (!accepts(n) || accepts(n + 1)) throw new Error("the longest array is not MAX_ARRAY_LENGTH");
  return n;
}

/**
 * The most holidays a provider may return for a year (a list of that length is read, one longer is an error)
 * @returns The number.
 */
function mostHolidays(): number {
  const problem = (n: number): boolean => {
    const record = validateProvider<string>(new IssueCollector(), "", {
      id: "X",
      timeZone: "UTC",
      language: "en",
      supportedYears: { from: 2000, to: 2001 },
      dataVersion: "1",
      holidaysInYear: () => sparse(n),
    });
    const read = loadProviderYear(record!, 2000);
    return !Array.isArray(read) && /at most/.test(read.message);
  };
  const n = MAX_HOLIDAYS_IN_YEAR;
  if (problem(n) || !problem(n + 1))
    throw new Error("the most holidays is not MAX_HOLIDAYS_IN_YEAR");
  return n;
}

/**
 * The value of the missing one of `hour` and `minute` in a date input that has only the other (0)
 * @returns The value.
 */
function missingTimeField(): number {
  // Written as JSON: the key `day` of a date input is also an old option name that check-names looks for in scripts
  const day = JSON.parse(`{ "year": 2026, "month": 1, "day": 5 }`) as Record<
    "year" | "month" | "day",
    number
  >;
  const minuteOnly = toCivil({ ...day, minute: 30 }, "UTC").minutes;
  const hourOnly = toCivil({ ...day, hour: 9 }, "UTC").minutes;
  if (
    minuteOnly === undefined ||
    minuteOnly === null ||
    hourOnly === undefined ||
    hourOnly === null
  )
    throw new Error("a date input with hour or minute has no time");
  return minuteOnly - 30 === hourOnly - 9 * 60 ? minuteOnly - 30 : Number.NaN;
}

const FACTS: Readonly<Record<string, number | string>> = {
  "diagnostic range: first year": DIAGNOSTIC_YEARS.from,
  "diagnostic range: last year": DIAGNOSTIC_YEARS.to,
  "calendar range: first year":
    isValidDate("1000-01-01") && !isValidDate("0999-12-31") ? 1000 : Number.NaN,
  "calendar range: last year": isValidDate("9999-12-31") ? 9999 : Number.NaN,
  "calendar range: first day":
    isValidDate("1000-01-01") && !isValidDate("0999-12-31") ? "1000-01-01" : "",
  "calendar range: last day": isValidDate("9999-12-31") ? "9999-12-31" : "",
  "scan range without a provider: first year": numberIn(patternLabel, /checked (\d+)-/),
  "scan range without a provider: last year": numberIn(patternLabel, /checked \d+-(\d+)/),
  "scan range without a provider: years":
    numberIn(patternLabel, /checked \d+-(\d+)/) - numberIn(patternLabel, /checked (\d+)-/) + 1,
  "scan range of every other week: years":
    numberIn(intervalLabel, /checked \d+-(\d+)/) - numberIn(intervalLabel, /checked (\d+)-/) + 1,
  "searchDayLimit default": numberIn(closedLabel, /within (\d+) days/),
  "after-holiday: days searched back": numberIn(
    diagnoseCalendar(
      {
        holidayProvider: jp,
        closedRecurringRules: [
          { weekday: 1, holidayOverlapPolicy: "after-holiday", effectiveTo: "2025-12-31" },
        ],
      },
      { asOf: "2026-03-01" },
    )[0]!.message,
    /at most (\d+) days after/,
  ),
  "nth: largest": largest(1, (n) => ({ weekday: 1, nth: n })),
  "nth: first": startsAtOne((n) => ({ weekday: 1, nth: n })),
  "dayOfMonth: first": startsAtOne((n) => ({ dayOfMonth: n })),
  "businessDayOfMonth: first": startsAtOne((n) => ({ businessDayOfMonth: n })),
  "businessDayOfWeek: first": startsAtOne((n) => ({ businessDayOfWeek: n, weekStart: 1 })),
  "cycle positions: first": startsAtOne((n) => ({
    cycle: 6,
    anchor: "2026-01-05",
    positions: [n],
  })),
  "weekday: smallest": smallest(3, (n) => ({ weekday: n })),
  "weekday: largest": largest(3, (n) => ({ weekday: n })),
  "conventions: count": CONVENTIONS.length,
  "dayOfMonth: largest": largest(1, (n) => ({ dayOfMonth: n })),
  "businessDayOfMonth: largest": largest(1, (n) => ({ businessDayOfMonth: n })),
  "businessDayOfWeek: largest": largest(1, (n) => ({ businessDayOfWeek: n, weekStart: 1 })),
  "interval: smallest": smallest(5, (n) => ({ weekday: 1, interval: n, anchor: "2026-01-05" })),
  "cycle: smallest": smallest(5, (n) => ({ cycle: n, anchor: "2026-01-05", positions: [1] })),
  "interval: largest": largestFar(5, (n) => ({ weekday: 1, interval: n, anchor: "2026-01-05" })),
  "cycle: largest": largestFar(5, (n) => ({ cycle: n, anchor: "2026-01-05", positions: [1] })),
  "JP: first supported year": jp.supportedYears.from,
  "JP: last supported year": jp.supportedYears.to,
  "JP: confirmed through": jp.confirmedThrough!,
  "UK: first supported year": england.supportedYears.from,
  "UK: last supported year": england.supportedYears.to,
  "UK: confirmed through": england.confirmedThrough!,
  "SG: first supported year": sg.supportedYears.from,
  "SG: last supported year": sg.supportedYears.to,
  "FR: first supported year": metropole.supportedYears.from,
  "FR: last supported year": metropole.supportedYears.to,
  "FR: holidays of a year (metropole)": frYear(metropole, 2026).length,
  "FR: holidays of a year (Alsace-Moselle)": frYear(alsaceMoselle, 2026).length,
  "FR: Ascension, days after Easter": daysAfterEaster("ascension"),
  "FR: Whit Monday, days after Easter": daysAfterEaster("pentecost-monday"),
  "Node.js: oldest supported": engines.replace(/^>=/, ""),
  "Node.js: CI majors": [
    ...ci.matchAll(/node: \["(\d+)\.\d+\.\d+", "(\d+)\.\d+\.\d+", "(\d+)\.\d+\.\d+"\]/g),
  ]
    .flatMap((m) => [m[1], m[2], m[3]])
    .join(","),
  "Bun: CI": numberIn(ci, /BUN_VERSION: "(\d+\.\d+)/),
  "Deno: CI": numberIn(ci, /DENO_VERSION: "(\d+\.\d+)/),
  "after-holiday: days scanned for a move out of reach": numberIn(
    readFileSync("src/core/constants.ts", "utf8"),
    /export const HOLIDAY_RUN_SCAN_DAYS = (\d+);/,
  ),
  // The numbers of the survey of 0.32.10 that RELEASING.md gives as the reason of "誤りを入れて確かめる": they must be the
  // numbers of the record in the development log
  "survey: changes of the code": recordIn(SURVEY, 1),
  "survey: changes no check found": recordIn(SURVEY, 2),
  "survey: changes that change results": recordIn(SURVEY, 3),
  "survey: messages, letter (%)": recordIn(/文の 1 文字の変更で (\d+)%/),
  "survey: messages, value (%)": recordIn(/埋め込む値の変更で (\d+)%/),
  "survey: names of the documents changed": recordIn(NAMES_SURVEY, 1),
  "survey: names no check found": recordIn(NAMES_SURVEY, 2),
  "JP: longest run of holidays": longestJpRun(false),
  "JP: longest run of holidays and weekends": longestJpRun(true),
  "FR data.gouv.fr: first year": fixtureYears("datagouv-jours-feries.json")[0],
  "FR data.gouv.fr: last year": fixtureYears("datagouv-jours-feries.json")[1],
  "UK GOV.UK data: first year": fixtureYears("govuk-bank-holidays.json")[0],
  "UK government lists: first year": fixtureYears("uk-2000-2011-government-lists.json")[0],
  "UK government lists: last year": fixtureYears("uk-2000-2011-government-lists.json")[1],
  "UK proclamations: first year": fixtureYears("uk-1974-1999-proclamations.json")[0],
  "UK proclamations: last year": fixtureYears("uk-1974-1999-proclamations.json")[1],
  "SG data.gov.sg: first year": fixtureYears("datagovsg-public-holidays.json")[0],
  "SG data.gov.sg: last year": fixtureYears("datagovsg-public-holidays.json")[1],
  "version: current": version,
  // Claims about the dates the providers return and about the data (0.32.10; numbersOf)
  "JP: substitute holidays, first date": numbersOf(true, [
    /SUBSTITUTE_START = "([\d-]+)"/.exec(jpRules)![1]!,
  ]),
  "JP: substitute holidays past consecutive holidays, from": numberIn(
    jpRules,
    /SUBSTITUTE_2007 = "(\d{4})-/,
  ),
  "JP: Emperor's Birthday dates": numbersOf(emperorsBirthdays.length === 3, emperorsBirthdays),
  "JP: year of the longest run of holidays": longestJpRunYears(false),
  "JP: year of the longest run of holidays and weekends": longestJpRunYears(true),
  "UK: Early May proclaimed from (England)": firstMayKey(england, "early-may", 1974),
  "UK: spring bank holiday proclaimed from (Scotland)": firstMayKey(scotland, "spring", 1974),
  ...Object.fromEntries(
    scotlandListedOnly.map((date) => [
      `UK: Scotland day of the government lists only, ${date}`,
      numbersOf(scotlandListedReturned, [date]),
    ]),
  ),
  "UK: Scotland days of the government lists only, count": scotlandListedReturned
    ? scotlandListedOnly.length
    : Number.NaN,
  "UK: 2004 Boxing Day (England)": numbersOf(
    keyDate(england, 2004, "boxing-day") === "2004-12-27",
    ["2004-12-27"],
  ),
  "UK: 2004 Christmas Day (England)": numbersOf(
    keyDate(england, 2004, "christmas") === "2004-12-28",
    ["2004-12-28"],
  ),
  "UK: 2nd January in 2000 and 2005 (Scotland)": numbersOf(
    [2000, 2005].every((y) => keyDate(scotland, y, "2nd-january") === `${y}-01-03`),
    ["2000-01-03", "2005-01-03"],
  ),
  "UK: New Year's Day in 2000 and 2005 (Scotland)": numbersOf(
    [2000, 2005].every((y) => keyDate(scotland, y, "new-year") === `${y}-01-04`),
    ["2000-01-04", "2005-01-04"],
  ),
  "UK: unverified days (1974-1999)": proclamations.unverified.length,
  "UK: years of the unverified days": `${Math.min(...unverifiedYears)},${Math.max(...unverifiedYears)}`,
  "UK: year of the annual proclamation not found": [
    ...new Set(
      proclamations.unverified
        .filter((u) => u.division !== "northern-ireland")
        .map((u) => Number(u.date.slice(0, 4))),
    ),
  ].join(","),
  "UK: year of the Northern Ireland Order not found": [
    ...new Set(
      proclamations.unverified
        .filter((u) => u.division === "northern-ireland" && u.date < "1980")
        .map((u) => Number(u.date.slice(0, 4))),
    ),
  ].join(","),
  "UK: years of the Northern Ireland Orders not online": `${Math.min(...niOrderYears)},${Math.max(...niOrderYears)}`,
  "FR: fixed dates": frFixed.length,
  ...Object.fromEntries(frFixed.map((md) => [`FR: fixed date ${md}`, numbersOf(true, [md])])),
  "FR: days counted from Easter": frYear(metropole, 2026).length - frFixed.length,
  "FR: Alsace-Moselle December 26": numbersOf(
    keyDate(alsaceMoselle, 2026, "saint-stephens") === "2026-12-26" &&
      keyDate(metropole, 2026, "saint-stephens") === undefined,
    ["12-26"],
  ),
  "FR: Ascension Day on May 1": numbersOf(
    ascensionOn("05-01").length > 0,
    ascensionOn("05-01").map((y) => `${y}-05-01`),
  ),
  "FR: Ascension Day on May 8": numbersOf(
    ascensionOn("05-08").length > 0,
    ascensionOn("05-08").map((y) => `${y}-05-08`),
  ),
  "SG: years the data differs from the gazette": sgDiffYears.join(","),
  "SG: substitute days missing in the data (2022)": sgMissing(2022),
  "TypeScript: versions checked": typeScriptVersions,
  // Claims of the guide about results of the implementation (0.32.10, the rebuild: before, they were rows of the
  // kind "example")
  "JP: substitute holidays, first date (written in full)": /SUBSTITUTE_START = "([\d-]+)"/.exec(
    jpRules,
  )![1]!,
  "dates: first and last": [
    isValidDate("1000-01-01") && !isValidDate("0999-12-31") ? "1000-01-01" : "",
    isValidDate("9999-12-31") ? "9999-12-31" : "",
  ].join(","),
  ...dateFacts(
    "JP: the day before the run of holidays in May 2026",
    goldenWeek2026.filter((d) => !jp2026.has(d)).join() === "2026-05-02",
    "2026-05-02",
  ),
  ...dateFacts("JP: holiday 2026-05-04", jp2026.has("2026-05-04"), "2026-05-04"),
  ...dateFacts("JP: holiday 2026-05-05", jp2026.has("2026-05-05"), "2026-05-05"),
  ...dateFacts(
    "JP: dayBeforeHoliday with keys childrens does not match May 2, 2026",
    !childrensEve2026.includes("2026-05-02") &&
      jp2026.get("2026-05-03")?.key === "constitution-memorial",
    "2026-05-02",
  ),
  ...dateFacts(
    "JP: Labour Thanksgiving Day on a Monday in 2026",
    jp2026.get("2026-11-23")?.key === "labor-thanksgiving" &&
      new Date("2026-11-23T00:00:00Z").getUTCDay() === 1,
    "2026-11-23",
  ),
  ...dateFacts(
    "year-end closure: last business day of December 2026",
    lastBusinessDay(yearEnd, "2026-12-31") === "2026-12-30",
    "2026-12-30",
  ),
  ...dateFacts(
    "year-end closure: last business day of October 2026 (a Saturday 31st)",
    lastBusinessDay(yearEnd, "2026-10-31") === "2026-10-30" &&
      new Date("2026-10-31T00:00:00Z").getUTCDay() === 6,
    "2026-10-30",
  ),
  "UK: local times that do not exist or occur twice": ukShiftTimes,
  "cutoff: an input at 14:00 (before 14:00:30, after 14:00)": cutoffMinutes[0]!,
  "cutoff: an input at 14:01 (after 14:00:30)": cutoffMinutes[1]!,
  ...dateFacts(
    "year-end closure: October 31, 2026 is a Saturday",
    new Date("2026-10-31T00:00:00Z").getUTCDay() === 6,
    "2026-10-31",
  ),
  // withSubstituteDays across a year (the provider document): a Sunday December 31 (2023) moves to January 1 of the
  // next year, and with "previous" a Saturday January 1 (2022) moves to December 31 of the previous year
  ...dateFacts(
    "withSubstituteDays: a Sunday December 31",
    new Date("2023-12-31T00:00:00Z").getUTCDay() === 0 &&
      substituteOf("2023-12-31", "next") === "2024-01-01",
    "2023-12-31",
  ),
  ...dateFacts(
    "withSubstituteDays: its substitute, January 1",
    substituteOf("2023-12-31", "next") === "2024-01-01",
    "2024-01-01",
  ),
  ...dateFacts(
    "withSubstituteDays: a Saturday January 1",
    new Date("2022-01-01T00:00:00Z").getUTCDay() === 6 &&
      substituteOf("2022-01-01", "previous") === "2021-12-31",
    "2022-01-01",
  ),
  ...dateFacts(
    "withSubstituteDays: its substitute, December 31",
    substituteOf("2022-01-01", "previous") === "2021-12-31",
    "2021-12-31",
  ),
  "providers: countries": Object.keys(
    (JSON.parse(readFileSync("package.json", "utf8")) as { exports: Record<string, unknown> })
      .exports,
  ).filter((k) => /^\.\/[a-z]{2}$/.test(k)).length,
  "diagnostics: days around the month of a specific date": numberIn(
    diagnoseSource,
    /edge - day \+ 1 - (\d+), lo\)/,
  ),
  "diagnostics: days after the week of a week rule": numberIn(
    diagnoseSource,
    /byWeek \? Math\.max\(reach, last \+ (\d+)\)/,
  ),
  "pnpm check sample: calendar oracle": numberIn(oracleTest, /^const SAMPLE_EVERY = (\d+);$/m),
  "pnpm check sample: schedule oracle": numberIn(
    oracleTest,
    /^const SCHEDULE_SAMPLE_EVERY = (\d+);$/m,
  ),
  // The first sampleEvery of test/support/sites.ts is that of DIAGNOSE_PROPERTY (the short provider and no provider)
  "pnpm check sample: diagnostics properties": numberIn(sitesSupport, /^ {2}sampleEvery: (\d+),$/m),
  // The second sampleEvery of test/support/sites.ts is that of DIAGNOSE_WIDE (the property tests of 0.32.8)
  "pnpm check sample: diagnostics properties of 0.32.8": numberIn(
    sitesSupport,
    /^ {2}sampleEvery: \d+,$[\s\S]*?^ {2}sampleEvery: (\d+),$/m,
  ),
  "pnpm check sample: T5": numberIn(removalEdgesTest, /^const EXTRACT = (\d+);$/m),
  "pnpm check sample: random removal tests": numberIn(
    removalSample,
    /^export const REMOVAL_SAMPLE_EVERY = (\d+);$/m,
  ),
  "file-retry: tries": numberIn(fileRetry, /^export const WRITE_ATTEMPTS = (\d+);$/m),
  "file-retry: wait (ms)": numberIn(fileRetry, /^export const WRITE_WAIT_MS = (\d+);$/m),
  "data-watch: time of the schedule (Japan time)": dataWatchTime,
  // Values of the implementation and of the scripts that the documents state
  "date-time fraction digits: fewest": fractionDigits.fewest,
  "date-time fraction digits: most": fractionDigits.most,
  "date-time fraction digits: rejected from": fractionDigits.rejectedFrom,
  "date-time fraction digits: read": numberIn(inputSource, /padEnd\((\d+), "0"\)\.slice\(0, \1\)/),
  "closing day: first": smallestClosingDay,
  "closing day: largest": largestClosingDay,
  "closing day: the last day, -N": lastClosingDay,
  "diagnostics: removal passes, at most candidates +": numberIn(
    diagnoseSource,
    /const maxPasses = candidates\.length \+ dates\.length \+ (\d+);/,
  ),
  "UK: providers": [england, wales, scotland, northernIreland].length,
  "input boundary: longest array": longestArray(),
  "provider: holidays in a year, at most": mostHolidays(),
  "date input: the missing one of hour and minute": missingTimeField(),
  "job-time: notice above the median ×": numberIn(
    jobTimeParts,
    /^export const NOTICE_RATIO = ([\d.]+);$/m,
  ),
  "job-time: recent runs": numberIn(jobTimeParts, /^export const RECENT_RUNS = (\d+);$/m),
  "job-time: wait before the retry (s)":
    Number(
      (/^export const RETRY_WAIT_MS = ([\d_]+);$/m.exec(jobTimeParts)?.[1] ?? "").replaceAll(
        "_",
        "",
      ),
    ) / 1000,
  "check-size: headroom, measurement above the limit ×":
    1 - numberIn(checkSize, /^const HEADROOM = ([\d.]+);$/m),
  "check-size: raise, the measurement ×": numberIn(checkSize, /^const RAISE = ([\d.]+);$/m),
  "check-size: raise, rounded up to (bytes)": numberIn(
    checkSize,
    /^const raisedLimitFor = \(size: number\): number => Math\.ceil\(\(size \* RAISE\) \/ (\d+)\) \* \1;$/m,
  ),
  "CI: promise-inventory shards": matrixLength("promise-inventory", "shard"),
  "CI: promise-claims parts": matrixLength("promise-claims", "part"),
  "CI: promise-coverage-part parts": matrixLength("promise-coverage-part", "part"),
  "pnpm check: promise inventory, one in": numberIn(
    readFileSync("package.json", "utf8"),
    /promise-inventory\.ts --every (\d+)/,
  ),
  "check-size: headroom (%)": numberIn(checkSize, /^const HEADROOM = ([\d.]+);$/m) * 100,
  "check-size: lower below (% of the limit)":
    numberIn(checkSize, /^const LOWER_BELOW = ([\d.]+);$/m) * 100,
  "measure-bundle: gzip level": numberIn(
    readFileSync("scripts/measure-bundle.ts", "utf8"),
    /gzipSync\(out, \{ level: (\d+) \}\)/,
  ),
  "bench-compare: fails above the base ×": numberIn(
    readFileSync("scripts/bench-compare.ts", "utf8"),
    /argValue\("--ratio", "(\d+)"\)/,
  ),
  "result-compare-wide: default scale": numberIn(
    readFileSync(".github/workflows/result-compare-wide.yml", "utf8"),
    /scale="\$\{SCALE_INPUT:-(\d+)\}"/,
  ),
  "time zone names kept, at most": numberIn(
    inputSource,
    /if \(zoneNames\.size >= (\d+)\) zoneNames\.clear\(\);/,
  ),
  "language tags kept, at most": numberIn(
    readFileSync("src/core/names.ts", "utf8"),
    /if \(canonicalTags\.size >= (\d+)\) canonicalTags\.clear\(\);/,
  ),
  "searchDayLimit: smallest": (() => {
    const ok = (n: number): boolean => {
      try {
        createCalendar({ searchDayLimit: n });
        return true;
      } catch {
        return false;
      }
    };
    return ok(1) && !ok(0) && !ok(0.5) ? 1 : Number.NaN;
  })(),
  "scan range without a provider: the year after": numberIn(patternLabel, /checked \d+-(\d+)/) + 1,
  "scan range without a provider: the year before": numberIn(patternLabel, /checked (\d+)-/) - 1,
  "remainder + cycle: largest":
    2 * largestFar(5, (n) => ({ cycle: n, anchor: "2026-01-05", positions: [1] })),
  "test:tz: zones": (
    readFileSync("scripts/test-tz.ts", "utf8").match(/^const ZONES = \[([\s\S]*?)^\];/m)?.[1] ?? ""
  )
    .split("\n")
    .filter((l) => /^\s+"/.test(l)).length,
  "pnpm check kept trials: T5": keptOf(removalEdgesTest, "T5_KEPT"),
  "pnpm check kept trials: diagnostics properties": keptOf(propertiesTest, "PROPERTY_KEPT"),
  "pnpm check kept trials: diagnostics properties of 0.32.8 (wide)": keptOf(
    propertiesTest,
    "WIDE_KEPT",
  ),
  "pnpm check kept trials: diagnostics properties of 0.32.8 (throw)": keptOf(
    propertiesTest,
    "THROW_KEPT",
  ),
  "pnpm check kept trials: removal (calendar)": keptOf(removalTest, "CALENDAR_KEPT"),
  "pnpm check kept trials: removal (basis)": keptOf(removalBasisTest, "BASIS_KEPT"),
  "pnpm check kept trials: schedule oracle": keptOf(oracleTest, "SCHEDULE_KEPT"),
};

/**
 * Whether a number of a document states a fact: equals its value (a list fact such as the CI majors contains it).
 * @param fact - A key of {@link FACTS}.
 * @param text - The number as written.
 * @returns true when the number states the value.
 */
export function statesFact(fact: string, text: string): boolean {
  const value = FACTS[fact];
  if (value === undefined) return false;
  const n = text.replaceAll(",", "");
  if (typeof value === "number") return Number(n) === value;
  return value.split(",").includes(n);
}

/**
 * The numbers of the documents as checked: file → numbers, each with its key (the text around it and, when the
 * same text occurs again, its order).
 * @param read - Reads a file.
 * @returns File → [key, number text][].
 */
export function documentNumbers(
  read: (file: string) => string = (f) => readFileSync(f, "utf8"),
): Map<string, [string, string][]> {
  return new Map(
    [...documentNumberLines(read)].map(([file, list]) => [
      file,
      list.map(([at, text]) => [at, text]),
    ]),
  );
}

/**
 * The numbers of the documents with the line of prose each is in (documentNumbers, with the line).
 * @param read - Reads a file.
 * @returns File → [key, number text, line][].
 */
export function documentNumberLines(
  read: (file: string) => string = (f) => readFileSync(f, "utf8"),
): Map<string, [string, string, string][]> {
  const out = new Map<string, [string, string, string][]>();
  for (const file of PROSE_DOCUMENTS) {
    const raw = read(file);
    const text = HISTORY_DOCUMENTS.has(file) ? currentPart(raw, version) : raw;
    const seen = new Map<string, number>();
    const list: [string, string, string][] = [];
    for (const { line, text: l } of proseLines(text)) {
      // The heading of a version in the CHANGELOG ("## [0.32.10] - 2026-11-30"): its date is set on the day of the
      // release (RELEASING.md), so it is not a number of the prose to keep in the table
      if (/^## \[\d+\.\d+\.\d+\] - \d{4}-\d\d-\d\d$/.test(l.trim())) continue;
      for (const n of proseNumbers(l, line)) {
        const k = seen.get(n.context) ?? 0;
        seen.set(n.context, k + 1);
        list.push([k === 0 ? n.context : `${n.context} #${k + 1}`, n.text, l]);
      }
    }
    out.set(file, list);
  }
  return out;
}

/**
 * The reasons a row of the kind "record" may have, each with the form its number must have: a version is written as a version; a recorded value (a count or a time measured or
 * decided at a time) is written in a line with the date or the version it belongs to; a number of a standard follows
 * the name of the standard; a size is in KB; a time has its unit; a year of a document is a year; a day is a date.
 * The description of an outside source or runtime has no form of its own.
 */
export const RECORD_FORMS: Readonly<Record<string, (number: string, line: string) => boolean>> = {
  "バージョンの名前（変更の記録・参照）": (n) => /^\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?$/.test(n),
  "記録の値（決めたとき・測ったときの数・時間・件数。比べる相手がない）": (n, line) =>
    // The number itself is taken out where it stands alone (not inside a date or a version)
    line
      .replace(new RegExp(`(?<![\\d.,:-])${n.replace(/[.]/g, "\\.")}(?![\\d.,:])`, "g"), " ")
      .match(/\d{4}-\d\d-\d\d|(?<![\d.])\d+\.\d+\.\d+(?![\d.])|(?<![\d.])0\.\d+(?![\d.])/) !== null,
  "規格の番号（ISO 8601・RFC 3339・BCP 47・ISO 3166 の名前の一部）": (n, line) =>
    new RegExp(`(?:ISO|RFC|BCP)[\\s-]*(?:\\d+[\\s-]*)*${n.replace(/[.]/g, "\\.")}`).test(line),
  "外部の資料・実行環境の説明（data.gouv.fr の公開の範囲、官報の公表の月、夏時間の切り替え、地方平均時の時代）。実装やデータの値ではない":
    () => true,
  "測った値（min+gzip のサイズの目安。測り方が check-size と違うので比べない）": (n, line) =>
    new RegExp(`${n.replace(/[.]/g, "\\.")}\\s*KB`).test(line),
  "資料の説明の年（法令・告示の年）": (n) => /^\d{4}$/.test(n),
  "測った値の目安（実行時間と、その比）": (n, line) =>
    new RegExp(`${n.replace(/[.]/g, "\\.")}\\s*(?:秒|ms|分|ミリ秒|seconds?|minutes?|倍)`).test(
      line,
    ),
  "決めた日（メンテナーの決定の日。記録）": (n) => /^\d{4}-\d\d-\d\d$/.test(n),
};

/** A row of the kind "record" whose number does not have the form of its reason, or that states a fact */
export interface FormProblem {
  readonly file: string;
  readonly at: string;
  readonly problem: string;
}

/**
 * The rows of the kind "record" whose reason is not one of RECORD_FORMS, whose number does not have the form of the
 * reason, or whose number equals the value of a fact of 100 or more that is not a year (a value of the implementation
 * is a fact).
 * @param lines - Result of {@link documentNumberLines}.
 * @param table - File → rows.
 * @param facts - The facts (name → value).
 * @returns The problems, in the order of the documents.
 */
export function recordFormProblems(
  lines: ReadonlyMap<string, [string, string, string][]>,
  table: Readonly<Record<string, readonly NumberRow[]>>,
  facts: Readonly<Record<string, number | string>> = FACTS,
): FormProblem[] {
  const factValues = new Map<number, string>();
  for (const [name, v] of Object.entries(facts))
    // A year (1000-2999) of a fact is left out: a year in a record is most often the year of the record itself
    if (typeof v === "number" && v >= 100 && !(v >= 1000 && v <= 2999) && !factValues.has(v))
      factValues.set(v, name);
  const out: FormProblem[] = [];
  for (const [file, list] of lines) {
    const rows = new Map((table[file] ?? []).map((r) => [r.at, r]));
    for (const [at, text, line] of list) {
      const row = rows.get(at);
      if (row?.kind !== "record") continue;
      const form = RECORD_FORMS[row.reason ?? ""];
      if (form === undefined) out.push({ file, at, problem: "理由が決まった分類にない" });
      else if (!form(text, line)) out.push({ file, at, problem: "理由の形に合わない" });
      const fact = /^[\d,]+$/.test(text)
        ? factValues.get(Number(text.replaceAll(",", "")))
        : undefined;
      if (fact !== undefined) out.push({ file, at, problem: `事実（${fact}）と同じ値` });
    }
  }
  return out;
}

/**
 * The problems of the numbers against the table.
 * @param numbers - Result of {@link documentNumbers}.
 * @param table - File → rows.
 * @returns The problems and the counts per kind.
 */
export function numbersProblems(
  numbers: ReadonlyMap<string, [string, string][]>,
  table: Readonly<Record<string, readonly NumberRow[]>>,
): { problems: string[]; counts: Record<string, number> } {
  const problems: string[] = [];
  const counts: Record<string, number> = {};
  for (const [file, list] of numbers) {
    const rows = new Map((table[file] ?? []).map((r) => [r.at, r]));
    const used = new Set<string>();
    for (const [at, text] of list) {
      const row = rows.get(at);
      if (!row) {
        problems.push(`${file}: the number ${text} (${at}) has no row in ${TABLE}`);
        continue;
      }
      used.add(at);
      counts[row.kind] = (counts[row.kind] ?? 0) + 1;
      if (row.kind === "fact") {
        if (row.fact === undefined || !(row.fact in FACTS))
          problems.push(`${TABLE}: ${file} ${at}: unknown fact ${String(row.fact)}`);
        else if (!statesFact(row.fact, text))
          problems.push(
            `${file}: ${at} says ${text}, but ${row.fact} is ${String(FACTS[row.fact])}`,
          );
      } else if (!row.reason || row.reason.trim() === "")
        problems.push(`${TABLE}: ${file} ${at}: a ${row.kind} needs a reason`);
    }
    for (const at of rows.keys())
      if (!used.has(at)) problems.push(`${TABLE}: ${file} ${at}: no such number in the document`);
  }
  for (const file of Object.keys(table))
    if (!numbers.has(file)) problems.push(`${TABLE}: ${file} is not a checked document`);
  return { problems, counts };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--facts")) {
    for (const [k, v] of Object.entries(FACTS)) console.log(`${k}: ${String(v)}`);
    process.exit(0);
  }
  const table = JSON.parse(readFileSync(TABLE, "utf8")) as Record<string, NumberRow[]>;
  const lines = documentNumberLines();
  const { problems, counts } = numbersProblems(documentNumbers(), table);
  // The forms of the rows of the kind "record": the rows that do not fit are recorded (etc/doc-number-forms.json;
  // 0.35.0 fixes them), and the record must equal what is found
  const forms = recordFormProblems(lines, table);
  const recorded = JSON.parse(readFileSync(FORMS_LIST, "utf8")) as {
    rows: {
      file: string;
      at: string;
      problem: string;
      cause?: string;
      in035?: string;
      reason?: string;
    }[];
  };
  const key = (r: { file: string; at: string; problem: string }): string =>
    `${r.file} ${r.at} ${r.problem}`;
  const found = new Set(forms.map(key));
  const listed = new Set(recorded.rows.map(key));
  for (const f of forms)
    if (!listed.has(key(f)))
      problems.push(`${f.file}: ${f.at}: ${f.problem} (not in ${FORMS_LIST})`);
  for (const r of recorded.rows)
    if (!found.has(key(r))) problems.push(`${FORMS_LIST}: a stale row: ${key(r)}`);
  problems.push(...markProblems(FORMS_LIST, recorded.rows, key));
  if (process.argv.includes("--print-forms")) {
    console.log(JSON.stringify(forms, null, 2));
    process.exit(0);
  }
  if (problems.length > 0) {
    for (const p of problems.slice(0, 50)) console.error(`NG   ${p}`);
    console.error(`FAILED ${problems.length} problem(s)`);
    process.exit(1);
  }
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  console.log(
    `OK   doc numbers: ${total} numbers in ${PROSE_DOCUMENTS.length} files (fact ${counts["fact"] ?? 0}, count ${counts["count"] ?? 0}, example ${counts["example"] ?? 0}, record ${counts["record"] ?? 0}); records whose form does not fit, as in ${FORMS_LIST}: ${forms.length}`,
  );
}
