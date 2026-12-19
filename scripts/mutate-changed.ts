import "./strict-warnings.ts";
/**
 * The check of the changed lines (docs/development-log.md, 0.32.10; RELEASING.md, "品質の仕組みを足すとき" 8): every line of
 * src changed since a version is changed at one place at a time (scripts/mutate-parts.ts: 15 kinds of change on the
 * code, 2 on messages, 2 of item 11), and the unit tests of the folder of the file, the type check and the tests (pnpm test) are run
 * in that order until one fails. A change that none of them finds must be recorded in etc/mutation-survivors.json
 * with the input that was tried and its result (the result does not change); any other is a failure.
 *
 *   node scripts/mutate-changed.ts --base v0.32.9        ... the lines changed since the tag (the import of a release;
 *                                                          every line of a src file that git does not track yet too)
 *   node scripts/mutate-changed.ts --base v0.32.9 --list ... only print the sites
 *   node scripts/mutate-changed.ts --all --count         ... count the sites and the statements no change reaches in
 *                                                          the whole of src (item 11)
 *   --file <path> limits the run to one file of src; --kinds <kind>[,<kind>...] to some kinds of change (the names
 *   of scripts/mutate-parts.ts, such as "return undefined,swap two arguments"); --from <n> starts at the n-th site
 *   (to resume); --sites <file.json> to the sites listed in the file ([{ "file", "line", "pos", "from", "to" }]: the
 *   site of that line at the 0-based column pos, when given, whose text before and after the change are those).
 * The file is changed in place and written back after each site (also on SIGINT/SIGTERM); run it in a work tree that
 * nothing else uses at the same time. The writes are tried again on the transient errors of Windows
 * (scripts/file-retry.ts); when a file cannot be written back, the run stops with its name and exit code 1.
 * In a run of every change since a tag, each row of the table that is not among the changes of the run (a row added
 * for an earlier version) is checked on its own: its change is made on the line of src whose code is the row's text,
 * and the checks must all pass (otherwise the row is stale); a row whose line or change is not in src is stale too.
 * Exit code: 0 = every change is found or recorded, 1 = a change neither found nor recorded, a stale row of the table
 * (in a run of every change since a tag), or a file that could not be written back; 2 = wrong arguments.
 */

import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeFileRetrying } from "./file-retry.ts";
import {
  applySite,
  changedLines,
  codeLines,
  isUnreachedStatement,
  rowSites,
  sitesOf,
  withUntracked,
  type Site,
} from "./mutate-parts.ts";

const TABLE = "etc/mutation-survivors.json";
const args = process.argv.slice(2);
const value = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i < 0 ? undefined : args[i + 1];
};
const base = value("--base");
const ALL = args.includes("--all");
const COUNT = args.includes("--count");
const LIST = args.includes("--list");
const only = value("--file");
const kinds = value("--kinds")?.split(",");
const sitesFile = value("--sites");
const listed = sitesFile
  ? (JSON.parse(readFileSync(sitesFile, "utf8")) as {
      file: string;
      line: number;
      pos?: number;
      from: string;
      to: string;
    }[])
  : undefined;
const isListed = (file: string, site: Site): boolean =>
  listed === undefined ||
  listed.some(
    (l) =>
      l.file === file &&
      l.line === site.line &&
      (l.pos === undefined || l.pos === site.column) &&
      l.from.trim() === site.from.trim() &&
      l.to.trim() === site.to.trim(),
  );
const fromIndex = Number(value("--from") ?? "1");
if ((!base && !ALL) || (base && ALL)) {
  console.error(
    "usage: node scripts/mutate-changed.ts (--base <tag> | --all) [--count] [--list] [--file <src path>] [--kinds <kinds>] [--sites <file.json>] [--from <n>]",
  );
  process.exit(2);
}

