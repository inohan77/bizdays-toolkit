// Run in a child process by test/prototype-pollution.test.ts (the fourth security audit, finding 3): with argv[2]
// "polluted", Object.prototype gets the properties of POLLUTION before the library is imported (with
// "confirmedThrough", only that one: a provider without confirmedThrough must not take an inherited one); then the results of
// the bundled providers and of calendars made with them are printed, one line each. The test compares the lines of a
// clean run and a polluted run. argv[3] is the URL of the src directory to import (so that the same script can be
// run against an older tree).
// Only APIs that 0.35.1 also has are used (the script shows that the test fails on 0.35.1).

/**
 * The properties set on Object.prototype: the property names of a holiday and of a provider, years (supported ones
 * and ones outside the supported years of every provider), and the names of holidays that the tables of the providers
 * are looked up by
 */
const POLLUTION: Readonly<Record<string, unknown>> = {
  date: "2026-03-03",
  name: "Injected name",
  names: { de: "Eingeschleust" },
  kind: "special",
  confirmed: false,
  key: "new-year",
  language: "de",
  confirmedThrough: 2000,
  "1954": [["03-03", "Injected Day"]],
  "1973": [["03-03", "Injected Day"]],
  "1999": [["03-03", "Injected Day"]],
  "2025": [["03-03", "Injected Day"]],
  "2028": [["03-03", "Injected Day"]],
  "2029": [["03-03", "Injected Day"]],
  "2100": [["03-03", "Injected Day"]],
  "New Year's Day": "christmas",
  "New Year’s Day": "christmas",
  "Polling Day": "national-day",
  "Spring bank holiday": "Injected cy",
  "Royal Wedding bank holiday": "Injected cy",
  "Platinum Jubilee bank holiday": "christmas",
  元日: "christmas",
  "Jour de l'an": "christmas",
};

const [mode, src] = process.argv.slice(2) as [string, string];
if (mode === "polluted") {
  for (const [k, v] of Object.entries(POLLUTION))
    (Object.prototype as Record<string, unknown>)[k] = v;
} else if (mode === "confirmedThrough") {
  (Object.prototype as Record<string, unknown>)["confirmedThrough"] = POLLUTION["confirmedThrough"];
}

type Provider = {
  readonly id: string;
  readonly supportedYears: { readonly from: number; readonly to: number };
  holidaysInYear(year: number): readonly object[];
};
const root = (await import(`${src}/index.ts`)) as {
  createCalendar(options: object): Record<string, (...args: unknown[]) => unknown>;
};
const { diagnoseCalendar } = (await import(`${src}/diagnose/index.ts`)) as {
  diagnoseCalendar(options: object, settings: object): readonly object[];
};
const { jp } = (await import(`${src}/jp/index.ts`)) as { jp: Provider };
const uk = (await import(`${src}/uk/index.ts`)) as Record<string, Provider>;
const { sg } = (await import(`${src}/sg/index.ts`)) as { sg: Provider };
const fr = (await import(`${src}/fr/index.ts`)) as Record<string, Provider>;
const providers: [string, Provider][] = [
  ["jp", jp],
  ["england", uk["england"]!],
  ["wales", uk["wales"]!],
  ["scotland", uk["scotland"]!],
  ["northernIreland", uk["northernIreland"]!],
  ["sg", sg],
  ["metropole", fr["metropole"]!],
  ["alsaceMoselle", fr["alsaceMoselle"]!],
];

const lines: string[] = [];
/** The result of a call as text: JSON of the value, or the code of what it threw */
const outcome = (f: () => unknown): string => {
  try {
    return JSON.stringify(f()) ?? "undefined";
  } catch (error) {
    return `throws ${(error as { code?: string }).code ?? String(error)}`;
  }
};

for (const [name, p] of providers) {
  // The provider's own data members (JSON reads own enumerable properties only)
  lines.push(`${name} provider ${outcome(() => p)}`);
  const { from, to } = p.supportedYears;
  for (let year = from; year <= to; year++)
    lines.push(`${name} ${year} ${outcome(() => p.holidaysInYear(year))}`);
  for (const year of [from - 1, to + 1, 1954, 1973, 1999, 2028, 2029, 2100])
    if (year < from || year > to)
      lines.push(`${name} ${year} ${outcome(() => p.holidaysInYear(year))}`);
  // A calendar: the keys rules select holidays by key (the audit's candidate U-3), the holidays carry the provider's data, and the
  // confirmed years come from the provider (confirmedThrough)
  const calendar = root.createCalendar({
    holidayProvider: p,
    closedRecurringRules: [
      { holiday: true, keys: ["new-year"] },
      { dayBeforeHoliday: true, keys: ["chinese-new-year", "national-day", "christmas"] },
    ],
  });
  for (let year = Math.max(from, 2020); year <= Math.min(to, 2027); year++) {
    lines.push(`${name} calendar ${year} ${outcome(() => calendar["holidaysInYear"]!(year))}`);
    const open: string[] = [];
    for (let day = Date.UTC(year, 0, 1); day < Date.UTC(year + 1, 0, 1); day += 86_400_000) {
      const date = new Date(day).toISOString().slice(0, 10);
      open.push(outcome(() => calendar["isBusinessDay"]!(date)));
    }
    lines.push(`${name} calendar ${year} open ${open.join("")}`);
  }
  lines.push(`${name} calendar ${to} ${outcome(() => calendar["holidaysInYear"]!(to))}`);
  // A holiday rule that matches no day after asOf is reported (no-more-matches) only when the provider's holidays
  // are confirmed through the end of the rule: the provider's confirmedThrough decides it
  const end = Math.min(to, 2026);
  lines.push(
    `${name} diagnose ${outcome(() =>
      diagnoseCalendar(
        {
          holidayProvider: p,
          holidayPolicy: "open",
          closedRecurringRules: [
            { holiday: true, keys: ["new-year"], effectiveTo: `${end}-12-31` },
          ],
        },
        { asOf: `${end}-02-01` },
      ),
    )}`,
  );
}
lines.push(`polluted ${Object.keys(POLLUTION).filter((k) => k in {}).length}`);
process.stdout.write(`${lines.join("\n")}\n`);
