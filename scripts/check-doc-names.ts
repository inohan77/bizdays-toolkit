import "./strict-warnings.ts";
/**
 * Checks the names in the prose of the documents (docs/development-log.md, 0.32.10; RELEASING.md, "品質の確認"). Every
 * word in the form of a name (a letter, then letters, digits, "-" and "_"; 3 characters or more) inside a code span of
 * the prose (outside fenced code blocks) must be one of:
 *   - a published name: an identifier or a string literal type of the built type definitions (dist/**\/*.d.ts), which
 *     holds the exports, the option keys, the codes and the option values;
 *   - an ID, a holiday key or a holiday kind of a bundled provider (read from dist);
 *   - a name of the repository: a folder or file name of a file git tracks, a script of package.json, a job id or a
 *     word of a workflow, an identifier or a word of a string literal of the code (src, scripts, test);
 *   - a word of etc/doc-names.json, with the reason why it is not a published name.
 * A word of etc/doc-names.json that no document has fails too (the list does not keep words that are gone).
 * The documents are those of scripts/doc-check-parts.ts (for CHANGELOG.md and docs/development-log.md, the part
 * before the first version, [Unreleased] and the current version).
 *
 *   node scripts/check-doc-names.ts            ... check (needs pnpm build)
 *   node scripts/check-doc-names.ts --words    ... print every unknown word with the first place it appears
 * Outside a git work tree it prints a SKIP line and exits with 0 (the intended skip no-git; a failure in CI).
 * Exit code: 0 = pass, 1 = a word that is not known, a word of the list without a place or a list without reasons.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import {
  codeSpans,
  currentPart,
  HISTORY_DOCUMENTS,
  nameWords,
  proseLines,
  PROSE_DOCUMENTS,
} from "./doc-check-parts.ts";
import { inGitWorkTree } from "./git-work-tree.ts";
import { skipWhen } from "../test/support/skip.ts";

const LIST = "etc/doc-names.json";

/**
 * The names a document may write without the list: the published names (dist), the IDs, keys and kinds of the
 * bundled providers, and the names of the repository.
 * @returns The set of names.
 */
export async function knownNames(): Promise<Set<string>> {
  if (!existsSync("dist/index.d.ts"))
    throw new Error("dist/index.d.ts not found (run pnpm build first)");

  /** Every identifier and string literal of the type definitions */
  const known = new Set<string>();
  const walk = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory()
        ? walk(join(dir, e.name))
        : e.name.endsWith(".d.ts")
          ? [join(dir, e.name)]
          : [],
    );
  for (const file of walk("dist")) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) || ts.isStringLiteral(node)) known.add(node.text);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  /** IDs, keys and kinds of the bundled providers */
  type Provider = {
    id: string;
    supportedYears: { from: number; to: number };
    holidaysInYear: (y: number) => readonly { key?: string; kind: string }[];
  };
  const providers: Provider[] = [];
  for (const entry of ["jp", "uk", "sg", "fr"]) {
    const m = (await import(pathToFileURL(`dist/${entry}/index.js`).href)) as Record<
      string,
      unknown
    >;
    for (const v of Object.values(m))
      if (v && typeof v === "object" && "holidaysInYear" in v) providers.push(v as Provider);
  }
  for (const p of providers) {
    known.add(p.id);
    for (let y = p.supportedYears.from; y <= p.supportedYears.to; y++)
      for (const h of p.holidaysInYear(y)) {
        if (h.key) known.add(h.key);
        known.add(h.kind);
      }
  }

  /**
   * The names of the repository itself: the folders and the file names (without extension) of the files git tracks,
   * the script names of package.json (split at ":") and the job ids of the workflows. A document that names a file or
   * a script that does not exist fails as for an API name
   */
  const tracked = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    encoding: "utf8",
  })
    .split("\n")
    // A file deleted from the work tree but not yet from the index (an import before its commit) is not read
    .filter((path) => path !== "" && existsSync(path));
  for (const path of tracked)
    for (const part of path.split("/")) {
      known.add(part);
      known.add(part.replace(/(\.[A-Za-z0-9]+)+$/, ""));
    }
  // The identifiers and the string literals of the code of the repository (src, scripts, test) and the words of the
  // workflows: internal names that the records (decisions.md, RELEASING.md, the development log) write
  for (const path of tracked.filter((f) =>
    /^(src|scripts|test)\/.+\.(ts|mts|cts|mjs|cjs)$/.test(f),
  )) {
    const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest);
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) || ts.isPrivateIdentifier(node))
        known.add(node.text.replace(/^#/, ""));
      // The tests write wrong names on purpose (typos for the suggestions); only src and scripts give words
      else if (ts.isStringLiteralLike(node) && !path.startsWith("test/"))
        for (const w of node.text.match(/[A-Za-z0-9_-]+/g) ?? []) known.add(w);
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  for (const path of tracked.filter((f) => /^\.github\/.+\.ya?ml$/.test(f)))
    for (const w of readFileSync(path, "utf8").match(/[A-Za-z0-9_-]+/g) ?? []) known.add(w);
  const scripts = (
    JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> }
  ).scripts;
  for (const name of Object.keys(scripts)) for (const part of name.split(":")) known.add(part);
  for (const file of tracked.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f)))
    for (const m of readFileSync(file, "utf8").matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm))
      known.add(m[1]!);

  return known;
}

