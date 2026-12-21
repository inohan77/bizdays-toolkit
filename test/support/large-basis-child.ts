// The child process of test/large-inputs.test.ts: the diagnostics of a schedule whose counting basis has `n` recurring
// rules, run with a small stack (--stack-size) so that a list spread into the arguments of a call overflows it with
// fewer rules than the 150,000 of the audit (the fourth security audit, finding 4). Prints "ok <issues>" or the name of
// what was thrown.
//   node --stack-size=120 test/support/large-basis-child.ts <file URL of src> <n>
const [src, size] = process.argv.slice(2) as [string, string];
const { createCalendar } = (await import(`${src}/index.ts`)) as typeof import("../../src/index.ts");
const { diagnoseSchedule } = (await import(
  `${src}/diagnose/index.ts`
)) as typeof import("../../src/diagnose/index.ts");
const basis = createCalendar({
  closedRecurringRules: Array.from({ length: Number(size) }, (_, i) => ({
    dayOfMonth: 1 + (i % 28),
    months: [1 + (i % 12)],
  })),
} as never);
try {
  const issues = diagnoseSchedule({
    weekdayValues: ["F", "W", "W", "W", "W", "W", "F"],
    recurringRules: [{ businessDayOfMonth: 1, calendar: basis, value: "X" }],
  });
  console.log(`ok ${issues.length}`);
} catch (error) {
  console.log(error instanceof Error ? error.name : String(error));
}
