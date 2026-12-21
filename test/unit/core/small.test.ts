// Unit tests of the small modules of src/core: names.ts, options.ts and errors.ts. One describe per
// function (a method is "<Class>.<member>"), named after it; each test is one statement of its specification
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  describeValue,
  escapeText,
  internalError,
  InternalError,
  isBizdaysError,
  IssueCollector,
  rangeError,
  typeError,
  withCode,
  type InternalErrorName,
} from "../../../src/core/errors.ts";
import { checkLanguageTag, copyNames, isPlainObject, readNames } from "../../../src/core/names.ts";
import { isOptionsObject } from "../../../src/core/options.ts";

describe("copyNames", () => {
  test("a frozen copy for a plain object of canonical language tags and non-empty names", () => {
    const given = { ja: "元日", en: "New Year's Day", "zh-Hant": "元旦" };
    const copy = copyNames(given);
    assert.deepEqual(copy, given);
    assert.notEqual(copy, given);
    assert.equal(Object.isFrozen(copy), true);
    assert.deepEqual(copyNames({}), {});
    assert.deepEqual(copyNames(Object.assign(Object.create(null), { cy: "Dydd Calan" })), {
      cy: "Dydd Calan",
    });
  });
  test("a value that is not a plain object is not read again: its prototype is read once", () => {
    let reads = 0;
    const names = new Proxy(
      { ja: "元日" },
      { getPrototypeOf: () => (++reads === 1 ? Array.prototype : Object.prototype) },
    );
    assert.equal(typeof copyNames(names), "string");
    assert.equal(reads, 1);
  });
  test("each entry is read once, and the copy holds the value that was checked", () => {
    let reads = 0;
    const names = Object.defineProperty({}, "ja", {
      enumerable: true,
      get: () => (++reads === 1 ? "元日" : 1),
    });
    assert.deepEqual(copyNames(names), { ja: "元日" });
    assert.equal(reads, 1);
  });
  test("a reason for a value that is not a plain object", () => {
    for (const value of [
      null,
      undefined,
      "ja",
      1,
      [],
      new Map(),
      new Date(0),
      Object.create({ ja: "x" }),
    ])
      assert.equal(copyNames(value), "must be a plain object of { [language tag]: name }");
  });
  test("a reason for a key that is not a BCP 47 language tag", () => {
    assert.equal(copyNames({ "not a tag": "x" }), '"not a tag" is not a BCP 47 language tag');
  });
  test("a reason for a tag that is not in canonical form, naming the canonical form", () => {
    assert.equal(copyNames({ JA: "x" }), '"JA" must be written in canonical form "ja"');
    assert.equal(
      copyNames({ "zh-hant": "x" }),
      '"zh-hant" must be written in canonical form "zh-Hant"',
    );
  });
  test("a reason for a name that is not a non-empty string", () => {
    assert.equal(copyNames({ ja: "" }), '"ja" must be a non-empty string');
    assert.equal(copyNames({ ja: 1 }), '"ja" must be a non-empty string');
    assert.equal(copyNames({ en: "x", ja: null }), '"ja" must be a non-empty string');
  });
});

describe("isOptionsObject", () => {
  test("true for plain objects, also without a prototype", () => {
    assert.equal(isOptionsObject({}), true);
    assert.equal(isOptionsObject({ a: 1 }), true);
    assert.equal(isOptionsObject(Object.create(null)), true);
  });
  test("false for null, arrays, primitives and functions", () => {
    for (const value of [null, undefined, [], "x", 1, true, () => 0, Symbol("x")])
      assert.equal(isOptionsObject(value), false);
  });
  test("false for Date, Map, Set, RegExp and boxed primitives", () => {
    for (const value of [new Date(0), new Map(), new Set(), /x/, new String("x"), new Number(1)])
      assert.equal(isOptionsObject(value), false);
  });
});

describe("isBizdaysError", () => {
  test("true for an error created by this library with a code", () => {
    assert.equal(isBizdaysError(rangeError("invalid-date", "x")), true);
    assert.equal(isBizdaysError(typeError("invalid-argument", "x")), true);
  });
  test("false for other errors, also with a code, for InternalError and for other values", () => {
    assert.equal(isBizdaysError(new RangeError("x")), false);
    assert.equal(isBizdaysError(Object.assign(new Error("x"), { code: "invalid-date" })), false);
    assert.equal(isBizdaysError(internalError("x")), false);
    assert.equal(isBizdaysError({ code: "invalid-date", bizdays: true }), false);
    assert.equal(isBizdaysError(null), false);
    assert.equal(isBizdaysError("invalid-date"), false);
  });
});

describe("withCode", () => {
  test("returns the same error with an enumerable code and a non-enumerable bizdays: true", () => {
    const error = new Error("x");
    const marked = withCode(error, "invalid-date");
    assert.equal(marked, error);
    assert.equal(marked.code, "invalid-date");
    assert.deepEqual(Object.keys(marked), ["code"]);
    assert.equal((marked as unknown as { bizdays: boolean }).bizdays, true);
    assert.equal(isBizdaysError(marked), true);
  });
});

