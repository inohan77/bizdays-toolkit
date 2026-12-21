// A value whose error is recorded is not read further (decisions.md #6, 0.36.0): a holiday provider, a calendar or a
// schedule given as the options of withSubstituteDays stops before the known keys of the options are read (0.35.1 read
// them), and the messages of the errors of renameSubstitute and of a schedule's timeZone use the values already
// read instead of reading the caller's value again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, createSchedule, isBizdaysError } from "../src/index.ts";
import { withSubstituteDays } from "../src/provider/index.ts";
import { testProvider } from "./support/provider.ts";

const KNOWN = ["directions", "kind", "renameSubstitute", "originalPolicy"];

/** Adds a getter for every known key of the options that counts its reads */
const watched = <T extends object>(value: T): { value: T; reads: string[] } => {
  const reads: string[] = [];
  for (const key of KNOWN)
    Object.defineProperty(value, key, {
      get: () => {
        reads.push(key);
        return undefined;
      },
      configurable: true,
    });
  return { value, reads };
};

for (const [name, make] of [
  ["a holiday provider", () => testProvider()],
  ["a calendar", () => createCalendar({})],
  ["a schedule", () => createSchedule({ weekdayValues: ["a", "a", "a", "a", "a", "a", "a"] })],
] as const) {
  test(`stop reading: ${name} given as the options of withSubstituteDays is not read further`, () => {
    // A calendar and a schedule are frozen: a copy with their holidaysInYear and the watched keys stands for them
    const base = make() as unknown as { holidaysInYear: unknown };
    const { value, reads } = watched({ holidaysInYear: base.holidaysInYear });
    assert.throws(
      () => withSubstituteDays([], value as never),
      (e) =>
        isBizdaysError(e) &&
        e.code === "invalid-argument" &&
        /cannot be the options/.test(e.message),
    );
    assert.deepEqual(reads, []);
  });
}

test("stop reading: the error of renameSubstitute does not read the returned object again", () => {
  let reads = 0;
  // toJSON on the prototype: JSON.stringify of the returned object would call it
  const returned = Object.create({
    toJSON() {
      reads++;
      return {};
    },
  }) as object;
  assert.throws(
    () =>
      withSubstituteDays([{ date: "2026-11-22", name: "x", kind: "regular", confirmed: true }], {
        directions: { 0: "next" },
        kind: "substitute",
        renameSubstitute: () => returned as never,
      }),
    (e) =>
      isBizdaysError(e) &&
      e.code === "invalid-argument" &&
      e.message.endsWith("(for 2026-11-22): an object without name (its keys: [])"),
  );
  assert.equal(reads, 0);
});

test("stop reading: the error of a schedule's timeZone describes the value once", () => {
  let reads = 0;
  const zone = {
    toJSON() {
      reads++;
      return "zone";
    },
  };
  assert.throws(
    () =>
      createSchedule({
        weekdayValues: ["a", "a", "a", "a", "a", "a", "a"],
        timeZone: zone as never,
      }),
    (e) => isBizdaysError(e) && e.code === "invalid-time-zone" && e.message.endsWith('"zone"'),
  );
  assert.equal(reads, 1);
});
