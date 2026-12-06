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
 * @param text - A line made from fetched data.
 * @returns The text with control characters (U+0000-U+001F, U+007F-U+009F), U+2028, U+2029 and "`" escaped.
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
      c === "`";
    out += escaped ? `\\u${code.toString(16).padStart(4, "0")}` : c;
  }
  return out;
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
