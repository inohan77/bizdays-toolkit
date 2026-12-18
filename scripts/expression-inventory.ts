import "./strict-warnings.ts";
/**
 * Lists the expressions of src that an object of the caller reaches (T-3 of the design of the inspection tools; the
 * expression list of reviewer B, instrument.mjs, made a check).
 * A copy of src is instrumented: every `${…}` of a template, every operand of < > <= >=, the operands of a string +,
 * the argument of String( and Number( and the receiver of .join( are wrapped in __s(value, id), which notes whether
 * the value is an object of the caller. scripts/expression-run.ts (a child process, in the copy) runs the inputs of
 * test/support/public-calls.ts (the samples, the rich samples, the catalog and the paths of the errors) and a sweep:
 * every place a correct input reads is replaced, from its second read and from its first, by an object of the
 * caller (the form of test/checked-values.test.ts).
 * An expression is named by its function and its text (not its line). The expressions reached must equal the rows
 * of etc/expressions.json (describeValue is there by design: it writes a value into a message).
 *
 *   node scripts/expression-inventory.ts            ... check against etc/expressions.json
 *   node scripts/expression-inventory.ts --print    ... print the expressions reached as rows
 * Exit code: 0 = pass, 1 = a difference or a failed run.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { markProblems } from "../test/support/record-lists.ts";

/** One instrumented expression */
export interface Site {
  readonly id: number;
  readonly file: string;
  /** The name of the function (or method) around it */
  readonly function: string;
  readonly kind: "template" | "compare" | "concat" | "String" | "Number" | "join";
  readonly expression: string;
}

const COMPARE = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

/**
 * The name of the function around a node.
 * @param node - A node.
 * @returns The name ("(top level)" outside a function).
 */
export function enclosingName(node: ts.Node): string {
  for (let p = node.parent; p !== undefined; p = p.parent) {
    if ((ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p)) && p.name !== undefined)
      return p.name.getText();
    if (ts.isVariableDeclaration(p) && p.initializer !== undefined)
      if (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))
        return p.name.getText();
    if (
      ts.isPropertyAssignment(p) &&
      (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))
    )
      return p.name.getText();
  }
  return "(top level)";
}

/**
 * Instruments one source file.
 * @param source - The text of the file.
 * @param file - Its path relative to the repository (for the sites).
 * @param sites - The list the sites are added to.
 * @returns The instrumented text (TypeScript, comments removed).
 */
export function instrumentSource(source: string, file: string, sites: Site[]): string {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const site = (kind: Site["kind"], e: ts.Expression): number => {
    const id = sites.length;
    sites.push({
      id,
      file,
      function: enclosingName(e),
      kind,
      expression: e.getText(sf).replace(/\s+/g, " "),
    });
    return id;
  };
  // A + is a string + when one side is text: a string literal, a template, String(…), ….join(…), or a string + itself
  // (the type checker is not used, so a + of two string variables is not instrumented)
  const stringLiteral = (e: ts.Expression): boolean =>
    ts.isStringLiteralLike(e) || ts.isTemplateExpression(e);
  const textual = (e: ts.Expression): boolean =>
    stringLiteral(e) ||
    (ts.isParenthesizedExpression(e) && textual(e.expression)) ||
    (ts.isCallExpression(e) && ts.isIdentifier(e.expression) && e.expression.text === "String") ||
    (ts.isCallExpression(e) &&
      ts.isPropertyAccessExpression(e.expression) &&
      e.expression.name.text === "join") ||
    (ts.isBinaryExpression(e) &&
      e.operatorToken.kind === ts.SyntaxKind.PlusToken &&
      (textual(e.left) || textual(e.right)));
  const transformer: ts.TransformerFactory<ts.SourceFile> = (context) => {
    const wrap = (
      kind: Site["kind"],
      source: ts.Expression,
      visited: ts.Expression,
    ): ts.Expression =>
      ts.factory.createCallExpression(ts.factory.createIdentifier("__s"), undefined, [
        visited,
        ts.factory.createNumericLiteral(site(kind, source)),
      ]);
    const visit = (node: ts.Node): ts.Node => {
      if (ts.isTemplateSpan(node))
        return ts.factory.updateTemplateSpan(
          node,
          wrap("template", node.expression, ts.visitNode(node.expression, visit) as ts.Expression),
          node.literal,
        );
      if (ts.isBinaryExpression(node) && COMPARE.has(node.operatorToken.kind))
        return ts.factory.updateBinaryExpression(
          node,
          wrap("compare", node.left, ts.visitNode(node.left, visit) as ts.Expression),
          node.operatorToken,
          wrap("compare", node.right, ts.visitNode(node.right, visit) as ts.Expression),
        );
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.PlusToken &&
        (textual(node.left) || textual(node.right))
      ) {
        // The operand that is itself a string + is not wrapped (its own operands are)
        const side = (e: ts.Expression): ts.Expression => {
          const v = ts.visitNode(e, visit) as ts.Expression;
          const chain =
            ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.PlusToken;
          return stringLiteral(e) || chain ? v : wrap("concat", e, v);
        };
        return ts.factory.updateBinaryExpression(
          node,
          side(node.left),
          node.operatorToken,
          side(node.right),
        );
      }
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        (node.expression.text === "String" || node.expression.text === "Number") &&
        node.arguments.length === 1
      )
        return ts.factory.updateCallExpression(node, node.expression, node.typeArguments, [
          wrap(
            node.expression.text,
            node.arguments[0]!,
            ts.visitNode(node.arguments[0]!, visit) as ts.Expression,
          ),
        ]);
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === "join"
      )
        return ts.factory.updateCallExpression(
          node,
          ts.factory.updatePropertyAccessExpression(
            node.expression,
            wrap(
              "join",
              node.expression.expression,
              ts.visitNode(node.expression.expression, visit) as ts.Expression,
            ),
            node.expression.name,
          ),
          node.typeArguments,
          ts.visitNodes(node.arguments, visit) as ts.NodeArray<ts.Expression>,
        );
      return ts.visitEachChild(node, visit, context);
    };
    return (n) => ts.visitNode(n, visit) as ts.SourceFile;
  };
  const result = ts.transform(sf, [transformer]);
  const text = ts.createPrinter({ removeComments: true }).printFile(result.transformed[0]!);
  result.dispose();
  return `declare const __s: <T>(value: T, id: number) => T;\n${text}`;
}

