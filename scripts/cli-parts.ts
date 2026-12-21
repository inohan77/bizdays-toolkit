/**
 * Parts of the command-line tools: reading the arguments strictly, and listing the first lines of a long list with
 * how many were left out (0.36.0).
 *
 * The arguments of bench.ts, data-compare.ts, result-compare.ts and check-scaling.ts are read by
 * {@link optionArguments}: an argument that is not a known option, an option without a value and an option given
 * twice are errors (until 0.35.1 the first three tools ignored an unknown argument and took the next argument as the
 * value even when it was another option, so that a mistyped option could silently compare or measure something else;
 * the fourth security audit, its proposal 12, not a vulnerability).
 * The comparison tools list at most a number of lines; {@link firstOf} adds a line with the count of the lines left out
 * (until 0.35.1 two lists of result-compare.ts were cut at 100 lines without saying so).
 */

/**
 * Reads options of the form `--name value`.
 * @param args - The arguments (process.argv.slice(2)).
 * @param names - The known options, each taking one value.
 * @returns The value of each option given.
 * @throws Error for an argument that is not a known option, an option without a value (none, or the next argument
 *   starts with "--"), and an option given twice.
 */
export function optionArguments(
  args: readonly string[],
  names: readonly string[],
): ReadonlyMap<string, string> {
  const values = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const name = args[i]!;
    if (!names.includes(name)) throw new Error(`unknown argument: ${name}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith("--")) throw new Error(`${name} needs a value`);
    if (values.has(name)) throw new Error(`${name} is given twice`);
    values.set(name, value);
    i++;
  }
  return values;
}

/**
 * Reads the options of a tool, or prints the error with the usage and exits with 2 (a usage error).
 * @param usage - The usage line.
 * @param names - The known options.
 * @returns The value of each option given.
 */
export function optionsOrExit(
  usage: string,
  names: readonly string[],
): ReadonlyMap<string, string> {
  try {
    return optionArguments(process.argv.slice(2), names);
  } catch (e) {
    console.error(`${e instanceof Error ? e.message : String(e)}\nusage: ${usage}`);
    process.exit(2);
  }
}

/**
 * The first lines of a list, and a line with the count of the lines left out when the list is longer.
 * @param lines - The lines.
 * @param limit - The most lines to show.
 * @returns At most `limit` lines, then "…（ほか N 件）" when lines were left out.
 */
export function firstOf(lines: readonly string[], limit: number): string[] {
  return lines.length > limit
    ? [...lines.slice(0, limit), `…（ほか ${lines.length - limit} 件）`]
    : [...lines];
}