describe("rangeError", () => {
  test("a RangeError with the code and the message, not thrown", () => {
    const error = rangeError("out-of-range", "the message");
    assert.ok(error instanceof RangeError);
    assert.equal(error.message, "the message");
    assert.equal((error as unknown as { code: string }).code, "out-of-range");
  });
});

describe("typeError", () => {
  test("a TypeError with the code and the message, not thrown", () => {
    const error = typeError("invalid-argument", "the message");
    assert.ok(error instanceof TypeError);
    assert.equal(error.message, "the message");
    assert.equal((error as unknown as { code: string }).code, "invalid-argument");
  });
});

describe("internalError", () => {
  test("an InternalError named by InternalErrorName, with the prefixed message and without a code", () => {
    const error = internalError("broken");
    assert.ok(error instanceof InternalError);
    // The published type and the value at run time are the same name (the type is checked by check-names)
    const name: InternalErrorName = error.name;
    assert.equal(name, "BizdaysInternalError" satisfies InternalErrorName);
    assert.equal(error.message, "bizdays-toolkit internal error: broken");
    assert.equal("code" in error, false);
    assert.equal(isBizdaysError(error), false);
    // Not the name of an error of the runtime (Firefox names a stack overflow "InternalError")
    assert.notEqual(name, "InternalError");
  });
});

describe("isPlainObject", () => {
  test("true for an object whose prototype is null, or whose prototype's prototype is null", () => {
    assert.equal(isPlainObject({}), true);
    assert.equal(isPlainObject(Object.create(null)), true);
    // An object from another realm: its prototype's prototype is null too
    assert.equal(isPlainObject(Object.create(Object.create(null))), true);
  });
  test("false for arrays, primitives, null and objects of a class or with an inherited parent", () => {
    class Box {}
    for (const value of [
      [],
      null,
      undefined,
      "x",
      1,
      () => 0,
      new Box(),
      new Date(0),
      Object.create({}),
    ])
      assert.equal(isPlainObject(value), false);
  });
});

describe("checkLanguageTag", () => {
  test("undefined for a BCP 47 language tag in canonical form", () => {
    for (const tag of ["ja", "en", "cy", "zh-Hant", "en-GB"])
      assert.equal(checkLanguageTag(tag), undefined);
  });
  test("the reason for a tag that is not canonical or not a tag", () => {
    assert.equal(checkLanguageTag("JA"), '"JA" must be written in canonical form "ja"');
    assert.equal(checkLanguageTag("not a tag"), '"not a tag" is not a BCP 47 language tag');
    assert.equal(checkLanguageTag(""), '"" is not a BCP 47 language tag');
  });
  test("the same results after more than 1,000 canonical tags (the kept tags are cleared)", () => {
    // Tags with a private-use part (en-x-...) are canonical in lower case; 1,100 of them pass the bound of the kept tags
    for (let i = 0; i < 1100; i++) assert.equal(checkLanguageTag(`en-x-t${i}`), undefined);
    assert.equal(checkLanguageTag("ja"), undefined);
    assert.equal(checkLanguageTag("en-x-t0"), undefined);
    assert.equal(checkLanguageTag("JA"), '"JA" must be written in canonical form "ja"');
  });
});

describe("readNames", () => {
  test("the entries, read once; the reason of copyNames when invalid", () => {
    let reads = 0;
    const names = Object.defineProperty({ en: "x" }, "ja", {
      enumerable: true,
      get: () => (reads++, "元日"),
    });
    assert.deepEqual(readNames(names), [
      ["en", "x"],
      ["ja", "元日"],
    ]);
    assert.equal(reads, 1);
    assert.equal(readNames([]), "must be a plain object of { [language tag]: name }");
    assert.equal(readNames({ JA: "x" }), '"JA" must be written in canonical form "ja"');
  });
});

describe("escapeText", () => {
  test("control characters, U+2028, U+2029, format characters and spaces other than U+0020 become \\uXXXX", () => {
    assert.equal(escapeText("a\nb\tc\u0000\u007f\u009f"), "a\\u000ab\\u0009c\\u0000\\u007f\\u009f");
    assert.equal(escapeText("\u2028\u2029"), "\\u2028\\u2029");
    // Bidirectional controls, zero-width characters and the byte order mark (category Cf)
    assert.equal(escapeText("\u202e\u200b\u2066\ufeff"), "\\u202e\\u200b\\u2066\\ufeff");
    // Spaces other than U+0020 (category Zs)
    assert.equal(escapeText("a b\u00a0c\u3000"), "a b\\u00a0c\\u3000");
  });
  test("other characters are kept; a character outside the BMP that is escaped becomes its two code units", () => {
    assert.equal(escapeText('Japan 振替休日 "x" `y` 🎌'), 'Japan 振替休日 "x" `y` 🎌');
    // U+E0001 LANGUAGE TAG is a format character outside the BMP
    assert.equal(escapeText("\u{e0001}"), "\\udb40\\udc01");
  });
});

