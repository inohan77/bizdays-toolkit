/**
 * Parts of the check of the changed lines (scripts/mutate-changed.ts; docs/development-log.md, 0.32.10; RELEASING.md,
 * "品質の仕組みを足すとき" 8): the lines of src changed since a version, and the one-place changes (mutations) made on
 * them. Pure functions on texts, tested by test/tools/mutate-parts.test.ts.
 */

/** One change at one place of a line */
export interface Site {
  /** 1-based line number */
  readonly line: number;
  /** 0-based column */
  readonly column: number;
  readonly from: string;
  readonly to: string;
  /** The kind of change (the name of the operator) */
  readonly kind: string;
}

/**
 * The operators that replace one text with another (12): comparisons, logic, the constants 1 and the booleans.
 */
export const REPLACEMENTS: readonly (readonly [string, string])[] = [
  [" === ", " !== "],
  [" !== ", " === "],
  [" <= ", " < "],
  [" >= ", " > "],
  [" < ", " <= "],
  [" > ", " >= "],
  [" && ", " || "],
  [" || ", " && "],
  [" + 1", " + 0"],
  [" - 1", " - 0"],
  ["true", "false"],
  ["false", "true"],
];

/**
 * The lines of a file that the changes look at: not in a comment, not an import, not a type-only declaration.
 * @param text - The source.
 * @returns For each line (index = line - 1) the code of the line without a trailing `// comment`, or null.
 */
export function codeLines(text: string): (string | null)[] {
  let inComment = false;
  return text.split("\n").map((l) => {
    const t = l.trim();
    if (inComment) {
      if (t.includes("*/")) inComment = false;
      return null;
    }
    if (t.startsWith("/*")) {
      if (!t.includes("*/")) inComment = true;
      return null;
    }
    if (
      t === "" ||
      t.startsWith("*") ||
      t.startsWith("//") ||
      t.startsWith("import") ||
      t.startsWith("export type") ||
      t.startsWith("type ") ||
      t.startsWith("interface") ||
      t.startsWith("export interface")
    )
      return null;
    return l.split(" // ")[0]!;
  });
}

/**
 * Whether a column of a line is inside a string literal (single, double or back quotes of the line).
 * @param code - The code of the line.
 * @param column - 0-based.
 * @returns true when an opened quote is not closed before the column.
 */
export function inString(code: string, column: number): boolean {
  let q: string | null = null;
  for (let i = 0; i < column; i++) {
    const ch = code[i]!;
    if (q) {
      if (ch === "\\") i++;
      else if (ch === q) q = null;
    } else if (ch === '"' || ch === "'" || ch === "`") q = ch;
  }
  return q !== null;
}

/**
 * Functions whose result does not depend on the order of their first two arguments: swapping them changes nothing
 * (read in src: Math.min and Math.max, Object.is; gcd and lcm; sameValue and sameValueIn compare two values by
 * content in the same way both ways; sameSkip compares two sets of weekdays; periodsOverlap compares two effective
 * periods both ways; sameTimeZone compares two names with === and Temporal's equals, both symmetric). In 0.32.10 the
 * swap of the two arguments of these calls was the change no check found at the 12 places of src/core/diagnose.ts
 * and the 1 place of src/core/schedule.ts where they are called with two names.
 */
export const SYMMETRIC: ReadonlySet<string> = new Set([
  "Math.min",
  "Math.max",
  "Object.is",
  "gcd",
  "lcm",
  "sameValue",
  "sameValueIn",
  "sameSkip",
  "periodsOverlap",
  "sameTimeZone",
]);

/**
 * The changes of one line: the 12 replacements, "!" removed, an integer + 1, a statement removed (15 kinds); a
 * returned expression replaced by undefined, two arguments of a call swapped (2 kinds of item 11; not for the
 * functions of {@link SYMMETRIC}); in a string
 * literal, one letter changed and an interpolated value replaced by "?" (the 2 kinds of the messages).
 * @param code - The code of the line (from {@link codeLines}).
 * @param line - Its 1-based number.
 * @returns The sites, in column order.
 */
