/**
 * Reads the error codes that the TSDoc of the public functions and methods lists under @throws (T-1 of the design of
 * the inspection tools; the plan of 0.35.0, 3.1). Used by test/throws-documented.test.ts.
 * - A listed code is a value of KnownErrorCode in backquotes in the text of an @throws tag.
 * - A link is followed only in the forms "as {@link X}" and "errors of {@link X}" (a link that does not mean "the
 *   same errors", such as {@link isProviderThrown}, is not; E-c of the 0.35.0 design). A link broken over two lines is
 *   read (E-a).
 * - The text of a tag ends at the next tag or at the end of the comment (the end mark is removed first, so a last
 *   @throws is read too).
 * Names: a function of a subpath is "addDays", "jp/holidayOn", "provider/withSubstituteDays",
 * "diagnose/diagnoseCalendar"; a method of an interface is "Calendar.adjust", "HolidayLookup.dateOf"; the
 * holidaysInYear of a provider of this library is "<file>#holidaysInYear" (the method of the object literal).
 */
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

/** The entry modules and the prefix of the names of their functions */
export const MODULES: Readonly<Record<string, string>> = {
  "src/index.ts": "",
  "src/jp/index.ts": "jp/",
  "src/provider/index.ts": "provider/",
  "src/diagnose/index.ts": "diagnose/",
};

/** The interfaces whose methods are read */
export const INTERFACES = ["Calendar", "Schedule", "HolidayLookup", "HolidayProvider"] as const;

/** The files whose object literals have the holidaysInYear of the providers of this library */
export const PROVIDER_FILES = [
  "src/jp/index.ts",
  "src/uk/rules.ts",
  "src/fr/rules.ts",
  "src/sg/index.ts",
] as const;

/**
 * The text of the @throws tags of a TSDoc comment, each tag joined into one line.
 * @param comment - The text of the comment ("/** ... *\/").
 * @returns The texts of the @throws tags (empty when there is none).
 */
export function throwsTexts(comment: string): string[] {
  const body = comment
    .replace(/^\/\*\*/, "")
    .replace(/\*\/\s*$/, "")
    .split("\n")
    .map((line) => line.replace(/^\s*\*\s?/, ""));
  const out: string[] = [];
  let current: string[] | undefined;
  for (const line of body) {
    const tag = /^\s*@(\w+)\s?(.*)$/.exec(line);
    if (tag) {
      if (current !== undefined) out.push(current.join(" "));
      current = tag[1] === "throws" ? [tag[2]!] : undefined;
      continue;
    }
    current?.push(line.trim());
  }
  if (current !== undefined) out.push(current.join(" "));
  return out.map((t) => t.replace(/\s+/g, " ").trim());
}

/**
 * The codes in backquotes of a text that are known codes.
 * @param text - The text of an @throws tag.
 * @param known - The values of KnownErrorCode.
 * @returns The codes, in the order they are written.
 */
export function codesIn(text: string, known: ReadonlySet<string>): string[] {
  return [...text.matchAll(/`([a-z-]+)`/g)].map((m) => m[1]!).filter((c) => known.has(c));
}

/**
 * The links of a text that mean "the same errors" ("as {@link X}", "errors of {@link X}").
 * @param text - The text of an @throws tag (on one line).
 * @returns The names linked.
 */
export function linksIn(text: string): string[] {
  return [...text.matchAll(/\b(?:as|errors of) \{@link\s+([\w.]+)\s*\}/gi)].map((m) => m[1]!);
}

/**
 * The values of KnownErrorCode (src/core/errors.ts).
 * @param errorsSource - The text of src/core/errors.ts.
 * @returns The codes.
 */
