/**
 * The parts of the check of the changed lines (scripts/mutate-parts.ts; docs/development-log.md, 0.32.10): the
 * lines looked at, the changes made on a line, and the lines a diff changes.
 */

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  REPLACEMENTS,
  applySite,
  changedLines,
  codeLines,
  inString,
  isUnreachedStatement,
  rowSites,
  sitesOf,
  withUntracked,
} from "../../scripts/mutate-parts.ts";

const kinds = (code: string): string[] => sitesOf(code, 1).map((s) => s.kind);

describe("codeLines", () => {
  test("コメント・import・型だけの宣言・空行は null、行末のコメントは除く", () => {
    const text = [
      'import { a } from "./a.ts";',
      "/**",
      " * doc",
      " */",
      "// note",
      "type T = number;",
      "interface I {}",
      "",
      "const x = 1; // one",
      "/* one line */",
    ].join("\n");
    assert.deepEqual(codeLines(text), [
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      "const x = 1;",
      null,
    ]);
  });
});

describe("inString", () => {
  test("引用符の中かどうか（エスケープした引用符は閉じない）", () => {
    const code = 'f("a === b", x === y, "it\\"s")';
    assert.equal(inString(code, code.indexOf("===")), true);
    assert.equal(inString(code, code.lastIndexOf("===")), false);
    assert.equal(inString(code, code.indexOf('s")')), true);
  });
});

describe("sitesOf", () => {
  test("12 の置き換えはどれも見つかる（文字列の中は見ない）", () => {
    assert.equal(REPLACEMENTS.length, 12);
    const code =
      "if (a === b && c !== d || e <= f && g >= h || i < j && k > l) x = n + 1 - 1 + Number(true) + Number(false);";
    const found = kinds(code);
    for (const [a, b] of REPLACEMENTS)
      assert.ok(found.includes(`${a.trim()} -> ${b.trim()}`), `${a} -> ${b}`);
    assert.deepEqual(kinds('f("a === b");'), ["remove the statement"]);
  });
  test("true と false は語の一部では変えない", () => {
    assert.deepEqual(
      kinds("const isTrue = trueish;").filter((k) => k.startsWith("true")),
      [],
    );
  });
  test("! の削除、整数 + 1、文の削除", () => {
    assert.deepEqual(kinds("if (!ok) return;"), ["remove !"]);
    assert.deepEqual(kinds("x = 7;"), ["integer + 1"]);
    assert.deepEqual(
      sitesOf("    list.push(d);", 3).map((s) => [s.line, s.column, s.from, s.to, s.kind]),
      [[3, 4, "list.push(d);", ";", "remove the statement"]],
    );
    assert.deepEqual(kinds("continue;"), ["remove the statement"]);
  });
  test("item 11: 返す式を undefined に、呼び出しの 2 つの引数の入れ替え", () => {
    assert.ok(kinds("return found;").includes("return undefined"));
    assert.ok(!kinds("return undefined;").includes("return undefined"));
    assert.ok(!kinds("return true;").includes("return undefined"));
    const swap = sitesOf("const d = diff(from, to);", 1).find(
      (s) => s.kind === "swap two arguments",
    )!;
    assert.equal(applySite("const d = diff(from, to);", swap), "const d = diff(to, from);");
    // Not for a function whose result does not depend on the order of the two arguments
    assert.ok(!kinds("const m = Math.max(a, b);").includes("swap two arguments"));
    assert.ok(
      !kinds("if (!sameValue(before, value)) return false;").includes("swap two arguments"),
    );
    assert.ok(!kinds("if (!sameTimeZone(tz, source.timeZone)) {").includes("swap two arguments"));
  });
  test("メッセージ: 文字列の 1 文字と、埋め込んだ値", () => {
    const code = 'throw rangeError("invalid-date", `Invalid month: ${describeValue(month)}`);';
    const sites = sitesOf(code, 1).filter((s) => s.kind.startsWith("message"));
    assert.deepEqual(
      sites.map((s) => applySite(code, s)),
      [
        'throw rangeError("invalid-date", `znvalid month: ${describeValue(month)}`);',
        'throw rangeError("invalid-date", `Invalid month: ${"?"}`);',
      ],
    );
    // A string without words separated by a space (a code, a key) is not a message
    assert.deepEqual(kinds('const k = "invalid-date";'), []);
  });
});