export function sitesOf(code: string, line: number): Site[] {
  const out: Site[] = [];
  const add = (column: number, from: string, to: string, kind: string): void => {
    out.push({ line, column, from, to, kind });
  };
  for (const [a, b] of REPLACEMENTS)
    for (let i = code.indexOf(a); i >= 0; i = code.indexOf(a, i + 1)) {
      if (inString(code, i)) continue;
      if (
        (a === "true" || a === "false") &&
        (/\w$/.test(code.slice(0, i)) || /^\w/.test(code.slice(i + a.length)))
      )
        continue;
      add(i, a, b, `${a.trim()} -> ${b.trim()}`);
    }
  for (const m of code.matchAll(/(?<![\w)\]!])!(?=[\w(])/g))
    if (!inString(code, m.index)) add(m.index, "!", "", "remove !");
  for (const m of code.matchAll(/(?<![\w.$])\d+(?![\w.])/g))
    if (!inString(code, m.index)) add(m.index, m[0], String(Number(m[0]) + 1), "integer + 1");
  const t = code.trim();
  const indent = code.length - code.trimStart().length;
  if (/^(continue|break|return);$/.test(t) || /^[A-Za-z_][\w.]*(\?\.)?[\w.]*\(.*\);$/.test(t))
    add(indent, t, ";", "remove the statement");
  const ret = /^return (.+);$/.exec(t);
  if (ret && ret[1] !== "undefined" && !/^(true|false|null)$/.test(ret[1]!))
    add(indent, t, "return undefined as never;", "return undefined");
  const call = /^(.*?\b[A-Za-z_$][\w$.]*)\(([A-Za-z_$][\w$.]*), ([A-Za-z_$][\w$.]*)(\)|, )/.exec(
    code,
  );
  if (
    call &&
    !inString(code, call[1]!.length) &&
    !SYMMETRIC.has(/[A-Za-z_$][\w$.]*$/.exec(call[1]!)![0])
  ) {
    const at = call[1]!.length + 1;
    const from = `${call[2]}, ${call[3]}`;
    add(at, from, `${call[3]}, ${call[2]}`, "swap two arguments");
  }
  // In string literals: a letter changed, an interpolation replaced
  for (const m of code.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    const body = m[2]!;
    if (!/[A-Za-z]{2,} [A-Za-z]/.test(body)) continue;
    const start = m.index + 1;
    const letter = /[A-Za-z]/.exec(body.replace(/\$\{[^}]*\}/g, (s) => " ".repeat(s.length)));
    if (letter)
      add(start + letter.index, letter[0], letter[0] === "z" ? "y" : "z", "message: letter");
    if (m[1] === "`")
      for (const v of body.matchAll(/\$\{[^}]*\}/g))
        add(start + v.index, v[0], '${"?"}', "message: value");
  }
  return out.sort((x, y) => x.column - y.column);
}

/**
 * Applies a site to a line.
 * @param code - The full line.
 * @param site - The site.
 * @returns The changed line.
 */
export function applySite(code: string, site: Site): string {
  if (code.slice(site.column, site.column + site.from.length) !== site.from)
    throw new Error(`the site does not match the line: ${site.from} at ${site.column}`);
  return code.slice(0, site.column) + site.to + code.slice(site.column + site.from.length);
}

/**
 * The lines of each file that a unified diff (git diff -U0) adds or changes.
 * @param diff - The output of git diff -U0.
 * @returns File → the 1-based line numbers in the new version.
 */
