/**
 * Parts shared by the holiday data checks (scripts/verify-govuk.ts, verify-datagovsg.ts, verify-cao.ts and
 * verify-datagouv.ts). Those scripts fetch official data over the network when run and are not run by pnpm check,
 * so the pieces that handle the fetched text are here and checked by test/tools/verify-parts.test.ts. The rule is
 * item 6 of the section of RELEASING.md on adding a quality mechanism.
 */

/**
 * Text for one line of a report section (inside a fenced code block of the issue body, and on stderr). Names and
 * messages come from the fetched data, so a line break, another control character or a backtick in them is
 * written as a \uXXXX escape: the text stays on one line, cannot close the code block (a fence needs backticks at
 * the start of a line), and cannot start a line of its own on stderr (such as a workflow command "::error::").
 * Format characters (Unicode category Cf: the bidirectional controls, zero-width characters, the byte order mark)
 * and spaces other than U+0020 (category Zs: the no-break space, the ideographic space) are escaped too: they cannot
 * break the line, but they can reorder or hide the text around them, and a character that looks like another can be
 * the cause of a difference the report shows (docs/development-log.md, 0.33.4).
 * @param text - A line made from fetched data.
 * @returns The text with control characters (U+0000-U+001F, U+007F-U+009F), U+2028, U+2029, format characters
 *   (category Cf), spaces other than U+0020 (category Zs) and "`" escaped. A character outside the BMP is escaped
 *   as its two UTF-16 code units.
 */
export function reportLine(text: string): string {
  let out = "";
  for (const c of text) {
    const code = c.charCodeAt(0);
    const escaped =
      code < 0x20 ||
      (code >= 0x7f && code <= 0x9f) ||
      code === 0x2028 ||
      code === 0x2029 ||
      c === "`" ||
      FORMAT.test(c) ||
      (c !== " " && SPACE.test(c));
    out += escaped ? escapeUnits(c) : c;
  }
  return out;
}

const FORMAT = /^\p{Cf}$/u;
const SPACE = /^\p{Zs}$/u;

/** Each UTF-16 code unit of the character as \uXXXX */
function escapeUnits(c: string): string {
  let out = "";
  for (let i = 0; i < c.length; i++) out += `\\u${c.charCodeAt(i).toString(16).padStart(4, "0")}`;
  return out;
}

/**
 * The lines the data watch adds to the GOV.UK report for the latest commits to the data in alphagov/frontend (the
 * JSON of the GitHub API "list commits"; docs/development-log.md, 0.33.4). The subject of a commit is text written outside
 * this repository, so it is put in an inline code span after {@link reportLine}: it cannot end the span, start a
 * line, or be read as Markdown. Until 0.33.3 the workflow made these lines with a jq expression of gh, which a
 * missing message stopped.
 * @param commits - The parsed JSON of the API.
 * @returns One line per commit: "- <date> [<short SHA>](<URL>) `<subject>`". A field that is missing or not a
 *   string is empty (a commit without a message has an empty subject).
 * @throws {TypeError} When the JSON is not an array (the API answered something else).
 */
export function commitLines(commits: unknown): string[] {
  if (!Array.isArray(commits)) throw new TypeError("the commits are not an array");
  const text = (v: unknown): string => (typeof v === "string" ? v : "");
  return commits.map((c: unknown) => {
    const o = (c ?? {}) as Record<string, unknown>;
    const commit = (o["commit"] ?? {}) as Record<string, unknown>;
    const committer = (commit["committer"] ?? {}) as Record<string, unknown>;
    const date = reportLine(text(committer["date"]).slice(0, 10));
    const sha = reportLine(text(o["sha"]).slice(0, 8));
    const url = reportLine(text(o["html_url"]).replace(/[()\s]/g, ""));
    const subject = reportLine(text(commit["message"]).split("\n")[0]!);
    return `- ${date} [${sha}](${url}) \`${subject}\``;
  });
}

/**
 * The lines of an error message for the fenced code block of an ERROR report: each line of the message by
 * {@link reportLine} (a message can quote fetched text).
 * @param message - The message of the error that stopped the check.
 * @returns One report line per line of the message (CRLF and LF both split).
 */
export function reportLines(message: string): string[] {
  return message.split(/\r?\n/).map(reportLine);
}

/** The form of a dataset id of data.gov.sg ("d_" and lowercase hexadecimal digits) */
const DATASET_ID = /^d_[0-9a-f]+$/;

/**
 * The dataset ids of the data.gov.sg collection metadata, checked before they become part of a URL.
 * @param value - The childDatasets value of the collection metadata (unknown JSON).
 * @returns The ids, in the given order.
 * @throws Error when the value is not a non-empty array, or an element is not a string of the form "d_" and
 *   lowercase hexadecimal digits (the message shows the element as JSON, so it stays on one line).
 */
export function datasetIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error("No datasets in collection 691");
  return value.map((id: unknown) => {
    if (typeof id !== "string" || !DATASET_ID.test(id)) {
      throw new Error(
        `Unexpected dataset id in collection 691: ${JSON.stringify(id) ?? String(id)}`,
      );
    }
    return id;
  });
}

/**
 * The issue body of a report, cut to fit the limit of the body of an issue. GitHub refuses a body over 65,536
 * characters, and a refused create or edit loses the differences of that run; the bytes of UTF-8 are counted, which
 * is never less than the characters however GitHub counts them (UTF-16 units or code points), so a body within the
 * limit in bytes is within it in characters too.
 * @param text - The report (Markdown; its fenced code blocks start and end with lines that start with three
 *   backticks, the only lines that do: the lines inside are made by {@link reportLine}).
 * @param limit - The most bytes of UTF-8 of the result.
 * @returns The text itself when within the limit. Otherwise the lines before the first line that does not fit (a
 *   line longer than the limit cuts everything from it on, so the result can be the note alone), a line that
 *   closes a code block left open, and a note with the size of the whole report, all within the limit. The same
 *   text gives the same result.
 */
export function fitIssueBody(text: string, limit: number): string {
  const bytes = (s: string) => Buffer.byteLength(s, "utf8");
  const total = bytes(text);
  if (total <= limit) return text;
  const note = `(The report of ${total} bytes was cut to fit the issue; the whole report is in the job log.)\n`;
  const fence = "```\n";
  // Room for the lines: the limit less the note and a closing fence (kept back even when no block is open)
  const room = limit - bytes(note) - bytes(fence);
  let kept = "";
  let used = 0;
  let open = false;
  for (const line of text.split("\n")) {
    used += bytes(line) + 1;
    if (used > room) break;
    kept += `${line}\n`;
    if (line.startsWith("```")) open = !open;
  }
  return `${kept}${open ? fence : ""}${note}`;
}
