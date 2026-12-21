// Unit tests of the places that read at the input boundary (src/core/boundary.ts): the paths taken when an array
// cannot be copied, and the parts that read one element
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { compileCalendarOptions } from "../../../src/core/calendar.ts";
import { IssueCollector } from "../../../src/core/errors.ts";
import { listOf } from "../../../src/core/migrate.ts";
import {
  compileAnnualRules,
  compileDateRules,
  compileHolidaySource,
  compileRecurringRules,
  compileScheduleOptions,
  elementOf,
  RECURRING_RULE_KEYS,
  requiredValue,
} from "../../../src/core/schedule.ts";
import { withSubstituteDays } from "../../../src/provider/index.ts";

/** An array whose length reads as `length` (a Proxy of an empty array) */
const sized = (length: unknown): unknown[] =>
  new Proxy([], { get: (t, k, r) => (k === "length" ? length : Reflect.get(t, k, r)) });
const issues = (c: IssueCollector): string[] =>
  c.issues.map((i) => `${i.severity} ${i.code} ${i.path}`);
const provider = { holidaysInYear: () => [], id: "X" };

describe("elementOf", () => {
  test("a string is { date } when allowed; an object is read with value kept by in", () => {
    const c = new IssueCollector();
    assert.deepEqual(elementOf(c, "p", "2026-01-01", true, ["date"]), { date: "2026-01-01" });
    assert.equal(elementOf(c, "p", "2026-01-01", false, ["date"]), undefined);
    assert.equal(elementOf(c, "p", 5, true, ["date"]), undefined);
    assert.deepEqual(
      { ...elementOf(c, "p", { value: undefined, x: 1 }, false, ["value"]) },
      {
        value: undefined,
      },
    );
    assert.deepEqual(issues(c), ["error invalid-option p.x"]);
  });
});

describe("listOf", () => {
  test("a copy read by index; invalid-argument for a wrong length", () => {
    const holed = [1, 2];
    delete holed[0];
    assert.deepEqual(listOf(holed), [undefined, 2]);
    assert.throws(() => listOf(sized(-1)), { code: "invalid-argument" });
  });
});

describe("compileDateRules", () => {
  test("an array that cannot be copied makes no rule", () => {
    const c = new IssueCollector();
    assert.deepEqual(compileDateRules(c, "d", sized("x"), requiredValue(c), true, false), []);
    assert.deepEqual(issues(c), ["error invalid-option d"]);
  });
});

describe("compileAnnualRules", () => {
  test("an array that cannot be copied makes no rule", () => {
    const c = new IssueCollector();
    assert.deepEqual(compileAnnualRules(c, "a", sized(-1), requiredValue(c), true, false), []);
    assert.deepEqual(issues(c), ["error invalid-option a"]);
  });
});

describe("compileRecurringRules", () => {
  test("an array that cannot be copied makes no rule, also inside a rule", () => {
    const c = new IssueCollector();
    assert.deepEqual(
      compileRecurringRules(c, "r", sized(1.5), requiredValue(c), RECURRING_RULE_KEYS, "calendar"),
      [],
    );
    const rules = compileRecurringRules(
      c,
      "q",
      [{ weekday: 1, nth: sized("x") }],
      requiredValue(c),
      RECURRING_RULE_KEYS,
      "calendar",
    );
    assert.deepEqual(rules, []);
    assert.deepEqual(issues(c), ["error invalid-option r", "error invalid-option q[0].nth"]);
  });
});

describe("compileHolidaySource", () => {
  test("a provider list that cannot be copied gives no provider", () => {
    const c = new IssueCollector();
    assert.deepEqual(compileHolidaySource(c, { holidayProvider: sized(-1) }).providers, []);
    assert.deepEqual(issues(c), ["error invalid-option holidayProvider"]);
  });
});

describe("compileCalendarOptions", () => {
  test("weekdays that cannot be copied close no weekday", () => {
    const c = new IssueCollector();
    const compiled = compileCalendarOptions(c, { closedWeekdays: sized("x") })!;
    assert.deepEqual(compiled.schedule.weekly, [true, true, true, true, true, true, true]);
    assert.deepEqual(issues(c), ["error invalid-option closedWeekdays"]);
  });
  test("a provider as the options: undefined with one error at the top", () => {
    const c = new IssueCollector();
    assert.equal(compileCalendarOptions(c, provider), undefined);
    assert.deepEqual(issues(c), ["error invalid-option "]);
  });
});

describe("compileScheduleOptions", () => {
  test("a provider as the options: undefined with one error at the top", () => {
    const c = new IssueCollector();
    assert.equal(compileScheduleOptions(c, provider), undefined);
    assert.deepEqual(issues(c), ["error invalid-option "]);
  });
});

describe("withSubstituteDays", () => {
  test("an unknown key of the result of renameSubstitute is invalid-argument, and its value is not read", () => {
    const result = {
      name: "n",
      names: { en: "e" },
      get extra(): string {
        return assert.fail("extra was read");
      },
    };
    assert.throws(
      () =>
        withSubstituteDays([{ date: "2026-01-04", name: "N", kind: "k", confirmed: true }], {
          directions: { 0: "next" },
          kind: "s",
          renameSubstitute: () => result,
        }),
      { code: "invalid-argument", message: /"extra" is not a known key/ },
    );
  });
});
