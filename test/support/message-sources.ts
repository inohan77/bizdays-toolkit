// Texts that go into the messages of errors and diagnostics (decisions.md #3, 0.36.0): every part of a message is
// followed back through src, by the syntax tree and the types of the TypeScript compiler, until it is a fixed text,
// a number, a value of a type made only of fixed strings and numbers, or a call of escapeText, describeValue or
// didYouMean. A part that ends anywhere else (a text of the caller that is not escaped, or a part the finder cannot
// follow) is reported, unless listed in ALLOWED_SOURCES of test/message-sources.test.ts with a reason.
import { readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

/** One part of a message that does not end in an allowed source */
export interface MessageSource {
  /** "file:line" of the part (file relative to the root, with /) */
  readonly at: string;
  /** The text of the part */
  readonly text: string;
  /** Why it is reported */
  readonly why: string;
}

/** The functions that make a text safe for a message (escapeText, describeValue) or quote only known keys */
const ESCAPING = new Set(["escapeText", "describeValue", "didYouMean"]);

/** Calls whose message argument is checked: the function's name and the index of the message argument */
const SINKS: Readonly<Record<string, number>> = {
  rangeError: 1,
  typeError: 1,
  internalError: 0,
};
/** Methods of IssueCollector whose third argument is the message */
const COLLECTOR_METHODS = new Set(["error", "warning", "info"]);

/** Array methods whose callback's first parameter is an element of the receiver */
const ELEMENT_CALLBACKS = new Set([
  "map",
  "flatMap",
  "forEach",
  "filter",
  "find",
  "some",
  "every",
  "findLast",
]);
/** Array methods whose result has the elements of the receiver */
const SAME_ELEMENTS = new Set(["filter", "slice", "sort", "toSorted", "reverse", "concat"]);

/** The .ts files under a directory */
function tsFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? tsFiles(join(dir, e.name))
      : e.name.endsWith(".ts")
        ? [join(dir, e.name)]
        : [],
  );
}

/**
 * Finds the parts of the messages in the .ts files under `dir` that do not end in an allowed source.
 * @param root - The directory the reported files are relative to.
 * @param dir - The source directory (src).
 * @param trusted - The functions of src whose results, and the type names whose declared values, are taken as safe
 *   (each with a reason in the test).
 * @returns The parts, sorted; a part reached on several paths is reported once.
 */
