// The public functions and methods, with a sample of a correct call for each (shared by test/argument-errors.test.ts,
// test/throws-documented.test.ts, test/read-once.test.ts and test/input-forms.test.ts, so that the samples are kept
// in one place).
// The targets are enumerated at run time from the modules and from calendars and schedules made by this library;
// publicEntries() checks them against the public names of etc/api.md (a public function or method without a target,
// or a target that etc/api.md does not name, is found by the tests that use it).
import { readdirSync, readFileSync } from "node:fs";
import ts from "typescript";
import * as root from "../../src/index.ts";
import * as provider from "../../src/provider/index.ts";
import * as diagnose from "../../src/diagnose/index.ts";
import * as jpModule from "../../src/jp/index.ts";
import { jp } from "../../src/jp/index.ts";
import { england } from "../../src/uk/index.ts";
import { sg } from "../../src/sg/index.ts";
import { metropole } from "../../src/fr/index.ts";
import * as catalog from "./catalog.ts";

export type Fn = (...args: unknown[]) => unknown;

/** Wrong values (one per kind) */
export const WRONG: readonly [string, () => unknown][] = [
  ["null", () => null],
  ["数", () => 0],
  ["文字列", () => "x"],
  ["空のオブジェクト", () => ({})],
  ["配列", () => []],
  ["関数", () => () => true],
  ["Symbol", () => Symbol("s")],
  ["BigInt", () => 1n],
  // A value for which JSON.stringify throws while the message is built (goes through the catch of describeValue
  // in errors.ts)
  ["JSON にできないオブジェクト", () => ({ n: 1n })],
];

export const D = "2026-11-20";
export const DT = "2026-11-20T10:00";
export const calendar = root.createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
export const schedule = root.createSchedule({
  holidayProvider: jp,
  weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
});
export const fromSchedule = root.createCalendarFromSchedule(schedule, (v) => v === "o");
export const combined = root.combineCalendars([calendar, fromSchedule], { open: "all" });

