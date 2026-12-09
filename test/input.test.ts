import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createSchedule,
  isBizdaysError,
  toDateString,
  toDateTimeParts,
  toInstant,
} from "../src/index.ts";
import { isHoliday, jp, toJapanDate } from "../src/jp/index.ts";

test("瞬間は祝日の提供元のタイムゾーン（日本時間）で暦日にする", () => {
  // 11/22 in UTC, 11/23 (Labor Thanksgiving Day) in Japan time
  const instant = new Date("2026-11-22T15:30:00Z");
  assert.equal(toJapanDate(instant), "2026-11-23");
  assert.equal(isHoliday(instant), true);
  assert.equal(isHoliday("2026-11-22T15:30:00Z"), true);
  assert.equal(isHoliday("2026-11-23T00:30:00+09:00"), true);
  assert.equal(isHoliday("2026-11-23T00:30:00+0900"), true);
  assert.equal(isHoliday("2026-11-22T14:59:59Z"), false);
});

test("オフセットのない日時は、カレンダーのタイムゾーンの壁時計として扱う", () => {
  assert.equal(toJapanDate("2026-11-23T23:59"), "2026-11-23");
  const ny = createCalendar({ holidayProvider: jp, timeZone: "America/New_York" });
  assert.equal(ny.dateOf("2026-11-23T23:59"), "2026-11-23");
  assert.equal(ny.dateOf(new Date("2026-11-23T03:00:00Z")), "2026-11-22");
});

test("Temporal 互換のオブジェクト（依存なしのダックタイピング）", () => {
  assert.equal(toJapanDate({ year: 2026, month: 11, day: 23 }), "2026-11-23");
  assert.equal(toJapanDate({ year: 2026, month: 11, day: 23, hour: 10, minute: 0 }), "2026-11-23");
  assert.equal(
    toJapanDate({ epochMilliseconds: Date.parse("2026-11-22T15:30:00Z") }),
    "2026-11-23",
    "Instant / ZonedDateTime",
  );
  // An input of a kind that is not accepted (a calendar other than ISO) is a TypeError like other invalid-input
  // (decisions.md #3)
  assert.throws(
    () => toJapanDate({ year: 2026, month: 11, day: 23, calendarId: "japanese" }),
    (e: unknown) => e instanceof TypeError && isBizdaysError(e) && e.code === "invalid-input",
  );
  // An object that only claims to be a Date (Symbol.toStringTag), and a Proxy of a Date, are not accepted either
  // (0.33.2: the first threw a TypeError without a code)
  for (const input of [{ [Symbol.toStringTag]: "Date" }, new Proxy(new Date(), {})]) {
    assert.throws(
      () => toJapanDate(input as Date),
      (e: unknown) => e instanceof TypeError && isBizdaysError(e) && e.code === "invalid-input",
    );
  }
});

test("toDateString は任意のタイムゾーンで暦日にする", () => {
  const instant = new Date("2026-01-01T00:30:00Z");
  assert.equal(toDateString(instant, "UTC"), "2026-01-01");
  assert.equal(toDateString(instant, "America/Los_Angeles"), "2025-12-31");
});

test("不正な入力", () => {
  assert.throws(() => toJapanDate("2026/11/23"), RangeError);
  assert.throws(() => toJapanDate("2026-11-23T25:00"), RangeError);
  assert.throws(
    () => toJapanDate(new Date(Number.NaN)),
    (e: unknown) => e instanceof RangeError && isBizdaysError(e) && e.code === "invalid-time",
  );
  assert.throws(() => toJapanDate(20261123 as unknown as string), TypeError);
  assert.throws(() => createCalendar({ timeZone: "Asia/Nowhere" }), RangeError);
});

