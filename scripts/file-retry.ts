/**
 * Writing a file of the work tree with retries (0.32.10 import: on Windows a write that a tool makes to put a file
 * back failed once with "UNKNOWN: unknown error, open", and scripts/mutate-changed.ts stopped with src/core/diagnose.ts
 * left changed; the same error came in the import of 0.32.5). Only the error codes that a scanner or an indexer
 * holding the file gives are tried again, a fixed number of times with a wait between; any other error, and the
 * last error when every try failed, is thrown as it is.
 */

import { writeFileSync } from "node:fs";

/** The error codes of a write that may succeed when tried again (a scanner or indexer holds the file on Windows) */
export const TRANSIENT_WRITE_CODES: ReadonlySet<string> = new Set([
  "UNKNOWN",
  "EBUSY",
  "EPERM",
  "EACCES",
]);

/** The number of tries of {@link writeFileRetrying} (the first try included) */
export const WRITE_ATTEMPTS = 10;
/** The wait between two tries of {@link writeFileRetrying}, in milliseconds */
export const WRITE_WAIT_MS = 300;

/** Options of {@link writeFileRetrying} (the defaults are for use; tests pass their own write and sleep) */
export interface WriteRetryOptions {
  /** The number of tries, the first included (default {@link WRITE_ATTEMPTS}) */
  readonly attempts?: number;
  /** The wait between two tries in milliseconds (default {@link WRITE_WAIT_MS}) */
  readonly waitMs?: number;
  /** The write that is tried (default writeFileSync) */
  readonly write?: (path: string, data: string) => void;
  /** Waits the given milliseconds without returning to the event loop (default: Atomics.wait) */
  readonly sleep?: (ms: number) => void;
}

/**
 * Blocks the thread for the given time (the callers are synchronous: they restore a file in a finally block).
 * @param ms - The milliseconds to wait.
 */
export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Whether an error thrown by a write is one that may go away when the write is tried again.
 * @param error - The error thrown by the write.
 * @returns True when the error has a code of {@link TRANSIENT_WRITE_CODES}.
 */
export function isTransientWriteError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === "string" && TRANSIENT_WRITE_CODES.has(code);
}

/**
 * Writes a file, trying again after a wait when the write fails with a transient error.
 * @param path - The file to write.
 * @param data - The text to write (UTF-8).
 * @param options - The number of tries, the wait, and the write and sleep to use.
 * @returns Nothing; throws the error of the write when it is not transient or when every try failed.
 */
export function writeFileRetrying(
  path: string,
  data: string,
  options: WriteRetryOptions = {},
): void {
  const attempts = options.attempts ?? WRITE_ATTEMPTS;
  const waitMs = options.waitMs ?? WRITE_WAIT_MS;
  const write = options.write ?? ((p: string, d: string) => writeFileSync(p, d));
  const sleep = options.sleep ?? sleepSync;
  if (!Number.isInteger(attempts) || attempts < 1)
    throw new RangeError(`attempts must be an integer of 1 or more: ${attempts}`);
  for (let attempt = 1; ; attempt++) {
    try {
      write(path, data);
      return;
    } catch (error) {
      if (!isTransientWriteError(error) || attempt >= attempts) throw error;
      sleep(waitMs);
    }
  }
}