/** One row of the table: a change that no check finds, and why the result does not change */
interface Survivor {
  readonly file: string;
  readonly text: string;
  readonly kind: string;
  readonly from: string;
  readonly reason: string;
}
const table = (JSON.parse(readFileSync(TABLE, "utf8")) as { rows: Survivor[] }).rows;
const keyOf = (file: string, text: string, kind: string, from: string): string =>
  JSON.stringify([file, text.trim(), kind, from]);
const recorded = new Map(table.map((r) => [keyOf(r.file, r.text, r.kind, r.from), r]));

/** The lines to change, per file */
const files = new Map<string, number[]>();
if (ALL) {
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : [],
    );
  for (const f of walk("src"))
    files.set(
      f,
      readFileSync(f, "utf8")
        .split("\n")
        .map((_, i) => i + 1),
    );
} else {
  const diff = execFileSync("git", ["diff", "-U0", "--end-of-options", base!, "--", "src"], {
    encoding: "utf8",
  });
  const untracked = execFileSync(
    "git",
    ["ls-files", "--others", "--exclude-standard", "--", "src"],
    {
      encoding: "utf8",
    },
  )
    .split("\n")
    .filter((f) => f !== "")
    .map((file) => ({ file, text: readFileSync(file, "utf8") }));
  for (const [f, lines] of withUntracked(changedLines(diff), untracked))
    if (f.endsWith(".ts")) files.set(f, lines);
}
if (only) for (const f of files.keys()) if (f !== only) files.delete(f);

interface Planned {
  readonly file: string;
  readonly site: Site;
  readonly text: string;
}
const planned: Planned[] = [];
let changed = 0;
let unreached = 0;
const unreachedLines: string[] = [];
for (const [file, lines] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
  const code = codeLines(readFileSync(file, "utf8"));
  for (const n of lines) {
    const c = code[n - 1];
    if (c === null || c === undefined || c.trim() === "") continue;
    changed++;
    const sites = sitesOf(c, n);
    if (sites.length === 0 && isUnreachedStatement(c)) {
      unreached++;
      unreachedLines.push(`${file}:${n}: ${c.trim()}`);
    }
    for (const site of sites)
      if ((kinds === undefined || kinds.includes(site.kind)) && isListed(file, site))
        planned.push({ file, site, text: c });
  }
}
console.log(
  `${ALL ? "src" : `changed since ${base}`}: ${changed} code lines in ${files.size} files, ${planned.length} changes, ${unreached} statements that no change reaches`,
);
if (COUNT) {
  for (const l of unreachedLines) console.log(`UNREACHED ${l}`);
  process.exit(0);
}
if (LIST) {
  planned.forEach((p, i) =>
    console.log(
      `${i + 1} ${p.file}:${p.site.line}:${p.site.column} ${p.site.kind}: ${p.site.from} -> ${p.site.to}`,
    ),
  );
  process.exit(0);
}

/**
 * The unit test files of the folder of a file of src (test/unit/<the same folders>/*.test.ts): the unit tests of a
 * function are not always in a file named after its module (describeValue of core/errors.ts is in small.test.ts)
 */
const unitTestsOf = (file: string): string[] => {
  const dir = join("test/unit", dirname(file).replace(/^src\/?/, ""));
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".test.ts"))
    .map((f) => join(dir, f));
};
const run = (command: string, argv: string[]): boolean =>
  spawnSync(command, argv, { stdio: "ignore", timeout: 900_000 }).status === 0;
const node = process.execPath;
const TEST = [node, "--import", "./scripts/strict-warnings.ts", "--test"];

let current: { file: string; text: string } | null = null;
/** Writes the changed file back; when that fails after the retries, stops the run with the file's name (exit 1) */
const restore = (): void => {
  if (!current) return;
  const { file, text } = current;
  try {
    writeFileRetrying(file, text);
  } catch (error) {
    console.error(
      `NG   could not write back ${file} (it is left changed; copy it back from the original): ${String(error)}`,
    );
    process.exit(1);
  }
  current = null;
};
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    restore();
    process.exit(130);
  });