/** Samples of correct calls (optional arguments are written too, up to the position that is checked) */
export const SAMPLES: Readonly<Record<string, () => unknown[]>> = {
  // Root
  addDays: () => [D, 1],
  diffDays: () => [D, "2026-11-30"],
  isValidDate: () => [D],
  weekdayOf: () => [D],
  monthOf: () => [D],
  // closingMonth and closingPeriod of the root and the calendar methods have different arguments (the sample
  // names differ)
  closingMonth: () => [D, 20],
  closingPeriod: () => ["2026-11", 20],
  "calendar.closingMonth": () => [D, 20, { convention: "following" }],
  "calendar.closingPeriod": () => ["2026-11", 20, { convention: "following" }],
  isBizdaysError: () => [new Error()],
  toDateString: () => [DT, "Asia/Tokyo"],
  toDateTimeParts: () => [DT, "Asia/Tokyo"],
  toInstant: () => [D, "10:00", "Asia/Tokyo"],
  createCalendar: () => [{ holidayProvider: jp }],
  createSchedule: () => [{ weekdayValues: [1, 1, 1, 1, 1, 1, 1] }],
  combineCalendars: () => [[calendar, fromSchedule], { open: "all" }],
  createCalendarFromSchedule: () => [schedule, (v: unknown) => v === "o", {}],
  // bizdays-toolkit/provider
  daysInMonth: () => [2026, 2],
  lengthOfMonth: () => [2026, 2],
  isLeapYear: () => [2024],
  easterSunday: () => [2026],
  nthWeekdayOfMonth: () => [2026, 11, 1, 2],
  substituteDays: () => [
    [{ date: "2026-11-22", name: "x", nameEn: "x", kind: "public", confirmed: true }],
    { directions: { 0: "next" }, kind: "substitute" },
  ],
  withSubstituteDays: () => [
    [{ date: "2026-11-22", name: "x", nameEn: "x", kind: "public", confirmed: true }],
    { directions: { 0: "next" }, kind: "substitute" },
  ],
  // bizdays-toolkit/diagnose
  diagnoseCalendar: () => [{ holidayProvider: jp }, { asOf: D }],
  diagnoseSchedule: () => [{ weekdayValues: [1, 1, 1, 1, 1, 1, 1] }, { asOf: D }],
  migrateCalendarOptions: () => [{ holidayProvider: jp }],
  migrateScheduleOptions: () => [{ weekdayValues: [1, 1, 1, 1, 1, 1, 1] }],
  // bizdays-toolkit/jp
  getHoliday: () => [D],
  holidayOn: () => [D],
  holidaysBetween: () => [D, "2026-12-31"],
  holidaysInYear: () => [2026],
  isHoliday: () => [D],
  toJapanDate: () => [DT],
  toJapanDateTime: () => [DT],
  // Methods of calendars and schedules
  dateOf: () => [DT],
  civilOf: () => [DT],
  instantOf: () => [D, "10:00"],
  today: () => [new Date()],
  dayInfoOn: () => [D],
  dayInfo: () => [D],
  daysBetween: () => [D, "2026-11-30"],
  isBusinessDay: () => [D],
  nextBusinessDay: () => [D],
  previousBusinessDay: () => [D],
  nextClosedDay: () => [D],
  previousClosedDay: () => [D],
  businessDayOnOrAfter: () => [DT, { cutoff: "14:00" }],
  businessDayOnOrBefore: () => [D],
  addBusinessDays: () => [D, 3],
  diffBusinessDays: () => [D, "2026-11-30"],
  businessDatesBetween: () => [D, "2026-11-30"],
  businessDaysBetween: () => [D, "2026-11-30"],
  listBusinessDays: () => [D, "2026-11-30"],
  adjust: () => [D, { convention: "following" }],
  nthBusinessDayOfMonth: () => ["2026-11", 3],
  firstBusinessDayOfMonth: () => ["2026-11"],
  lastBusinessDayOfMonth: () => ["2026-11"],
  dueDate: () => ["2026-11", { dayOfMonth: 25, convention: "following" }],
  valueOn: () => [D],
};

/** Where a target comes from: a module of a subpath, a provider of this library, or a made calendar or schedule */
export type Owner =
  | "root"
  | "provider"
  | "diagnose"
  | "jp"
  | "jp.provider"
  | "england"
  | "sg"
  | "metropole"
  | "calendar"
  | "combined"
  | "fromSchedule"
  | "schedule";

/** A target: [display name, sample name, function, owner, member name] */
export type Target = [string, string, Fn, Owner, string];

/** The target functions and methods (deprecated ones included; publicEntries tells which are deprecated) */
export function targets(): Target[] {
  const out: Target[] = [];
  const add = (owner: Owner, label: string, obj: object): void => {
    for (const [name, v] of Object.entries(obj)) {
      if (typeof v !== "function") continue;
      const method = owner !== "root" && (name === "closingMonth" || name === "closingPeriod");
      out.push([`${label}.${name}`, method ? `calendar.${name}` : name, v as Fn, owner, name]);
    }
  };
  add("root", "root", root);
  add("provider", "provider", provider);
  add("diagnose", "diagnose", diagnose);
  add("jp", "jp", jpModule);
  add("jp.provider", "jp", jp);
  add("england", "england", england);
  add("sg", "sg", sg);
  add("metropole", "metropole", metropole);
  add("calendar", "calendar", calendar);
  add("combined", "combined", combined);
  add("fromSchedule", "fromSchedule", fromSchedule);
  add("schedule", "schedule", schedule);
  return out;
}

