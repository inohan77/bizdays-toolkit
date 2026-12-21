// no-business-day with closed dates that run to the edges of the judgeable days (0.33.0. decisions.md #30): the
// fixed cases, the messages, and the promise (2) checked by judging every day: when it is reported, no judgeable day
// of the diagnostic range is a business day.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, type CalendarOptions, type HolidayProvider } from "../src/index.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { sg } from "../src/sg/index.ts";
import { flagEnv } from "./support/env.ts";
import { testProvider } from "./support/provider.ts";

/** Every random setting is checked (DIAGNOSE_ENDS_FULL=1; the diagnose-ends job of CI) */
const FULL = flagEnv("DIAGNOSE_ENDS_FULL");
const ALL_DAYS = Array.from({ length: 31 }, (_, i) => i + 1);
const codes = (o: CalendarOptions) => diagnoseCalendar(o).map((d) => d.code);
const nbd = (o: CalendarOptions) =>
  diagnoseCalendar(o).find((d) => d.code === "no-business-day")?.message ?? null;
/** A rule closing every day of its effective period (typed loosely: dayOfMonth takes numbers 1-31) */
const everyDayTo = (effectiveTo: string, effectiveFrom?: string) =>
  ({
    dayOfMonth: ALL_DAYS,
    effectiveTo,
    ...(effectiveFrom === undefined ? {} : { effectiveFrom }),
  }) as never;

test("端まで続く臨時休業日: 判定できる日がすべて臨時休業日なら、数える規則があっても no-business-day を出す", () => {
  const empty =
    "No day of 1955-2099 is a business day with these options: specific dates close every day of these years; a search for a business day finds none in 1955-2099";
  assert.equal(nbd({ closedDates: [{ from: "1000-01-01", to: "9999-12-31" }] }), empty, "A");
  assert.equal(nbd({ closedDates: [{ from: "1950-01-01", to: "2100-12-31" }] }), empty, "C");
  assert.equal(
    nbd({
      closedDates: [{ from: "1000-01-01", to: "9999-12-31" }],
      closedRecurringRules: [{ businessDayOfMonth: 1 }],
    }),
    empty,
    "数える規則がある",
  );
  // The judgeable days of a provider with "throw" (Singapore: 2020-2027)
  assert.equal(
    nbd({ holidayProvider: sg, closedDates: [{ from: "2020-01-01", to: "2027-12-31" }] }),
    "No day of 2020-2027 is a business day with these options: specific dates close every day of these years; a search for a business day finds none in 2020-2027",
  );
  // With Japan's provider, the date outside its years is also out-of-range
  assert.deepEqual(
    codes({ holidayProvider: jp, closedDates: [{ from: "1950-01-01", to: "9999-12-31" }] }),
    ["out-of-range", "no-business-day"],
  );
});

test("端まで続く臨時休業日: その間（lo〜hi）を規則が閉じるなら no-business-day を出し、調べた年を添える", () => {
  const between = (years: string) =>
    `No day of 1955-2099 is a business day with these options: the rules leave no business day in the years checked (${years}) and specific dates close the other days; a search for a business day finds none in 1955-2099`;
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2030-12-31")],
      closedDates: [{ from: "2031-01-01", to: "9999-12-31" }],
    }),
    between("1955-2030"),
    "B",
  );
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2030-12-31")],
      closedDates: [{ from: "2031-01-01", to: "2150-12-31" }],
    }),
    between("1955-2030"),
    "D",
  );
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2026-12-31", "2026-01-01")],
      closedDates: [
        { from: "1000-01-01", to: "2026-03-01" },
        { from: "2026-06-01", to: "9999-12-31" },
      ],
    }),
    between("2026"),
    "1 年",
  );
});

test("端まで続く臨時休業日: 判定できる日の範囲の初日ちょうどに始まる・最後の日ちょうどに終わる日付も、端まで続くものとして扱う", () => {
  const between = (range: string, years: string) =>
    `No day of ${range} is a business day with these options: the rules leave no business day in the years checked (${years}) and specific dates close the other days; a search for a business day finds none in ${range}`;
  // From exactly the first day (1955-01-01), and the rules close the rest
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2099-12-31", "2027-01-01")],
      closedDates: [{ from: "1955-01-01", to: "2026-12-31" }],
    }),
    between("1955-2099", "2027-2099"),
    "初日ちょうど",
  );
  // To exactly the last day (2099-12-31)
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2026-12-31")],
      closedDates: [{ from: "2027-01-01", to: "2099-12-31" }],
    }),
    between("1955-2099", "1955-2026"),
    "最後の日ちょうど",
  );
  // The same with the supported years of a provider with "throw" (Singapore: 2020-2027)
  assert.equal(
    nbd({
      holidayProvider: sg,
      closedRecurringRules: [everyDayTo("2027-12-31", "2024-01-01")],
      closedDates: [{ from: "2020-01-01", to: "2023-12-31" }],
    }),
    between("2020-2027", "2024-2027"),
    "シンガポールの初日ちょうど",
  );
  // A day after the first day, or a day before the last day, is not an edge: not reported
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2099-12-31", "2027-01-01")],
      closedDates: [{ from: "1955-01-02", to: "2026-12-31" }],
    }),
    null,
    "初日の翌日から",
  );
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2026-12-31")],
      closedDates: [{ from: "2027-01-01", to: "2099-12-30" }],
    }),
    null,
    "最後の日の前日まで",
  );
});

