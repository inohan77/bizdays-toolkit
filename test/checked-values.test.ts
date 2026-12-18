// The values the library checks are the values it uses (0.34.2): a value of the caller that is read again after its
// check does not reach a result or a message (decisions.md #4, #6, #26). The number of reads is not promised, so the
// inputs change their value after the k-th read for every k from 1 to 6, and a test passes when the result is made
// from the first value (or, for a second valid value, from one of the two values only), or when the call throws an
// error with a code. An error without a code, a result made from a value that was not checked, and a call of the
// caller's toString or valueOf (on plain objects without toJSON) fail.
// The results of inputs without getters are those of 0.34.1 (the last tests).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  combineCalendars,
  createCalendar,
  createSchedule,
  isBizdaysError,
  toDateString,
  toDateTimeParts,
} from "../src/index.ts";
import { diagnoseCalendar, diagnoseSchedule } from "../src/diagnose/index.ts";
import { jp } from "../src/jp/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";

/** k for "the value changes after the k-th read" */
const KS = [1, 2, 3, 4, 5, 6];

/** Calls of toString and valueOf of the objects made by {@link counting} */
let conversions = 0;
/** A plain object (no toJSON) that counts the conversions of it */
const counting = () => ({
  toString: () => (conversions++, "MY"),
  valueOf: () => (conversions++, 7),
});
/** A plain object whose conversions throw an error without a code */
const throwing = () => ({
  toString: () => {
    throw new Error("thrown by toString");
  },
  valueOf: () => {
    throw new Error("thrown by valueOf");
  },
});
/** Values that a check must not let through, given after the first value */
const WRONG = (): [string, () => unknown][] => [
  ["counting object", counting],
  ["throwing object", throwing],
  ['"x"', () => "x"],
];

/** `target[key]` returns `first` for the first k reads, and `later()` from then on */
function changeAfter<T extends object>(
  target: T,
  key: PropertyKey,
  k: number,
  first: unknown,
  later: () => unknown,
): T {
  let reads = 0;
  Object.defineProperty(target, key, {
    enumerable: true,
    configurable: true,
    get: () => (++reads <= k ? first : later()),
  });
  return target;
}

/** The result, or "error <code>"; an error without a code fails the test */
function outcome(label: string, f: () => unknown): unknown {
  try {
    return f();
  } catch (error) {
    assert.ok(isBizdaysError(error), `${label}: an error without a code: ${String(error)}`);
    return `error ${error.code}`;
  }
}

/** The result is one of `allowed`, or an error with a code; no conversion of the caller's values */
function check(label: string, f: () => unknown, ...allowed: unknown[]): void {
  conversions = 0;
  const got = outcome(label, f);
  assert.equal(conversions, 0, `${label}: toString or valueOf was called`);
  if (typeof got === "string" && got.startsWith("error ")) return;
  assert.ok(
    allowed.some((a) => isDeepStrictEqual(got, a)),
    `${label}: ${JSON.stringify(got)} is not made from the values checked (${allowed.map((a) => JSON.stringify(a)).join(" or ")})`,
  );
}
function isDeepStrictEqual(a: unknown, b: unknown): boolean {
  try {
    assert.deepStrictEqual(a, b);
    return true;
  } catch {
    return false;
  }
}

test("確かめた値を使う: 年月日の形の日付の入力の year・month・day（toCivil）", () => {
  for (const key of ["year", "month", "day"] as const)
    for (const [name, later] of WRONG())
      for (const k of KS) {
        const label = `${key} after ${k} read(s): ${name}`;
        const date = () =>
          changeAfter(
            { year: 2026, month: 5, day: 4 },
            key,
            k,
            { year: 2026, month: 5, day: 4 }[key],
            later,
          );
        check(`toDateString ${label}`, () => toDateString(date(), "UTC"), "2026-05-04");
        check(
          `isBusinessDay ${label}`,
          () => createCalendar({ closedWeekdays: [0, 6] }).isBusinessDay(date()),
          true,
        );
      }
  // A second valid value: the date of the first or of the second, not a mix
  for (const k of KS)
    check(
      `month 5 then 6 after ${k} read(s)`,
      () =>
        toDateString(
          changeAfter({ year: 2026, month: 5, day: 4 }, "month", k, 5, () => 6),
          "UTC",
        ),
      "2026-05-04",
      "2026-06-04",
    );
});

