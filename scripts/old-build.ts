/**
 * Runs the tests and checks of the work tree against the built files of another version: with this file loaded,
 * every import of an entry module of src (src/index.ts and src/<name>/index.ts, the public API) is resolved to
 * the same entry of dist of the package in OLD_PACKAGE. Internal modules of src stay those of the work tree.
 *
 * Usage (the package is an unpacked published package, or a built work tree of another version):
 *   OLD_PACKAGE=<dir> node --import ./scripts/old-build.ts --test "test/*.test.ts"
 *   OLD_PACKAGE=<dir> node --import ./scripts/old-build.ts scripts/promise-inventory.ts
 *
 * What it is for: before writing what earlier versions did (CHANGELOG, docs/decisions.md), the checks added for
 * a fix are run against the published versions, and the sentence is written from what failed (the quality
 * checks of RELEASING.md, "When adding a quality check", 1).
 * Limits: a test that passes an object made by the old build to an internal function of the work tree compares
 * two versions of the internals and may fail for that reason alone (read the failure before counting it).
 * When no import was resolved to the old package in the whole run (the process and the test files it starts), the
 * run fails with exit code 1: the tests would otherwise have run against the work tree and passed for that reason
 * (0.32.10).
 */
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { registerHooks } from "node:module";
import { isAbsolute, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const old = process.env["OLD_PACKAGE"];
if (old === undefined || !existsSync(join(old, "dist", "index.js"))) {
  console.error("OLD_PACKAGE must name a directory that holds dist/index.js");
  process.exit(2);
}
// Compared with path.relative: on Windows it ignores the case of the drive letter, which may differ between
// process.cwd() and fileURLToPath (startsWith would then send every import to the src of the work tree)
const srcRoot = join(process.cwd(), "src");
const ENTRY = /^(?:[a-z]+[/\\])?index\.ts$/;

// The imports resolved to the old package are counted in a file shared with the processes started by this one
// (the test files of --test inherit the environment); the first process creates it and checks it at its exit
const COUNT = "OLD_BUILD_RESOLVED_FILE";
if (process.env[COUNT] === undefined) {
  const dir = mkdtempSync(join(tmpdir(), "old-build-"));
  const file = join(dir, "resolved");
  appendFileSync(file, "");
  process.env[COUNT] = file;
  process.on("exit", () => {
    const resolvedCount = readFileSync(file, "utf8").length;
    rmSync(dir, { recursive: true, force: true });
    if (resolvedCount === 0) {
      console.error(
        `old-build: no import of an entry module of src was resolved to ${old}; the run did not use the old package`,
      );
      process.exitCode = 1;
    }
  });
}
const resolvedFile = process.env[COUNT]!;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context);
    if (!resolved.url.startsWith("file:")) return resolved;
    const path = fileURLToPath(resolved.url);
    const rel = relative(srcRoot, path);
    if (rel.startsWith("..") || isAbsolute(rel) || !ENTRY.test(rel)) return resolved;
    const target = join(old, "dist", rel.replace(/\.ts$/, ".js"));
    if (!existsSync(target)) throw new Error(`not in the old package: ${target}`);
    appendFileSync(resolvedFile, "x");
    return { ...resolved, url: pathToFileURL(target).href };
  },
});
