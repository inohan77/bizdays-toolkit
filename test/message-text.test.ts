// Texts of the caller written into messages (decisions.md #3, 0.36.0): a value, an unknown key, a provider's id
// and a holiday's name with a line break, U+2028 or a bidirectional control (U+202E) do not put that character into
// the message of an error or of a diagnostic: it is written as \uXXXX (escapeText of src/core/errors.ts). The `path`
// of a diagnostic keeps the key as it is (a program reads it). The last four tests are the places 0.36.0 left out at
// first (test/message-sources.test.ts finds such a place in src).
import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { createCalendar, isBizdaysError } from "../src/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";
import { testProvider } from "./support/provider.ts";

const RAW = /[\n\u2028\u202e]/;
const TEXT = "a\nb\u2028c\u202ed";
/** As escapeText writes the text (a key in a path, an id, a name) */
const ESCAPED = "a\\u000ab\\u2028c\\u202ed";
/** As describeValue writes the string (its JSON form, then escapeText) */
const QUOTED = '"a\\nb\\u2028c\\u202ed"';

/** The message of what a call throws */
const thrownMessage = (call: () => unknown): string => {
  try {
    call();
  } catch (error) {
    assert.ok(isBizdaysError(error));
    return error.message;
  }
  assert.fail("nothing was thrown");
};

test("message text: a value with the characters", () => {
  const message = thrownMessage(() => createCalendar({ timeZone: TEXT }));
  assert.doesNotMatch(message, RAW);
  assert.ok(message.endsWith(`Invalid time zone: ${QUOTED}`), message);
  const [issue] = diagnoseCalendar({ timeZone: TEXT });
  assert.doesNotMatch(issue!.message, RAW);
});

test("message text: an unknown key with the characters (the path of the diagnostic keeps the key)", () => {
  const message = thrownMessage(() => createCalendar({ [TEXT]: 1 } as never));
  assert.doesNotMatch(message, RAW);
  assert.ok(message.startsWith(`${ESCAPED}: ${QUOTED} is not a known key`), message);
  const [issue] = diagnoseCalendar({ [TEXT]: 1 } as never);
  assert.doesNotMatch(issue!.message, RAW);
  assert.equal(issue!.path, TEXT);
});

test("message text: a provider's id and a holiday's name with the characters", () => {
  const provider = testProvider({
    id: TEXT,
    holidaysInYear: (year) => [
      { date: `${year}-05-05`, name: TEXT, kind: "regular", confirmed: false },
    ],
  });
  const outside = thrownMessage(() =>
    createCalendar({ holidayProvider: provider }).isBusinessDay("2019-01-01"),
  );
  assert.doesNotMatch(outside, RAW);
  assert.ok(outside.includes(`Holidays for ${ESCAPED} are supported`), outside);
  const unconfirmed = thrownMessage(() =>
    createCalendar({
      holidayProvider: provider,
      unconfirmedHolidayPolicy: "throw",
    }).isBusinessDay("2026-05-05"),
  );
  assert.doesNotMatch(unconfirmed, RAW);
  assert.ok(unconfirmed.includes(`2026-05-05 ${ESCAPED} is not yet confirmed`), unconfirmed);
  const wrong = testProvider({ id: TEXT, holidaysInYear: () => [{ date: "x" }] as never });
  const data = thrownMessage(() =>
    createCalendar({ holidayProvider: wrong }).isBusinessDay("2026-05-05"),
  );
  assert.doesNotMatch(data, RAW);
  for (const issue of diagnoseCalendar({ holidayProvider: wrong }))
    assert.doesNotMatch(issue.message, RAW);
});

test("message text: an unknown key of a holiday a provider returns", () => {
  const provider = testProvider({
    holidaysInYear: (year) => [
      { date: `${year}-05-05`, name: "h", kind: "regular", confirmed: true, [TEXT]: 1 } as never,
    ],
  });
  const message = thrownMessage(() =>
    createCalendar({ holidayProvider: provider }).isBusinessDay("2026-05-05"),
  );
  assert.doesNotMatch(message, RAW);
  assert.ok(message.includes(`has an unknown key ${QUOTED}`), message);
  for (const issue of diagnoseCalendar({ holidayProvider: provider }))
    assert.doesNotMatch(issue.message, RAW);
});

test("message text: an unknown key of what renameSubstitute returns", () => {
  const message = thrownMessage(() =>
    withSubstituteDays([{ date: "2026-01-04", name: "h", kind: "k", confirmed: true }], {
      directions: { 0: "next" },
      kind: "s",
      renameSubstitute: () => ({ name: "a", [TEXT]: 1 }) as never,
    }),
  );
  assert.doesNotMatch(message, RAW);
  assert.ok(message.endsWith(`(for 2026-01-04): ${QUOTED} is not a known key`), message);
});

test("message text: an unknown key of a date input", () => {
  const message = thrownMessage(() =>
    createCalendar().isBusinessDay({ year: 2026, month: 1, day: 5, [TEXT]: 1 } as never),
  );
  assert.doesNotMatch(message, RAW);
  assert.ok(
    message.startsWith(`Unsupported date input: ${QUOTED} is not a key of a date input`),
    message,
  );
});

test("message text: what a provider threw, in the diagnostics", () => {
  for (const thrown of [new Error(TEXT), TEXT]) {
    const provider = testProvider({
      holidaysInYear: () => {
        throw thrown;
      },
    });
    const issues = diagnoseCalendar({ holidayProvider: provider });
    assert.ok(issues.length > 0);
    for (const issue of issues) assert.doesNotMatch(issue.message, RAW);
    assert.ok(
      issues.some((i) => i.message.includes(ESCAPED)),
      issues.map((i) => i.message).join("\n"),
    );
  }
});
