// Unit tests of src/core/provider.ts (the validation of a holiday provider and of the holidays it returns) and
// src/core/holiday-provider.ts (createHolidayProvider). One describe per function, named after the function; each test
// is one statement of the function's specification (its TSDoc)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isBizdaysError, IssueCollector } from "../../../src/core/errors.ts";
import {
  createHolidayProvider,
  PROVIDER_DEFINITION_KEYS,
} from "../../../src/core/holiday-provider.ts";
import {
  checkProviderHolidays,
  isObject,
  MAX_HOLIDAYS_IN_YEAR,
  validateProvider,
} from "../../../src/core/provider.ts";
import type { Holiday, HolidayInput, HolidayProvider } from "../../../src/core/types.ts";

const issues = (c: IssueCollector): string[] =>
  c.issues.map((i) => `${i.severity} ${i.code} ${i.path}`);
const holiday = (date: string, extra: Record<string, unknown> = {}): HolidayInput<string> =>
  ({ date, name: `N ${date}`, kind: "regular", confirmed: true, ...extra }) as HolidayInput<string>;
/** The code and message of what `run` throws (fails when nothing is thrown) */
const thrown = (run: () => unknown): { code: unknown; message: string } => {
  try {
    run();
  } catch (error) {
    assert.ok(isBizdaysError(error), String(error));
    return { code: error.code, message: error.message };
  }
  return assert.fail("nothing was thrown");
};

describe("isObject", () => {
  test("true for a non-null object that is not an array", () => {
    assert.equal(isObject({}), true);
    assert.equal(isObject(new Date(0)), true);
    assert.equal(isObject(Object.create(null)), true);
  });
  test("false for null, arrays and primitives", () => {
    for (const value of [null, undefined, [], "x", 1, true, () => 0])
      assert.equal(isObject(value), false);
  });
});

describe("validateProvider", () => {
  const good = () => ({
    id: "X",
    timeZone: "Asia/Tokyo",
    language: "en",
    supportedYears: { from: 1000, to: 9999 },
    dataVersion: "",
    holidaysInYear: () => [],
  });
  const check = (p: unknown) => {
    const c = new IssueCollector();
    const record = validateProvider(c, "hp", p);
    return { ok: record !== undefined, issues: issues(c), record };
  };
  test("the record of a provider with every required member, with or without confirmedThrough", () => {
    const p = { ...good(), timeZone: "asia/tokyo", dataVersion: "2026-02", confirmedThrough: 2027 };
    const { ok, issues: found, record } = check(p);
    assert.deepEqual([ok, found], [true, []]);
    // The members read once; the time zone normalized; the provider itself kept
    assert.deepEqual(record, {
      provider: p,
      id: "X",
      timeZone: "Asia/Tokyo",
      language: "en",
      supportedYears: { from: 1000, to: 9999 },
      dataVersion: "2026-02",
      confirmedThrough: 2027,
      holidaysInYear: p.holidaysInYear,
    });
    assert.equal(record!.provider, p);
    assert.ok(Object.isFrozen(record) && Object.isFrozen(record!.supportedYears));
    assert.equal(check(good()).record!.confirmedThrough, undefined);
    assert.equal(check({ ...good(), confirmedThrough: undefined }).ok, true);
  });
  test("each member is read once", () => {
    const reads = new Map<string, number>();
    const counted = new Proxy(good(), {
      get(target, key, receiver) {
        reads.set(String(key), (reads.get(String(key)) ?? 0) + 1);
        return Reflect.get(target, key, receiver);
      },
    });
    const years = new Proxy(
      { from: 1000, to: 9999 },
      {
        get(target, key, receiver) {
          reads.set(
            `supportedYears.${String(key)}`,
            (reads.get(`supportedYears.${String(key)}`) ?? 0) + 1,
          );
          return Reflect.get(target, key, receiver);
        },
      },
    );
    reads.clear();
    assert.ok(check(new Proxy(counted, {})).ok);
    assert.ok(
      [...reads.values()].every((n) => n === 1),
      JSON.stringify([...reads]),
    );
    assert.equal(reads.get("language"), 1);
    reads.clear();
    assert.ok(check({ ...good(), supportedYears: years }).ok);
    assert.deepEqual([reads.get("supportedYears.from"), reads.get("supportedYears.to")], [1, 1]);
  });
  test("undefined and one invalid-provider error for anything else", () => {
    const wrong: unknown[] = [
      null,
      "JP",
      [],
      { ...good(), id: "" },
      { ...good(), id: 1 },
      { ...good(), timeZone: 9 },
      { ...good(), timeZone: "Not/AZone" },
      { ...good(), language: undefined },
      { ...good(), language: 1 },
      { ...good(), language: "EN" },
      { ...good(), language: "not a tag" },
      { ...good(), supportedYears: null },
      { ...good(), supportedYears: { from: 2000.5, to: 2010 } },
      { ...good(), supportedYears: { from: 2000, to: "2010" } },
      { ...good(), supportedYears: { from: 999, to: 2010 } },
      { ...good(), supportedYears: { from: 2000, to: 10000 } },
      { ...good(), supportedYears: { from: 2011, to: 2010 } },
      { ...good(), dataVersion: 1 },
      { ...good(), confirmedThrough: "2027" },
      { ...good(), confirmedThrough: 2027.5 },
      { ...good(), holidaysInYear: [] },
    ];
    for (const p of wrong)
      assert.deepEqual(
        check(p),
        { ok: false, issues: ["error invalid-provider hp"], record: undefined },
        JSON.stringify(p),
      );
  });
  test("the message of a wrong language gives the reason of the language tag", () => {
    const c = new IssueCollector();
    validateProvider(c, "hp", { ...good(), language: "EN" });
    assert.equal(c.issues[0]!.message, '"language": "EN" must be written in canonical form "en"');
  });
});

