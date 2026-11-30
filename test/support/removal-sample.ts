/**
 * The sample of the random removal tests (test/removal.test.ts and test/removal-basis.test.ts). pnpm check checks
 * 1 in REMOVAL_SAMPLE_EVERY of their trials (the options of every trial are still built, so the random sequence
 * does not change); REMOVAL_FULL=1 checks every trial (the diagnose-consistency job of CI). Until 0.32.10 pnpm check
 * ran every trial; the sample was made after 0.32.10 to make room in the time limit of pnpm check (RELEASING.md).
 */

import { flagEnv } from "./env.ts";

/** Every trial is checked (REMOVAL_FULL=1; a value other than "1" and "0" throws) */
export const REMOVAL_FULL = flagEnv("REMOVAL_FULL");
/** Without REMOVAL_FULL, only trials whose number divided by this leaves 0 are checked */
export const REMOVAL_SAMPLE_EVERY = 3;

/**
 * Whether a trial is checked.
 * @param trial - The 0-based number of the trial.
 * @param kept - Trials checked in the sample too (the trials that found a change of src/core/diagnose.ts that the smaller sample alone did not find, in the measurement after 0.32.10 (docs/development-log.md)).
 * @returns True in the full set, for every REMOVAL_SAMPLE_EVERY-th trial and for the kept trials.
 */
export const removalChecked = (trial: number, kept: ReadonlySet<number> = new Set()): boolean =>
  REMOVAL_FULL || trial % REMOVAL_SAMPLE_EVERY === 0 || kept.has(trial);

/** The words for the test names and the output: "全件" or "3 件に 1 件と決めた試行" */
export const removalSampleText = REMOVAL_FULL
  ? "全件"
  : `${REMOVAL_SAMPLE_EVERY} 件に 1 件と決めた試行`;