/**
 * Makes the instrumented copy: src instrumented, test/support, scripts/strict-warnings.ts,
 * scripts/expression-run.ts, etc/api.md and package.json copied, node_modules linked.
 * @param root - The repository.
 * @param out - The directory of the copy.
 * @returns The sites.
 */
export function makeCopy(root: string, out: string): Site[] {
  const sites: Site[] = [];
  const files = (readdirSync(join(root, "src"), { recursive: true }) as string[])
    .map((f) => `src/${f.replaceAll("\\", "/")}`)
    .filter((f) => f.endsWith(".ts"))
    .sort();
  for (const rel of files) {
    const target = join(out, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, instrumentSource(readFileSync(join(root, rel), "utf8"), rel, sites));
  }
  for (const rel of [
    "test/support",
    "scripts/strict-warnings.ts",
    "scripts/expression-run.ts",
    "etc/api.md",
    "package.json",
  ])
    cpSync(join(root, rel), join(out, rel), { recursive: true });
  // A junction on Windows: a symbolic link of a directory needs a privilege there (the type is ignored elsewhere)
  symlinkSync(join(root, "node_modules"), join(out, "node_modules"), "junction");
  return sites;
}

/** One expression reached by an object of the caller (a row of etc/expressions.json without its marks) */
export interface Reached {
  readonly function: string;
  readonly expression: string;
  readonly kind: string;
  readonly file: string;
}

/**
 * The expressions reached, from the sites and the counts of the run.
 * @param sites - The sites.
 * @param hits - id -> how many times an object of the caller reached it.
 * @returns The expressions, sorted by function and text (an expression written twice in a function is one row).
 */
export function reachedOf(
  sites: readonly Site[],
  hits: Readonly<Record<string, number>>,
): Reached[] {
  const out = new Map<string, Reached>();
  for (const s of sites)
    if ((hits[String(s.id)] ?? 0) > 0)
      out.set(`${s.function} ${s.expression}`, {
        function: s.function,
        expression: s.expression,
        kind: s.kind,
        file: s.file,
      });
  return [...out.values()].sort((a, b) =>
    `${a.function} ${a.expression}` < `${b.function} ${b.expression}` ? -1 : 1,
  );
}

function main(): number {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = mkdtempSync(join(tmpdir(), "expression-inventory-"));
  try {
    const sites = makeCopy(root, out);
    const result = join(out, "hits.json");
    const run = spawnSync(process.execPath, [join(out, "scripts/expression-run.ts"), result], {
      cwd: out,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    // A child that failed or wrote nothing must not pass (rule 4 of chapter 4)
    if (run.status !== 0 || !existsSync(result)) {
      console.error(`NG   the run failed (exit ${String(run.status)}):\n${run.stderr}`);
      return 1;
    }
    const { hits, calls, runs } = JSON.parse(readFileSync(result, "utf8")) as {
      hits: Record<string, number>;
      calls: number;
      runs: number;
    };
    if (runs === 0 || Object.keys(hits).length === 0) {
      console.error("NG   the run recorded nothing");
      return 1;
    }
    const reached = reachedOf(sites, hits);
    const passed = sites.filter((s) => hits[`passed ${s.id}`] !== undefined).length;
    console.log(
      `expressions ${sites.length} (passed ${passed}), runs ${runs}, values seen ${calls}, reached by an object of the caller ${reached.length}`,
    );
    if (process.argv.includes("--print")) {
      console.log(JSON.stringify(reached, null, 2));
      return 0;
    }
    const list = JSON.parse(readFileSync(join(root, "etc/expressions.json"), "utf8")) as {
      rows: (Reached & { cause?: string; in035?: string; reason?: string })[];
    };
    const key = (r: { function: string; expression: string }): string =>
      `${r.function} ${r.expression}`;
    const recorded = new Set(list.rows.map(key));
    const seen = new Set(reached.map(key));
    const problems = [
      ...reached
        .filter((r) => !recorded.has(key(r)))
        .map((r) => `not in etc/expressions.json: ${key(r)} (${r.file})`),
      ...list.rows
        .filter((r) => !seen.has(key(r)))
        .map((r) => `a stale row of etc/expressions.json: ${key(r)}`),
      ...markProblems("etc/expressions.json", list.rows, key),
    ];
    for (const p of problems) console.error(`NG   ${p}`);
    if (problems.length > 0) return 1;
    console.log(
      `OK   expressions reached by an object of the caller: ${reached.map(key).join("; ")}`,
    );
    return 0;
  } finally {
    // The link to node_modules is taken away first, so that removing the copy never reaches the repository's
    // node_modules (a junction on Windows)
    rmSync(join(out, "node_modules"), { force: true });
    rmSync(out, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