/** Whether 2026-05-04 and 2026-06-01 (Mondays) are business days with one closed recurring rule */
const judge = (rule: object) => {
  const c = createCalendar({ closedRecurringRules: [rule as never] });
  return [c.isBusinessDay("2026-05-04"), c.isBusinessDay("2026-06-01")];
};

test("確かめた値を使う: 繰り返しの規則の集合（months。checkSet）", () => {
  const wrong: [string, () => unknown][] = [...WRONG(), ["13", () => 13]];
  for (const [name, later] of wrong)
    for (const k of KS) {
      const months = () => changeAfter([5], 0, k, 5, later);
      check(
        `months[0] after ${k} read(s): ${name}`,
        () => judge({ weekday: 1, months: months() }),
        [false, true],
      );
      check(
        `diagnoseCalendar months[0] after ${k} read(s): ${name}`,
        () =>
          diagnoseCalendar({ closedRecurringRules: [{ weekday: 1, months: months() }] }).map(
            (d) => d.code,
          ),
        [],
      );
    }
  for (const k of KS)
    check(
      `months[0] 5 then 6 after ${k} read(s)`,
      () => judge({ weekday: 1, months: changeAfter([5], 0, k, 5, () => 6) }),
      [false, true],
      [true, false],
    );
});

test("確かめた値を使う: 周期の規則の positions", () => {
  // A cycle of 7 days from Monday 2026-05-04: position 1 is every Monday
  for (const [name, later] of [...WRONG(), ["9", () => 9]] as [string, () => unknown][])
    for (const k of KS)
      check(
        `positions[0] after ${k} read(s): ${name}`,
        () =>
          judge({ cycle: 7, anchor: "2026-05-04", positions: changeAfter([1], 0, k, 1, later) }),
        [false, false],
      );
});

// 2026-05-03 is a Sunday: its substitute is 2026-05-04
const plain = () => ({
  date: "2026-05-03",
  name: "憲法記念日",
  nameEn: "Constitution Memorial Day",
  names: { "zh-Hant": "憲法紀念日" },
  kind: "regular",
  confirmed: true,
  key: "constitution-day",
});
const options = { directions: { 0: "next" }, kind: "substitute" } as const;

test("確かめた値を使う: withSubstituteDays の祝日の全部の項目", () => {
  const expected = withSubstituteDays([plain()], options);
  for (const key of Object.keys(plain()))
    for (const [name, later] of [...WRONG(), ["42", () => 42]] as [string, () => unknown][])
      for (const k of KS)
        check(
          `${key} after ${k} read(s): ${name}`,
          () =>
            withSubstituteDays(
              [changeAfter(plain(), key, k, plain()[key as keyof ReturnType<typeof plain>], later)],
              options,
            ),
          expected,
        );
});

test("確かめた値を使う: withSubstituteDays に Proxy の配列（要素が後から null）", () => {
  const expected = withSubstituteDays([plain()], options);
  // An array given as a Proxy whose element is a holiday on the first read, then null
  for (const k of KS) {
    let reads = 0;
    const list = new Proxy([plain()], {
      get: (target, p, receiver) =>
        p === "0" && ++reads > k ? null : Reflect.get(target, p, receiver),
    });
    check(
      `holidays[0] after ${k} read(s): null`,
      () => withSubstituteDays(list, options),
      expected,
    );
  }
});

test("確かめた値を使う: renameSubstitute が返した name・nameEn", () => {
  for (const key of ["name", "nameEn"])
    for (const [name, later] of [...WRONG(), ["undefined", () => undefined]] as [
      string,
      () => unknown,
    ][])
      for (const k of KS) {
        const rename = () =>
          changeAfter(
            { name: "振替休日", nameEn: "Substitute Holiday" },
            key,
            k,
            key === "name" ? "振替休日" : "Substitute Holiday",
            later,
          );
        conversions = 0;
        const result = outcome(`renameSubstitute ${key}`, () =>
          withSubstituteDays([plain()], { ...options, renameSubstitute: rename }),
        );
        assert.equal(
          conversions,
          0,
          `renameSubstitute ${key} after ${k} read(s): ${name}: toString or valueOf was called`,
        );
        if (typeof result === "string") continue;
        assert.deepEqual(
          (result as readonly { name: string; nameEn: string }[]).map((h) => [h.name, h.nameEn]),
          [
            ["憲法記念日", "Constitution Memorial Day"],
            ["振替休日", "Substitute Holiday"],
          ],
          `renameSubstitute ${key} after ${k} read(s): ${name}`,
        );
      }
});

