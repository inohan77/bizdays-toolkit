// Unit tests of the input boundary (src/core/boundary.ts)
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  copyArray,
  MAX_ARRAY_LENGTH,
  notOptionsValue,
  readKeys,
  readKnown,
  readOptions,
  readOwnKeys,
  reportUnknownKeys,
} from "../../../src/core/boundary.ts";
import { IssueCollector } from "../../../src/core/errors.ts";

/** An object whose getter `key` counts its reads */
function counted(key: string, value: unknown): { object: object; reads: () => number } {
  let reads = 0;
  const object = {};
  Object.defineProperty(object, key, {
    enumerable: true,
    get: () => {
      reads++;
      return value;
    },
  });
  return { object, reads: () => reads };
}

describe("reportUnknownKeys", () => {
  test("an error per own enumerable key not in the table, with the key and the known keys; values not read", () => {
    const c = new IssueCollector();
    const { object, reads } = counted("x", 1);
    assert.equal(reportUnknownKeys(c, "rules[1]", object, ["a"], "invalid-argument"), true);
    assert.deepEqual(c.issues, [
      {
        severity: "error",
        code: "invalid-argument",
        path: "rules[1].x",
        message: '"x" is not a known key',
        unknownKey: "x",
        knownKeys: ["a"],
      },
    ]);
    assert.equal(reads(), 0);
  });
  test("an undefined value is unknown too; inherited and non-enumerable keys are not looked at", () => {
    const c = new IssueCollector();
    assert.equal(reportUnknownKeys(c, "", { z: undefined }, [], "invalid-option"), true);
    assert.equal(c.issues[0]!.path, "z");
    const none = new IssueCollector();
    const value = Object.create({ inherited: 1 }) as object;
    Object.defineProperty(value, "hidden", { value: 1, enumerable: false });
    assert.equal(reportUnknownKeys(none, "", value, [], "invalid-option"), false);
    assert.deepEqual(none.issues, []);
  });
  test("an accepted key is not an error and not among the known keys (no suggestion of it)", () => {
    const c = new IssueCollector();
    assert.equal(
      reportUnknownKeys(c, "", { a: 1, held: undefined, helt: 1 }, ["a"], "invalid-option", [
        "held",
      ]),
      true,
    );
    assert.deepEqual(
      c.issues.map((i) => [i.unknownKey, i.knownKeys]),
      [["helt", ["a"]]],
    );
  });
});

describe("readKeys", () => {
  test("each key once, inherited and non-enumerable ones included; undefined is omitted", () => {
    const value = Object.create({ b: 2 }) as Record<string, unknown>;
    Object.defineProperty(value, "c", { value: 3, enumerable: false });
    value["d"] = undefined;
    const out = readKeys(value, ["a", "b", "c", "d"]);
    assert.deepEqual({ ...out }, { b: 2, c: 3 });
    assert.equal(Object.getPrototypeOf(out), null);
    const { object, reads } = counted("a", 1);
    readKeys(object, ["a"]);
    assert.equal(reads(), 1);
  });
  test("a kept key is there when `in` finds it, also with undefined", () => {
    assert.deepEqual(
      { ...readKeys({ value: undefined }, ["value"], ["value"]) },
      { value: undefined },
    );
    assert.equal("value" in readKeys({}, ["value"], ["value"]), false);
  });
});

describe("readOwnKeys", () => {
  test("only own enumerable keys, each once; inherited and non-enumerable ones are not read; undefined is omitted", () => {
    const value = Object.create({ b: 2 }) as Record<string, unknown>;
    let hidden = 0;
    Object.defineProperty(value, "c", {
      get: () => (hidden++, 3),
      enumerable: false,
    });
    value["a"] = 1;
    value["d"] = undefined;
    const out = readOwnKeys(value, ["a", "b", "c", "d"]);
    assert.deepEqual({ ...out }, { a: 1 });
    assert.equal(Object.getPrototypeOf(out), null);
    assert.equal(hidden, 0);
    const { object, reads } = counted("a", 1);
    readOwnKeys(object, ["a", "x"]);
    assert.equal(reads(), 1);
  });
});

describe("readKnown", () => {
  test("the unknown keys are reported, then the known keys read", () => {
    const c = new IssueCollector();
    const out = readKnown(c, "p", { a: 1, x: 2 }, ["a"], "invalid-option");
    assert.deepEqual({ ...out }, { a: 1 });
    assert.deepEqual(
      c.issues.map((i) => i.path),
      ["p.x"],
    );
  });
});