test("日付と時刻の区切りは T だけ（空白で区切った文字列は invalid-time。型 DateTimeInput と同じ）", () => {
  assert.equal(toDateString("2026-11-23T10:00", "Asia/Tokyo"), "2026-11-23");
  assert.equal(
    toDateString("2026-11-23t10:00", "Asia/Tokyo"),
    "2026-11-23",
    "小文字の t は ISO 8601 で許される",
  );
  for (const value of ["2026-11-23 10:00", "2026-11-23 10:00:00Z", "2026-11-23 10:00+09:00"]) {
    assert.throws(
      () => toDateString(value, "Asia/Tokyo"),
      (e: unknown) => isBizdaysError(e) && e.code === "invalid-time",
      value,
    );
  }
});

test("オフセット付きの日時文字列の瞬間は、ECMAScript が定める形（大文字・3 桁の小数秒）では Date.parse と一致し、小文字・9 桁でも同じ瞬間", () => {
  // From 0.31.1 the instant is computed from the extracted values (not left to Date.parse). For the defined forms
  // the computation must equal Date.parse
  let seed = 20261108;
  const rand = (n: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return seed % n;
  };
  const two = (v: number): string => String(v).padStart(2, "0");
  for (let run = 0; run < 400; run++) {
    const date = `${1000 + rand(9000)}-${two(1 + rand(12))}-${two(1 + rand(28))}`;
    const time = `${two(rand(24))}:${two(rand(60))}:${two(rand(60))}.${String(rand(1000)).padStart(3, "0")}`;
    const offset = rand(5) === 0 ? "Z" : `${rand(2) ? "+" : "-"}${two(rand(24))}:${two(rand(60))}`;
    const upper = `${date}T${time}${offset}`;
    const ms = Date.parse(upper);
    let expected: string;
    try {
      expected = toDateString(new Date(ms), "UTC");
    } catch (e) {
      // When the computed result is outside the years 1000-9999 (out-of-range), the string input throws the same
      assert.ok(isBizdaysError(e) && e.code === "out-of-range");
      assert.throws(() => toDateString(upper, "UTC"), { code: "out-of-range" });
      continue;
    }
    assert.equal(toDateString(upper, "UTC"), expected, upper);
    const lower = `${date}t${time}000000${offset.toLowerCase()}`;
    assert.equal(toDateString(lower, "UTC"), expected, lower);
  }
  // The range of the hours and minutes of an offset (up to 23:59). As Date.parse in earlier versions, outside it
  // is invalid-time (the message is written as in earlier versions too; the same for seconds of 60 or more)
  assert.equal(toDateString("2026-11-23T10:00+23:59", "UTC"), "2026-11-22");
  for (const s of ["2026-11-23T10:00+24:00", "2026-11-23T10:00+23:60", "2026-11-23T10:00:60Z"])
    assert.throws(
      () => toDateString(s, "UTC"),
      { code: "invalid-time", message: `Invalid date/time string: ${JSON.stringify(s)}` },
      s,
    );
});

test("Temporal の形の年月日の年の誤りは、文字列の暦日と同じ invalid-date。瞬間の変換が年の範囲を出たときだけ out-of-range（decisions.md の 1 番）", () => {
  const code = (c: string) => (e: unknown) => isBizdaysError(e) && e.code === c;
  for (const year of [2026.5, Number.NaN, 999, 10000])
    assert.throws(
      () => toDateString({ year, month: 1, day: 1 }, "UTC"),
      code("invalid-date"),
      String(year),
    );
  assert.throws(() => toDateString("0999-01-01", "UTC"), code("invalid-date"));
  assert.throws(() => toDateString({ year: 2026, month: 13, day: 1 }, "UTC"), code("invalid-date"));
  assert.throws(() => toDateString(new Date(Date.UTC(10000, 0, 1)), "UTC"), code("out-of-range"));
});

