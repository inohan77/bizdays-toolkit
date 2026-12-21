// The places of the caller's values that one public call reads (gets) twice or more (T-2 of
// RELEASING.md, "品質の確認"; the way of counting is in test/support/read-count.ts).
// Every public function and method of etc/api.md (the deprecated ones excepted: they are on their way out) is called with
// its inputs (test/support/public-calls.ts: the sample, the sample with dates of other forms, the rich samples, the
// calendars and schedules made from the caller's provider, options of the catalog, and the paths of the errors),
// wrapped by test/support/read-count.ts. A place read twice or more must be a row of etc/read-twice.json, with its
// count, and a row of the list must be observed: a new place, a changed count and a stale row fail.
// The places are put together over the elements of an array and the results of the calls (the largest count).
// 0.34.2 reads many places twice (the causes P1, K-h(6) and L-1 of test/support/record-lists.ts); 0.35.0 removes the rows marked
// "remove" by reading every value once at the boundary.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HOLIDAY_KEYS } from "../src/core/types.ts";
import { createCalendar } from "../src/index.ts";
import { type Input, inputsOf, publicEntries, SAMPLES } from "./support/public-calls.ts";
import {
  countedCall,
  keyText,
  normalizedPlace,
  OPERATIONS,
  readCounter,
  type Counts,
} from "./support/read-count.ts";
import { listDifference, markProblems, type Marked } from "./support/record-lists.ts";
import { testProvider } from "./support/provider.ts";

/** Counts the gets of Symbol.iterator too (0.34.2 copies arrays by iteration; see test/support/read-count.ts) */
const COUNT_ITERATOR = false;
/** How many options of the catalog each function that takes options gets */
const CATALOG_COUNT = 20;

interface Row extends Marked {
  readonly entry: string;
  readonly place: string;
  readonly operation: "get";
  readonly count: number;
}

const LIST = "etc/read-twice.json";
const list = JSON.parse(readFileSync(new URL(`../${LIST}`, import.meta.url), "utf8")) as {
  rows: Row[];
};

/**
 * Places of an input that a correct call may leave unread ("docName place", the place normalized; a place ending in
 * ".*" covers what is under it), with the reason. A key of an input that no call reads makes the input useless as a
 * sample, so every other key must be read.
 */
const UNREAD: Readonly<Record<string, string>> = {
  "diagnose/migrateCalendarOptions arg1.holidayProvider.*":
    "移行の関数は、提供元を参照のまま写し、そのメンバーを読まない（振る舞いの値。decisions.md の 10 番）",
};

const unreadAllowed = (docName: string, place: string): boolean => {
  const at = `${docName} ${normalizedPlace(place)}`;
  return Object.keys(UNREAD).some((p) =>
    p.endsWith(".*") ? at.startsWith(p.slice(0, -1)) : at === p,
  );
};

/**
 * The own string keys of the caller's objects in arguments (not the frozen values of this library), as places.
 * @param args - The arguments (not wrapped).
 * @returns Places such as "arg1.closedDates[0].date".
 */
function ownPlaces(args: readonly unknown[]): string[] {
  const out: string[] = [];
  const walk = (v: unknown, place: string, depth: number): void => {
    if (v === null || typeof v !== "object" || Object.isFrozen(v) || v instanceof Date || depth > 6)
      return;
    for (const key of Object.keys(v)) {
      const at = place + keyText(key);
      out.push(at);
      walk((v as Record<string, unknown>)[key], at, depth + 1);
    }
  };
  args.forEach((a, i) => walk(a, `arg${i + 1}`, 0));
  return out;
}

/** The result of running every input of every entry */
interface Observed {
  /** "docName\tplace" -> the largest count of gets */
  readonly twice: Map<string, number>;
  /** Totals of the other operations (for reference) */
  readonly others: Record<string, number>;
  readonly calls: number;
  readonly unread: string[];
  readonly correctThrew: string[];
  readonly entries: number;
}

function observe(): Observed {
  const { entries } = publicEntries();
  const twice = new Map<string, number>();
  const others: Record<string, number> = {};
  const unread: string[] = [];
  const correctThrew: string[] = [];
  let calls = 0;
  let count = 0;
  for (const entry of entries) {
    if (entry.deprecated) continue;
    count++;
    for (const input of inputsOf(entry, CATALOG_COUNT)) {
      const args = input.make();
      const run = countedCall(
        entry.fn,
        args,
        { iterator: COUNT_ITERATOR },
        input.receiver && { make: input.receiver, member: entry.member },
      );
      calls++;
      if (input.correct && run.error !== undefined)
        correctThrew.push(`${entry.label} (${input.kind}): ${String(run.error)}`);
      const byPlace = new Map<string, Counts>();
      for (const [place, c] of run.counter.places) {
        byPlace.set(place, c);
        const key = `${entry.docName}\t${normalizedPlace(place)}`;
        if (c.get >= 2 && c.get > (twice.get(key) ?? 0)) twice.set(key, c.get);
        for (const op of OPERATIONS) if (op !== "get") others[op] = (others[op] ?? 0) + c[op];
      }
      if (input.correct && run.error === undefined)
        unreadOf(entry.label, entry.docName, input, args, byPlace, unread);
    }
  }
  return { twice, others, calls, unread, correctThrew, entries: count };
}