/** The subpath (a heading of etc/api.md) of an owner that is a module, and the interface of the made values */
const SUBPATH: Partial<Record<Owner, string>> = {
  root: "bizdays-toolkit",
  provider: "bizdays-toolkit/provider",
  diagnose: "bizdays-toolkit/diagnose",
  jp: "bizdays-toolkit/jp",
};
const INTERFACE: Partial<Record<Owner, readonly string[]>> = {
  calendar: ["Calendar", "HolidayLookup"],
  combined: ["Calendar", "HolidayLookup"],
  fromSchedule: ["Calendar", "HolidayLookup"],
  schedule: ["Schedule", "HolidayLookup"],
  "jp.provider": ["HolidayProvider"],
  england: ["HolidayProvider"],
  sg: ["HolidayProvider"],
  metropole: ["HolidayProvider"],
};

/** The public names of etc/api.md: functions per subpath and methods per interface, with @deprecated */
export interface ApiNames {
  /** "bizdays-toolkit/jp" -> name -> deprecated */
  readonly functions: ReadonlyMap<string, ReadonlyMap<string, boolean>>;
  /** "Calendar" -> method names (in the order of the interface) */
  readonly methods: ReadonlyMap<string, readonly string[]>;
}

/**
 * Reads the functions and the methods of Calendar, Schedule, HolidayLookup and HolidayProvider from the text of
 * etc/api.md. A function is a `declare function` or a `declare const` of a function type (typeof); a deprecated
 * function has @deprecated in its heading.
 * @param text - The text of etc/api.md.
 * @returns The names.
 */
export function apiNames(text: string): ApiNames {
  const functions = new Map<string, Map<string, boolean>>();
  const methods = new Map<string, string[]>();
  let subpath = "";
  let heading: { name: string; deprecated: boolean } | undefined;
  let inInterface: string | undefined;
  for (const line of text.split("\n")) {
    const sub = /^## (\S+)$/.exec(line);
    if (sub) {
      subpath = sub[1]!;
      functions.set(subpath, new Map());
      continue;
    }
    const h = /^### (\S+) \((@[^)]*)\)$/.exec(line);
    if (h) {
      heading = { name: h[1]!, deprecated: h[2]!.includes("@deprecated") };
      inInterface = undefined;
      continue;
    }
    if (heading === undefined) continue;
    if (
      line.startsWith("export declare function ") ||
      /^export declare const \w+: typeof /.test(line)
    ) {
      functions.get(subpath)!.set(heading.name, heading.deprecated);
      continue;
    }
    const i = /^export interface (Calendar|Schedule|HolidayLookup|HolidayProvider)\b/.exec(line);
    if (i) {
      inInterface = i[1]!;
      if (!methods.has(inInterface)) methods.set(inInterface, []);
      continue;
    }
    if (inInterface !== undefined) {
      if (line === "}") {
        inInterface = undefined;
        continue;
      }
      const m = /^ {4}(\w+)(?:<[^>]*>)?\(/.exec(line);
      if (m && !methods.get(inInterface)!.includes(m[1]!)) methods.get(inInterface)!.push(m[1]!);
    }
  }
  return { functions, methods };
}

/**
 * The members of interfaces and object types of src whose TSDoc has @deprecated (etc/api.md has no TSDoc of
 * members), read with the TypeScript compiler.
 * @param srcDir - The src directory.
 * @returns "Type.member" names.
 */
export function deprecatedKeys(srcDir: URL): Set<string> {
  const out = new Set<string>();
  const files = (readdirSync(srcDir, { recursive: true }) as string[]).filter((f) =>
    f.endsWith(".ts"),
  );
  for (const file of files) {
    const text = readFileSync(new URL(file.replaceAll("\\", "/"), srcDir), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (owner: string, node: ts.Node): void => {
      if (ts.isPropertySignature(node) || ts.isMethodSignature(node)) {
        if (node.name !== undefined && ts.isIdentifier(node.name))
          if (ts.getJSDocTags(node).some((t) => t.tagName.text === "deprecated"))
            out.add(`${owner}.${node.name.text}`);
      }
      ts.forEachChild(node, (child) => visit(owner, child));
    };
    for (const statement of source.statements)
      if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement))
        visit(statement.name.text, statement);
  }
  return out;
}

