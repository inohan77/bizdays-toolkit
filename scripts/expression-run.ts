/**
 * The run of scripts/expression-inventory.ts, in the instrumented copy (it is copied there; it does not run in the
 * repository). Defines __s, runs every input of every public entry (test/support/public-calls.ts) and a sweep over
 * the places a correct input reads, and writes the counts to the file given as the argument.
 *   node scripts/expression-run.ts <out.json>
 */
import { writeFileSync } from "node:fs";

const hits: Record<string, number> = {};
let calls = 0;
let runs = 0;
let current: { isCallerObject(v: unknown): boolean } | undefined;
(globalThis as { __s?: unknown }).__s = (value: unknown, id: number): unknown => {
  calls++;
  hits[`passed ${id}`] = 1;
  if (current?.isCallerObject(value) === true) hits[String(id)] = (hits[String(id)] ?? 0) + 1;
  return value;
};

const { inputsOf, publicEntries } = await import("../test/support/public-calls.ts");
const { readCounter } = await import("../test/support/read-count.ts");
type Options = Parameters<typeof readCounter>[0];

/** An object of the caller whose conversions give "MY" (toJSON undefined, so a message writes it with toString) */
const callerValue = (): object => ({
  toString: () => "MY",
  valueOf() {
    return this;
  },
  toJSON: () => undefined,
});

/**
 * Runs a call with wrapped arguments.
 * @returns The places read (exact).
 */
function run(
  fn: (...a: unknown[]) => unknown,
  member: string,
  args: unknown[],
  receiver: ((wrap: <T>(v: T, p: string) => T) => object) | undefined,
  options: Options,
): string[] {
  const counter = readCounter(options);
  let call = fn;
  if (receiver !== undefined) {
    const self = receiver(counter.wrap) as Record<string, (...a: unknown[]) => unknown>;
    counter.reset();
    call = (...a) => self[member]!(...a);
  }
  const wrapped = args.map((a, i) => counter.wrap(a, `arg${i + 1}`));
  current = counter;
  runs++;
  try {
    call(...wrapped);
  } catch {
    // The errors are expected on the paths of the errors and in the sweep
  } finally {
    current = undefined;
  }
  return [...counter.places].filter(([, c]) => c.get > 0).map(([p]) => p);
}

const { entries } = publicEntries();
for (const entry of entries) {
  if (entry.deprecated) continue;
  for (const input of inputsOf(entry, 20)) {
    const places = run(entry.fn, entry.member, input.make(), input.receiver, { iterator: false });
    if (!input.correct) continue;
    for (const place of places)
      for (const after of [0, 1])
        run(entry.fn, entry.member, input.make(), input.receiver, {
          iterator: false,
          flip: { place, after, value: callerValue() },
        });
  }
}
writeFileSync(process.argv[2]!, JSON.stringify({ hits, calls, runs }));
