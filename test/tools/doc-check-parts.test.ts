import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  codeSpans,
  currentPart,
  nameWords,
  proseLines,
  proseNumbers,
} from "../../scripts/doc-check-parts.ts";
import { documentNumbers } from "../../scripts/check-doc-numbers.ts";

// The parts of the checks of the names and numbers of the documents (scripts/doc-check-parts.ts). The failing side
// of the checks is seen by tool-selftest; how a text is read is checked here

test("文書の検査: 地の文は、コードのブロック（``` と ~~~）の外の行だけ", () => {
  const text = ["a `x`", "```ts", "const y = 1;", "```", "b", "~~~", "`z`", "~~~", "c"].join("\n");
  assert.deepEqual(proseLines(text), [
    { line: 1, text: "a `x`" },
    { line: 5, text: "b" },
    { line: 9, text: "c" },
  ]);
  // A fence of the other kind does not close the block
  assert.deepEqual(
    proseLines(["```", "~~~", "x", "```", "y"].join("\n")).map((l) => l.text),
    ["y"],
  );
});

test("文書の検査: コードのスパンの中身と、名前の形の語（英字で始まる 3 文字以上）", () => {
  assert.deepEqual(codeSpans("a `b` c ``d `e` f`` g"), ["b", "d `e` f"]);
  assert.deepEqual(nameWords('outOfRangePolicy: "ignore"'), ["outOfRangePolicy", "ignore"]);
  // Runs that start with a digit, words of 2 characters and a trailing "-" are not names
  assert.deepEqual(
    nameWords("2nd-january 2026-01-05T10:00 id x- on_"),
    ["on"].filter((w) => w.length >= 3),
  );
  assert.deepEqual(nameWords("holiday-run-too-long a_b_c"), ["holiday-run-too-long", "a_b_c"]);
});

test("文書の検査: 記録の文書は、最初のバージョンの節の前・[Unreleased]・今のバージョンの節だけを読む（行の番号は変えない）", () => {
  const text = [
    "# t",
    "## [Unreleased]",
    "u",
    "## [0.32.10] - x",
    "a",
    "## [0.32.9] - y",
    "b",
  ].join("\n");
  assert.deepEqual(currentPart(text, "0.32.10").split("\n"), [
    "# t",
    "## [Unreleased]",
    "u",
    "## [0.32.10] - x",
    "a",
    "",
    "",
  ]);
});

test("文書の数字: 地の文の数字（区切りの , ・小数・バージョン・日付・時刻）を、コードのスパンとリンクの先の外から読む", () => {
  const numbers = proseNumbers(
    "3,660 days, 0.32.10, 2026-11-29 at 14:00, `9999` and [x](https://a/1) 1.5x of 12",
    7,
  );
  assert.deepEqual(
    numbers.map((n) => [n.text, n.value]),
    [
      ["3,660", 3660],
      ["0.32.10", Number.NaN],
      ["2026-11-29", Number.NaN],
      ["14:00", Number.NaN],
      ["12", 12],
    ],
  );
  assert.equal(numbers[0]!.line, 7);
  assert.equal(numbers[0]!.context, "⟨3,660⟩ days, 0.32.10, 2026");
  // Digits inside a word are not numbers
  assert.deepEqual(proseNumbers("node16 and UTF-8", 1), []);
});

test("文書の数字: CHANGELOG のバージョンの見出しの日付は読まない（リリースの日に直すため）", () => {
  const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
  const changelog = [
    "# Changelog",
    "",
    `## [${version}] - 2026-11-30`,
    "",
    "- Fixed 3 items",
    "",
  ].join("\n");
  const numbers = documentNumbers((file) => (file === "CHANGELOG.md" ? changelog : ""));
  assert.deepEqual(
    numbers.get("CHANGELOG.md")!.map(([, text]) => text),
    ["3"],
  );
});