/**
 * The members of the public interfaces whose TSDoc has @deprecated (etc/api.md has no TSDoc of members), read from
 * src with the TypeScript compiler.
 * @param srcDir - The src directory.
 * @returns "Interface.member" names.
 */
export function deprecatedMembers(srcDir: URL): Set<string> {
  const out = new Set<string>();
  const files = (readdirSync(srcDir, { recursive: true }) as string[]).filter((f) =>
    f.endsWith(".ts"),
  );
  for (const file of files) {
    const text = readFileSync(new URL(file.replaceAll("\\", "/"), srcDir), "utf8");
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    for (const statement of source.statements) {
      if (!ts.isInterfaceDeclaration(statement)) continue;
      const owner = statement.name.text;
      if (!["Calendar", "Schedule", "HolidayLookup", "HolidayProvider"].includes(owner)) continue;
      for (const member of statement.members) {
        if (member.name === undefined || !ts.isIdentifier(member.name)) continue;
        if (ts.getJSDocTags(member).some((t) => t.tagName.text === "deprecated"))
          out.add(`${owner}.${member.name.text}`);
      }
    }
  }
  return out;
}

/** A public entry: a target with the name of its documentation and whether it is deprecated */
export interface Entry {
  readonly label: string;
  readonly sample: string;
  readonly fn: Fn;
  readonly owner: Owner;
  readonly member: string;
  /** "addDays", "jp/holidayOn", "provider/withSubstituteDays", "Calendar.adjust", "HolidayProvider.holidaysInYear" */
  readonly docName: string;
  readonly deprecated: boolean;
}

/**
 * The targets with their names in etc/api.md. Problems are a target that etc/api.md does not name and a public
 * function or method that no target reaches.
 * @returns The entries and the problems.
 */
export function publicEntries(): { entries: Entry[]; problems: string[] } {
  const api = apiNames(readFileSync(new URL("../../etc/api.md", import.meta.url), "utf8"));
  const deprecated = deprecatedMembers(new URL("../../src/", import.meta.url));
  const problems: string[] = [];
  const entries: Entry[] = [];
  const reached = new Set<string>();
  for (const [label, sample, fn, owner, member] of targets()) {
    const subpath = SUBPATH[owner];
    if (subpath !== undefined) {
      const fns = api.functions.get(subpath)!;
      if (!fns.has(member)) {
        problems.push(`${label}: not a function of ${subpath} in etc/api.md`);
        continue;
      }
      const prefix = owner === "root" ? "" : `${owner}/`;
      reached.add(`${subpath}:${member}`);
      entries.push({
        label,
        sample,
        fn,
        owner,
        member,
        docName: prefix + member,
        deprecated: fns.get(member)!,
      });
      continue;
    }
    const owners = INTERFACE[owner]!.filter((i) => api.methods.get(i)?.includes(member));
    if (owners.length === 0) {
      problems.push(`${label}: not a method of ${INTERFACE[owner]!.join(" or ")} in etc/api.md`);
      continue;
    }
    const docName = `${owners[0]}.${member}`;
    reached.add(docName);
    entries.push({
      label,
      sample,
      fn,
      owner,
      member,
      docName,
      deprecated: deprecated.has(docName),
    });
  }
  for (const [subpath, fns] of api.functions)
    for (const name of fns.keys())
      if (!reached.has(`${subpath}:${name}`) && SUBPATH_REACHED.has(subpath))
        problems.push(`${subpath}: ${name} of etc/api.md has no target`);
  for (const [i, names] of api.methods)
    for (const name of names)
      if (!reached.has(`${i}.${name}`)) problems.push(`${i}.${name} of etc/api.md has no target`);
  return { entries, problems };
}

