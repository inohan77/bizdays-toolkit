/**
 * The catch clauses of src (every .ts file under it) and their kinds (decisions.md #30): what the try of each clause calls, which
 * decides what the clause may take. Used by check-catch-coverage.ts; etc/catch-kinds.json holds the kinds.
 *
 * - "provider": the try runs only a holiday provider's code; whatever it throws is the provider's error
 * - "basis": the try runs a counting basis calendar (a provider or an isOpen of the caller inside it)
 * - "value": the try reads a value of the caller (getters, a Proxy, toJSON)
 * - "runtime": the try calls the runtime (Intl, Temporal, Date), whose errors have no code; a stack overflow there
 *   cannot be told apart from them
 * - "expected": the try runs this library's own code; the clause takes only errors of this library (with a code)
 *   and values a provider's code threw, and passes the rest on (its first statement says so)
 * - "decision": the try runs a provider's code and this library's checks of what it returned; a check leaves by
 *   throwing a token made for the call (`stop`). The clause returns the decision for that token (its first statement)
 *   and records and passes on anything else (its last statement is `throw error;`; no other `return`)
 *
 * The statements of "expected" and "decision" are checked here. "provider", "basis", "value" and
 * "runtime" cannot be checked by the form of a statement: what runs inside the try is checked in review. So is, for
 * "decision", that the token is made anew in each call (a `const stop = {}` inside the function, not a variable of
 * the module): the check sees the name only.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** A catch clause found in src */
export interface CatchClause {
  readonly file: string;
  readonly fn: string;
  /** First statement of the clause, whitespace collapsed, at most 80 characters ("(empty)" when none) */
  readonly first: string;
  /** Last statement of the clause, whitespace collapsed */
  readonly last: string;
  /** Number of return statements in the clause (not counting those of functions inside it) */
  readonly returns: number;
  readonly line: number;
  /** Lines of the statements in the clause (1-based) */
  readonly lines: readonly number[];
  /**
   * Whether a statement of the catch clause is on a line of the try (the try statement or a statement inside
   * it); lcov, which counts by line, cannot judge this
   */
  readonly sameLineAsTry: boolean;
}

/** The kinds of etc/catch-kinds.json */
export const CATCH_KINDS = [
  "provider",
  "basis",
  "value",
  "runtime",
  "expected",
  "decision",
] as const;
export type CatchKind = (typeof CATCH_KINDS)[number];

/**
 * First statements that make a clause of the kind "expected" pass on what it does not take (the whole statement;
 * a statement that returns instead of throwing does not match)
 */
export const EXPECTED_FIRST: readonly RegExp[] = [
  /^expectedOnly\(error\);$/,
  /^if \(!isBizdaysError\(error\)\) throw error;$/,
  /^if \(!atEdge\(n, error, window\)( && !isLostShift\(error\))?\) throw error;$/,
];

/** First statement of a clause of the kind "decision": it returns only for the token made for the call */
export const DECISION_FIRST = /^if \(error === stop\) return [^;]+;$/;

/** Key of a clause: "file|function|first statement" (survives shifted lines) */
export const keyOf = (c: CatchClause): string => `${c.file}|${c.fn}|${c.first}`;

/** Name of the function around a clause (declaration, method, function in a variable; "(top)" when none) */
function enclosingName(node: ts.Node): string {
  for (let n: ts.Node | undefined = node.parent; n; n = n.parent) {
    if ((ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n)) && n.name)
      return n.name.getText();
    if ((ts.isArrowFunction(n) || ts.isFunctionExpression(n)) && ts.isVariableDeclaration(n.parent))
      return n.parent.name.getText();
  }
  return "(top)";
}

/**
 * Finds the catch clauses of the .ts files under src with the TypeScript compiler API.
 * @param root - Root of the repository.
 */
export function findCatches(root: string): CatchClause[] {
  const out: CatchClause[] = [];
  const files = (readdirSync(join(root, "src"), { recursive: true }) as string[])
    .map((f) => f.replaceAll("\\", "/"))
    .filter((f) => f.endsWith(".ts"))
    .sort();
  for (const name of files) {
    const path = join(root, "src", name);
    const source = ts.createSourceFile(
      path,
      readFileSync(path, "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );
    const visit = (node: ts.Node): void => {
      if (ts.isCatchClause(node)) {
        const lineOf = (pos: number) => source.getLineAndCharacterOfPosition(pos).line + 1;
        const statements = node.block.statements;
        const lines = statements.flatMap((s) => {
          const a = lineOf(s.getStart(source));
          const b = lineOf(s.getEnd());
          return Array.from({ length: b - a + 1 }, (_, i) => a + i);
        });
        const tryStatement = node.parent as ts.TryStatement;
        const tryLines = new Set<number>([
          lineOf(tryStatement.getStart(source)),
          ...tryStatement.tryBlock.statements.map((s) => lineOf(s.getEnd())),
          lineOf(tryStatement.tryBlock.getEnd()),
        ]);
        const text = (s: ts.Statement | undefined): string =>
          s ? s.getText(source).replace(/\s+/g, " ") : "(empty)";
        let returns = 0;
        const count = (n: ts.Node): void => {
          if (ts.isReturnStatement(n)) returns++;
          if (!ts.isFunctionLike(n)) ts.forEachChild(n, count);
        };
        count(node.block);
        out.push({
          file: `src/${name}`,
          sameLineAsTry: lines.some((n) => tryLines.has(n)),
          fn: enclosingName(node),
          first: text(statements[0]).slice(0, 80),
          last: text(statements[statements.length - 1]),
          returns,
          line: lineOf(node.getStart(source)),
          lines,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return out;
}

/**
 * Checks the kinds of the clauses against the table.
 * @param catches - The clauses found.
 * @param kinds - The table: key → { kind, why }.
 * @returns The problems (Japanese, one line each); empty when every clause has a kind, no two clauses share a key
 *   (the table could not tell them apart), every entry of the table is found, and the clauses of the kinds
 *   "expected" and "decision" have their statements.
 */
export function checkKinds(
  catches: readonly CatchClause[],
  kinds: Readonly<Record<string, { readonly kind: string; readonly why: string }>>,
): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const c of catches) {
    const key = keyOf(c);
    if (seen.has(key))
      problems.push(`同じ鍵の節が 2 つ以上ある（表で見分けられない）: ${c.file}:${c.line} ${key}`);
    seen.add(key);
    const entry = kinds[key];
    if (entry === undefined) {
      problems.push(`種類がない（etc/catch-kinds.json に足す）: ${c.file}:${c.line} ${key}`);
      continue;
    }
    if (!(CATCH_KINDS as readonly string[]).includes(entry.kind))
      problems.push(`知らない種類 ${JSON.stringify(entry.kind)}: ${key}`);
    if (entry.why.trim() === "") problems.push(`理由が空: ${key}`);
    if (entry.kind === "expected" && !EXPECTED_FIRST.some((r) => r.test(c.first)))
      problems.push(
        `"expected" なのに、受けないものを投げ直す文で始まらない: ${c.file}:${c.line} ${key}`,
      );
    if (
      entry.kind === "decision" &&
      (!DECISION_FIRST.test(c.first) || c.last !== "throw error;" || c.returns !== 1)
    )
      problems.push(
        `"decision" なのに、最初の文がこの呼び出しの印で返す文でないか、最後の文が throw error; でないか、ほかに return がある: ${c.file}:${c.line} ${key}`,
      );
  }
  for (const key of Object.keys(kinds))
    if (!seen.has(key)) problems.push(`表にあるのに見つからない（古い行）: ${key}`);
  return problems;
}
