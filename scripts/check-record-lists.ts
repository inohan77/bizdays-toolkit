import "./strict-warnings.ts";
/**
 * Checks that the record lists of the inspection tools only get shorter (RELEASING.md, "品質の確認"): a row whose key is not in the list of the base fails. The base is origin/main (the branch an
 * import goes into) when git can read it, otherwise the latest release tag. A list the base does not have is new and
 * passes (the tool that writes it was added by this change). A list the base has and the tree does not fails: a list
 * keeps its file when it has no rows, so a missing file is not "every row was removed".
 * Adding a row means a new place the library reads twice, a new gap of @throws, ...: it is written with its reason
 * (the reason of the row), and this check is then passed by the maintainer's decision (it fails until the base has
 * the row).
 *
 *   node scripts/check-record-lists.ts [--base <git ref>]
 * Exit code: 0 = pass (or skipped without git), 1 = a row was added, a list was removed or the base cannot be read.
 */

import { execFileSync } from "node:child_process";
import { gitEnv } from "./git-work-tree.ts";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { skipWhen } from "../test/support/skip.ts";

type Row = Record<string, unknown>;

/** The lists and the key of a row of each */
export const LISTS: Readonly<Record<string, (row: Row) => string>> = {
  "etc/read-twice.json": (r) => `${String(r["entry"])} ${String(r["place"])}`,
  "etc/input-forms.json": (r) =>
    `${String(r["entry"])} ${String(r["level"])} ${String(r["key"])} ${String(r["form"])}`,
  "etc/throws-gaps.json": (r) => `${String(r["entry"])} ${String(r["code"])}`,
  "etc/expressions.json": (r) => `${String(r["function"])} ${String(r["expression"])}`,
  "etc/doc-number-forms.json": (r) =>
    `${String(r["file"])} ${String(r["at"])} ${String(r["problem"])}`,
};

/**
 * The rows of a list in a text (the array "rows"; for etc/input-forms.json, "mismatches").
 * @param text - The JSON text of a list.
 * @returns The rows.
 */
export function rowsOf(text: string): Row[] {
  const v = JSON.parse(text) as { rows?: Row[]; mismatches?: Row[] };
  return v.rows ?? v.mismatches ?? [];
}

/**
 * The keys of the rows of a list that are not in the list of the base.
 * @param now - The rows now.
 * @param base - The rows of the base.
 * @param keyOf - The key of a row.
 * @returns The added keys.
 */
export function addedKeys(
  now: readonly Row[],
  base: readonly Row[],
  keyOf: (row: Row) => string,
): string[] {
  const before = new Set(base.map(keyOf));
  return now.map(keyOf).filter((k) => !before.has(k));
}

/** Runs git and returns its output, or undefined when it fails */
export type Git = (args: readonly string[]) => string | undefined;

const git: Git = (args) => {
  try {
    // In a fixed environment (scripts/git-work-tree.ts: without GIT_DIR and the other variables that move the
    // repository; 0.36.0)
    return execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      env: gitEnv(),
    });
  } catch {
    return undefined;
  }
};

/**
 * The text of a list at the base: "new" when the base does not have the file (a list added since the base), and
 * "unreadable" when git cannot list or read it (a base that does not exist, a shallow clone without the commit, a
 * broken repository). An unreadable base fails: passing would compare with nothing.
 * @param file - The list.
 * @param base - The git ref of the base.
 * @param run - Runs git.
 * @returns The text, "new" or "unreadable".
 */
export function baseText(
  file: string,
  base: string,
  run: Git = git,
): string | "new" | "unreadable" {
  // The ref goes after --end-of-options, so that a base that starts with "-" is not an option of git (0.36.0)
  const listed = run(["ls-tree", "--name-only", "--end-of-options", base, "--", file]);
  if (listed === undefined) return "unreadable";
  if (listed.trim() === "") return "new";
  return run(["show", "--end-of-options", `${base}:${file}`]) ?? "unreadable";
}

/**
 * Compares each list of {@link LISTS} with the list at the base.
 * @param base - The git ref of the base (for the messages).
 * @param nowText - The text of a list in the tree, or undefined when it has no file.
 * @param baseOf - The text of a list at the base ({@link baseText}).
 * @returns The problems, and the numbers of rows of each list.
 */
export function compareLists(
  base: string,
  nowText: (file: string) => string | undefined,
  baseOf: (file: string) => string | "new" | "unreadable",
): { problems: string[]; counts: string[] } {
  const problems: string[] = [];
  const counts: string[] = [];
  for (const [file, keyOf] of Object.entries(LISTS)) {
    const before = baseOf(file);
    if (before === "unreadable") {
      problems.push(`${file}: the list at ${base} cannot be read (git ls-tree or git show failed)`);
      continue;
    }
    const text = nowText(file);
    if (text === undefined) {
      if (before === "new") counts.push(`${file} absent`);
      else
        problems.push(
          `${file}: the list is in ${base} and not in the tree (a list with no rows keeps its file)`,
        );
      continue;
    }
    const now = rowsOf(text);
    if (before === "new") {
      counts.push(`${file} ${now.length} (new since ${base})`);
      continue;
    }
    const baseRows = rowsOf(before);
    counts.push(`${file} ${baseRows.length} -> ${now.length}`);
    for (const key of addedKeys(now, baseRows, keyOf))
      problems.push(`${file}: a row added since ${base}: ${key}`);
  }
  return { problems, counts };
}

function main(): number {
  const at = process.argv.indexOf("--base");
  let base = at >= 0 ? process.argv[at + 1] : undefined;
  if (base === undefined) {
    if (git(["rev-parse", "--verify", "--quiet", "origin/main^{commit}"]) !== undefined)
      base = "origin/main";
    else base = git(["describe", "--tags", "--abbrev=0"])?.trim() || undefined;
  }
  if (base === undefined) {
    console.log(`SKIP record lists: ${skipWhen("no-base-for-record-lists", true)}`);
    return 0;
  }
  const from = base;
  const { problems, counts } = compareLists(
    from,
    (file) => (existsSync(file) ? readFileSync(file, "utf8") : undefined),
    (file) => baseText(file, from),
  );
  for (const p of problems) console.error(`NG   ${p}`);
  if (problems.length > 0) return 1;
  console.log(`OK   record lists only get shorter (base ${base}): ${counts.join(", ")}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