describe("describeValue", () => {
  test("the text goes through escapeText: a string, a symbol's description and a tag cannot break the message (0.36.0)", () => {
    assert.equal(describeValue("a\u2028b"), '"a\\u2028b"');
    assert.equal(describeValue(Symbol("a\nb")), "Symbol(a\\u000ab)");
    assert.equal(describeValue({ [Symbol.toStringTag]: "x\u202ey" }), "[object x\\u202ey]");
    assert.equal(describeValue({ k: "\u202e" }), '{"k":"\\u202e"}');
  });
  test("numbers and symbols by String()", () => {
    assert.equal(describeValue(1.5), "1.5");
    assert.equal(describeValue(Number.NaN), "NaN");
    assert.equal(describeValue(-Infinity), "-Infinity");
    assert.equal(describeValue(Symbol("s")), "Symbol(s)");
  });
  test("bigint with an n suffix, and functions as a function", () => {
    assert.equal(describeValue(10n), "10n");
    assert.equal(
      describeValue(() => 0),
      "a function",
    );
  });
  test("the toString tag for objects other than plain objects and arrays", () => {
    assert.equal(describeValue(new Date(0)), "[object Date]");
    assert.equal(describeValue(new Map()), "[object Map]");
    assert.equal(describeValue(/x/), "[object RegExp]");
  });
  test("the JSON form for strings, booleans, null, plain objects and arrays", () => {
    assert.equal(describeValue("a"), '"a"');
    assert.equal(describeValue(true), "true");
    assert.equal(describeValue(null), "null");
    assert.equal(describeValue({ a: [1, "b"] }), '{"a":[1,"b"]}');
    assert.equal(describeValue([]), "[]");
  });
  test("String() when JSON has no form", () => {
    assert.equal(describeValue(undefined), "undefined");
  });
  test("the toString tag for objects JSON cannot serialize, without throwing", () => {
    const circular: Record<string, unknown> = {};
    circular["self"] = circular;
    assert.equal(describeValue(circular), "[object Object]");
    assert.equal(describeValue({ n: 1n }), "[object Object]");
    assert.equal(
      describeValue({
        get x(): never {
          throw new Error("no");
        },
      }),
      "[object Object]",
    );
    assert.equal(describeValue([1n]), "[object Array]");
  });
});

describe("IssueCollector.error", () => {
  test("appends an issue with severity error", () => {
    const c = new IssueCollector();
    c.error("invalid-option", "a.b", "the message");
    assert.deepEqual(c.issues, [
      { severity: "error", code: "invalid-option", path: "a.b", message: "the message" },
    ]);
  });
});

describe("IssueCollector.warning", () => {
  test("appends a warning; relatedPath is a property only when given", () => {
    const c = new IssueCollector();
    c.warning("shadowed", "a", "m");
    c.warning("shadowed", "b", "m", "a");
    assert.deepEqual(c.issues, [
      { severity: "warning", code: "shadowed", path: "a", message: "m" },
      { severity: "warning", code: "shadowed", path: "b", message: "m", relatedPath: "a" },
    ]);
    assert.equal("relatedPath" in c.issues[0]!, false);
  });
});

describe("IssueCollector.info", () => {
  test("appends an info item; relatedPath is a property only when given", () => {
    const c = new IssueCollector();
    c.info("redundant", "a", "m");
    c.info("redundant", "b", "m", "a");
    assert.deepEqual(c.issues, [
      { severity: "info", code: "redundant", path: "a", message: "m" },
      { severity: "info", code: "redundant", path: "b", message: "m", relatedPath: "a" },
    ]);
  });
});

describe("IssueCollector.hasErrors", () => {
  test("true only when an issue has severity error", () => {
    const c = new IssueCollector();
    assert.equal(c.hasErrors, false);
    c.warning("shadowed", "a", "m");
    c.info("redundant", "a", "m");
    assert.equal(c.hasErrors, false);
    c.error("invalid-option", "a", "m");
    assert.equal(c.hasErrors, true);
  });
});

describe("IssueCollector.throwFirstError", () => {
  test("does nothing without errors", () => {
    const c = new IssueCollector();
    c.warning("shadowed", "a", "m");
    assert.equal(c.throwFirstError(), undefined);
  });
  test("throws the first error as a RangeError with its code and path: message", () => {
    const c = new IssueCollector();
    c.warning("shadowed", "w", "m");
    c.error("invalid-option", "a.b", "first");
    c.error("invalid-date", "c", "second");
    assert.throws(() => c.throwFirstError(), {
      name: "RangeError",
      code: "invalid-option",
      message: "a.b: first",
    });
  });
  test("just the message when the path is empty", () => {
    const c = new IssueCollector();
    c.error("invalid-option", "", "whole");
    assert.throws(() => c.throwFirstError(), { message: "whole" });
  });
});