/**
 * The texts of the documents as checked.
 * @param read - Reads a file (the sweep of the acceptance passes changed texts).
 * @returns File → the text checked (the current part for the record documents).
 */
export function documentTexts(
  read: (file: string) => string = (f) => readFileSync(f, "utf8"),
): Map<string, string> {
  const version = (JSON.parse(readFileSync("package.json", "utf8")) as { version: string }).version;
  return new Map(
    PROSE_DOCUMENTS.map((file) => {
      const raw = read(file);
      return [file, HISTORY_DOCUMENTS.has(file) ? currentPart(raw, version) : raw];
    }),
  );
}

/**
 * The problems of the names of the documents.
 * @param texts - Result of {@link documentTexts}.
 * @param known - Result of {@link knownNames}.
 * @param listed - The words of etc/doc-names.json with their reasons.
 * @returns The problems, the count of names checked and the unknown words with their first place.
 */
export function namesProblems(
  texts: ReadonlyMap<string, string>,
  known: ReadonlySet<string>,
  listed: Readonly<Record<string, string>>,
): { problems: string[]; checked: number; places: Map<string, string> } {
  const problems: string[] = [];
  for (const [word, reason] of Object.entries(listed))
    if (typeof reason !== "string" || reason.trim() === "")
      problems.push(`${LIST}: "${word}" has no reason`);
  const places = new Map<string, string>();
  let checked = 0;
  for (const [file, text] of texts)
    for (const { line, text: l } of proseLines(text))
      for (const span of codeSpans(l))
        for (const word of nameWords(span)) {
          checked++;
          if (known.has(word)) continue;
          if (!places.has(word)) places.set(word, `${file}:${line}`);
        }
  for (const [w, at] of places)
    if (!(w in listed))
      problems.push(
        `${at}: \`${w}\` is not a published name, a provider's ID, key or kind, nor listed in ${LIST}`,
      );
  for (const w of Object.keys(listed))
    if (!places.has(w)) problems.push(`${LIST}: "${w}" does not appear in the documents any more`);
  return { problems, checked, places };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  // Outside a git work tree the names of the repository are not known, so the check is passed over (the intended
  // skip no-git; skipWhen fails in CI) instead of stopping with a stack trace or reporting every file name
  if (!inGitWorkTree()) {
    console.log(`SKIP doc names: ${skipWhen("no-git", true)}`);
    process.exit(0);
  }
  const known = await knownNames();
  const listed = (JSON.parse(readFileSync(LIST, "utf8")) as { words: Record<string, string> })
    .words;
  const { problems, checked, places } = namesProblems(documentTexts(), known, listed);
  if (process.argv.includes("--words")) {
    for (const [w, at] of places) if (!(w in listed)) console.log(`${w}\t${at}`);
    process.exit(0);
  }
  if (problems.length > 0) {
    for (const p of problems) console.error(`NG   ${p}`);
    console.error(`FAILED ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log(
    `OK   doc names: ${checked} names in ${PROSE_DOCUMENTS.length} files; ${places.size} words not published, all listed in ${LIST}`,
  );
}