test("紀元前の瞬間は、年の数が 1000〜9999 に見えても out-of-range（西暦の日付にしない。decisions.md の 1 番）", () => {
  const outOfRange = (e: unknown) => isBizdaysError(e) && e.code === "out-of-range";
  for (const year of [-1500, -999, -8998]) {
    // January 15 of the years 1501 BC, 1000 BC and 8999 BC (Intl shows 1501, 1000 and 8999 without an era)
    const d = new Date(0);
    d.setUTCFullYear(year, 0, 15);
    const ms = d.getTime();
    assert.throws(() => toDateString(d, "UTC"), outOfRange, `toDateString ${year}`);
    assert.throws(
      () => toDateString({ epochMilliseconds: ms }, "Asia/Tokyo"),
      outOfRange,
      `Instant ${year}`,
    );
    assert.throws(() => createCalendar().today(d), outOfRange, `today ${year}`);
    assert.throws(
      () => createCalendar({ holidayProvider: jp, outOfRangePolicy: "ignore" }).dateOf(d),
      outOfRange,
      `dateOf ${year}`,
    );
  }
  // Boundary: the end of year 999 in UTC is January 1, 1000 in an eastern zone (it passes). The instant at the
  // end of 9999 converts too
  const lastOf999 = new Date(Date.UTC(2000, 11, 31, 15));
  lastOf999.setUTCFullYear(999);
  assert.equal(toDateString(lastOf999, "Asia/Tokyo"), "1000-01-01");
  assert.throws(() => toDateString(lastOf999, "UTC"), outOfRange);
  const lastOf9999 = new Date(Date.UTC(9999, 11, 31, 23, 59));
  assert.equal(toDateString(lastOf9999, "UTC"), "9999-12-31");
  assert.throws(() => toDateString(lastOf9999, "Asia/Tokyo"), outOfRange); // year 10000 in an eastern zone
});

test("toInstant・instantOf は 1000-01-01 と 9999-12-31 も瞬間にする（時差を求める前後 1 日が範囲の外に出ても投げない。decisions.md の 1 番）", () => {
  const iso = (date: string, time: string, zone: string) =>
    toInstant(date, time, zone).toISOString();
  assert.equal(iso("1000-01-01", "10:00", "UTC"), "1000-01-01T10:00:00.000Z");
  assert.equal(iso("9999-12-31", "10:00", "Asia/Tokyo"), "9999-12-31T01:00:00.000Z");
  assert.equal(iso("9999-12-31", "23:59", "UTC"), "9999-12-31T23:59:00.000Z");
  // In a zone where one day later is in year 10000, 9999-12-30 also asks for the offsets one day around it
  assert.equal(iso("9999-12-30", "23:00", "Pacific/Kiritimati"), "9999-12-30T09:00:00.000Z");
  // The same time on 1000-01-01 and 1000-01-02 differs by exactly one day (Tokyo before 1888 is local mean time:
  // 00:42 at minute precision)
  for (const zone of ["UTC", "Asia/Tokyo", "America/Los_Angeles"]) {
    const a = toInstant("1000-01-01", "00:00", zone).getTime();
    const b = toInstant("1000-01-02", "00:00", zone).getTime();
    assert.equal(b - a, 86_400_000, zone);
  }
  assert.equal(iso("1000-01-01", "00:00", "Asia/Tokyo"), "0999-12-31T14:42:00.000Z");
  const tokyo = createCalendar({ holidayProvider: jp, outOfRangePolicy: "ignore" });
  assert.equal(tokyo.instantOf("9999-12-31", "08:59").toISOString(), "9999-12-30T23:59:00.000Z");
  assert.equal(tokyo.instantOf("1000-01-01", "10:00").toISOString(), "1000-01-01T00:42:00.000Z");
});

// The cache of time zone formatters (decisions.md #16). Checked by replacing Intl.DateTimeFormat with a function
// that counts the creations and the options passed (the internal cache is not published). The cache is shared
// within the file, so every check is written not to depend on formatters created by earlier tests
function countFormatters<T>(run: () => T): { result: T; made: Intl.DateTimeFormatOptions[] } {
  const Original = Intl.DateTimeFormat;
  const made: Intl.DateTimeFormatOptions[] = [];
  const Counting = function (
    locales?: string | string[],
    options?: Intl.DateTimeFormatOptions,
  ): Intl.DateTimeFormat {
    made.push({ ...options });
    return new Original(locales, options);
  } as unknown as typeof Intl.DateTimeFormat;
  Object.defineProperty(Intl, "DateTimeFormat", {
    value: Counting,
    configurable: true,
    writable: true,
  });
  try {
    return { result: run(), made };
  } finally {
    Object.defineProperty(Intl, "DateTimeFormat", {
      value: Original,
      configurable: true,
      writable: true,
    });
  }
}