/** The subpaths whose functions are all targets (the country subpaths export providers, not functions) */
const SUBPATH_REACHED = new Set(Object.values(SUBPATH));

/**
 * A holiday provider written by a caller (a plain object, not frozen, so that the checks can wrap it and the
 * holidays it returns): the holidays of jp in 2020-2030, with key and names.
 * @returns A new provider.
 */
export function callerProvider(): Record<string, unknown> {
  return {
    id: "CALLER",
    timeZone: "Asia/Tokyo",
    supportedYears: { from: 2020, to: 2030 },
    dataVersion: "1",
    confirmedThrough: 2027,
    holidaysInYear(year: number) {
      return jp.holidaysInYear(year).map((h) => ({
        date: h.date,
        name: h.name,
        nameEn: h.nameEn,
        kind: h.kind,
        confirmed: h.confirmed,
        key: h.key ?? "k",
        names: { en: h.nameEn },
      }));
    },
  };
}

/** A date input whose fields are getters of its prototype (the form of a real Temporal value) */
class PrototypeDate {
  get year(): number {
    return 2026;
  }
  get month(): number {
    return 11;
  }
  get day(): number {
    return 20;
  }
}

/** The forms of a date input other than a string, for D (2026-11-20; the time ones at 10:00 in Tokyo) */
export const DATE_FORMS: readonly [string, () => unknown][] = [
  ["年月日", () => ({ year: 2026, month: 11, day: 20 })],
  ["時刻つき", () => ({ year: 2026, month: 11, day: 20, hour: 10, minute: 0 })],
  ["瞬間", () => ({ epochMilliseconds: Date.UTC(2026, 10, 20, 1) })],
  ["暦つき", () => ({ year: 2026, month: 11, day: 20, calendarId: "iso8601" })],
  ["プロトタイプの getter", () => new PrototypeDate()],
];

const holidayItems = (): Record<string, unknown>[] => [
  {
    date: "2026-11-22",
    name: "x",
    nameEn: "x",
    kind: "public",
    confirmed: true,
    key: "x",
    names: { fr: "x" },
  },
  { date: "2026-11-29", name: "y", nameEn: "y", kind: "public", confirmed: false },
];

/**
 * More samples of correct calls, for the places the minimal samples do not reach (the policy consultation of
 * 0.35.0, 1-2: the elements of the options, the method options, the arrays and the providers of the caller).
 * Options of every rule shape come from the catalog (catalogOptions); a date input of every form comes from
 * DATE_FORMS.
 */