describe("applySite", () => {
  test("その位置に元の文字列がなければ投げる", () => {
    const site = sitesOf("a === b;", 1)[0]!;
    assert.equal(applySite("a === b;", site), "a !== b;");
    assert.throws(() => applySite("a  === b;", site), /does not match/);
  });
});

describe("changedLines", () => {
  test("git diff -U0 の足した行・変えた行（新しいファイルの行番号）。消したファイルは数えない", () => {
    const diff = [
      "diff --git a/src/core/date.ts b/src/core/date.ts",
      "--- a/src/core/date.ts",
      "+++ b/src/core/date.ts",
      "@@ -3 +3 @@",
      "@@ -10,0 +11,2 @@",
      "@@ -20,2 +22,0 @@",
      "diff --git a/src/core/month.ts b/src/core/month.ts",
      "--- a/src/core/month.ts",
      "+++ /dev/null",
      "@@ -1,3 +0,0 @@",
    ].join("\n");
    assert.deepEqual([...changedLines(diff)], [["src/core/date.ts", [3, 11, 12]]]);
  });
});

describe("withUntracked", () => {
  test("git が追跡していないファイルは、全部の行を変えた行として足す（git diff には出ない。0.35.0 の取り込みで境界の部品が外れかけた）", () => {
    const changed = new Map([["src/core/date.ts", [3, 11]]]);
    const out = withUntracked(changed, [{ file: "src/core/boundary.ts", text: "a;\nb;\nc;\n" }]);
    assert.deepEqual(
      [...out],
      [
        ["src/core/date.ts", [3, 11]],
        ["src/core/boundary.ts", [1, 2, 3, 4]],
      ],
    );
    assert.deepEqual([...changed], [["src/core/date.ts", [3, 11]]], "渡した表は変えない");
    assert.deepEqual([...withUntracked(changed, [])], [...changed]);
  });
});

describe("isUnreachedStatement", () => {
  test("変えるところのない文だけが true（構造・宣言の頭・引数だけの行は false）", () => {
    assert.equal(isUnreachedStatement("    x = y;"), true);
    assert.equal(isUnreachedStatement("    x = y + 1;"), false);
    assert.equal(isUnreachedStatement("  }"), false);
    assert.equal(isUnreachedStatement("export function f(a: number): number {"), false);
    assert.equal(isUnreachedStatement("  } catch (e) {"), false);
    assert.equal(isUnreachedStatement("    value,"), false);
    assert.equal(isUnreachedStatement('    "a string",'), false);
  });
});

describe("rowSites", () => {
  const text = [
    "function walk(): number {",
    "  for (let k = 1; k <= 7; k++) {",
    "    if (k > 2) return k;",
    "  }",
    "  return 0;",
    "}",
  ].join("\n");
  const code = codeLines(text);
  const row = { text: "for (let k = 1; k <= 7; k++) {", kind: "integer + 1", from: "7" };

  test("行の文が同じ行（前後の空白は見ない）で、種類と元の文が同じ変更だけを返す", () => {
    const found = rowSites(code, row);
    assert.deepEqual(found.lines, [2]);
    assert.deepEqual(
      found.sites.map((s) => [s.line, s.from, s.to, s.kind]),
      [[2, "7", "8", "integer + 1"]],
    );
  });

  test("行の文が 1 文字違えば、行も変更もない", () => {
    assert.deepEqual(rowSites(code, { ...row, text: "for (let k = 1; k <= 8; k++) {" }), {
      lines: [],
      sites: [],
    });
  });

  test("行はあるが、その種類・元の文の変更がなければ、変更は空（行の番号は返す）", () => {
    assert.deepEqual(rowSites(code, { ...row, from: "9" }), { lines: [2], sites: [] });
    assert.deepEqual(rowSites(code, { ...row, kind: "remove !" }), { lines: [2], sites: [] });
  });

  test("同じ文の行が 2 つあれば、両方の変更を返す", () => {
    const twice = codeLines(
      `${text}\nfunction again(): void {\n  for (let k = 1; k <= 7; k++) {\n  }\n}`,
    );
    assert.deepEqual(
      rowSites(twice, row).sites.map((s) => s.line),
      [2, 8],
    );
  });
});