/** Decides upper and lower case of the ASCII letters of a spelling by the bits of n (a different spelling per n) */
function spelling(name: string, n: number): string {
  let bit = 0;
  return name.replace(/[A-Za-z]/g, (c) => ((n >> bit++) & 1 ? c.toUpperCase() : c.toLowerCase()));
}

const offsetName = (minutes: number): string => {
  const a = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};

const at = new Date("2026-03-31T15:30:00Z");

test("同じタイムゾーンの綴り 5,000 個（大文字・小文字の違い）で暦日にしても、Intl の書式は 2 個までしか作らない", () => {
  const name = "America/Argentina/Buenos_Aires"; // 26 letters: enough for 5,000 different spellings
  const { result, made } = countFormatters(() => {
    const dates = new Set<string>();
    for (let n = 0; n < 5000; n++) dates.add(toDateString(at, spelling(name, n)));
    return dates;
  });
  assert.deepEqual([...result], ["2026-03-31"]);
  // One to look up the name and one formatter per name (5,000 if created per spelling)
  assert.ok(made.length <= 2, `made ${made.length} formatters`);
});

test("時差 100 通りで暦日にしても、年・月・日・時・分の書式は UTC の 1 個だけ（時差ごとに作らない）", () => {
  const { made } = countFormatters(() => {
    for (let m = 61; m <= 160; m++) toDateString(at, offsetName(m));
  });
  const wall = made.filter((o) => o.year !== undefined);
  assert.ok(wall.length <= 1, `made ${wall.length} formatters for wall time`);
  for (const o of wall) assert.equal(o.timeZone, "UTC");
});

test("綴りから名前への対応は 1,000 件で全消去する（外から来た綴りで際限なく増えない）", () => {
  const first = spelling("Europe/Paris", 0b1010_1010);
  toDateString("2026-01-01", first); // remembered (a date string: only the name is looked up, no formatter)
  const again = countFormatters(() => toDateString("2026-01-01", first));
  assert.equal(again.made.length, 0, "覚えた綴りは、もう一度引かない");
  // 1,000 other valid spellings (offset form; negative offsets that no other test uses)
  for (let m = 1; m <= 1000; m++) toDateString("2026-01-01", offsetName(-m));
  const afterClear = countFormatters(() => toDateString("2026-01-01", first));
  assert.equal(afterClear.made.length, 1, "消えた後は、もう一度引く");
});

test("綴りを変えても結果は同じ（大文字・小文字、別名、時差の 3 つの形）。ケルビン記号を含む綴りは invalid-time-zone", () => {
  const same = (spellings: string[]) => {
    const zones = new Set(spellings.map((z) => createCalendar({ timeZone: z }).timeZone));
    const dates = new Set(spellings.map((z) => toDateString(at, z)));
    return { zones: [...zones], dates: [...dates] };
  };
  assert.deepEqual(same(["Asia/Tokyo", "asia/tokyo", "ASIA/TOKYO", "aSiA/tOkYo"]), {
    zones: ["Asia/Tokyo"],
    dates: ["2026-04-01"],
  });
  assert.deepEqual(same(["+09:00", "+0900", "+09"]), { zones: ["+09:00"], dates: ["2026-04-01"] });
  assert.deepEqual(same(["-00:00", "+00:00", "+0000"]), {
    zones: ["+00:00"],
    dates: ["2026-03-31"],
  });
  // For aliases the returned name can differ by runtime (decisions.md #18), so only the dates are compared
  assert.deepEqual(same(["Asia/Kolkata", "Asia/Calcutta", "asia/calcutta"]).dates, ["2026-03-31"]);
  // U+212A (the Kelvin sign) becomes "k" with toLowerCase, but the runtime still rejects it, also after the
  // correct spelling was remembered
  toDateString(at, "Asia/Kolkata");
  assert.throws(
    () => toDateString(at, "Asia/\u212Aolkata"),
    (e: unknown) => e instanceof RangeError && isBizdaysError(e) && e.code === "invalid-time-zone",
  );
  assert.throws(
    () => createCalendar({ timeZone: "ASIA/\u212AOLKATA" }),
    (e: unknown) => e instanceof RangeError && isBizdaysError(e) && e.code === "invalid-time-zone",
  );
});