describe("copyArray", () => {
  test("the length once, then every index once; a hole is undefined", () => {
    const c = new IssueCollector();
    const holed = [1, 2, 3];
    delete holed[1];
    assert.deepEqual(copyArray(c, "p", holed, "invalid-option"), [1, undefined, 3]);
    let lengthReads = 0;
    const proxy = new Proxy([1, 2], {
      get: (t, k, r) => {
        if (k === "length") lengthReads++;
        if (k === Symbol.iterator) assert.fail("Symbol.iterator was read");
        return Reflect.get(t, k, r) as unknown;
      },
    });
    assert.deepEqual(copyArray(c, "p", proxy, "invalid-option"), [1, 2]);
    assert.equal(lengthReads, 1);
    assert.deepEqual(c.issues, []);
  });
  test("an error with the code for a length that is not a non-negative integer or above the limit", () => {
    for (const length of ["2", -1, 1.5, Number.NaN, MAX_ARRAY_LENGTH + 1]) {
      const c = new IssueCollector();
      const proxy = new Proxy([], {
        get: (t, k, r) => (k === "length" ? length : Reflect.get(t, k, r)),
      });
      assert.equal(copyArray(c, "p", proxy, "invalid-argument"), undefined);
      assert.deepEqual(
        c.issues.map((i) => [i.code, i.path]),
        [["invalid-argument", "p"]],
        String(length),
      );
    }
  });
  test("exactly the most elements is accepted", () => {
    const c = new IssueCollector();
    const copy = copyArray(c, "p", { length: MAX_ARRAY_LENGTH } as never, "invalid-argument");
    assert.equal(copy?.length, MAX_ARRAY_LENGTH);
    assert.deepEqual(c.issues, []);
  });
});

describe("notOptionsValue", () => {
  test("holidaysInYear that is not undefined (own or inherited) is one error with the code and the name of the place", () => {
    for (const value of [
      { holidaysInYear: () => [] },
      Object.create({ holidaysInYear: 0 }) as object,
    ]) {
      const c = new IssueCollector();
      assert.equal(notOptionsValue(c, value, "dueDate options", "invalid-argument"), true);
      assert.deepEqual(
        c.issues.map((i) => [i.code, i.path, i.message]),
        [
          [
            "invalid-argument",
            "",
            'a holiday provider, a calendar or a schedule cannot be the dueDate options (it has "holidaysInYear")',
          ],
        ],
      );
    }
    const c = new IssueCollector();
    notOptionsValue(c, { holidaysInYear: null }, "options", "invalid-option", "; hint");
    assert.deepEqual(
      c.issues.map((i) => i.message),
      [
        'a holiday provider, a calendar or a schedule cannot be the options (it has "holidaysInYear"); hint',
      ],
    );
  });
  test("undefined or no holidaysInYear records nothing, and the key is read once", () => {
    let reads = 0;
    const counted = {
      get holidaysInYear() {
        reads++;
        return undefined;
      },
    };
    for (const value of [{}, { holidaysInYear: undefined }, counted]) {
      const c = new IssueCollector();
      assert.equal(notOptionsValue(c, value, "options", "invalid-option"), false);
      assert.deepEqual(c.issues, []);
    }
    assert.equal(reads, 1);
  });
});

describe("readOptions", () => {
  test("holidaysInYear is read first: anything but undefined stops with only that error", () => {
    const c = new IssueCollector();
    const provider = Object.create({ holidaysInYear: () => [] }) as object;
    Object.assign(provider, { id: "X" });
    assert.equal(readOptions(c, provider, ["timeZone"]), undefined);
    assert.deepEqual(
      c.issues.map((i) => [i.code, i.path]),
      [["invalid-option", ""]],
    );
  });
  test("holidaysInYear: undefined is a known key; other unknown keys are errors", () => {
    const c = new IssueCollector();
    const out = readOptions(c, { holidaysInYear: undefined, timeZone: "UTC", x: 1 }, ["timeZone"]);
    assert.deepEqual({ ...out }, { timeZone: "UTC" });
    assert.deepEqual(
      c.issues.map((i) => i.path),
      ["x"],
    );
  });
});
