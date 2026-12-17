import "./strict-warnings.ts";
/**
 * Checks that the record lists of the inspection tools only get shorter (rule 2 of chapter 4 of the design of the
 * inspection tools): a row whose key is not in the list of the base fails. The base is origin/main (the branch an
 * import goes into) when git can read it, otherwise the latest release tag. A list the base does not have is new and
 * passes (the tool that writes it was added by this change).
 * Adding a row means a new place the library reads twice, a new gap of @throws, ...: it is written with its reason
 * in the design document, and this check is then passed by the maintainer's decision (it fails until the base has
 * the row).
 *
 *   node scripts/check-record-lists.ts [--base <git ref>]
 * Exit code: 0 = pass (or skipped without git), 1 = a row was added.
 */

import { execFileSync } from "node:child_process";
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

function git(args: readonly string[]): string | undefined {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return undefined;
  }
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
    console.log(`SKIP record lists: ${skipWhen("no-release-tag", true)}`);
    return 0;
  }
  const problems: string[] = [];
  const counts: string[] = [];
  for (const [file, keyOf] of Object.entries(LISTS)) {
    if (!existsSync(file)) continue;
    const now = rowsOf(readFileSync(file, "utf8"));
    const before = git(["show", `${base}:${file}`]);
    if (before === undefined) {
      counts.push(`${file} ${now.length} (new since ${base})`);
      continue;
    }
    const baseRows = rowsOf(before);
    counts.push(`${file} ${baseRows.length} -> ${now.length}`);
    for (const key of addedKeys(now, baseRows, keyOf))
      problems.push(`${file}: a row added since ${base}: ${key}`);
  }
  for (const p of problems) console.error(`NG   ${p}`);
  if (problems.length > 0) return 1;
  console.log(`OK   record lists only get shorter (base ${base}): ${counts.join(", ")}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main();