// An object shaped like a calendar that was not created by createCalendar (from 0.33.0 a combination validates
// its timeZone and returns the name Intl returns. decisions.md #18).
// The judgement is the copied calendar's, and the combination converts instants to dates (with the name Intl
// returns for the timeZone passed)
const calendarLike = (timeZone: string) => ({
  ...createCalendar({ closedWeekdays: [0, 6] }),
  timeZone,
});
const combinedOf = (timeZone: string) =>
  combineCalendars([calendarLike(timeZone), calendarLike(timeZone)], { open: "all" });

test("合成の経路でも書式が増えない（綴りは作成時の検証で名前に直す）", () => {
  const name = "America/Argentina/Buenos_Aires";
  const { made } = countFormatters(() => {
    for (let n = 0; n < 2000; n++) {
      const combined = combinedOf(spelling(name, n + 7000));
      combined.isBusinessDay(at);
      combined.today(at);
    }
  });
  assert.ok(made.length <= 2, `made ${made.length} formatters`);
  const offset = countFormatters(() => {
    const combined = combinedOf("+0900");
    combined.isBusinessDay(at);
    combined.today(at);
  });
  const wall = offset.made.filter((o) => o.year !== undefined);
  assert.ok(wall.length <= 1, `made ${wall.length} formatters for wall time`);
  for (const o of wall) assert.equal(o.timeZone, "UTC");
});

test("合成は構成カレンダーの timeZone を作成時に検証し、Intl の名前にそろえる（0.33.0。使えない綴りは invalid-time-zone）", () => {
  // A spelling that is not canonical is returned in the form Intl returns
  for (const [written, zone] of [
    ["asia/tokyo", "Asia/Tokyo"],
    ["+0900", "+09:00"],
    ["AMERICA/NEW_YORK", "America/New_York"],
    ["+09:00", "+09:00"],
    ["Asia/Tokyo", "Asia/Tokyo"],
  ] as const) {
    const combined = combinedOf(written);
    assert.equal(combined.timeZone, zone, written);
    const real = createCalendar({ timeZone: zone });
    assert.equal(combined.today(at), real.today(at), written);
    assert.equal(combined.dateOf(at), real.dateOf(at), written);
  }
  const tokyo = createCalendar({ closedWeekdays: [0, 6], timeZone: "Asia/Tokyo" });
  const outcome = (list: readonly object[]): string => {
    try {
      return `ok ${combineCalendars(list as never, { open: "all" }).timeZone}`;
    } catch (e) {
      return `${String((e as { code?: unknown }).code)}: ${(e as Error).message}`;
    }
  };
  // With a calendar made for "Asia/Tokyo": the same zone in another spelling now combines (before 0.33.0, runtimes
  // without Temporal threw time-zone-conflict); "+09:00" is another zone
  assert.equal(outcome([tokyo, calendarLike("asia/tokyo")]), "ok Asia/Tokyo");
  assert.equal(outcome([calendarLike("asia/tokyo"), tokyo]), "ok Asia/Tokyo");
  assert.equal(
    outcome([tokyo, calendarLike("+0900")]),
    "time-zone-conflict: Calendars use different time zones (Asia/Tokyo, +09:00); combine calendars with the same time zone",
  );
  // An unusable spelling is invalid-time-zone when the combination is created, before time-zone-conflict, for
  // the first such calendar in the list
  assert.equal(
    outcome([calendarLike("Nowhere/X"), calendarLike("Nowhere/X")]),
    'invalid-time-zone: calendars[0].timeZone: Invalid time zone: "Nowhere/X"',
  );
  assert.equal(
    outcome([tokyo, calendarLike("")]),
    'invalid-time-zone: calendars[1].timeZone: Invalid time zone: ""',
  );
  assert.equal(
    outcome([tokyo, calendarLike("Nowhere/X"), calendarLike("")]),
    'invalid-time-zone: calendars[1].timeZone: Invalid time zone: "Nowhere/X"',
  );
  // An instant outside the years 1000-9999 is out-of-range before the time zone is read (the lower side from
  // 0.32.2; the upper side from 0.32.3)
  const combined = combinedOf("asia/tokyo");
  for (const ms of [8.64e15, -8.64e15, Date.UTC(10001, 0, 1)]) {
    assert.throws(
      () => combined.isBusinessDay(new Date(ms)),
      (e: unknown) => e instanceof RangeError && isBizdaysError(e) && e.code === "out-of-range",
      String(ms),
    );
  }
});

