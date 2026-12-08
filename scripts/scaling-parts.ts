/**
 * Parts of the check of how the time grows with the size of the input (scripts/check-scaling.ts; design of 0.33.3,
 * T-4), tested by test/tools/scaling-parts.test.ts.
 */

/** One shape of input measured at two sizes */
export interface ScalingResult {
  readonly name: string;
  /** Milliseconds per run at the smaller size */
  readonly small: number;
  /** Milliseconds per run at the larger size */
  readonly large: number;
  /** A shape known to grow faster than linearly: its ratio is reported, never a failure */
  readonly known: boolean;
}

/** The verdict of one shape */
export interface ScalingVerdict {
  readonly name: string;
  readonly ratio: number;
  /** "ok", "too fast a growth" (fails the check), or "known" (reported only) */
  readonly verdict: "ok" | "fail" | "known";
  /** The ratio of the first measurement, when the shape was measured again (see confirmedVerdicts) */
  readonly first?: number;
}

/**
 * The verdicts of the shapes.
 * @param results - The measured shapes.
 * @param threshold - The largest ratio (larger time / smaller time) that passes.
 * @returns One verdict per shape, in the given order.
 */
export function scalingVerdicts(
  results: readonly ScalingResult[],
  threshold: number,
): ScalingVerdict[] {
  return results.map(({ name, small, large, known }) => {
    const ratio = large / small;
    return { name, ratio, verdict: known ? "known" : ratio > threshold ? "fail" : "ok" };
  });
}

/**
 * The verdicts with each failure measured once more: a shape fails only when both measurements are over the
 * threshold. A shape whose time grows with the square of the size is over it every time, while the noise of a
 * runner that makes one ratio jump rarely comes twice in a row (0.33.3: the largest ratio of the fixed shapes was
 * 6.3 against the threshold of 8 on the implementer's machine).
 * @param verdicts - The verdicts of the first measurement (scalingVerdicts).
 * @param again - Measures the shape at the given index again.
 * @param threshold - The largest ratio that passes.
 * @returns The verdicts; a shape measured again has the ratio of the second measurement and the first one.
 */
export function confirmedVerdicts(
  verdicts: readonly ScalingVerdict[],
  again: (index: number) => ScalingResult,
  threshold: number,
): ScalingVerdict[] {
  return verdicts.map((v, i) =>
    v.verdict === "fail" ? { ...scalingVerdicts([again(i)], threshold)[0]!, first: v.ratio } : v,
  );
}

/**
 * The time per run of a function, repeated until the runs take at least `total` milliseconds together (one run of
 * the fixed code can be far below that, and a short measurement makes the ratio jump), the smallest of `samples`
 * such measurements after one warm-up run.
 * @param run - The measured function.
 * @param now - The clock in milliseconds.
 * @param total - The least milliseconds of one measurement.
 * @param samples - The number of measurements.
 * @returns Milliseconds per run.
 */
export function timePerRun(
  run: () => unknown,
  now: () => number,
  total = 200,
  samples = 3,
): number {
  run();
  let best = Infinity;
  for (let s = 0; s < samples; s++) {
    let runs = 0;
    const start = now();
    let elapsed = 0;
    while (elapsed < total) {
      run();
      runs++;
      elapsed = now() - start;
    }
    best = Math.min(best, elapsed / runs);
  }
  return best;
}

/**
 * The directory of `--package <dir>` in the arguments of scripts/check-scaling.ts. Until 0.33.3 a `--package`
 * without a value measured the source without a word (item 9 of the hardening of the third security audit; design
 * of 0.33.4, T-4).
 * @param args - The arguments after the script.
 * @returns The directory, or undefined when there is no `--package`.
 * @throws {Error} When `--package` has no value, its value starts with "--", it is given twice, or an argument is
 *   not known.
 */
export function packageArgument(args: readonly string[]): string | undefined {
  let dir: string | undefined;
  for (let i = 0; i < args.length; i++) {
    if (args[i] !== "--package") throw new Error(`unknown argument: ${args[i]}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error("--package needs a directory");
    if (dir !== undefined) throw new Error("--package is given twice");
    dir = value;
    i++;
  }
  return dir;
}
