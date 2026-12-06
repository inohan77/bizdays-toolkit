/**
 * The part of the web server of scripts/test-browsers.ts that decides what a request gets, tested by
 * test/tools/serve-parts.test.ts (design of 0.33.3, T-3).
 */
import { join, normalize } from "node:path";

/**
 * What the server answers for the path of a request: only the page and the .js / .mjs files under dist and
 * test/compat are served.
 * @param url - The target of the request (req.url).
 * @param root - The directory of the repository.
 * @returns "page" for /compat.html, the path of the file to serve, 404 for any other path, or 400 when the path
 *   has a malformed percent sequence (decodeURIComponent throws URIError; the server would otherwise stop on it).
 */
export function servedPath(url: string, root: string): "page" | string | 400 | 404 {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return 400;
  }
  if (path === "/compat.html") return "page";
  const file = normalize(join(root, path));
  const allowed = [join(root, "dist") + "/", join(root, "test", "compat") + "/"].some((d) =>
    file.startsWith(normalize(d)),
  );
  return allowed && /\.(m?js)$/.test(file) ? file : 404;
}