export function messageSources(
  root: string,
  dir: string,
  trusted: { readonly functions: readonly string[]; readonly types: readonly string[] },
): MessageSource[] {
  const files = tsFiles(dir);
  const program = ts.createProgram(files, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    strict: true,
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
  });
  const checker = program.getTypeChecker();
  const sources = program
    .getSourceFiles()
    .filter(
      (s) => files.includes(join(s.fileName)) || files.some((f) => relative(f, s.fileName) === ""),
    );
  const found = new Map<string, MessageSource>();
  const report = (node: ts.Node, why: string): void => {
    const file = node.getSourceFile();
    const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1;
    const at = `${relative(root, file.fileName).replaceAll("\\", "/")}:${line}`;
    const text = node.getText().replace(/\s+/g, " ");
    found.set(`${at}|${text}`, { at, text, why });
  };

  /** The declaration a call goes to (through an imported name) */
  const declarationOf = (node: ts.Node): ts.Declaration | undefined => {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.valueDeclaration ?? symbol?.declarations?.[0];
  };
  const inSrc = (node: ts.Node): boolean => sources.includes(node.getSourceFile());

  // Every call in src, by the declaration it goes to (to follow a parameter back to its arguments)
  const callsOf = new Map<ts.Node, ts.CallExpression[]>();
  // Every assignment in src, by the declaration assigned (to follow a let to every value it gets)
  const assignmentsOf = new Map<ts.Node, ts.Expression[]>();
  // Every write of a property in src, by the declaration of the property (an object literal's property under its
  // contextual type, or an assignment x.p = v)
  const writesOf = new Map<ts.Node, ts.Expression[]>();
  const addWrite = (decl: ts.Node, value: ts.Expression): void => {
    writesOf.set(decl, [...(writesOf.get(decl) ?? []), value]);
  };
  // The parts to check: the message arguments of the sinks and the `message` properties of object literals
  const starts: ts.Expression[] = [];
  for (const source of sources) {
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node)) {
        const callee = ts.isPropertyAccessExpression(node.expression)
          ? node.expression.name
          : node.expression;
        const target = declarationOf(callee);
        const decl =
          target && ts.isVariableDeclaration(target) && target.initializer
            ? target.initializer
            : target;
        if (decl) callsOf.set(decl, [...(callsOf.get(decl) ?? []), node]);
        const name = callee.getText();
        if (ts.isIdentifier(node.expression) && name in SINKS && target && inSrc(target)) {
          const arg = node.arguments[SINKS[name]!];
          if (arg) starts.push(arg);
        }
        if (
          ts.isPropertyAccessExpression(node.expression) &&
          COLLECTOR_METHODS.has(name) &&
          checker.getTypeAtLocation(node.expression.expression).getSymbol()?.getName() ===
            "IssueCollector"
        ) {
          const arg = node.arguments[2];
          if (arg) starts.push(arg);
        }
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(node.left)
      ) {
        const target = declarationOf(node.left);
        if (target) assignmentsOf.set(target, [...(assignmentsOf.get(target) ?? []), node.right]);
      }
      if (
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        ts.isObjectLiteralExpression(node.parent)
      ) {
        const value = ts.isPropertyAssignment(node) ? node.initializer : node.name;
        const contextual = checker.getContextualType(node.parent);
        const types = contextual ? (contextual.isUnion() ? contextual.types : [contextual]) : [];
        for (const t of types)
          for (const d of t.getProperty(node.name.getText())?.declarations ?? [])
            if (d !== node) addWrite(d, value);
      }
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left)
      ) {
        for (const d of checker.getSymbolAtLocation(node.left.name)?.declarations ?? [])
          addWrite(d, node.right);
      }
      // Every value written to a property named message is checked where it is written, so a read of such a property
      // (issue.message, found.message) needs no following
      if (
        (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
        node.name.getText() === "message" &&
        ts.isObjectLiteralExpression(node.parent)
      )
        starts.push(ts.isPropertyAssignment(node) ? node.initializer : node.name);
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        node.left.name.text === "message"
      )
        starts.push(node.right);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  /** Whether a type has only fixed strings, numbers, booleans, bigints, undefined and null */
  const fixedType = (type: ts.Type): boolean => {
    if (type.isUnion()) return type.types.every(fixedType);
    return (
      (type.flags &
        (ts.TypeFlags.NumberLike |
          ts.TypeFlags.BooleanLike |
          ts.TypeFlags.BigIntLike |
          ts.TypeFlags.StringLiteral |
          ts.TypeFlags.Undefined |
          ts.TypeFlags.Null |
          ts.TypeFlags.Never)) !==
      0
    );
  };

  /** The return values of a function declared in src */
  const returnsOf = (fn: ts.SignatureDeclaration): ts.Expression[] => {
    if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) return [fn.body];
    const out: ts.Expression[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isReturnStatement(node) && node.expression) out.push(node.expression);
      if (!ts.isFunctionLike(node)) ts.forEachChild(node, visit);
    };
    if ("body" in fn && fn.body) ts.forEachChild(fn.body, visit);
    return out;
  };

  const visited = new Set<ts.Node>();

  /** Whether an expression can be a text (its type has a string, any or unknown part) */
  const textLike = (expr: ts.Expression): boolean => {
    const type = checker.getTypeAtLocation(expr);
    const parts = type.isUnion() ? type.types : [type];
    return parts.some(
      (t) => (t.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0,
    );
  };

  /** Whether a declaration is written with a trusted type name (`date: DateString`) */
  const trustedType = (decl: ts.Node): boolean => {
    const type = (decl as { type?: ts.TypeNode }).type;
    if (type === undefined) return false;
    const parts = type
      .getText()
      .split("|")
      .map((t) => t.trim())
      .filter((t) => t !== "undefined" && t !== "null");
    return parts.length > 0 && parts.every((t) => trusted.types.includes(t));
  };

  /** Checks the elements of an array expression */
  const checkElements = (given: ts.Expression): void => {
    const expr = skipOuter(given);
    if (ts.isArrayLiteralExpression(expr)) {
      for (const e of expr.elements) {
        if (ts.isSpreadElement(e)) checkElements(e.expression);
        else check(e);
      }
      return;
    }
    const type = checker.getTypeAtLocation(expr);
    const element = checker.getIndexTypeOfType(type, ts.IndexKind.Number);
    if (element && fixedType(element)) return;
    if (ts.isIdentifier(expr)) {
      const decl = declarationOf(expr);
      if (decl && ts.isVariableDeclaration(decl) && decl.initializer && inSrc(decl)) {
        checkElements(decl.initializer);
        for (const a of assignmentsOf.get(decl) ?? []) checkElements(a);
        return;
      }
    }
    if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
      const method = expr.expression.name.text;
      if (SAME_ELEMENTS.has(method)) {
        checkElements(expr.expression.expression);
        if (method === "concat") for (const a of expr.arguments) checkElements(a);
        return;
      }
      if (method === "map" || method === "flatMap") {
        const cb = expr.arguments[0];
        if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb))) {
          for (const r of returnsOf(cb)) {
            if (method === "map") check(r);
            else checkElements(r);
          }
          return;
        }
      }
    }
    if (ts.isCallExpression(expr)) {
      const decl = declarationOf(
        ts.isPropertyAccessExpression(expr.expression) ? expr.expression.name : expr.expression,
      );
      if (decl && inSrc(decl) && ts.isFunctionLike(decl)) {
        for (const r of returnsOf(decl as ts.SignatureDeclaration)) checkElements(r);
        return;
      }
    }
    report(expr, "the elements of this list cannot be followed");
  };

  const skipOuter = (given: ts.Expression): ts.Expression => {
    let expr = given;
    while (
      ts.isParenthesizedExpression(expr) ||
      ts.isAsExpression(expr) ||
      ts.isNonNullExpression(expr) ||
      ts.isSatisfiesExpression(expr) ||
      ts.isTypeAssertionExpression(expr)
    )
      expr = expr.expression;
    return expr;
  };

  /** The declarations of the parameter at an index in the signatures a function is written for (contextual type) */
  const declaredParameters = (fn: ts.SignatureDeclaration, index: number): ts.Declaration[] => {
    let type: ts.Type | undefined;
    if (ts.isMethodDeclaration(fn) && ts.isObjectLiteralExpression(fn.parent)) {
      const owner = checker.getContextualType(fn.parent);
      const property = owner?.getProperty(fn.name.getText());
      type = property ? checker.getTypeOfSymbol(property) : undefined;
    } else if (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))
      type = checker.getContextualType(fn);
    return (
      type
        ?.getNonNullableType()
        .getCallSignatures()
        .flatMap((sig) => {
          const p = sig.getParameters()[index];
          return p?.valueDeclaration ? [p.valueDeclaration] : [];
        }) ?? []
    );
  };

  /** Follows a parameter back to the arguments given for it */
  const checkParameter = (param: ts.ParameterDeclaration, at: ts.Node): void => {
    const fn = param.parent;
    const index = fn.parameters.indexOf(param);
    if (trustedType(param)) return;
    // A parameter without a type, whose type comes from the declared signature (a method of an interface)
    if (
      !param.type &&
      (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn) || ts.isMethodDeclaration(fn))
    ) {
      if (declaredParameters(fn, index).some((d) => trustedType(d))) return;
    }
    if (param.initializer) check(param.initializer);
    // A callback of an array method: the parameter is an element of the receiver
    if (
      (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
      ts.isCallExpression(fn.parent) &&
      ts.isPropertyAccessExpression(fn.parent.expression) &&
      ELEMENT_CALLBACKS.has(fn.parent.expression.name.text) &&
      fn.parent.arguments[0] === fn
    ) {
      if (index === 0) checkElements(fn.parent.expression.expression);
      else if (!fixedType(checker.getTypeAtLocation(param)))
        report(at, "an index or list parameter of a callback");
      return;
    }
    const calls = callsOf.get(fn) ?? [];
    if (calls.length === 0) {
      report(at, "a parameter of a function not called by name in src");
      return;
    }
    for (const call of calls) {
      const arg = call.arguments[index];
      if (arg) check(arg);
    }
  };

  /** Checks the value of a shorthand property ({ timeZone }) */
  const checkShorthand = (d: ts.ShorthandPropertyAssignment): void => {
    const value = checker.getShorthandAssignmentValueSymbol(d)?.valueDeclaration;
    if (value && ts.isParameter(value)) return checkParameter(value, d);
    if (value && ts.isVariableDeclaration(value)) return checkVariable(value, d);
    if (value && ts.isBindingElement(value)) return checkBinding(value, d);
    report(d, "a shorthand property whose value cannot be followed");
  };

  /** Follows a variable to every value it gets */
  const checkVariable = (decl: ts.VariableDeclaration, at: ts.Node): void => {
    if (trustedType(decl)) return;
    if (!ts.isIdentifier(decl.name)) return report(at, "a destructured name");
    if (decl.initializer) check(decl.initializer);
    for (const a of assignmentsOf.get(decl) ?? []) check(a);
    if (!decl.initializer && !(assignmentsOf.get(decl) ?? []).length)
      report(
        at,
        ts.isCatchClause(decl.parent)
          ? "the value a catch caught"
          : "a variable without a value to follow",
      );
  };

  /** A name taken from an object ({ timeZone } = source): the property of the object */
  const checkBinding = (decl: ts.BindingElement, at: ts.Node): void => {
    if (ts.isObjectBindingPattern(decl.parent)) {
      const name = (decl.propertyName ?? decl.name).getText();
      const owner = decl.parent.parent;
      const type =
        ts.isVariableDeclaration(owner) || ts.isParameter(owner)
          ? checker.getTypeAtLocation(owner.name)
          : undefined;
      const decls = type?.getProperty(name)?.declarations ?? [];
      if (decls.length > 0 && decls.every((d) => inSrc(d))) return followProperty(decls, at);
    }
    report(at, "a destructured name");
  };

  /** Follows a property of src to every value written to it */
  const followProperty = (decls: readonly ts.Declaration[], at: ts.Node): void => {
    for (const d of decls) {
      if (trustedType(d)) continue;
      if (ts.isPropertyAssignment(d)) check(d.initializer);
      else if (ts.isShorthandPropertyAssignment(d)) checkShorthand(d);
      else {
        const writes = writesOf.get(d) ?? [];
        if (writes.length === 0) report(at, "a property with no write to follow");
        for (const w of writes) check(w);
      }
    }
  };

  /** Checks one part of a message */
  const check = (given: ts.Expression): void => {
    const expr = skipOuter(given);
    if (visited.has(expr)) return;
    visited.add(expr);
    // A regular expression literal of src is a constant of the library
    if (
      ts.isStringLiteralLike(expr) ||
      ts.isNumericLiteral(expr) ||
      ts.isRegularExpressionLiteral(expr)
    )
      return;
    if (fixedType(checker.getTypeAtLocation(expr))) return;
    if (ts.isTemplateExpression(expr)) {
      for (const span of expr.templateSpans) check(span.expression);
      return;
    }
    if (ts.isBinaryExpression(expr)) {
      const op = expr.operatorToken.kind;
      if (op === ts.SyntaxKind.CommaToken) return check(expr.right);
      check(expr.left);
      check(expr.right);
      return;
    }
    if (ts.isConditionalExpression(expr)) {
      // A branch that is not text is the other use of the value (copyNames returns the copy or the reason)
      for (const branch of [expr.whenTrue, expr.whenFalse]) if (textLike(branch)) check(branch);
      return;
    }
    if (ts.isCallExpression(expr)) {
      const callee = expr.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
      if (ts.isIdentifier(callee) && ESCAPING.has(name)) {
        const decl = declarationOf(callee);
        if (decl && inSrc(decl)) return;
      }
      if (trusted.functions.includes(name)) {
        const decl = declarationOf(ts.isPropertyAccessExpression(callee) ? callee.name : callee);
        if (decl && inSrc(decl)) return;
      }
      if (ts.isIdentifier(callee) && name === "String") {
        for (const a of expr.arguments) check(a);
        return;
      }
      if (ts.isPropertyAccessExpression(callee) && name === "join") {
        checkElements(callee.expression);
        for (const a of expr.arguments) check(a);
        return;
      }
      if (
        ts.isPropertyAccessExpression(callee) &&
        [
          "toString",
          "toFixed",
          "padStart",
          "padEnd",
          "trim",
          "slice",
          "toLowerCase",
          "toUpperCase",
        ].includes(name)
      ) {
        check(callee.expression);
        for (const a of expr.arguments) check(a);
        return;
      }
      const decl = declarationOf(ts.isPropertyAccessExpression(callee) ? callee.name : callee);
      const fn =
        decl &&
        ts.isVariableDeclaration(decl) &&
        decl.initializer &&
        ts.isFunctionLike(decl.initializer)
          ? decl.initializer
          : decl;
      if (fn && inSrc(fn) && ts.isFunctionLike(fn)) {
        if (trustedType(fn)) return;
        // A return value that is not text (the entries of readNames, when the caller uses only the text it returns)
        for (const r of returnsOf(fn as ts.SignatureDeclaration)) if (textLike(r)) check(r);
        return;
      }
      report(expr, "a call whose result cannot be followed");
      return;
    }
    if (
      ts.isIdentifier(expr) &&
      ts.isShorthandPropertyAssignment(expr.parent) &&
      expr.parent.name === expr
    )
      return checkShorthand(expr.parent);
    if (ts.isIdentifier(expr)) {
      const decl = declarationOf(expr);
      if (decl && inSrc(decl)) {
        if (trustedType(decl)) return;
        if (ts.isVariableDeclaration(decl)) return checkVariable(decl, expr);
        if (ts.isBindingElement(decl)) return checkBinding(decl, expr);
        if (ts.isParameter(decl)) return checkParameter(decl, expr);
      }
      report(expr, "a name that cannot be followed");
      return;
    }
    if (ts.isPropertyAccessExpression(expr)) {
      const decls = checker.getSymbolAtLocation(expr.name)?.declarations ?? [];
      if (decls.length > 0 && decls.every((d) => inSrc(d)) && expr.name.text === "message") return;
      if (decls.length > 0 && decls.every((d) => inSrc(d))) return followProperty(decls, expr);
    }
    // An element of a list (zones[0])
    if (
      ts.isElementAccessExpression(expr) &&
      checker.getIndexTypeOfType(checker.getTypeAtLocation(expr.expression), ts.IndexKind.Number) &&
      !ts.isStringLiteralLike(expr.argumentExpression)
    )
      return checkElements(expr.expression);
    report(expr, "a text that is not a fixed text, a number or an escaped text");
  };

  for (const start of starts) check(start);
  return [...found.values()].sort((a, b) => (a.at + a.text).localeCompare(b.at + b.text, "en"));
}
