/**
 * The part of the web server of scripts/test-browsers.ts (scripts/serve-parts.ts).
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { servedPath } from "../../scripts/serve-parts.ts";

const root = join("/", "repo");

test("ブラウザーのテストのサーバー: ページと dist・test/compat の .js・.mjs だけを返し、ほかは 404", () => {
  assert.equal(servedPath("/compat.html", root), "page");
  assert.equal(servedPath("/dist/index.js", root), join(root, "dist", "index.js"));
  assert.equal(
    servedPath("/test/compat/smoke.mjs?x=1", root),
    join(root, "test", "compat", "smoke.mjs"),
  );
  assert.equal(servedPath("/dist/%69ndex.js", root), join(root, "dist", "index.js"));
  for (const url of [
    "/",
    "/package.json",
    "/dist/index.d.ts",
    "/dist/../package.js",
    "/dist%2F..%2Fx.js",
    "/src/a.js",
  ])
    assert.equal(servedPath(url, root), 404, url);
});

test("ブラウザーのテストのサーバー: 不正な % の並びは 400（サーバーを止めない）", () => {
  for (const url of ["/%", "/dist/%E0%A4%A.js", "/%zz", "/dist/%C0%80.js"])
    assert.equal(servedPath(url, root), 400, url);
});