test("確かめた値を使う: 2 つの年の祝日のメッセージ（checkHolidays）", () => {
  for (const [name, later] of WRONG())
    for (const k of KS)
      check(`two years, holidays[0].date after ${k} read(s): ${name}`, () =>
        withSubstituteDays(
          [
            changeAfter(plain(), "date", k, "2026-05-03", later),
            { ...plain(), date: "2027-05-03" },
          ],
          options,
        ),
      );
});

test("renameSubstitute は、渡したオブジェクトをそのまま受け取る。契約にない項目は、0.35.0 から invalid-argument", () => {
  const given = {
    date: "2026-05-03",
    name: "憲法記念日",
    nameEn: "Constitution Memorial Day",
    kind: "regular",
    confirmed: true,
  };
  const seen: unknown[] = [];
  withSubstituteDays([given], {
    directions: { 0: "next" },
    kind: "substitute",
    renameSubstitute: (h) => (seen.push(h), { name: "振替休日", nameEn: "Substitute Holiday" }),
  });
  assert.equal(seen.length, 1);
  assert.equal(seen[0], given);
  // An item not in the contract is an error (0.34.x dropped it silently)
  assert.throws(
    () =>
      withSubstituteDays([{ ...given, note: "not in the contract" } as never], {
        directions: { 0: "next" },
        kind: "substitute",
      }),
    { code: "invalid-argument", message: /holidays\[0\]\.note/ },
  );
});

test("確かめた値を使う: invalid-range のメッセージ（個別の日付の from・to）", () => {
  for (const [name, later] of WRONG())
    for (const k of KS) {
      check(`closedDates from after ${k} read(s): ${name}`, () =>
        createCalendar({
          closedDates: [changeAfter({ to: "2026-05-05" }, "from", k, "2026-05-11", later) as never],
        }),
      );
      check(`closedDates to after ${k} read(s): ${name}`, () =>
        createCalendar({
          closedDates: [changeAfter({ from: "2026-05-11" }, "to", k, "2026-05-05", later) as never],
        }),
      );
    }
});

test("確かめた値を使う: invalid-range のメッセージ（毎年の日付の effectiveFrom・effectiveTo）", () => {
  const dates = { effectiveFrom: "2027-01-01", effectiveTo: "2026-01-01" };
  for (const key of ["effectiveFrom", "effectiveTo"] as const)
    for (const [name, later] of WRONG())
      for (const k of KS)
        check(`annualDates ${key} after ${k} read(s): ${name}`, () =>
          createSchedule({
            weekdayValues: [0, 1, 1, 1, 1, 1, 0],
            annualDates: [
              changeAfter({ date: "12-31", value: 0, ...dates }, key, k, dates[key], later),
            ],
          }),
        );
});

test("確かめた値を使う: 個別の日付の from の診断", () => {
  for (const [name, later] of WRONG())
    for (const k of KS) {
      // The diagnostics of the first value, or of the later value as it was checked
      const messages = (from: () => unknown) =>
        diagnoseCalendar({
          closedDates: [changeAfter({ to: "2026-05-05" }, "from", k, "2026-05-11", from)],
        }).map((d) => d.message);
      check(
        `diagnoseCalendar closedDates from after ${k} read(s): ${name}`,
        () => messages(later),
        ['"from" must not be after "to" (2026-05-11 > 2026-05-05)'],
        diagnoseCalendar({ closedDates: [{ from: later(), to: "2026-05-05" }] }).map(
          (d) => d.message,
        ),
      );
    }
});

/** An array whose length is its own for the first k reads, then `later` */
const lengthAfter = <T>(items: T[], k: number, later: number) => {
  let reads = 0;
  return new Proxy(items, {
    get: (target, p, receiver) =>
      p === "length" ? (++reads <= k ? target.length : later) : Reflect.get(target, p, receiver),
  });
};

test("確かめた値を使う: combineCalendars に Proxy の配列（length が後から変わる）", () => {
  const mondays = createCalendar({ closedWeekdays: [1] });
  const tuesdays = createCalendar({ closedWeekdays: [2] });
  for (const later of [1, 3])
    for (const k of KS)
      check(
        `combineCalendars length 2 after ${k} read(s): ${later}`,
        () =>
          combineCalendars(lengthAfter([mondays, tuesdays], k, later), {
            open: "all",
          }).isBusinessDay("2026-05-05"),
        false,
      );
});