export const RICH_SAMPLES: Readonly<Record<string, readonly (() => unknown[])[]>> = {
  createCalendar: [
    () => [
      {
        holidayProvider: callerProvider(),
        closedWeekdays: [0, 6],
        timeZone: "Asia/Tokyo",
        outOfRangePolicy: "throw",
        unconfirmedHolidayPolicy: "accept",
        searchDayLimit: 400,
      },
    ],
    () => [
      {
        holidayProvider: [callerProvider(), jp],
        closedDates: [
          "2026-05-11",
          { date: "2026-05-12", name: "a" },
          { from: "2026-08-13", to: "2026-08-15", name: "b" },
        ],
        openDates: [{ date: "2026-05-04", name: "c" }],
        closedAnnualDates: [
          { date: "12-31", name: "d", effectiveFrom: "2020-01-01", effectiveTo: "2030-12-31" },
        ],
      },
    ],
  ],
  createSchedule: [
    () => [
      {
        holidayProvider: callerProvider(),
        weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
        holidayPolicy: { sameAs: 0 },
        dates: [
          { date: "2026-11-24", value: "x", name: "a" },
          { from: "2026-12-01", to: "2026-12-03", value: "y" },
        ],
        annualDates: [{ date: "12-31", value: "c" }],
      },
    ],
    () => [
      {
        weekdayValues: [1, 1, 1, 1, 1, 1, 1],
        holidayProvider: jp,
        holidayPolicy: { value: "h" },
        outOfRangePolicy: "ignore",
      },
    ],
  ],
  diagnoseCalendar: [
    () => [{ holidayProvider: callerProvider(), closedWeekdays: [0, 6] }, { asOf: D }],
  ],
  diagnoseSchedule: [
    () => [
      {
        holidayProvider: callerProvider(),
        weekdayValues: [1, 1, 1, 1, 1, 1, 1],
        holidayPolicy: { sameAs: 0 },
      },
      { asOf: D },
    ],
  ],
  migrateCalendarOptions: [
    () => [
      { holidayProvider: callerProvider(), closedWeekdays: [0, 6], closedDates: ["2026-05-11"] },
    ],
  ],
  migrateScheduleOptions: [
    () => [{ weekdayValues: [1, 1, 1, 1, 1, 1, 1], holidayPolicy: { sameAs: 0 } }],
  ],
  combineCalendars: [
    () => [[calendar, fromSchedule, combined], { open: "any", searchDayLimit: 400 }],
  ],
  createCalendarFromSchedule: [
    () => [schedule, (v: unknown) => v === "o", { searchDayLimit: 400 }],
  ],
  withSubstituteDays: [
    () => [
      holidayItems(),
      {
        directions: { 0: "next", 6: "previous" },
        kind: "substitute",
        renameSubstitute: (h: { name: string; nameEn: string }) => ({
          name: `${h.name}（振替）`,
          nameEn: `${h.nameEn} (substitute)`,
        }),
        originalPolicy: "keep",
      },
    ],
  ],
};

/**
 * Options made by the catalog's generator (every rule shape and option key of the public types; context
 * "properties": the Japanese provider, the shapes after the rename), with the caller's provider or jp. The
 * counting basis of an nth-business-day rule of a schedule is the calendar of this module (made by this library).
 * @param kind - "calendar" or "schedule".
 * @param count - How many.
 * @param seed - The seed of the generator.
 * @returns Functions that make the options anew.
 */
export function catalogOptions(
  kind: "calendar" | "schedule",
  count: number,
  seed: number,
): (() => Record<string, unknown>)[] {
  return Array.from({ length: count }, (_, i) => () => {
    const p = catalog.picker(catalog.random(seed + i));
    const ctx = catalog.CONTEXTS.properties;
    const o =
      kind === "calendar"
        ? catalog.randomCalendarOptions(p, ctx)
        : catalog.randomScheduleOptions(p, ctx);
    const withBasis = (rules: unknown): unknown =>
      Array.isArray(rules)
        ? rules.map((r: Record<string, unknown>) =>
            r["calendar"] === catalog.CALENDAR_REF ? { ...r, calendar } : r,
          )
        : rules;
    if ("recurringRules" in o) o["recurringRules"] = withBasis(o["recurringRules"]);
    return { ...o, holidayProvider: i % 2 === 0 ? callerProvider() : jp, timeZone: "Asia/Tokyo" };
  });
}

/**
 * Samples of wrong calls that reach the checks after the forms (the paths of invalid-range: a period whose start is
 * after its end, an effective period likewise); the paths of the wrong forms come from WRONG.
 */
export const ERROR_SAMPLES: Readonly<Record<string, readonly (() => unknown[])[]>> = {
  createCalendar: [
    () => [{ closedDates: [{ from: "2026-05-05", to: "2026-05-01" }] }],
    () => [
      {
        closedAnnualDates: [
          { date: "12-31", effectiveFrom: "2027-01-01", effectiveTo: "2026-01-01" },
        ],
      },
    ],
  ],
  createSchedule: [
    () => [
      {
        weekdayValues: [1, 1, 1, 1, 1, 1, 1],
        dates: [{ from: "2026-05-05", to: "2026-05-01", value: 2 }],
      },
    ],
  ],
  diagnoseCalendar: [() => [{ closedDates: [{ from: "2026-05-05", to: "2026-05-01" }] }]],
};

