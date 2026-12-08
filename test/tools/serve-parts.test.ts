/**
 * The part of the web server of scripts/test-browsers.ts (scripts/serve-parts.ts).
 */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { servedBody, servedPath } from "../../scripts/serve-parts.ts";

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

test("ブラウザーのテストのサーバー: NUL を含むパスは 404（ファイルシステムに渡さない）", () => {
  for (const url of ["/dist/a%00.js", "/dist/%00/index.js"])
    assert.equal(servedPath(url, root), 404, url);
});

test("ブラウザーのテストのサーバー: 読めないファイル（ない・.js の名前のディレクトリ）は、状態の行を書く前に 404 と分かる", () => {
  const dir = mkdtempSync(join(tmpdir(), "serve-"));
  try {
    writeFileSync(join(dir, "a.js"), "export {};");
    mkdirSync(join(dir, "b.js"));
    assert.deepEqual(servedBody(join(dir, "a.js")), Buffer.from("export {};"));
    assert.equal(servedBody(join(dir, "missing.js")), 404);
    assert.equal(servedBody(join(dir, "b.js")), 404);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