test("スケジュールの規則の calendar も timeZone を 1 回だけ読み、合成と同じに検証してそろえる（decisions.md の 18 番）", () => {
  const outcome = (timeZone: unknown): string => {
    try {
      createSchedule({
        weekdayValues: [0, 1, 1, 1, 1, 1, 0],
        timeZone: "Asia/Tokyo",
        recurringRules: [
          {
            businessDayOfMonth: 1,
            calendar: { ...createCalendar({}), timeZone } as never,
            value: 2,
          },
        ],
      });
      return "ok";
    } catch (e) {
      return `${String((e as { code?: unknown }).code)}: ${(e as Error).message}`;
    }
  };
  // The same zone in another spelling or an alias is the same, as in combineCalendars
  for (const written of ["Asia/Tokyo", "asia/tokyo", "Japan"])
    assert.equal(outcome(written), "ok", written);
  assert.match(outcome("+09:00"), /^time-zone-conflict: /);
  assert.equal(
    outcome("Nowhere/X"),
    'invalid-time-zone: recurringRules[0].calendar.timeZone: Invalid time zone: "Nowhere/X"',
  );
  assert.match(outcome(42), /^invalid-option: recurringRules\[0\]\.calendar: /);
  // A getter that answers differently when read again is read once: the first answer decides (before 0.33.5 the
  // second did)
  const withGetter = (first: string, second: string): { outcome: string; reads: number } => {
    let reads = 0;
    const flipping = {
      isBusinessDay: () => true,
      get timeZone() {
        return reads++ === 0 ? first : second;
      },
    };
    try {
      createSchedule({
        weekdayValues: [0, 1, 1, 1, 1, 1, 0],
        timeZone: "Asia/Tokyo",
        recurringRules: [{ businessDayOfMonth: 1, calendar: flipping as never, value: 2 }],
      });
      return { outcome: "ok", reads };
    } catch (e) {
      return { outcome: String((e as { code?: unknown }).code), reads };
    }
  };
  assert.deepEqual(withGetter("Asia/Tokyo", "Europe/London"), { outcome: "ok", reads: 1 });
  assert.deepEqual(withGetter("Europe/London", "Asia/Tokyo"), {
    outcome: "time-zone-conflict",
    reads: 1,
  });
});