/**
 * Makes one change on a file, runs the checks until one fails, and writes the file back.
 * @param file - The file of src.
 * @param site - The change.
 * @returns Whether a check failed (the change is found).
 */
const checksFail = (file: string, site: Site): boolean => {
  const original = readFileSync(file, "utf8");
  const lines = original.split("\n");
  lines[site.line - 1] = applySite(lines[site.line - 1]!, site);
  current = { file, text: original };
  try {
    writeFileRetrying(file, lines.join("\n"));
    const units = unitTestsOf(file);
    return (
      (units.length > 0 && !run(TEST[0]!, [...TEST.slice(1), ...units])) ||
      !run(node, ["node_modules/typescript/bin/tsc", "--noEmit"]) ||
      !run(TEST[0]!, [...TEST.slice(1), "test/*.test.ts"])
    );
  } finally {
    restore();
  }
};

const started = Date.now();
let found = 0;
let survivorsRecorded = 0;
const unrecorded: string[] = [];
const used = new Set<string>();
for (let i = fromIndex - 1; i < planned.length; i++) {
  const { file, site, text } = planned[i]!;
  const failed = checksFail(file, site);
  const where = `${file}:${site.line}:${site.column} ${site.kind}: ${site.from} -> ${site.to}`;
  if (failed) {
    found++;
    console.log(`${i + 1}/${planned.length} found    ${where}`);
    continue;
  }
  const key = keyOf(file, text, site.kind, site.from);
  if (recorded.has(key)) {
    used.add(key);
    survivorsRecorded++;
    console.log(`${i + 1}/${planned.length} recorded ${where}`);
  } else {
    unrecorded.push(where);
    console.log(`${i + 1}/${planned.length} NOT FOUND ${where}`);
  }
}
const minutes = ((Date.now() - started) / 60_000).toFixed(1);
console.log(
  `changes ${planned.length - (fromIndex - 1)}: found ${found}, not found and recorded ${survivorsRecorded}, not found and not recorded ${unrecorded.length} (${minutes} min)`,
);
// The rows of the table are judged only in a run of every change since a tag (a run limited by --file, --kinds,
// --sites or --from does not see every row). A row used above is a change no check finds. Any other row (a row of an
// earlier version, whose line is not changed since the tag) is checked on its own: its change is made where the
// row's text is in src, and no check may fail
const whole = base !== undefined && !only && !kinds && !listed && fromIndex === 1;
const stale: string[] = [];
if (whole)
  for (const r of table) {
    if (used.has(keyOf(r.file, r.text, r.kind, r.from))) continue;
    const name = `the row ${r.file} ${r.kind} ${r.from} of "${r.text}"`;
    if (!existsSync(r.file)) {
      stale.push(`${name}: the file is not in src`);
      continue;
    }
    const { lines, sites } = rowSites(codeLines(readFileSync(r.file, "utf8")), r);
    if (lines.length === 0) {
      stale.push(`${name}: no line of the file has this text`);
      continue;
    }
    if (sites.length === 0) {
      stale.push(`${name}: the line ${lines.join(", ")} has no such change`);
      continue;
    }
    const finding = sites.filter((s) => checksFail(r.file, s));
    const where = sites.map((s) => `${r.file}:${s.line}:${s.column}`).join(", ");
    if (finding.length > 0) stale.push(`${name}: a check finds the change at ${where}`);
    else console.log(`verified ${name} at ${where}: no check fails (a row of an earlier version)`);
  }
if (unrecorded.length > 0 || stale.length > 0) {
  for (const u of unrecorded)
    console.error(`NG   ${u} is found by no check and is not in ${TABLE}`);
  for (const s of stale) console.error(`NG   ${TABLE}: ${s} (a stale row)`);
  process.exit(1);
}
console.log(`OK   every change of the lines is found or recorded in ${TABLE}`);
