/**
 * Parts of the checks of the names and numbers in the prose of the documents (scripts/check-doc-names.ts,
 * scripts/check-doc-numbers.ts; RELEASING.md, "品質の確認"). Pure functions on texts, tested by
 * test/tools/doc-check-parts.test.ts.
 */

/** The documents whose prose is checked: the documents for users and, from 0.32.10, the records (item 10) */
export const PROSE_DOCUMENTS: readonly string[] = [
  "README.md",
  "docs/README.ja.md",
  "docs/guide.md",
  "docs/guide.ja.md",
  "docs/providers.md",
  "docs/providers.ja.md",
  "docs/decisions.md",
  "docs/migration.md",
  "RELEASING.md",
  "CHANGELOG.md",
  "docs/development-log.md",
];

/**
 * The documents that keep the record of every version: only the part before the first version section, the section
 * [Unreleased] and the section of the current version are checked (the older sections write the names and values of
 * their time, as the version series check of scripts/check-claims.ts treats them).
 */
export const HISTORY_DOCUMENTS: ReadonlySet<string> = new Set([
  "CHANGELOG.md",
  "docs/development-log.md",
]);

/** One line of prose */
export interface ProseLine {
  /** 1-based line number in the file */
  readonly line: number;
  readonly text: string;
}

/**
 * The part of a record document that is checked.
 * @param text - CHANGELOG.md or docs/development-log.md.
 * @param version - The current version (package.json).
 * @returns The text with the lines of the other version sections replaced by empty lines (line numbers kept).
 */
export function currentPart(text: string, version: string): string {
  let keep = true;
  return text
    .split("\n")
    .map((l) => {
      const m = /^## \[([^\]]+)\]/.exec(l);
      if (m) keep = m[1] === "Unreleased" || m[1] === version;
      return keep ? l : "";
    })
    .join("\n");
}

/**
 * The lines outside fenced code blocks (``` and ~~~).
 * @param text - Markdown.
 * @returns The lines, with their numbers.
 */
export function proseLines(text: string): ProseLine[] {
  const out: ProseLine[] = [];
  let fence: string | null = null;
  text.split("\n").forEach((t, i) => {
    const m = /^\s*(```+|~~~+)/.exec(t);
    if (m) {
      if (fence === null) fence = m[1]![0]!;
      else if (m[1]![0] === fence) fence = null;
      return;
    }
    if (fence === null) out.push({ line: i + 1, text: t });
  });
  return out;
}

/**
 * The inline code spans of a line (`x` and ``x``).
 * @param line - One line of prose.
 * @returns The contents of the spans, in order.
 */
export function codeSpans(line: string): string[] {
  const out: string[] = [];
  const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
  for (let m = re.exec(line); m; m = re.exec(line)) out.push(m[2]!.trim());
  return out;
}

/**
 * The words in the form of a name in a code span: the runs of letters, digits, "-" and "_" that start with a letter
 * and have 3 characters or more (a run that starts with a digit, such as "2nd-january" or "2026-01-05T10", is no
 * word).
 * @param span - The contents of a code span.
 * @returns The words, in order (a "-" or "_" at the end is dropped).
 */
export function nameWords(span: string): string[] {
  return (span.match(/[A-Za-z0-9_-]+/g) ?? [])
    .map((w) => w.replace(/[-_]+$/, ""))
    .filter((w) => /^[A-Za-z]/.test(w) && w.length >= 3);
}

/** One number in the prose */
export interface ProseNumber {
  readonly line: number;
  /** The number as written ("3,660", "0.32.10", "1955") */
  readonly text: string;
  /** The value (digits only for versions and dates are kept in `text`) */
  readonly value: number;
  /** The text around it, to find the same number again after the document is edited elsewhere */
  readonly context: string;
}

/**
 * The numbers of the prose outside code spans: runs of digits with "," as thousands separators and one "." for a
 * fraction; a version ("0.32.10") is one number; a date ("2026-11-29") or a time ("14:00") is one number each part
 * of which would be a number, written as one.
 * @param line - One line of prose.
 * @param lineNumber - Its number.
 * @returns The numbers in order.
 */
export function proseNumbers(line: string, lineNumber: number): ProseNumber[] {
  const bare = line.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, (s) => " ".repeat(s.length));
  // Links: the target of [text](target) is not prose
  const plain = bare.replace(/\]\([^)]*\)/g, (s) => " ".repeat(s.length));
  const out: ProseNumber[] = [];
  const re =
    /(?<![\w.,\-:])(\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}(?::\d{2})?|\d+\.\d+\.\d+(?:-[\w.]+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)(?!\.?\w)/g;
  for (let m = re.exec(plain); m; m = re.exec(plain)) {
    const text = m[1]!;
    const value = /^\d[\d,]*(\.\d+)?$/.test(text) ? Number(text.replaceAll(",", "")) : Number.NaN;
    const from = Math.max(0, m.index - 20);
    const to = Math.min(plain.length, m.index + text.length + 20);
    out.push({
      line: lineNumber,
      text,
      value,
      context: `${plain.slice(from, m.index)}⟨${text}⟩${plain.slice(m.index + text.length, to)}`
        .replace(/\s+/g, " ")
        .trim(),
    });
  }
  return out;
}
