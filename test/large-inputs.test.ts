// Large inputs (decisions.md #31): no call in src spreads a list into its arguments (Math.max(...list) and
// push(...list) overflow the stack for a long list: the audit's finding 4 with 150,000 rules), and the walks over
// nested calendars examine a calendar shared by several paths once.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/**
 * Calls (and `new`) in src that spread an argument, allowed with a reason. Empty: every such call was rewritten as a
 * loop in 0.36.0. A row is "file|text of the call" with the reason after it.
 */
const ALLOWED: ReadonlyMap<string, string> = new Map();

/** The spread arguments of the calls in a source text, as "file|text of the call" */
export function spreadArguments(file: string, text: string): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      (node.arguments ?? []).some((a) => ts.isSpreadElement(a))
    )
      found.push(`${file}|${node.getText(source)}`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const srcFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? srcFiles(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name).replaceAll("\\", "/")]
        : [],
  );

test("large inputs: the finder sees a spread argument of a call and of new, and not a spread in a literal", () => {
  assert.deepEqual(spreadArguments("x.ts", "f(...a); new C(1, ...b); g([...c], { ...d }); h(a);"), [
    "x.ts|f(...a)",
    "x.ts|new C(1, ...b)",
  ]);
});

test("large inputs: no call in src spreads a list into its arguments", () => {
  const found = srcFiles("src").flatMap((f) => spreadArguments(f, readFileSync(f, "utf8")));
  assert.deepEqual(
    found.filter((f) => !ALLOWED.has(f)),
    [],
  );
  assert.deepEqual(
    [...ALLOWED.keys()].filter((k) => !found.includes(k)),
    [],
    "a row of ALLOWED that matches no call",
  );
});

test("large inputs: the diagnostics of a schedule whose counting basis has 20,000 rules do not overflow a small stack", () => {
  // 0.35.1 threw RangeError here (with the default stack, from 150,000 rules: the audit's finding 4). The stack of 120 KB
  // keeps a margin for the coverage of scripts/check-catch-coverage.ts, which the child inherits (it makes the frames
  // larger; 60 KB overflowed under it where 0.36.0 does not spread)
  const child = fileURLToPath(new URL("./support/large-basis-child.ts", import.meta.url));
  const out = execFileSync(
    process.execPath,
    ["--stack-size=120", child, new URL("../src", import.meta.url).href, "20000"],
    { encoding: "utf8" },
  );
  assert.equal(out.trim(), "ok 0");
});