test("作ったカレンダーどうしの合成は 0.32.11 と同じ（綴り 10 通りの組。成否・返す timeZone・Date の判定）", () => {
  // The expectations of the 8 spellings that are not aliases were taken with 0.32.11 (ab08e4b): a calendar made
  // by createCalendar already has the name Intl returns, so validating it again changes nothing
  const spellings = [
    "Asia/Tokyo",
    "asia/tokyo",
    "UTC",
    "+09:00",
    "+0900",
    "-05:00",
    "America/New_York",
    "Europe/London",
  ];
  const expected = [
    [
      "Asia/Tokyo 2026-04-01 true",
      "Asia/Tokyo 2026-04-01 true",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "Asia/Tokyo 2026-04-01 true",
      "Asia/Tokyo 2026-04-01 true",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "UTC 2026-03-31 true",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "+09:00 2026-04-01 true",
      "+09:00 2026-04-01 true",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "+09:00 2026-04-01 true",
      "+09:00 2026-04-01 true",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "-05:00 2026-03-31 true",
      "time-zone-conflict",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "America/New_York 2026-03-31 true",
      "time-zone-conflict",
    ],
    [
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "time-zone-conflict",
      "Europe/London 2026-03-31 true",
    ],
  ];
  const outcome = (a: string, b: string): string => {
    try {
      const c = combineCalendars(
        [createCalendar({ timeZone: a }), createCalendar({ timeZone: b })],
        {
          open: "all",
        },
      );
      return `${c.timeZone} ${c.dateOf(at)} ${c.isBusinessDay(at)}`;
    } catch (e) {
      return String((e as { code?: unknown }).code);
    }
  };
  spellings.forEach((a, i) =>
    spellings.forEach((b, j) => assert.equal(outcome(a, b), expected[i]![j], `${a} + ${b}`)),
  );
  // Aliases ("Japan", "Etc/UTC"): the name depends on the runtime, so only that the combination succeeds exactly
  // when the two names denote the same zone, and returns the name of the first calendar (decisions.md #18: the
  // same name, or, with Temporal, names that Temporal compares as equal; a runtime that keeps the alias as written
  // still combines the alias with its zone when it has Temporal)
  const sameByTemporal = (x: string, y: string): boolean => {
    const T = (
      globalThis as {
        Temporal?: {
          Instant: {
            fromEpochMilliseconds(ms: number): {
              toZonedDateTimeISO(zone: string): { equals(other: unknown): boolean };
            };
          };
        };
      }
    ).Temporal;
    if (T === undefined) return false;
    try {
      const at = T.Instant.fromEpochMilliseconds(0);
      return at.toZonedDateTimeISO(x).equals(at.toZonedDateTimeISO(y)) === true;
    } catch {
      return false;
    }
  };
  const all = [...spellings, "Japan", "Etc/UTC"];
  for (const a of all) {
    for (const b of all) {
      if (!["Japan", "Etc/UTC"].includes(a) && !["Japan", "Etc/UTC"].includes(b)) continue;
      const [za, zb] = [
        createCalendar({ timeZone: a }).timeZone,
        createCalendar({ timeZone: b }).timeZone,
      ];
      const result = outcome(a, b);
      if (za === zb || sameByTemporal(za, zb))
        assert.ok(result.startsWith(`${za} `), `${a} + ${b}: ${result}`);
      else assert.equal(result, "time-zone-conflict", `${a} + ${b}`);
    }
  }
});