function unreadOf(
  label: string,
  docName: string,
  input: Input,
  args: readonly unknown[],
  byPlace: ReadonlyMap<string, Counts>,
  out: string[],
): void {
  for (const place of ownPlaces(args))
    if ((byPlace.get(place)?.get ?? 0) === 0 && !unreadAllowed(docName, place))
      out.push(`${label} (${input.kind}): ${place}`);
}

const observed = observe();

test("読む回数: etc/api.md の公開の関数・メソッドのすべてに、見本と目的の対象がある", () => {
  const { entries, problems } = publicEntries();
  assert.deepEqual(problems, []);
  const missing = entries.filter((e) => SAMPLES[e.sample] === undefined).map((e) => e.label);
  assert.deepEqual(missing, [], "見本のない入口");
});

test("読む回数: 正しい見本は投げず、見本のキーはどれも 1 回以上読まれる（読まれないキーは見本の役に立たない）", () => {
  console.log(`入口 ${observed.entries}、呼び出し ${observed.calls} 回`);
  assert.deepEqual(observed.correctThrew, []);
  assert.deepEqual(observed.unread, []);
});

test(`読む回数: 1 回の呼び出しで 2 回以上読む場所は、どれも ${LIST} の行で、回数も同じ（新しい場所・回数の変わった場所・古い行は失敗）`, () => {
  const recorded = new Map(list.rows.map((r) => [`${r.entry}\t${r.place}`, `get ${r.count}`]));
  const seen = new Map([...observed.twice].map(([k, n]) => [k, `get ${n}`]));
  const { added, stale, changed } = listDifference(seen, recorded);
  // The other operations are given for reference (they decide nothing: only [[Get]] is counted)
  console.log(`2 回以上読む場所 ${seen.size}、ほかの操作の合計 ${JSON.stringify(observed.others)}`);
  // The three are shown together (a stale row and a changed count of the same change are read side by side)
  assert.deepEqual({ added, changed, stale }, { added: [], changed: [], stale: [] });
});

test(`読む回数: ${LIST} の行には、原因の印と 0.35.0 での扱いがある`, () => {
  assert.deepEqual(
    markProblems(LIST, list.rows, (r) => `${r.entry} ${r.place}`),
    [],
  );
  for (const r of list.rows) assert.equal(r.operation, "get", `${r.entry} ${r.place}`);
});

// The holidays a provider returns are read key by key (loadProviderYear of src/core/schedule.ts writes the keys of
// HOLIDAY_KEYS out by hand, for speed): a key added to the table and not read, or a read left out, would pass silently
// otherwise (the check of the unknown keys uses the table, the reads do not)
test("読む回数: 提供元が返す祝日の項目は、知っているキー（HOLIDAY_KEYS）をどれも 1 回ずつ読み、ほかのキーは読まない", () => {
  const holiday = {
    date: "2026-05-05",
    name: "休日",
    kind: "regular",
    confirmed: true,
    names: { ja: "休日" },
    key: "holiday",
  };
  // The sample has every known key (a key of the table missing from the sample would not be read either)
  assert.deepEqual(Object.keys(holiday).sort(), [...HOLIDAY_KEYS].sort());
  const counter = readCounter({ iterator: false });
  const provider = counter.wrap(
    testProvider({
      id: "R",
      dataVersion: "1",
      timeZone: "Asia/Tokyo",
      supportedYears: { from: 2026, to: 2026 },
      confirmedThrough: 2026,
      holidaysInYear: () => [holiday],
    }),
    "p",
  );
  assert.equal(createCalendar({ holidayProvider: provider }).isBusinessDay("2026-05-05"), false);
  /** Call → key → gets of the item */
  const calls = new Map<string, Map<string, number>>();
  for (const [place, counts] of counter.places) {
    const m = /^p\.holidaysInYear\(\)#(\d+)\[0\]\.(\w+)$/.exec(place);
    if (m === null || counts.get === 0) continue;
    const keys = calls.get(m[1]!) ?? new Map<string, number>();
    keys.set(m[2]!, counts.get);
    calls.set(m[1]!, keys);
  }
  assert.ok(calls.size > 0, "holidaysInYear was not called");
  for (const [call, keys] of calls)
    assert.deepEqual(
      [...keys].sort(([a], [b]) => a.localeCompare(b)),
      [...HOLIDAY_KEYS].sort().map((k) => [k, 1]),
      `call #${call}`,
    );
});
