// Whether a tool runs in a git work tree (the intended skip no-git of test/support/skip.ts). Kept apart from skip.ts,
// which tests in browsers and workerd also load, because it needs node:child_process; kept in scripts because it
// passes the whole environment to git (the tests read only listed variables: test/tools/env-reads.test.ts).
import { execFileSync } from "node:child_process";

/**
 * The variables that move the repository git reads: those `git rev-parse --local-env-vars` lists (git 2.43), except
 * the ones of its settings (GIT_CONFIG, GIT_CONFIG_PARAMETERS, GIT_CONFIG_COUNT, which carry safe.directory), and
 * GIT_NAMESPACE and GIT_CEILING_DIRECTORIES. test/tools/git-work-tree.test.ts compares it with the list of the git
 * that runs the tests.
 */
export const GIT_LOCATION_VARIABLES: readonly string[] = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_COMMON_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_GRAFT_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_NAMESPACE",
  "GIT_CEILING_DIRECTORIES",
];

/**
 * The environment for git: messages in English, and without the variables that move the repository git reads
 * (GIT_DIR and GIT_WORK_TREE, set inside git hooks and `git rebase --exec`; GIT_COMMON_DIR, GIT_INDEX_FILE and the
 * others of {@link GIT_LOCATION_VARIABLES}), which would make git answer for that repository wherever it runs. The
 * variables of its settings (GIT_CONFIG_*) are kept.
 * @param ceiling - A directory git does not look into or above for a repository (GIT_CEILING_DIRECTORIES; for the
 *   tests, whose temporary directory may lie inside a repository of the machine, such as a home directory that is
 *   one); none when omitted.
 */
export function gitEnv(ceiling?: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, LC_ALL: "C", LANGUAGE: "C" };
  for (const name of GIT_LOCATION_VARIABLES) delete env[name];
  if (ceiling !== undefined) env["GIT_CEILING_DIRECTORIES"] = ceiling;
  return env;
}

/**
 * Whether a directory is in a git work tree (git answers "true"). Outside a repository ("not a git repository") and
 * inside .git it is false (the intended skip no-git); without git, or on any other failure, it throws.
 * @param cwd - The directory; the current directory when omitted.
 * @param ceiling - See {@link gitEnv}.
 */
export function inGitWorkTree(cwd?: string, ceiling?: string): boolean {
  try {
    // git's messages are read in English (as check-claims does); inside .git or a bare repository the answer is
    // "false" with exit code 0
    const answer = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: gitEnv(ceiling),
      cwd,
    });
    return answer.trim() === "true";
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "");
    if (!stderr.includes("not a git repository")) throw error;
    return false;
  }
}
