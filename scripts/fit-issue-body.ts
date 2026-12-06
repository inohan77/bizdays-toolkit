/**
 * Fits the reports of the holiday data checks to the limit of an issue body (item 8 of the hardening of the second
 * security audit; design of 0.33.3, T-2). For each report file given: none (the check matched, so no report was
 * written) does nothing; otherwise the whole report is written to the job log and the file is replaced by
 * fitIssueBody (scripts/verify-parts.ts) of it.
 *
 * The limit is 60,000 bytes: GitHub refuses a body over 65,536 characters, and the bytes of UTF-8 are never fewer
 * than the characters, so 60,000 bytes leave room for the date line that a later run compares without.
 *
 * The report quotes fetched text, and the lines of the code block of an ERROR report can start with "::" (a
 * workflow command such as "::error::"). The log copy is therefore written between "::stop-commands::<token>" and
 * "::<token>::" with a token made at random for each file, so no line of the report is read as a command.
 *
 *   node scripts/fit-issue-body.ts <report.md>...
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fitIssueBody } from "./verify-parts.ts";

const LIMIT = 60_000;

for (const file of process.argv.slice(2)) {
  if (!existsSync(file)) continue;
  const text = readFileSync(file, "utf8");
  const token = randomUUID();
  process.stdout.write(
    `The whole report ${file}:\n::stop-commands::${token}\n${text}\n::${token}::\n`,
  );
  writeFileSync(file, fitIssueBody(text, LIMIT));
}