describe("checkProviderHolidays", () => {
  const provider = { id: "X", language: "ja" };
  const load = (list: unknown) => checkProviderHolidays<string>(provider, 2026, () => list);
  const ok = (list: unknown) => {
    const read = load(list);
    assert.ok(Array.isArray(read), JSON.stringify(read));
    return read;
  };
  /** The problem is returned, with `remembered`, and the message of the provider and year */
  const bad = (list: unknown, message: RegExp = /./, remembered = true) => {
    const found = load(list);
    assert.ok(!Array.isArray(found), JSON.stringify(found));
    assert.equal(found.remembered, remembered, found.message);
    assert.match(found.message, /^Holiday provider X returned invalid data for 2026: /);
    assert.match(found.message, message);
  };
  test("new frozen holidays in the given order, each with the six properties as its own", () => {
    const names = { en: "E" };
    const given = holiday("2026-11-23", { key: "labour-day", names });
    const [h, plain] = ok([given, holiday("2026-11-03", { confirmed: false })]);
    assert.deepEqual(Reflect.ownKeys(h!), ["date", "name", "names", "kind", "confirmed", "key"]);
    assert.deepEqual(h, {
      date: "2026-11-23",
      name: "N 2026-11-23",
      names: { en: "E" },
      kind: "regular",
      confirmed: true,
      key: "labour-day",
    });
    assert.notEqual(h, given);
    assert.notEqual(h!.names, names);
    assert.ok(Object.isFrozen(h) && Object.isFrozen(h!.names));
    // names and key are undefined when absent (given as undefined or left out), and still own properties
    assert.deepEqual(Reflect.ownKeys(plain!), [
      "date",
      "name",
      "names",
      "kind",
      "confirmed",
      "key",
    ]);
    assert.deepEqual([plain!.names, plain!.key, plain!.confirmed], [undefined, undefined, false]);
    const explicit = ok([holiday("2026-01-01", { names: undefined, key: undefined })])[0]!;
    assert.deepEqual([explicit.names, explicit.key], [undefined, undefined]);
    assert.deepEqual(ok([]), []);
  });
  test("only the own enumerable keys are read: an inherited value is not taken", () => {
    const parent = { key: "inherited", names: { en: "inherited" }, name: "inherited" };
    const item = Object.assign(Object.create(parent) as object, holiday("2026-05-03"));
    const [h] = ok([item]);
    assert.deepEqual([h!.name, h!.key, h!.names], ["N 2026-05-03", undefined, undefined]);
    // An inherited required property counts as missing
    const noName = Object.assign(Object.create({ name: "inherited" }) as object, {
      date: "2026-05-03",
      kind: "regular",
      confirmed: true,
    });
    bad([noName], /must have string name and kind/);
  });
  test("each own key is read once; a key the item does not have is not read", () => {
    const reads: string[] = [];
    const item = new Proxy(holiday("2026-11-23"), {
      get(target, key, receiver) {
        reads.push(String(key));
        return Reflect.get(target, key, receiver);
      },
    });
    ok([item]);
    assert.deepEqual(reads.sort(), ["confirmed", "date", "kind", "name"]);
  });
  test("an item with a key not in the contract, nameEn included, is a remembered problem (its value is not read)", () => {
    const given = {
      ...holiday("2026-11-23"),
      get extra() {
        return assert.fail("extra was read");
      },
    };
    bad([given], /item 0 has an unknown key "extra"/);
    bad([holiday("2026-11-23", { nameEn: "E" })], /item 0 has an unknown key "nameEn"/);
  });
  test("a length that is not a non-negative integer, or above the most holidays in a year, is a remembered problem", () => {
    const sized = (length: unknown) =>
      new Proxy([], { get: (t, k, r) => (k === "length" ? length : Reflect.get(t, k, r)) });
    for (const length of ["1", -1, 1.5])
      bad(sized(length), /must return an array whose length is a non-negative integer/);
    bad(sized(MAX_HOLIDAYS_IN_YEAR + 1), /at most 366 holidays \(got 367\)/);
  });
  test("a problem when the result is not an array, or an item is not an object; a hole is an item", () => {
    for (const list of [undefined, null, {}, "x"]) bad(list, /must return an array/);
    bad([null], /item 0 is not an object/);
    bad(["2026-11-23"]);
    // eslint-disable-next-line no-sparse-arrays
    bad([holiday("2026-11-23"), ,], /item 1 is not an object/);
  });
  test("a problem for an invalid date, a date outside the year and a repeated date", () => {
    bad([holiday("2026-02-30")], /invalid date/);
    bad([{ ...holiday("2026-11-23"), date: 20261123 }], /invalid date/);
    bad([holiday("2027-01-01")], /invalid date "2027-01-01"/);
    bad([holiday("2026-11-23"), holiday("2026-11-23")], /duplicate date 2026-11-23/);
  });
  test("a problem for a name or kind that is not a string, and a confirmed that is not a boolean", () => {
    for (const extra of [{ name: 1 }, { kind: null }, { name: undefined }])
      bad([holiday("2026-11-23", extra)], /must have string name and kind/);
    for (const extra of [{ confirmed: "yes" }, { confirmed: undefined }])
      bad([holiday("2026-11-23", extra)], /must have boolean confirmed/);
  });
  test("a problem for invalid names (not remembered: the check asks Intl) and an invalid key", () => {
    bad([holiday("2026-11-23", { names: "N" })], /names/, false);
    bad([holiday("2026-11-23", { names: { en: 1 } })], /names/, false);
    bad([holiday("2026-11-23", { names: { "not a tag": "n" } })], /names/, false);
    bad([holiday("2026-11-23", { key: "Labour Day" })], /key must match/);
    bad([holiday("2026-11-23", { key: 1 })], /key must match/);
  });
  test("a remembered problem when names has the provider's language (that name is name)", () => {
    bad(
      [holiday("2026-11-23", { names: { en: "E", ja: "N" } })],
      /item 0 \(2026-11-23\) names: has the provider's language "ja" \(that name is "name"\)/,
    );
  });
  test("what is thrown while the list and its items are read is passed on unchanged", () => {
    const error = new Error("getter");
    const item = Object.defineProperty({ ...holiday("2026-11-23") }, "name", {
      enumerable: true,
      get: () => {
        throw error;
      },
    });
    assert.throws(
      () => load([item]),
      (e) => e === error,
    );
  });
});