test("確かめた値を使う: 規則の集合に Proxy の配列（length が後から 0）", () => {
  for (const k of KS)
    check(
      `months length 1 after ${k} read(s): 0`,
      () => {
        const c = createCalendar({
          closedRecurringRules: [{ weekday: 1, months: lengthAfter([5], k, 0) }],
        });
        return c.isBusinessDay("2026-05-04");
      },
      false,
    );
});

test("確かめた値を使う: diagnoseSchedule の holidayPolicy（写しに書いてあるかで holidays-ignored を決める）", () => {
  const weekdayValues = [0, 1, 1, 1, 1, 1, 0];
  const codes = (options: object) => diagnoseSchedule(options).map((d) => `${d.code} ${d.path}`);
  assert.deepEqual(codes({ holidayProvider: jp, weekdayValues }), [
    "holidays-ignored holidayPolicy",
  ]);
  // The diagnostics of the key written as undefined, or as "bogus"
  for (const key of ["holidayPolicy"]) {
    const first = codes({ holidayProvider: jp, weekdayValues, [key]: undefined });
    const second = codes({ holidayProvider: jp, weekdayValues, [key]: "bogus" });
    assert.ok(first.includes("holidays-ignored holidayPolicy"));
    assert.ok(!second.includes("holidays-ignored holidayPolicy"));
    for (const k of KS)
      check(
        `${key} undefined, then "bogus" after ${k} read(s)`,
        () =>
          codes(
            changeAfter({ holidayProvider: jp, weekdayValues }, key, k, undefined, () => "bogus"),
          ),
        first,
        second,
      );
  }
});

test("確かめた値を使う: withSubstituteDays の names（中の項目と、プロトタイプの読み）", () => {
  const expected = withSubstituteDays([plain()], options);
  // An entry of names changes after the k-th read
  for (const [name, later] of [...WRONG(), ["42", () => 42]] as [string, () => unknown][])
    for (const k of KS)
      check(
        `names["zh-Hant"] after ${k} read(s): ${name}`,
        () =>
          withSubstituteDays(
            [{ ...plain(), names: changeAfter({}, "zh-Hant", k, "憲法紀念日", later) }],
            options,
          ),
        expected,
      );
  // A Proxy whose prototype is not a plain object's on the first k reads, then is (and the reverse): the result
  // never holds the caller's object, and the caller's object is not frozen
  for (const first of [Array.prototype, Object.prototype])
    for (const k of KS) {
      let reads = 0;
      const target = { "zh-Hant": "憲法紀念日" };
      const names = new Proxy(target, {
        getPrototypeOf: () =>
          ++reads <= k ? first : first === Object.prototype ? Array.prototype : Object.prototype,
      });
      const label = `names whose prototype changes after ${k} read(s)`;
      const got = outcome(label, () => withSubstituteDays([{ ...plain(), names }], options));
      if (typeof got === "string") continue;
      const list = got as readonly { names?: unknown }[];
      assert.ok(
        list.every((h) => h.names !== names),
        `${label}: the result holds the caller's object`,
      );
      assert.equal(Object.isFrozen(target), false, `${label}: the caller's object was frozen`);
      assert.deepEqual(got, expected, label);
    }
});

test("確かめた値を使う: renameSubstitute が返した名前の誤りのメッセージ", () => {
  // name is 1 (wrong) on the first k reads, then a name: the message shows the value checked, for a plain object
  // and for an instance of a class
  class Returned {
    nameEn = "x";
  }
  for (const [kind, make] of [
    ["plain", () => ({ nameEn: "x" })],
    ["instance", () => new Returned()],
  ] as const)
    for (const k of KS) {
      const rename = () =>
        changeAfter(make(), "name", k, 1, () => "振替休日") as {
          name: string;
          nameEn: string;
        };
      const label = `renameSubstitute (${kind}) name 1, then a name after ${k} read(s)`;
      const got = outcome(label, () =>
        withSubstituteDays([plain()], { ...options, renameSubstitute: rename }),
      );
      assert.equal(got, "error invalid-argument", label);
      try {
        withSubstituteDays([plain()], { ...options, renameSubstitute: rename });
      } catch (error) {
        assert.doesNotMatch((error as Error).message, /振替休日/, label);
      }
    }
});

