// The rules of the record lists of the inspection tools (etc/read-twice.json, etc/input-forms.json,
// etc/throws-gaps.json, etc/expressions.json, etc/doc-number-forms.json;
// RELEASING.md, "品質の確認").
// Every row has the mark of its cause and whether 0.35.0 removes it; a row that stays after 0.35.0 has a reason.
// That a list only gets shorter is checked by scripts/check-record-lists.ts against the main branch.

/**
 * The marks of a cause, the causes of 0.34.2 that 0.35.0 removed (docs/development-log.md, 0.35.0): R1 (no input
 * boundary: the values were read at each stage), R2 (whether a key is written was seen differently at each stage),
 * R4 (the known keys were not in one table), R6 (the library read the old names), P1 (a value read again only to
 * check it), K-h(6) (the migration functions read an element twice), L-1 (the length of an array), A-2 (a code
 * missing in @throws; docs/development-log.md, 0.35.0), K-g (a row of the table of numbers of the documents whose form does
 * not fit its kind), 設計どおり (by design) and 範囲の外 (out of the scope of 0.35.0)
 */
export const CAUSES = [
  "R1",
  "R2",
  "R4",
  "R6",
  "P1",
  "K-h(6)",
  "L-1",
  "A-2",
  "K-g",
  "設計どおり",
  "範囲の外",
] as const;
export type Cause = (typeof CAUSES)[number];

/** The common fields of a row: the cause, what 0.35.0 does with it, and the reason of a row that stays */
export interface Marked {
  readonly cause: Cause;
  /** "remove": 0.35.0 removes the row. "keep": the row stays (with a reason) */
  readonly in035: "remove" | "keep";
  readonly reason?: string;
}

/**
 * The problems of the marks of the rows of a list.
 * @param list - The name of the list (for the messages).
 * @param rows - The rows.
 * @param keyOf - The key of a row (for the messages; rows with the same key are a problem too).
 * @returns The problems (empty when every row is marked).
 */
export function markProblems<
  T extends { readonly cause?: string; readonly in035?: string; readonly reason?: string },
>(list: string, rows: readonly T[], keyOf: (row: T) => string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = keyOf(row);
    if (seen.has(key)) problems.push(`${list}: the row ${key} is written twice`);
    seen.add(key);
    if (row.cause === undefined || !(CAUSES as readonly string[]).includes(row.cause))
      problems.push(`${list}: the row ${key} has no known cause (${String(row.cause)})`);
    if (row.in035 !== "remove" && row.in035 !== "keep")
      problems.push(`${list}: the row ${key} does not say whether 0.35.0 removes it`);
    const keeps = row.in035 === "keep" || row.cause === "設計どおり" || row.cause === "範囲の外";
    if (keeps && (row.reason === undefined || row.reason.trim() === ""))
      problems.push(`${list}: the row ${key} stays after 0.35.0 without a reason`);
    if (row.in035 === "remove" && (row.cause === "設計どおり" || row.cause === "範囲の外"))
      problems.push(`${list}: the row ${key} is marked ${row.cause} and removed in 0.35.0`);
  }
  return problems;
}

/**
 * The difference between what a check observed and what its list records, by key.
 * @param observed - The keys observed, with the text that must equal the recorded one.
 * @param recorded - The keys of the list, with their text.
 * @returns Rows observed but not recorded (new), recorded but not observed (stale), and recorded differently.
 */
export function listDifference(
  observed: ReadonlyMap<string, string>,
  recorded: ReadonlyMap<string, string>,
): { added: string[]; stale: string[]; changed: string[] } {
  const added: string[] = [];
  const stale: string[] = [];
  const changed: string[] = [];
  for (const [key, text] of observed) {
    const r = recorded.get(key);
    if (r === undefined) added.push(`${key} (${text})`);
    else if (r !== text) changed.push(`${key}: recorded ${r}, observed ${text}`);
  }
  for (const [key, text] of recorded) if (!observed.has(key)) stale.push(`${key} (${text})`);
  return { added, stale, changed };
}
