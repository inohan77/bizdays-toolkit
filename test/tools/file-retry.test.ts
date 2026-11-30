/**
 * Writing a file with retries (scripts/file-retry.ts): the tools that change a file of the work tree and put it back
 * (scripts/mutate-changed.ts, scripts/tool-selftest.ts) try a write again only on the transient errors of Windows.
 */

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import {
  TRANSIENT_WRITE_CODES,
  WRITE_ATTEMPTS,
  isTransientWriteError,
  sleepSync,
  writeFileRetrying,
} from "../../scripts/file-retry.ts";

const dir = mkdtempSync(join(tmpdir(), "file-retry-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** An error as fs throws it (with a code) */
const fsError = (code: string): Error => Object.assign(new Error(`${code}: test, open`), { code });

/** A write that throws the given codes on its first calls and then writes the file; counts the calls */
function flakyWrite(codes: readonly string[]): {
  calls: number;
  write: (path: string, data: string) => void;
} {
  const state = {
    calls: 0,
    write: (path: string, data: string): void => {
      const code = codes[state.calls];
      state.calls++;
      if (code !== undefined) throw fsError(code);
      writeFileSync(path, data);
    },
  };
  return state;
}

describe("writeFileRetrying", () => {
  test("1 回目と 2 回目に EBUSY を投げる書き込みは、3 回目に書けて、中身が正しい（待ちは 2 回）", () => {
    const file = join(dir, "ebusy.txt");
    writeFileSync(file, "changed");
    const flaky = flakyWrite(["EBUSY", "EBUSY"]);
    const waits: number[] = [];
    writeFileRetrying(file, "original", {
      write: flaky.write,
      sleep: (ms) => waits.push(ms),
      waitMs: 5,
    });
    assert.equal(flaky.calls, 3);
    assert.deepEqual(waits, [5, 5]);
    assert.equal(readFileSync(file, "utf8"), "original");
  });

  test("一時的な失敗の 4 つの code（UNKNOWN・EBUSY・EPERM・EACCES）は、どれもやり直す", () => {
    for (const code of TRANSIENT_WRITE_CODES) {
      const file = join(dir, `${code}.txt`);
      const flaky = flakyWrite([code]);
      writeFileRetrying(file, code, { write: flaky.write, sleep: () => {} });
      assert.equal(flaky.calls, 2, code);
      assert.equal(readFileSync(file, "utf8"), code);
    }
  });

  test("回数を使い切ると、最後の例外を投げる（呼んだ回数は attempts）", () => {
    const flaky = flakyWrite(["EBUSY", "EBUSY", "EBUSY", "UNKNOWN"]);
    let waits = 0;
    assert.throws(
      () =>
        writeFileRetrying(join(dir, "never.txt"), "x", {
          attempts: 4,
          write: flaky.write,
          sleep: () => waits++,
        }),
      (error: unknown) => (error as { code?: string }).code === "UNKNOWN",
    );
    assert.equal(flaky.calls, 4);
    assert.equal(waits, 3);
  });

  test("ENOENT（一時的でない失敗）はやり直さずに投げる", () => {
    const flaky = flakyWrite(["ENOENT"]);
    let waits = 0;
    assert.throws(
      () =>
        writeFileRetrying(join(dir, "enoent.txt"), "x", {
          write: flaky.write,
          sleep: () => waits++,
        }),
      (error: unknown) => (error as { code?: string }).code === "ENOENT",
    );
    assert.equal(flaky.calls, 1);
    assert.equal(waits, 0);
  });

  test("既定の回数は WRITE_ATTEMPTS で、既定の書き込みは実際のファイルに書く", () => {
    const flaky = flakyWrite(Array.from({ length: WRITE_ATTEMPTS }, () => "EPERM"));
    assert.throws(() =>
      writeFileRetrying(join(dir, "x.txt"), "x", { write: flaky.write, sleep: () => {} }),
    );
    assert.equal(flaky.calls, WRITE_ATTEMPTS);
    const file = join(dir, "real.txt");
    writeFileRetrying(file, "real");
    assert.equal(readFileSync(file, "utf8"), "real");
  });

  test("attempts が 1 より小さいか整数でなければ RangeError", () => {
    assert.throws(() => writeFileRetrying(join(dir, "a.txt"), "x", { attempts: 0 }), RangeError);
    assert.throws(() => writeFileRetrying(join(dir, "a.txt"), "x", { attempts: 1.5 }), RangeError);
  });
});

describe("isTransientWriteError", () => {
  test("4 つの code だけが真で、code のない値・ほかの code は偽", () => {
    for (const code of ["UNKNOWN", "EBUSY", "EPERM", "EACCES"])
      assert.equal(isTransientWriteError(fsError(code)), true);
    for (const value of [
      fsError("ENOENT"),
      fsError("EISDIR"),
      new Error("x"),
      null,
      undefined,
      "EBUSY",
      { code: 1 },
    ])
      assert.equal(isTransientWriteError(value), false);
  });
});

describe("sleepSync", () => {
  test("指定の時間だけ止まる（20 ミリ秒で 15 ミリ秒以上）", () => {
    const started = performance.now();
    sleepSync(20);
    assert.ok(performance.now() - started >= 15);
  });
});