export function changedLines(diff: string): Map<string, number[]> {
  const out = new Map<string, number[]>();
  let file: string | null = null;
  for (const l of diff.split("\n")) {
    const f = /^\+\+\+ b\/(.+)$/.exec(l);
    if (f) {
      file = f[1]!;
      continue;
    }
    if (l.startsWith("+++ /dev/null")) {
      file = null;
      continue;
    }
    const h = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(l);
    if (h && file) {
      const from = Number(h[1]);
      const n = h[2] === undefined ? 1 : Number(h[2]);
      const list = out.get(file) ?? [];
      for (let i = 0; i < n; i++) list.push(from + i);
      out.set(file, list);
    }
  }
  return out;
}

/**
 * Adds the files that git does not track yet (git ls-files --others) to the lines a diff changes: every line of such a
 * file is new, and git diff does not show the file (an import that has not been committed yet adds src files this way).
 * @param changed - The lines a diff changes ({@link changedLines}).
 * @param untracked - The files that git does not track, with their text.
 * @returns A new map: the lines of `changed`, and every line of each untracked file.
 */
export function withUntracked(
  changed: ReadonlyMap<string, readonly number[]>,
  untracked: readonly { readonly file: string; readonly text: string }[],
): Map<string, number[]> {
  const out = new Map([...changed].map(([f, lines]) => [f, [...lines]]));
  for (const { file, text } of untracked)
    out.set(
      file,
      text.split("\n").map((_, i) => i + 1),
    );
  return out;
}

/**
 * Whether a line is a statement that no change of {@link sitesOf} reaches, other than the head of a function, a
 * parameter, a type or the opening of a declaration (item 11).
 * @param code - The code of the line.
 * @returns true for such a line.
 */
export function isUnreachedStatement(code: string): boolean {
  const t = code.trim();
  if (sitesOf(code, 1).length > 0) return false;
  if (/^[{}()[\];,]+$/.test(t)) return false;
  if (
    /^(export )?(async )?function\b|^(export )?(const|let) \w+ = (\(|async|<)|=>\s*\{?$|^\w+\??: /.test(
      t,
    )
  )
    return false;
  if (
    /^(export )?(class|enum|namespace|declare)\b|^(readonly |private |public |protected )/.test(t)
  )
    return false;
  if (/^[\w$.]+,?$/.test(t) || /^\.\.\.\w+,?$/.test(t)) return false;
  // Structure: try / catch / else, the closing of a call or a block, an object or array opened at the end
  if (
    /^(\}\s*)?(try|catch|else|finally|do)\b.*\{$|^\}?\s*\)|^(return|const \w+ =|let \w+ =) [[{(]$|^\)[^;]*\{$/.test(
      t,
    )
  )
    return false;
  // A string literal alone (an argument or an item written on its own line)
  if (/^(["'`]).*\1,?$/.test(t)) return false;
  return true;
}

/** The part of a row of etc/mutation-survivors.json that names its change */
export interface SurvivorRow {
  /** The code of the line (trimmed when compared) */
  readonly text: string;
  /** The kind of change ({@link Site.kind}) */
  readonly kind: string;
  /** The text the change replaces ({@link Site.from}) */
  readonly from: string;
}

/**
 * The changes a row of etc/mutation-survivors.json names, found on the lines of a file wherever they are (not only on
 * the lines changed since a version: a row added for one version is checked again in the imports after it).
 * @param code - The code lines of the file (from {@link codeLines}).
 * @param row - The row.
 * @returns lines: the 1-based numbers of the lines whose code is the row's text; sites: the sites of those lines of
 *   the row's kind that replace the row's text.
 */
export function rowSites(
  code: readonly (string | null)[],
  row: SurvivorRow,
): { lines: number[]; sites: Site[] } {
  const lines: number[] = [];
  const sites: Site[] = [];
  code.forEach((c, i) => {
    if (c === null || c.trim() !== row.text.trim()) return;
    lines.push(i + 1);
    for (const s of sitesOf(c, i + 1))
      if (s.kind === row.kind && s.from === row.from) sites.push(s);
  });
  return { lines, sites };
}