test("端まで続く臨時休業日: 出さない設定（端に届かない、間に営業日がある、数える規則があって間を調べない）", () => {
  assert.equal(nbd({ closedDates: [{ from: "2001-01-01", to: "9999-12-31" }] }), null, "F");
  assert.equal(
    nbd({ holidayProvider: jp, closedDates: [{ from: "2000-01-01", to: "9999-12-31" }] }),
    null,
  );
  const gap = {
    closedDates: [
      { from: "1000-01-01", to: "2026-01-01" },
      { from: "2026-01-03", to: "9999-12-31" },
    ],
  };
  assert.equal(nbd(gap), null, "間に 1 日だけ営業日");
  assert.equal(
    nbd({ ...gap, closedRecurringRules: [{ businessDayOfMonth: 2 }] }),
    null,
    "数える規則",
  );
  // The days between the dates are closed by the rules, but a rule counting the own business days skips that
  // check: the dates move the count
  assert.equal(
    nbd({
      closedRecurringRules: [everyDayTo("2030-12-31"), { businessDayOfMonth: 1 }],
      closedDates: [{ from: "2031-01-01", to: "9999-12-31" }],
    }),
    null,
  );
  // openDates: the check is not run
  assert.equal(
    nbd({ closedDates: [{ from: "1000-01-01", to: "9999-12-31" }], openDates: ["1000-01-01"] }),
    null,
  );
});

test("規則だけで営業日がない設定の文: 判定できる範囲の年で始まり、調べた年を括弧に添える（範囲の外の営業日は言わない）", () => {
  assert.equal(
    nbd({ closedWeekdays: [0, 1, 2, 3, 4, 5, 6] }),
    "No day of 1955-2099 is a business day with these options (checked 2001-2028); a search for a business day finds none in 1955-2099",
  );
  // E: the rules close every day of the range; 2100-01-01 is a business day
  const e = { closedRecurringRules: [everyDayTo("2099-12-31")] };
  assert.match(nbd(e)!, /^No day of 1955-2099 is a business day/);
  assert.equal(createCalendar(e).isBusinessDay("2100-01-01"), true);
  const oneYear: HolidayProvider<string> = testProvider({
    id: "Y",
    timeZone: "UTC",
    supportedYears: { from: 2020, to: 2020 },
    dataVersion: "1",
    holidaysInYear: () => [],
  }) as never;
  assert.equal(
    nbd({ holidayProvider: oneYear, closedWeekdays: [0, 1, 2, 3, 4, 5, 6] }),
    "No day of 2020 is a business day with these options (checked 2020); a search for a business day finds none in 2020",
  );
});

test("no-business-day の約束 (2): 端まで続く臨時休業日を含む乱数の設定で、出た設定は判定できる全部の日が営業日でない", () => {
  let seed = 777;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const int = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
  const pick = <T>(xs: readonly T[]) => xs[int(0, xs.length - 1)]!;
  const ymd = (y: number) =>
    `${y}-${String(int(1, 12)).padStart(2, "0")}-${String(int(1, 28)).padStart(2, "0")}`;
  const total = FULL ? 300 : 8;
  let reported = 0;
  let notReported = 0;
  let missed = 0;
  for (let i = 0; i < total; i++) {
    const provider = pick(["none", "jp-throw", "jp-ignore", "sg-throw", "sg-ignore"]);
    const o: Record<string, unknown> = {
      closedWeekdays: pick([[], [0, 6], [0, 1, 2, 3, 4, 5, 6]]),
    };
    if (provider !== "none") {
      o["holidayProvider"] = provider.startsWith("jp") ? jp : sg;
      o["outOfRangePolicy"] = provider.endsWith("throw") ? "throw" : "ignore";
    }
    const [lo, hi] = provider === "sg-throw" ? [2020, 2027] : [1955, 2099];
    const dates: { from: string; to: string }[] = [];
    // The three kinds of ends: 1000-01-01 / 9999-12-31, the edge of the judgeable days, and within 30 years
    // outside it (shapes C and D)
    if (rnd() < 0.8)
      dates.push({ from: pick(["1000-01-01", `${lo}-01-01`, ymd(lo - 30)]), to: ymd(int(lo, hi)) });
    if (rnd() < 0.8)
      dates.push({ from: ymd(int(lo, hi)), to: pick(["9999-12-31", `${hi}-12-31`, ymd(hi + 30)]) });
    o["closedDates"] = dates;
    if (rnd() < 0.5) o["closedRecurringRules"] = [everyDayTo(ymd(int(lo, hi)))];
    let said: boolean;
    try {
      said = diagnoseCalendar(o as never).some((d) => d.code === "no-business-day");
    } catch {
      continue;
    }
    const c = createCalendar(o as never);
    let open = false;
    const end = Date.parse(`${hi}-12-31T00:00:00Z`);
    for (let t = Date.parse(`${lo}-01-01T00:00:00Z`); t <= end && !open; t += 86_400_000) {
      try {
        open = c.isBusinessDay(new Date(t).toISOString().slice(0, 10));
      } catch {
        // A day that cannot be judged is outside the promise
      }
    }
    if (said) {
      reported++;
      assert.equal(open, false, JSON.stringify(o));
    } else {
      notReported++;
      if (!open) missed++;
    }
  }
  console.log(
    `no-business-day の約束 (2): 設定 ${total}、出た ${reported}、出なかった ${notReported}（そのうち営業日がないもの ${missed}）${FULL ? "（全件）" : "（抜き出し。全件は DIAGNOSE_ENDS_FULL=1）"}`,
  );
  assert.ok(reported > 0 && notReported > 0, `出た ${reported}・出なかった ${notReported}`);
});
