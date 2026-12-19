/**
 * Prints the lines of the latest commits to the GOV.UK data for the report of the data watch (docs/development-log.md,
 * 0.33.4): reads the JSON that `gh api` saved and writes commitLines (scripts/verify-parts.ts) of it, one line each.
 * Until 0.33.3 a jq expression of gh made these lines; the expression ran in gh's own jq, which no test here
 * could run, and a commit without a message stopped it.
 *
 *   node scripts/commit-lines.ts <commits.json>
 *
 * Exits with 1 (and prints nothing on stdout) when the file cannot be read, is not JSON, or is not an array: the
 * workflow then writes its own line instead. The reason goes to stderr as one line made by reportLine.
 */
import { readFileSync } from "node:fs";
import { commitLines, reportLine } from "./verify-parts.ts";

const [file] = process.argv.slice(2);
if (file === undefined) {
  console.error("usage: node scripts/commit-lines.ts <commits.json>");
  process.exit(2);
}
let lines: string[];
try {
  lines = commitLines(JSON.parse(readFileSync(file, "utf8")));
} catch (e) {
  // The message of JSON.parse quotes the input, line breaks included: one escaped line, so no line of it is read as
  // a workflow command such as "::error::" (the same as the holiday data checks)
  console.error(
    `could not make the commit lines: ${reportLine(e instanceof Error ? e.message : String(e))}`,
  );
  process.exit(1);
}
for (const line of lines) console.log(line);
