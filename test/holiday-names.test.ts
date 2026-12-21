/**
 * The names of every holiday of the bundled providers in every supported year (name and names), against the table
 * test/fixtures/holiday-names.json, in the form of the holidays (name in the provider's language; names: the other
 * languages, with English in names.en when the provider's language is not English; decisions.md #24)
 * (docs/development-log.md, 0.32.10: the messages and names users get are compared in full). 0.36.0 moved the table
 * from the form of 0.35 (nameEn) with a tool that moved only the form: moved back, the table was the same. The table was written from the providers. The official data in the repository have no English names of
 * Japan and France (the Cabinet Office CSV has the dates and Japanese names; data.gouv.fr the French names), so
 * the table is the expected list for them; the names of the United Kingdom, Singapore and France are also compared
 * with the official data in test/uk-govuk.test.ts, test/uk-2000-2011.test.ts, test/sg-datagovsg.test.ts and
 * test/fr-datagouv.test.ts. A change
 * of a name is a change of this table, read as a diff.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Holiday, HolidayProvider } from "../src/index.ts";
import { jp } from "../src/jp/index.ts";
import { england, northernIreland, scotland, wales } from "../src/uk/index.ts";
import { sg } from "../src/sg/index.ts";
import { alsaceMoselle, metropole } from "../src/fr/index.ts";

interface Named {
  readonly key: string;
  readonly kind: string;
  readonly name: string;
  /** The names in other languages (Holiday.names), when the holiday has them */
  readonly names?: Readonly<Record<string, string>>;
  readonly from?: number;
  readonly to?: number;
}
interface Special {
  readonly date: string;
  readonly kind: string;
  readonly name: string;
  readonly names?: Readonly<Record<string, string>>;
}
// The same names in other languages (undefined when neither has them)
const sameNames = (a?: Readonly<Record<string, string>>, b?: Readonly<Record<string, string>>) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const table = JSON.parse(
  readFileSync(new URL("./fixtures/holiday-names.json", import.meta.url), "utf8"),
) as Record<string, { named: Named[]; special: Special[] }>;

const PROVIDERS: readonly HolidayProvider<string>[] = [
  jp,
  england,
  wales,
  scotland,
  northernIreland,
  sg,
  metropole,
  alsaceMoselle,
];

test("祝日の名前: 同梱の提供元の対応年のすべての祝日の name・names が、表（test/fixtures/holiday-names.json）のとおり", () => {
  for (const p of PROVIDERS) {
    const entry = table[p.id];
    assert.ok(entry, p.id);
    const usedNamed = new Set<Named>();
    const usedSpecial = new Set<Special>();
    const wrong: string[] = [];
    for (let y = p.supportedYears.from; y <= p.supportedYears.to; y++)
      for (const h of p.holidaysInYear(y) as readonly Holiday<string>[]) {
        // A provider in English has no names.en: its English name is name
        if (p.language === "en" && h.names?.en !== undefined) wrong.push(`${h.date} names.en`);
        if (h.key === undefined) {
          const s = entry.special.find((e) => e.date === h.date);
          if (!s || s.kind !== h.kind || s.name !== h.name || !sameNames(s.names, h.names))
            wrong.push(`${h.date} ${h.kind} ${h.name}`);
          else usedSpecial.add(s);
          continue;
        }
        const candidates = entry.named.filter(
          (e) =>
            e.key === h.key &&
            e.kind === h.kind &&
            (e.from === undefined || (e.from <= y && y <= e.to!)),
        );
        const hit = candidates.find((e) => e.name === h.name && sameNames(e.names, h.names));
        if (!hit) wrong.push(`${h.date} ${h.key} ${h.kind} ${h.name}`);
        else usedNamed.add(hit);
      }
    assert.deepEqual(wrong.slice(0, 5), [], p.id);
    // Every row of the table is used: a row that no holiday has is a mistake of the table
    assert.deepEqual(
      entry.named.filter((e) => !usedNamed.has(e)).map((e) => `${e.key} ${e.kind} ${e.name}`),
      [],
      p.id,
    );
    assert.deepEqual(
      entry.special.filter((e) => !usedSpecial.has(e)).map((e) => e.date),
      [],
      p.id,
    );
  }
  assert.deepEqual(Object.keys(table).sort(), PROVIDERS.map((p) => p.id).sort());
});
