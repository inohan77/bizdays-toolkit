/**
 * The part of the web server of scripts/test-browsers.ts that decides what a request gets, tested by
 * test/tools/serve-parts.test.ts (docs/development-log.md, 0.33.3).
 */
import { readFileSync } from "node:fs";
import { join, normalize } from "node:path";

/**
 * What the server answers for the path of a request: only the page and the .js / .mjs files under dist and
 * test/compat are served.
 * @param url - The target of the request (req.url).
 * @param root - The directory of the repository.
 * @returns "page" for /compat.html, the path of the file to serve, 404 for any other path (and for a path with a
 *   NUL character, which the file system would refuse), or 400 when the path has a malformed percent sequence
 *   (decodeURIComponent throws URIError; the server would otherwise stop on it).
 */
export function servedPath(url: string, root: string): "page" | string | 400 | 404 {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return 400;
  }
  if (path === "/compat.html") return "page";
  if (path.includes("\0")) return 404;
  const file = normalize(join(root, path));
  const allowed = [join(root, "dist") + "/", join(root, "test", "compat") + "/"].some((d) =>
    file.startsWith(normalize(d)),
  );
  return allowed && /\.(m?js)$/.test(file) ? file : 404;
}

/**
 * The body of a file that {@link servedPath} chose, read before the server writes the status line: a file that
 * cannot be read (missing, a directory with a .js name) gets 404. Until 0.33.3 the server wrote 200 first, and the
 * 404 of the failed read threw ERR_HTTP_HEADERS_SENT and stopped the server (found by the third security
 * audit; docs/development-log.md, 0.33.4).
 * @param file - The path that servedPath returned.
 * @returns The bytes of the file, or 404.
 */
export function servedBody(file: string): Buffer | 404 {
  try {
    return readFileSync(file);
  } catch {
    return 404;
  }
}