test("renameSubstitute: name が文字列でなければ nameEn を読まない（確かめにもメッセージにも。getter の例外は起きない）", () => {
  let reads = 0;
  const rename = () => ({
    name: 1,
    get nameEn(): string {
      reads++;
      throw new Error("nameEn was read");
    },
  });
  assert.equal(
    outcome("renameSubstitute name 1, nameEn throws", () =>
      withSubstituteDays([plain()], { ...options, renameSubstitute: rename as never }),
    ),
    "error invalid-argument",
  );
  assert.equal(reads, 0);
});

test("renameSubstitute: 誤った値のメッセージのために、返された値のプロトタイプを読まない（Proxy のトラップは動かない）", () => {
  let traps = 0;
  const returned = new Proxy(
    { name: 1 },
    {
      getPrototypeOf: () => {
        traps++;
        throw new Error("getPrototypeOf was called");
      },
    },
  );
  assert.equal(
    outcome("renameSubstitute Proxy, getPrototypeOf throws", () =>
      withSubstituteDays([plain()], { ...options, renameSubstitute: () => returned as never }),
    ),
    "error invalid-argument",
  );
  assert.equal(traps, 0);
});

test("確かめた値を使う: 年月日の形の calendarId", () => {
  // "japanese" (not supported) on the first k reads, then "iso8601": an error names the value checked
  for (const k of KS) {
    const label = `calendarId "japanese", then "iso8601" after ${k} read(s)`;
    const date = () =>
      changeAfter({ year: 2026, month: 5, day: 4 }, "calendarId", k, "japanese", () => "iso8601");
    let message = "";
    const got = outcome(label, () => {
      try {
        return toDateString(date() as never, "UTC");
      } catch (error) {
        message = (error as Error).message;
        throw error;
      }
    });
    if (got === "2026-05-04") continue;
    assert.equal(got, "error invalid-input", label);
    assert.match(message, /"japanese"/, label);
  }
});

test('確かめた値を使う: kinds の "national"（日本の提供元での誤りの判定と規則の集合が同じ読み取りから）', () => {
  // 2026-07-20 is a national holiday of Japan (Marine Day); kinds "regular" matches it, "national" is an
  // invalid-option with the Japanese provider (an error is an allowed outcome of check)
  const valueOn = (kinds: unknown) =>
    createSchedule({
      holidayProvider: jp,
      holidayPolicy: "ignore",
      weekdayValues: [1, 1, 1, 1, 1, 1, 1],
      recurringRules: [{ holiday: true, kinds: kinds as never, value: 0 }],
    }).valueOn("2026-07-20");
  const regular = valueOn(["regular"]);
  for (const [first, second] of [
    ["regular", "national"],
    ["national", "regular"],
  ])
    for (const k of KS)
      check(
        `kinds[0] "${first}", then "${second}" after ${k} read(s)`,
        () => valueOn(changeAfter([first], 0, k, first, () => second)),
        regular,
      );
});

test("確かめた値を使う: weekdayValues に Proxy の配列（length が後から変わる）", () => {
  const days = [
    "2026-05-03",
    "2026-05-04",
    "2026-05-05",
    "2026-05-06",
    "2026-05-07",
    "2026-05-08",
    "2026-05-09",
  ];
  const values = [10, 11, 12, 13, 14, 15, 16];
  for (const later of [3, 9])
    for (const k of KS)
      check(
        `weekdayValues length 7 after ${k} read(s): ${later}`,
        () => {
          const schedule = createSchedule({
            weekdayValues: lengthAfter([...values], k, later) as never,
          });
          return days.map((d) => schedule.valueOn(d));
        },
        values,
      );
});

test("weekdayValues の length が数でない（Proxy の配列）: 0.34.1 と同じく、数に変換せずに invalid-option", () => {
  for (const [name, make] of [
    ["counting object", counting],
    ["throwing object", throwing],
  ] as const) {
    const array = new Proxy([0, 1, 1, 1, 1, 1, 0], {
      get: (target, p, receiver) => (p === "length" ? make() : Reflect.get(target, p, receiver)),
    });
    conversions = 0;
    assert.equal(
      outcome(name, () => createSchedule({ weekdayValues: array as never })),
      "error invalid-option",
      name,
    );
    assert.equal(conversions, 0, `${name}: toString or valueOf was called`);
  }
});