test("時差の形のタイムゾーンの暦日と時刻（日付の変わり目、負の時差、30 分・45 分、1000 年と 9999 年の端、Date の上限・下限）", () => {
  const parts = (iso: string, zone: string) => {
    const p = toDateTimeParts(new Date(iso), zone);
    return `${p.date} ${p.time}`;
  };
  // Around the change of date
  assert.equal(parts("2026-03-31T14:59:00Z", "+09:00"), "2026-03-31 23:59");
  assert.equal(parts("2026-03-31T15:00:00Z", "+09:00"), "2026-04-01 00:00");
  assert.equal(parts("2026-04-01T04:59:00Z", "-05:00"), "2026-03-31 23:59");
  assert.equal(parts("2026-04-01T05:00:00Z", "-05:00"), "2026-04-01 00:00");
  assert.equal(parts("2026-04-01T00:00:00Z", "+00:00"), "2026-04-01 00:00");
  assert.equal(parts("2026-03-31T23:59:00Z", "+00:00"), "2026-03-31 23:59");
  // Offsets of 30 and 45 minutes
  assert.equal(parts("2026-03-31T18:29:00Z", "+05:30"), "2026-03-31 23:59");
  assert.equal(parts("2026-03-31T18:30:00Z", "+05:30"), "2026-04-01 00:00");
  assert.equal(parts("2026-03-31T18:15:00Z", "+05:45"), "2026-04-01 00:00");
  assert.equal(parts("2026-04-01T09:30:00Z", "-09:30"), "2026-04-01 00:00");
  assert.equal(parts("2026-04-01T09:29:00Z", "-09:30"), "2026-03-31 23:59");
  // A named zone (formatted on another path) and the offset form give the same result (a zone whose offset does
  // not change in that year)
  const sample = [0, 1, 59, 60, 3_599_000, 43_200_000, 86_399_000].map(
    (d) => Date.UTC(2026, 5, 30) + d,
  );
  for (const [named, offset] of [
    ["Etc/GMT-14", "+14:00"],
    ["Etc/GMT-9", "+09:00"],
    ["Etc/GMT+12", "-12:00"],
    ["Asia/Kolkata", "+05:30"],
    ["Asia/Kathmandu", "+05:45"],
    ["Pacific/Marquesas", "-09:30"],
  ] as const) {
    for (const ms of sample) {
      assert.deepEqual(
        toDateTimeParts(new Date(ms), offset),
        toDateTimeParts(new Date(ms), named),
        `${offset} ${ms}`,
      );
    }
  }
  // The ends at years 1000 and 9999 (also the side that is out of range)
  const outOfRange = (e: unknown) =>
    e instanceof RangeError && isBizdaysError(e) && e.code === "out-of-range";
  assert.equal(parts("9999-12-31T09:59:00Z", "+14:00"), "9999-12-31 23:59");
  assert.throws(() => parts("9999-12-31T10:00:00Z", "+14:00"), outOfRange);
  assert.equal(parts("1000-01-01T12:00:00Z", "-12:00"), "1000-01-01 00:00");
  assert.throws(() => parts("1000-01-01T11:59:00Z", "-12:00"), outOfRange);
  const lastOf999 = new Date(Date.UTC(2000, 11, 31, 15));
  lastOf999.setUTCFullYear(999);
  assert.equal(toDateString(lastOf999, "+09:00"), "1000-01-01");
  assert.throws(() => toDateString(lastOf999, "+08:59"), outOfRange);
  const firstOf10000 = new Date(Date.UTC(2000, 0, 1, 11));
  firstOf10000.setUTCFullYear(10000);
  assert.equal(toDateString(firstOf10000, "-12:00"), "9999-12-31");
  assert.throws(() => toDateString(firstOf10000, "-10:59"), outOfRange);
  // The upper and lower limits of Date (±8.64e15 ms) and instants up to 15 hours inside them are out-of-range in
  // every zone (never an error without a code)
  const zones = [
    "+14:00",
    "+09:00",
    "-12:00",
    "UTC",
    "Asia/Tokyo",
    "Pacific/Kiritimati",
    "Etc/GMT+12",
  ];
  for (const edge of [8.64e15, -8.64e15]) {
    for (let h = 0; h <= 15; h++) {
      const ms = edge - Math.sign(edge) * h * 3_600_000;
      for (const zone of zones) {
        assert.throws(() => toDateTimeParts(new Date(ms), zone), outOfRange, `${zone} ${ms}`);
        assert.throws(
          () => createCalendar({ timeZone: zone }).isBusinessDay(new Date(ms)),
          outOfRange,
          `${zone} ${ms}`,
        );
      }
    }
  }
});

test("無効な Date（new Date(NaN)）は、どの入口でも code が invalid-time の RangeError（文言は Invalid instant）", () => {
  const invalid = new Date(Number.NaN);
  const calendar = createCalendar({ closedWeekdays: [0, 6] });
  for (const [name, call] of [
    ["toDateString", () => toDateString(invalid, "UTC")],
    ["toDateTimeParts", () => toDateTimeParts(invalid, "UTC")],
    ["toJapanDate", () => toJapanDate(invalid)],
    ["isBusinessDay", () => calendar.isBusinessDay(invalid)],
    ["dayInfoOn", () => calendar.dayInfoOn(invalid)],
    ["nextBusinessDay", () => calendar.nextBusinessDay(invalid)],
  ] as const) {
    assert.throws(
      call,
      (e: unknown) =>
        e instanceof RangeError &&
        isBizdaysError(e) &&
        e.code === "invalid-time" &&
        e.message === "Invalid instant",
      name,
    );
  }
});