describe("createHolidayProvider", () => {
  const definition = (extra: Record<string, unknown> = {}): HolidayProvider<string> =>
    ({
      id: "XX",
      timeZone: "UTC",
      language: "en",
      supportedYears: { from: 2020, to: 2030 },
      dataVersion: "2026-01",
      holidaysInYear: (year: number) => [
        holiday(`${year}-12-25`, { name: "Christmas Day" }),
        holiday(`${year}-01-01`, { name: "New Year's Day", key: "new-year" }),
      ],
      ...extra,
    }) as HolidayProvider<string>;
  test("a frozen provider with the members of the definition (the time zone normalized)", () => {
    const p = createHolidayProvider(definition({ timeZone: "asia/tokyo", confirmedThrough: 2025 }));
    assert.ok(Object.isFrozen(p) && Object.isFrozen(p.supportedYears));
    assert.deepEqual(Object.keys(p), [
      "id",
      "timeZone",
      "language",
      "supportedYears",
      "dataVersion",
      "confirmedThrough",
      "holidaysInYear",
    ]);
    assert.deepEqual(
      [p.id, p.timeZone, p.language, p.supportedYears, p.dataVersion, p.confirmedThrough],
      ["XX", "Asia/Tokyo", "en", { from: 2020, to: 2030 }, "2026-01", 2025],
    );
    // Without confirmedThrough the provider still has it as its own property, undefined: every member is own
    const without = createHolidayProvider(definition());
    assert.deepEqual(Object.keys(without), [
      "id",
      "timeZone",
      "language",
      "supportedYears",
      "dataVersion",
      "confirmedThrough",
      "holidaysInYear",
    ]);
    assert.equal(without.confirmedThrough, undefined);
  });
  test("the holidays of a year: frozen, sorted by date, every property own", () => {
    const list = createHolidayProvider(definition()).holidaysInYear(2026) as readonly Holiday[];
    assert.ok(Object.isFrozen(list) && list.every((h) => Object.isFrozen(h)));
    assert.deepEqual(
      list.map((h) => [h.date, h.key]),
      [
        ["2026-01-01", "new-year"],
        ["2026-12-25", undefined],
      ],
    );
    for (const h of list)
      assert.deepEqual(Reflect.ownKeys(h), ["date", "name", "names", "kind", "confirmed", "key"]);
  });
  test("the definition's function is called once per year, with the definition as this", () => {
    const calls: unknown[] = [];
    const given = definition();
    const compute = given.holidaysInYear;
    const counted = {
      ...given,
      holidaysInYear(this: unknown, year: number) {
        calls.push(this, year);
        return compute(year);
      },
    };
    const p = createHolidayProvider(counted);
    const first = p.holidaysInYear(2026);
    assert.equal(p.holidaysInYear(2026), first);
    p.holidaysInYear(2027);
    assert.deepEqual(calls, [counted, 2026, counted, 2027]);
  });
  test("invalid-argument for a year that is not an integer; out-of-range outside the supported years (the function is not called)", () => {
    let calls = 0;
    const p = createHolidayProvider(
      definition({
        holidaysInYear: () => {
          calls++;
          return [];
        },
      }),
    );
    for (const year of [2026.5, "2026", Number.NaN])
      assert.deepEqual(thrown(() => p.holidaysInYear(year as number)).code, "invalid-argument");
    assert.deepEqual(
      thrown(() => p.holidaysInYear(2019)),
      {
        code: "out-of-range",
        message: "Holidays for XX are supported for 2020-2030; requested 2019",
      },
    );
    assert.equal(thrown(() => p.holidaysInYear(2031)).code, "out-of-range");
    assert.equal(calls, 0);
  });
  test("invalid-provider-data for wrong data (names with the provider's language, nameEn); a year that fails is not cached", () => {
    let calls = 0;
    const p = createHolidayProvider(
      definition({
        holidaysInYear: (year: number) => {
          calls++;
          return year === 2026
            ? [holiday("2026-01-01", { names: { en: "New Year's Day" } })]
            : [holiday(`${year}-01-01`, { nameEn: "New Year's Day" })];
        },
      }),
    );
    assert.deepEqual(
      thrown(() => p.holidaysInYear(2026)),
      {
        code: "invalid-provider-data",
        message:
          'Holiday provider XX returned invalid data for 2026: item 0 (2026-01-01) names: has the provider\'s language "en" (that name is "name")',
      },
    );
    assert.equal(thrown(() => p.holidaysInYear(2026)).code, "invalid-provider-data");
    assert.match(thrown(() => p.holidaysInYear(2027)).message, /unknown key "nameEn"/);
    assert.equal(calls, 3);
  });
  test("what the definition's function throws is passed on unchanged and not cached", () => {
    const error = new Error("own");
    let fail = true;
    const p = createHolidayProvider(
      definition({
        holidaysInYear: () => {
          if (fail) throw error;
          return [];
        },
      }),
    );
    assert.throws(
      () => p.holidaysInYear(2026),
      (e) => e === error,
    );
    fail = false;
    assert.deepEqual(p.holidaysInYear(2026), []);
  });
  test("invalid-argument when the definition is not a plain object or has an unknown key", () => {
    for (const given of [null, undefined, [], "XX", new Map(), new Date(0), () => undefined])
      assert.equal(thrown(() => createHolidayProvider(given as never)).code, "invalid-argument");
    assert.deepEqual(
      thrown(() => createHolidayProvider(definition({ nameEn: "x" }))),
      {
        code: "invalid-argument",
        message: 'the definition of a holiday provider has an unknown key "nameEn"',
      },
    );
    assert.deepEqual(PROVIDER_DEFINITION_KEYS.length, 7);
  });
  test("a plain object as an options object: one made by a class or without a prototype is read by its own keys (decisions.md #8)", () => {
    class Definition {}
    const made = Object.assign(new Definition(), definition());
    assert.equal(createHolidayProvider(made).id, "XX");
    const bare = Object.assign(Object.create(null) as object, definition());
    assert.equal(createHolidayProvider(bare as never).id, "XX");
    // An inherited member is not read: the definition then lacks it
    assert.equal(
      thrown(() => createHolidayProvider(Object.create(definition()) as never)).code,
      "invalid-provider",
    );
  });
  test("invalid-provider when a member is invalid (as when a calendar validates a provider)", () => {
    assert.deepEqual(
      thrown(() => createHolidayProvider(definition({ language: "EN" }))),
      {
        code: "invalid-provider",
        message: 'definition: "language": "EN" must be written in canonical form "en"',
      },
    );
    for (const extra of [
      { language: undefined },
      { timeZone: "Not/AZone" },
      { supportedYears: { from: 2031, to: 2030 } },
      { holidaysInYear: undefined },
    ])
      assert.equal(thrown(() => createHolidayProvider(definition(extra))).code, "invalid-provider");
  });
  test("only the definition's own keys are read, each once (an inherited member is not taken)", () => {
    const reads = new Map<string, number>();
    const given = definition();
    const counted = new Proxy(given, {
      get(target, key, receiver) {
        reads.set(String(key), (reads.get(String(key)) ?? 0) + 1);
        return Reflect.get(target, key, receiver);
      },
    });
    createHolidayProvider(counted);
    // Symbol.toStringTag is read once by the check that the definition is an object (as for every options object,
    // decisions.md #8)
    assert.deepEqual(
      [...reads].sort(),
      [...Object.keys(given), "Symbol(Symbol.toStringTag)"].sort().map((k) => [k, 1]),
    );
    // A required member that is only inherited is missing
    const { language: _language, ...rest } = given;
    const proto = Object.getPrototypeOf({}) as Record<string, unknown>;
    proto["language"] = "en";
    try {
      assert.equal(thrown(() => createHolidayProvider(rest as never)).code, "invalid-provider");
    } finally {
      delete proto["language"];
    }
  });
});
