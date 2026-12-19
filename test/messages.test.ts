/**
 * Every message of src that users get, in full (docs/development-log.md, 0.32.10; RELEASING.md, "品質の確認"): the cases
 * of test/support/message-cases.ts against the expected texts of test/fixtures/messages.json. A message with values
 * in it has two or more cases with different values. The wording of messages is not part of the API (decisions.md
 * #3, #30), but what they say is checked here: a patch that changes a message changes the expected text too, and the
 * change is read as a diff. Messages users cannot get are listed with the reason in etc/message-outside.json.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MESSAGE_CASES } from "./support/message-cases.ts";

const expected = JSON.parse(
  readFileSync(new URL("./fixtures/messages.json", import.meta.url), "utf8"),
) as Record<string, string>;

test("メッセージの全文: 利用者に届く例外と診断のメッセージが、期待の文（test/fixtures/messages.json）と同じ", () => {
  const actual: Record<string, string> = {};
  for (const [label, message] of MESSAGE_CASES) {
    assert.ok(!(label in actual), `duplicate label ${label}`);
    actual[label] = message();
  }
  const differ = Object.keys(expected).filter((k) => actual[k] !== expected[k]);
  assert.deepEqual(
    differ.map((k) => ({ case: k, actual: actual[k], expected: expected[k] })),
    [],
  );
  // Every case has an expected text and every expected text a case
  assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort());
});

test("メッセージの全文: 利用者に届かないメッセージの表（etc/message-outside.json）の文が、どれも src のそのファイルに 1 回だけある", () => {
  const outside = JSON.parse(
    readFileSync(new URL("../etc/message-outside.json", import.meta.url), "utf8"),
  ) as { rows: { file: string; text: string; reason: string }[] };
  const wrong = outside.rows.filter((r) => {
    const source = readFileSync(new URL(`../${r.file}`, import.meta.url), "utf8");
    return source.split(r.text).length !== 2 || r.reason.trim() === "";
  });
  assert.deepEqual(
    wrong.map((r) => `${r.file}: ${r.text}`),
    [],
  );
});
