// The parts of the read-count check (test/support/read-count.ts, test/support/record-lists.ts and the entry list of
// test/support/public-calls.ts; T-2 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  countedCall,
  foundOnBuiltIn,
  keyText,
  normalizedPlace,
  readCounter,
} from "../support/read-count.ts";
import { listDifference, markProblems } from "../support/record-lists.ts";
import { apiNames } from "../support/public-calls.ts";

const gets = (places: ReadonlyMap<string, { get: number }>): Record<string, number> =>
  Object.fromEntries([...places].filter(([, c]) => c.get > 0).map(([p, c]) => [p, c.get]));

test("readCounter: 場所ごとに get を数え、入れ子・配列の添字と length も場所にする", () => {
  const c = readCounter({ iterator: false });
  const o = c.wrap({ a: { b: 1 }, list: [10, 20] }, "arg1");
  void o.a.b;
  void o.a.b;
  void o.list[1];
  void o.list.length;
  assert.deepEqual(gets(c.places), {
    "arg1.a": 2,
    "arg1.a.b": 2,
    "arg1.list": 2,
    "arg1.list[1]": 1,
    "arg1.list.length": 1,
  });
});

test("readCounter: get のほかの操作は別に数え、Symbol のキーは iterator の設定のときだけ get に入れる", () => {
  for (const iterator of [false, true]) {
    const c = readCounter({ iterator });
    const a = c.wrap([1, 2], "arg1");
    void [...a];
    void ("x" in a);
    void Object.keys(a);
    void Object.prototype.toString.call(a);
    const counts = c.places.get("arg1[@@iterator]");
    assert.equal(counts?.get ?? 0, iterator ? 1 : 0, `iterator: ${iterator}`);
    assert.equal(c.places.get("arg1.x")?.has, 1);
    assert.equal(c.places.get("arg1")?.ownKeys, 1);
    // Symbol.toStringTag is read by Object.prototype.toString: not a read of a value of the caller
    assert.equal(c.symbolGets.get("arg1[@@toStringTag]"), 1);
  }
});

test("readCounter: 利用者の関数を呼ぶ間の読み取りは数えず、返した値は「場所()#回」で包む", () => {
  const c = readCounter({ iterator: false });
  const p = c.wrap(
    {
      n: 1,
      read(this: { n: number }) {
        return [this.n, this.n];
      },
    },
    "provider",
  );
  const first = p.read();
  void first[0];
  p.read();
  assert.deepEqual(gets(c.places), {
    "provider.read": 2,
    "provider.read()#1[0]": 1,
  });
  assert.equal(normalizedPlace("provider.read()#2[13].length"), "provider.read()[].length");
});

test("readCounter: ライブラリの凍結した値・Date・組み込みのプロトタイプのメソッドは包まない", () => {
  const c = readCounter({ iterator: false });
  const frozen = Object.freeze({ x: 1 });
  const date = new Date(0);
  assert.equal(c.wrap(frozen, "a"), frozen);
  assert.equal(c.wrap(date, "b"), date);
  const a = c.wrap([1, 2, 3], "arg1");
  // slice is Array.prototype.slice: its reads of the elements are counted as the caller's reads by the library
  assert.equal(a.slice, Array.prototype.slice);
  a.slice();
  assert.equal(c.places.get("arg1[2]")?.get, 1);
  assert.equal(foundOnBuiltIn([], "slice"), true);
  assert.equal(foundOnBuiltIn({ slice: () => 0 }, "slice"), false);
  class Own {
    get v(): number {
      return 1;
    }
  }
  assert.equal(foundOnBuiltIn(new Own(), "v"), false);
  assert.equal(c.isCallerObject(a), true);
  assert.equal(c.isCallerObject(frozen), false);
});

test("countedCall: 引数を arg1… で包み、投げた例外を返す。受け手を作る間の読み取りは数えない", () => {
  const run = countedCall((o) => (o as { x: number }).x + (o as { x: number }).x, [{ x: 1 }], {
    iterator: false,
  });
  assert.equal(run.error, undefined);
  assert.equal(run.counter.places.get("arg1.x")?.get, 2);
  const failed = countedCall(
    () => {
      throw new Error("e");
    },
    [],
    { iterator: false },
  );
  assert.equal((failed.error as Error).message, "e");
  const withReceiver = countedCall(
    () => 0,
    [],
    { iterator: false },
    {
      make: (wrap) => {
        const p = wrap({ y: 2 }, "provider");
        void p.y;
        return { m: () => p.y };
      },
      member: "m",
    },
  );
  assert.equal(withReceiver.counter.places.get("provider.y")?.get, 1);
  assert.equal(keyText("0"), "[0]");
  assert.equal(keyText("01"), ".01");
  assert.equal(keyText(Symbol.iterator), "[@@iterator]");
});

test("markProblems・listDifference: 印のない行・同じ行・理由のない残る行と、記録との差", () => {
  assert.deepEqual(
    markProblems(
      "L",
      [
        { k: "a", cause: "P1", in035: "remove" },
        { k: "a", cause: "P1", in035: "remove" },
        { k: "b" },
        { k: "c", cause: "範囲の外", in035: "keep" },
        { k: "d", cause: "設計どおり", in035: "remove", reason: "x" },
      ] as never[],
      (r: { k: string }) => r.k,
    ),
    [
      "L: the row a is written twice",
      "L: the row b has no known cause (undefined)",
      "L: the row b does not say whether 0.35.0 removes it",
      "L: the row c stays after 0.35.0 without a reason",
      "L: the row d is marked 設計どおり and removed in 0.35.0",
    ],
  );
  assert.deepEqual(
    listDifference(
      new Map([
        ["x", "1"],
        ["y", "2"],
      ]),
      new Map([
        ["y", "3"],
        ["z", "4"],
      ]),
    ),
    { added: ["x (1)"], stale: ["z (4)"], changed: ["y: recorded 3, observed 2"] },
  );
});

test("apiNames: etc/api.md の関数（typeof の定数を含む）と、4 つのインターフェースのメソッドを読む", () => {
  const text = [
    "## bizdays-toolkit",
    "### f (@public)",
    "```ts",
    "export declare function f(a: number): number;",
    "```",
    "### g (@public, @deprecated)",
    "```ts",
    "export declare const g: typeof f;",
    "```",
    "### Calendar (@public)",
    "```ts",
    "export interface Calendar<K extends string = string> extends HolidayLookup<K> {",
    "    readonly timeZone: string;",
    "    adjust(input: DateInput, options: AdjustOptions): DateString;",
    "    civilOf<T>(input: T): T;",
    "}",
    "```",
    "### Other (@public)",
    "```ts",
    "export interface Other {",
    "    x(): void;",
    "}",
    "```",
  ].join("\n");
  const names = apiNames(text);
  assert.deepEqual(
    [...names.functions.get("bizdays-toolkit")!],
    [
      ["f", false],
      ["g", true],
    ],
  );
  assert.deepEqual([...names.methods], [["Calendar", ["adjust", "civilOf"]]]);
});