export function knownCodes(errorsSource: string): Set<string> {
  const text = errorsSource.replace(/\/\*\*[\s\S]*?\*\//g, "");
  const start = text.indexOf("export type KnownErrorCode =");
  const body = text.slice(start, text.indexOf(";", start));
  return new Set([...body.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!));
}

/** The documentation of a name: its @throws texts (undefined when it has no @throws) and its file */
export interface Doc {
  readonly throws: readonly string[] | undefined;
  readonly file: string;
}

const commentOf = (node: ts.Node, sf: ts.SourceFile): string => {
  const docs = (node as { jsDoc?: ts.JSDoc[] }).jsDoc;
  if (docs === undefined || docs.length === 0) return "";
  return docs.map((d) => sf.text.slice(d.getStart(sf), d.getEnd())).join("\n");
};

const docOf = (node: ts.Node, sf: ts.SourceFile, root: string): Doc => {
  const texts = throwsTexts(commentOf(node, sf));
  return {
    throws: texts.length > 0 ? texts : undefined,
    file: slashPath(relative(root, sf.fileName)),
  };
};

/**
 * A path with "/" as the separator and without a separator at the end. The file names of the TypeScript compiler
 * use "/" also on Windows, where a path from fileURLToPath or process.cwd() uses "\\": a root compared with them
 * must have the same separator (on Windows the methods of the interfaces were not read).
 * @param path - A path.
 * @returns The path with "/".
 */
export const slashPath = (path: string): string => path.replaceAll("\\", "/").replace(/\/+$/, "");

/**
 * Reads the documentation of the public functions, the methods of the interfaces and the holidaysInYear of the
 * providers of this library.
 * @param root - The root directory of the repository.
 * @returns name -> documentation.
 */
export function readDocs(directory: string): Map<string, Doc> {
  const root = slashPath(directory);
  const files = Object.keys(MODULES).map((f) => `${root}/${f}`);
  const program = ts.createProgram(files, {
    allowImportingTsExtensions: true,
    noEmit: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  const checker = program.getTypeChecker();
  const out = new Map<string, Doc>();
  for (const [file, prefix] of Object.entries(MODULES)) {
    const sf = program.getSourceFile(`${root}/${file}`)!;
    const moduleSymbol = checker.getSymbolAtLocation(sf)!;
    for (const exported of checker.getExportsOfModule(moduleSymbol)) {
      const symbol =
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const decl = symbol.declarations?.find((d) => ts.isFunctionDeclaration(d));
      if (decl === undefined) continue;
      out.set(prefix + exported.name, docOf(decl, decl.getSourceFile(), root));
    }
  }
  for (const sf of program.getSourceFiles()) {
    if (sf.isDeclarationFile || !sf.fileName.startsWith(`${root}/src/`)) continue;
    for (const statement of sf.statements) {
      if (!ts.isInterfaceDeclaration(statement)) continue;
      const owner = statement.name.text;
      if (!(INTERFACES as readonly string[]).includes(owner)) continue;
      for (const member of statement.members) {
        if (!ts.isMethodSignature(member) || !ts.isIdentifier(member.name)) continue;
        const name = `${owner}.${member.name.text}`;
        // Overloads: the first signature has the comment
        if (!out.has(name) || out.get(name)!.throws === undefined)
          out.set(name, docOf(member, sf, root));
      }
    }
  }
  for (const file of PROVIDER_FILES) {
    const sf =
      program.getSourceFile(`${root}/${file}`) ??
      ts.createSourceFile(
        file,
        readFileSync(`${root}/${file}`, "utf8"),
        ts.ScriptTarget.Latest,
        true,
      );
    const visit = (node: ts.Node): void => {
      if (
        ts.isMethodDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.name.text === "holidaysInYear"
      )
        out.set(`${file}#holidaysInYear`, docOf(node, sf, root));
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }
  return out;
}

/**
 * The codes a name lists, with the codes of the names it links to (and theirs).
 * @param docs - The documentation (readDocs).
 * @param name - A name.
 * @param known - The values of KnownErrorCode.
 * @returns The codes, and the links that do not resolve to a name with @throws.
 */
export function documentedCodes(
  docs: ReadonlyMap<string, Doc>,
  name: string,
  known: ReadonlySet<string>,
): { codes: Set<string>; unresolved: string[] } {
  const codes = new Set<string>();
  const unresolved: string[] = [];
  const seen = new Set<string>();
  const walk = (n: string, from: string): void => {
    if (seen.has(n)) return;
    seen.add(n);
    const doc = docs.get(`${prefixOf(from)}${n}`) ?? docs.get(n);
    if (doc?.throws === undefined) {
      if (n !== name) unresolved.push(`${from} -> ${n}`);
      return;
    }
    for (const text of doc.throws) {
      for (const c of codesIn(text, known)) codes.add(c);
      for (const link of linksIn(text)) walk(link, n);
    }
  };
  walk(name, name);
  return { codes, unresolved };
}

/** The prefix of a function name ("jp/" of "jp/holidayOn"): a link without a dot is first a function of the same subpath */
const prefixOf = (name: string): string => /^[a-z]+\//.exec(name)?.[0] ?? "";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.cwd();
  const known = knownCodes(readFileSync(`${root}/src/core/errors.ts`, "utf8"));
  const docs = readDocs(root);
  for (const [name, doc] of docs) {
    const { codes, unresolved } = documentedCodes(docs, name, known);
    const note = doc.throws === undefined ? " (no @throws)" : "";
    console.log(`${name} ${JSON.stringify([...codes])}${note} ${unresolved.join(", ")}`);
  }
}