/** One input of an entry: where it comes from and a function that makes the arguments anew */
export interface Input {
  /**
   * For a method: makes the calendar or schedule the method is called on, from a wrapping function (the caller's
   * provider is wrapped before it is given to the library). Omitted: the method of the entry's own object.
   */
  readonly receiver?: (wrap: <T>(value: T, place: string) => T) => object;
  /** "見本", "見本の日付を年月日に", "豊かな見本 1", "目録 3", "誤り: 引数 2 に null" */
  readonly kind: string;
  /** Whether the call is expected to succeed (a correct call; the wrong ones may throw) */
  readonly correct: boolean;
  readonly make: () => unknown[];
}

/**
 * Calendars and schedules made from the caller's provider (wrapped), for the methods: the provider and the holidays
 * it returns are read while the method runs.
 */
const RECEIVERS: Partial<Record<Owner, NonNullable<Input["receiver"]>>> = {
  calendar: (wrap) =>
    root.createCalendar({
      holidayProvider: wrap(callerProvider(), "provider") as never,
      closedWeekdays: [0, 6],
    }),
  schedule: (wrap) =>
    root.createSchedule({
      holidayProvider: wrap(callerProvider(), "provider") as never,
      weekdayValues: ["c", "o", "o", "o", "o", "o", "c"],
    }),
};

const DATE_STRING = /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d)?$/;
const CATALOG: Readonly<Record<string, "calendar" | "schedule">> = {
  createCalendar: "calendar",
  diagnoseCalendar: "calendar",
  migrateCalendarOptions: "calendar",
  createSchedule: "schedule",
  diagnoseSchedule: "schedule",
  migrateScheduleOptions: "schedule",
};

/**
 * The inputs of an entry: the sample, the sample with each date string replaced by each form of DATE_FORMS, the
 * rich samples, options of the catalog (for the functions that take options of a calendar or a schedule), and the
 * sample with one wrong value of WRONG at one position (the paths of the errors).
 * @param entry - The entry.
 * @param catalogCount - How many options of the catalog.
 * @returns The inputs (none when the entry has no sample).
 */
export function inputsOf(entry: Entry, catalogCount: number): Input[] {
  const sample = SAMPLES[entry.sample];
  if (sample === undefined) return [];
  const out: Input[] = [{ kind: "見本", correct: true, make: sample }];
  sample().forEach((arg, at) => {
    if (typeof arg !== "string" || !DATE_STRING.test(arg)) return;
    for (const [form, make] of DATE_FORMS)
      out.push({
        kind: `見本の引数 ${at + 1} を${form}に`,
        correct: false,
        make: () => {
          const args = sample();
          args[at] = make();
          return args;
        },
      });
  });
  const made = RECEIVERS[entry.owner];
  if (made !== undefined)
    out.push({ kind: "利用者の提供元から作ったもの", correct: true, make: sample, receiver: made });
  (RICH_SAMPLES[entry.sample] ?? []).forEach((make, i) =>
    out.push({ kind: `豊かな見本 ${i + 1}`, correct: true, make }),
  );
  (ERROR_SAMPLES[entry.sample] ?? []).forEach((make, i) =>
    out.push({ kind: `誤りの見本 ${i + 1}`, correct: false, make }),
  );
  const kind = CATALOG[entry.sample];
  if (kind !== undefined)
    catalogOptions(kind, catalogCount, 1).forEach((make, i) =>
      out.push({
        kind: `目録 ${i + 1}`,
        correct: false,
        make: () => {
          const args = sample();
          args[0] = make();
          return args;
        },
      }),
    );
  for (let at = 0; at < sample().length; at++)
    for (const [label, wrong] of WRONG)
      out.push({
        kind: `誤り: 引数 ${at + 1} に${label}`,
        correct: false,
        make: () => {
          const args = sample();
          args[at] = wrong();
          return args;
        },
      });
  return out;
}