test("diagnoseSchedule: 列挙されない holidayPolicy とプロトタイプの holidayPolicy は、作成と同じく書いた扱い（0.35.0 から）", () => {
  const base = { holidayProvider: jp, weekdayValues: [0, 1, 1, 1, 1, 1, 0] as const };
  const hidden = Object.defineProperty({ ...base }, "holidayPolicy", {
    value: "ignore",
    enumerable: false,
  });
  const inherited = Object.assign(Object.create({ holidayPolicy: { value: 0 } }), base);
  // Written, so holidays-ignored is not reported (0.34.x read neither of them)
  assert.deepEqual(diagnoseSchedule(hidden), []);
  assert.deepEqual(diagnoseSchedule(inherited), []);
  // 2026-07-20 is Marine Day (a Monday): "ignore" keeps the weekday's value, { value: 0 } gives the holiday 0
  assert.equal(createSchedule(hidden).valueOn("2026-07-20"), 1);
  assert.equal(createSchedule(inherited).valueOn("2026-07-20"), 0);
});

test("getter のない入力は、0.34.1 と同じ結果・code・クラス（年月日の形・瞬間の形・時刻）", () => {
  const result = (input: unknown) => {
    try {
      return toDateTimeParts(input as never, "UTC");
    } catch (error) {
      return `${(error as Error).name} ${(error as { code?: string }).code}`;
    }
  };
  const invalidDate = "RangeError invalid-date";
  for (const v of [5.5, Number.NaN, Infinity, -Infinity, -0, 0, 13, -1])
    assert.equal(result({ year: 2026, month: v, day: 1 }), invalidDate, `month ${v}`);
  for (const v of [1.5, Number.NaN, Infinity, -Infinity, -0, 0, 32, -1])
    assert.equal(result({ year: 2026, month: 5, day: v }), invalidDate, `day ${v}`);
  for (const v of [999, 10000, 2026.5, Number.NaN, -0])
    assert.equal(result({ year: v, month: 5, day: 1 }), invalidDate, `year ${v}`);
  assert.deepEqual(result({ year: 2026, month: 2, day: 29 }), invalidDate);
  assert.deepEqual(result({ year: 2028, month: 2, day: 29 }), { date: "2028-02-29", time: null });
  // Types that are not numbers are not the shape of a date
  for (const v of ["5", null, new Number(5)])
    assert.equal(result({ year: 2026, month: v, day: 1 }), "TypeError invalid-input");
  const may11 = Date.UTC(2026, 4, 11);
  assert.deepEqual(result({ epochMilliseconds: may11 + 0.5 }), {
    date: "2026-05-11",
    time: "00:00",
  });
  assert.deepEqual(result({ epochMilliseconds: -0 }), { date: "1970-01-01", time: "00:00" });
  for (const v of [Number.NaN, Infinity])
    assert.equal(result({ epochMilliseconds: v }), "RangeError invalid-time");
  for (const hour of [10.5, 24, -1, Number.NaN, "10"])
    assert.equal(
      result({ year: 2026, month: 5, day: 4, hour }),
      "RangeError invalid-time",
      `hour ${String(hour)}`,
    );
  for (const minute of [30.5, 60])
    assert.equal(
      result({ year: 2026, month: 5, day: 4, hour: 10, minute }),
      "RangeError invalid-time",
      `minute ${minute}`,
    );
  assert.deepEqual(result({ year: 2026, month: 5, day: 4, hour: 10 }), {
    date: "2026-05-04",
    time: "10:00",
  });
  // A minute without an hour is a time at hour 0 (0.35.0; 0.34.x read it as a date without a time)
  assert.deepEqual(result({ year: 2026, month: 5, day: 4, minute: 0 }), {
    date: "2026-05-04",
    time: "00:00",
  });
  for (const second of [99, "x"])
    assert.deepEqual(result({ year: 2026, month: 5, day: 4, hour: 10, minute: 0, second }), {
      date: "2026-05-04",
      time: "10:00",
    });
  assert.equal(
    result({ year: 2026, month: 5, day: 4, calendarId: "japanese" }),
    "TypeError invalid-input",
  );
  // A wrapped number in a set of a rule is not a month
  const rule = { weekday: 1, months: [new Number(5)] };
  assert.throws(() => createCalendar({ closedRecurringRules: [rule as never] }), {
    name: "RangeError",
    code: "invalid-option",
  });
  assert.deepEqual(
    diagnoseCalendar({ closedRecurringRules: [rule] }).map((d) => `${d.severity} ${d.code}`),
    ["error invalid-option"],
  );
});
