/**
 * Random settings for the strict checks of no-more-matches and expired (0.33.0): removing the reported rules must
 * not change any day from asOf on, also a day that throws with the rules and gives a result without them (the item
 * says the rule no longer affects results). The promise inventory compares only days that could be judged before,
 * so it does not find such a change; these checks do (decisions.md #30).
 */
import { diagnoseCalendar, diagnoseSchedule } from "../../src/diagnose/index.ts";
import { createCalendar, createSchedule } from "../../src/index.ts";
import { jp } from "../../src/jp/index.ts";
import { sg } from "../../src/sg/index.ts";
import { england as uk } from "../../src/uk/index.ts";
import { testProvider } from "./provider.ts";

type Rule = Record<string, unknown>;
/** The result of a check: the settings tried, the items checked, and the changes found (empty when it holds) */
export interface EndsCheck {
  readonly settings: number;
  readonly reported: number;
  readonly counts: Readonly<Record<string, number>>;
  readonly findings: readonly string[];
}

/** A random number generator (the same sequence for the same seed) */
function generator(seedOf: number) {
  let seed = seedOf;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const pick = <T>(xs: readonly T[]): T => xs[int(0, xs.length - 1)]!;
  return { rnd, int, pick };
}
const day = (s: string, n: number) =>
  new Date(Date.parse(s + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

/**
 * "after-holiday" rules next to a block of 5-50 holidays (longer than MAX_HOLIDAY_RUN in some settings), on a
 * calendar or a schedule, with effectiveTo from 45 days before asOf to 60 days after it: no-more-matches and
 * expired, 120 days compared from asOf.
 * @param N - Number of settings.
 * @param seedOf - Seed.
 * @returns The result.
 */
export function checkLongBlocks(N: number, seedOf: number): EndsCheck {
  const { rnd, int } = generator(seedOf);
  let emitted = 0;
  const counts: Record<string, number> = {};
  const findings: string[] = [];
  for (let i = 0; i < N; i++) {
    const start = `2026-${String(int(1, 10)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`;
    const length = int(5, 50);
    const block = new Set(Array.from({ length }, (_, k) => day(start, k)));
    const provider = testProvider({
      id: "LONG",
      timeZone: "UTC",
      dataVersion: "x",
      supportedYears: { from: 1955, to: 2099 },
      holidaysInYear: (y: number) =>
        [...block]
          .filter((d) => d.startsWith(String(y)))
          .map((date) => ({ date, name: "h", kind: "national", confirmed: true })),
    });
    const o = day(start, int(-3, 3));
    const asOf = day(start, int(0, length + 3));
    const skipped = rnd() < 0.3 ? { skipWeekdays: [0, 6] } : {};
    const rule = {
      dayOfMonth: Number(o.slice(8)),
      months: [Number(o.slice(5, 7))],
      holidayOverlapPolicy: "after-holiday",
      ...skipped,
      effectiveTo: day(asOf, int(-45, 60)),
    };
    const calendar = rnd() < 0.5;
    const options: Record<string, unknown> = calendar
      ? { holidayProvider: provider, holidayPolicy: "open", closedRecurringRules: [rule] }
      : {
          holidayProvider: provider,
          holidayPolicy: { value: "H" },
          weekdayValues: ["A", "A", "A", "A", "A", "A", "A"],
          recurringRules: [{ ...rule, value: "X" }],
        };
    const key = calendar ? "closedRecurringRules" : "recurringRules";
    let list;
    try {
      list = calendar
        ? diagnoseCalendar(options as never, { asOf })
        : diagnoseSchedule(options as never, { asOf });
    } catch {
      continue;
    }
    const hit = list.find((d) => d.code === "no-more-matches" || d.code === "expired");
    if (!hit) continue;
    emitted++;
    counts[hit.code] = (counts[hit.code] ?? 0) + 1;
    const removed = { ...options, [key]: [] };
    const make = (x: Record<string, unknown>) => {
      if (calendar) {
        const c = createCalendar(x as never);
        return (d: string) => c.isBusinessDay(d);
      }
      const s = createSchedule(x as never);
      return (d: string) => s.valueOn(d);
    };
    const a = make(options);
    const b = make(removed);
    for (let d = asOf, k = 0; k <= 120; d = day(d, 1), k++) {
      let x;
      let y;
      try {
        x = a(d);
      } catch (error) {
        x = `E:${(error as { code?: string }).code}`;
      }
      try {
        y = b(d);
      } catch (error) {
        y = `E:${(error as { code?: string }).code}`;
      }
      if (x !== y) {
        findings.push(JSON.stringify({ start, length, o, asOf, d, x, y, calendar, skipped }));
        break;
      }
    }
  }
  return { settings: N, reported: emitted, counts, findings };
}

/**
 * Rules of 11 shapes on calendars and schedules (nth weekday, holidays, nth business day of a month or week, the
 * day after or before holidays, cycles, "after-holiday" with skipWeekdays, annual periods across the year end),
 * with Japan's, England's, Singapore's providers, a provider with a long block of holidays, or none, and specific
 * dates near asOf: no-more-matches, 1,200 days compared from asOf.
 * @param N - Number of settings.
 * @param seedOf - Seed.
 * @returns The result.
 */
export function checkRuleShapes(N: number, seedOf: number): EndsCheck {
  const { rnd, int, pick } = generator(seedOf);
  const md = () => `${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`;
  const months = () => [...new Set(Array.from({ length: int(1, 3) }, () => int(1, 12)))];
  // A provider with one block of 20-50 holidays around asOf (longer than MAX_HOLIDAY_RUN in some settings)
  const longRuns = (asOf: string) => {
    const start = day(asOf, -int(5, 60));
    const block = Array.from({ length: int(20, 50) }, (_, k) => day(start, k));
    return Object.assign(
      testProvider({
        id: "LONG",
        timeZone: "UTC",
        dataVersion: "x",
        supportedYears: { from: 1955, to: 2099 },
        holidaysInYear: (y: number) =>
          block
            .filter((d) => d.startsWith(String(y)))
            .map((date) => ({ date, name: "h", kind: "national", confirmed: true })),
      }),
      { start },
    );
  };
  let emitted = 0;
  let checked = 0;
  const findings: string[] = [];
  for (let i = 0; i < N; i++) {
    const schedule = rnd() < 0.5;
    const asOf = `${int(2026, 2027)}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`;
    const to = () => day(asOf, int(-20, 500));
    const provider = pick([jp, jp, uk, sg, undefined, longRuns(asOf)]);
    const basis = createCalendar({
      ...(provider ? { holidayProvider: provider } : {}),
      closedWeekdays: [0, 6],
    });
    const rule = (): Rule => {
      const base: Rule = { effectiveTo: to(), months: months() };
      switch (int(0, 10)) {
        case 0:
          return { ...base, dayOfMonth: pick([29, 30, 31, int(1, 28)]) };
        case 1:
          return { ...base, weekday: int(0, 6), nth: pick([1, 5, -1]) };
        case 2:
          return { ...base, holiday: true };
        case 3:
          return {
            ...base,
            businessDayOfMonth: pick([1, 2, 22, 23, -1]),
            ...(schedule ? { calendar: basis } : {}),
          };
        case 4:
          return {
            ...base,
            businessDayOfWeek: pick([1, 5, -1]),
            weekStart: pick([0, 1]),
            ...(schedule ? { calendar: basis } : {}),
          };
        case 5:
          return {
            ...base,
            dayAfterHoliday: true,
            ...(rnd() < 0.5 ? { skipWeekdays: [0, 6] } : {}),
          };
        case 6:
          return { ...base, dayBeforeHoliday: true };
        case 7: {
          const { months: _m, ...b } = base;
          return {
            ...b,
            weekday: int(0, 6),
            interval: pick([2, 3]),
            anchor: pick(["2025-01-06", "2026-03-04"]),
          };
        }
        case 8:
          return schedule
            ? {
                ...base,
                // With the provider of long blocks, often on a day inside the block (it moves past the block)
                ...((provider as { start?: string } | undefined)?.start && rnd() < 0.7
                  ? (() => {
                      const o = day((provider as { start: string }).start, int(0, 3));
                      return { dayOfMonth: Number(o.slice(8)), months: [Number(o.slice(5, 7))] };
                    })()
                  : { dayOfMonth: int(1, 31) }),
                holidayOverlapPolicy: "after-holiday",
                ...(rnd() < 0.5 ? { skipWeekdays: [0, 6] } : {}),
              }
            : { ...base, dayOfMonth: int(1, 31), holidayOverlapPolicy: "over-holiday" };
        case 9:
          return schedule
            ? {
                ...base,
                weekday: int(0, 6),
                nth: pick([1, 2, -1]),
                holidayOverlapPolicy: "after-holiday",
              }
            : { ...base, weekday: int(0, 6) };
        default:
          return { ...base, weekday: int(0, 6) };
      }
    };
    const annual = () =>
      rnd() < 0.5
        ? { date: md(), effectiveTo: to() }
        : { from: pick(["12-28", md()]), to: pick(["01-03", md()]), effectiveTo: to() };
    const near = (n: number) => ({ from: day(asOf, n), to: day(asOf, n + int(0, 3)) });
    let options: Rule;
    let make: (o: Rule) => (d: string) => unknown;
    let diagnose: (o: Rule) => readonly { severity: string; code: string; path: string }[];
    if (schedule) {
      options = {
        ...(provider ? { holidayProvider: provider, holidayPolicy: { value: "H" } } : {}),
        weekdayValues: ["S", "W", "W", "W", "W", "W", "S"],
        recurringRules: Array.from({ length: int(1, 3) }, () => ({
          ...rule(),
          value: pick(["X", "Y"]),
        })),
        annualDates: rnd() < 0.5 ? [{ ...annual(), value: "A" }] : [],
        dates: rnd() < 0.4 ? [{ ...near(int(-40, 10)), value: "D" }] : [],
      };
      make = (o) => {
        const s = createSchedule(o as never);
        return (d) => s.valueOn(d);
      };
      diagnose = (o) => diagnoseSchedule(o as never, { asOf });
    } else {
      options = {
        ...(provider ? { holidayProvider: provider, holidayPolicy: pick(["closed", "open"]) } : {}),
        closedWeekdays: pick([[0, 6], [0], []]),
        closedRecurringRules: Array.from({ length: int(1, 3) }, rule),
        closedAnnualDates: rnd() < 0.5 ? [annual()] : [],
        closedDates: rnd() < 0.4 ? [near(int(-40, 10))] : [],
      };
      make = (o) => {
        const c = createCalendar(o as never);
        return (d) => c.isBusinessDay(d);
      };
      diagnose = (o) => diagnoseCalendar(o as never, { asOf });
    }
    let list;
    try {
      make(options);
      list = diagnose(options);
    } catch {
      continue;
    }
    if (list.some((d) => d.severity === "error")) continue;
    checked++;
    const hits = list.filter((d) => d.code === "no-more-matches");
    if (hits.length === 0) continue;
    emitted += hits.length;
    const removed: Rule = { ...options };
    for (const k of Object.keys(removed))
      if (Array.isArray(removed[k])) removed[k] = [...(removed[k] as unknown[])];
    for (const p of hits
      .map((h) => h.path)
      .sort()
      .reverse()) {
      const [, key, idx] = p.match(/^(\w+)\[(\d+)\]$/)!;
      (removed[key!] as unknown[]).splice(Number(idx), 1);
    }
    const a = make(options),
      b = make(removed);
    for (let d = asOf, k = 0; k <= 1200 && d <= "2099-12-31"; d = day(d, 1), k++) {
      let x, y;
      try {
        x = a(d);
      } catch (error) {
        // A day that throws with the rules and not without them is also a change (the item says the rule no
        // longer affects results)
        x = `E:${(error as { code?: string }).code}`;
      }
      try {
        y = b(d);
      } catch {
        y = "E";
      }
      if (typeof x === "string" && x.startsWith("E:") && y === "E") continue;
      if (x !== y) {
        findings.push(
          JSON.stringify({ asOf, d, x, y, paths: hits.map((h) => h.path) }) +
            JSON.stringify(options, (k, v: unknown) =>
              k === "calendar"
                ? "basis"
                : k === "holidayProvider"
                  ? ((v as { id?: string })?.id ?? v)
                  : v,
            ),
        );
        break;
      }
    }
  }
  return { settings: N, reported: emitted, counts: { checked }, findings };
}
