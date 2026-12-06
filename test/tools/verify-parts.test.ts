// The parts that handle fetched text in the holiday data checks (scripts/verify-parts.ts): report lines that stay
// inside the code block of the issue body, and the dataset ids of data.gov.sg. The last test runs
// scripts/verify-govuk.ts with a local file whose name contains a line break and a fence
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { datasetIds, reportLine, reportLines } from "../../scripts/verify-parts.ts";

test("報告の行: 改行・制御文字・逆引用符を \\u の形にし、ほかの文字は変えない", () => {
  assert.equal(reportLine("Christmas Day"), "Christmas Day");
  assert.equal(reportLine("Hari Raya Puasa ’"), "Hari Raya Puasa ’");
  assert.equal(reportLine("a\nb\r\tc"), "a\\u000ab\\u000d\\u0009c");
  assert.equal(reportLine("x\n```\n## y"), "x\\u000a\\u0060\\u0060\\u0060\\u000a## y");
  assert.equal(
    reportLine("\u0000\u001f\u007f\u0085\u009f\u2028\u2029"),
    "\\u0000\\u001f\\u007f\\u0085\\u009f\\u2028\\u2029",
  );
  assert.equal(reportLine("::error::x"), "::error::x");
});

test("報告の行: 誤りのメッセージは行ごとに分けて、各行を同じ形にする", () => {
  assert.deepEqual(reportLines("one\r\ntwo\n```"), ["one", "two", "\\u0060\\u0060\\u0060"]);
  assert.deepEqual(reportLines("single"), ["single"]);
});

test("dataset の ID: d_ と 16 進の小文字だけを、書かれた順で返す", () => {
  assert.deepEqual(datasetIds(["d_8ef23381f9417e4d4254ee8b4dcdb176", "d_0a"]), [
    "d_8ef23381f9417e4d4254ee8b4dcdb176",
    "d_0a",
  ]);
});

test("dataset の ID: 配列でない・空・形の違う ID は、1 行のメッセージで止まる", () => {
  assert.throws(() => datasetIds(undefined), { message: "No datasets in collection 691" });
  assert.throws(() => datasetIds([]), { message: "No datasets in collection 691" });
  for (const id of ["d_ABC", "d_", "x_00", "d_00&limit=1", "d_00\n", 12, null]) {
    assert.throws(
      () => datasetIds(["d_00", id]),
      (e: Error) => {
        assert.match(e.message, /^Unexpected dataset id in collection 691: /);
        assert.ok(!e.message.includes("\n"), e.message);
        return true;
      },
    );
  }
});

test("GOV.UK の照合: 名前に改行と ``` があっても、報告のどの行も見出しかコードブロックの中に収まる", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("../fixtures/govuk-bank-holidays.json", import.meta.url), "utf8"),
  ) as { divisions: Record<string, { date: string; title: string; notes: string }[]> };
  const injected =
    "Christmas Day\n```\n## Injected heading\n[link](https://example.com) @someone\n```";
  const remote = Object.fromEntries(
    Object.entries(fixture.divisions).map(([division, events]) => [
      division,
      {
        division,
        events: events.map((e) =>
          e.date === "2026-12-25" && division === "england-and-wales"
            ? { ...e, title: injected }
            : e,
        ),
      },
    ]),
  );
  const dir = mkdtempSync(join(tmpdir(), "verify-govuk-"));
  try {
    const input = join(dir, "govuk.json");
    const report = join(dir, "report.md");
    writeFileSync(input, JSON.stringify(remote));
    let code = 0;
    let stderr = "";
    try {
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../scripts/verify-govuk.ts", import.meta.url)),
          "--file",
          input,
          "--report",
          report,
          "--skip-welsh",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (e) {
      code = (e as { status: number }).status;
      stderr = (e as { stderr: string }).stderr;
    }
    assert.equal(code, 1);
    const lines = readFileSync(report, "utf8").split("\n");
    let inBlock = false;
    let names = 0;
    for (const line of lines) {
      if (line === "```") {
        inBlock = !inBlock;
        continue;
      }
      if (inBlock) {
        if (line.includes("Christmas Day")) names++;
        continue;
      }
      // Outside the code blocks only the result line, the section headings and empty lines
      assert.ok(line === "" || line.startsWith("Result: ") || line.startsWith("### "), line);
      assert.ok(!line.includes("Injected"), line);
    }
    assert.equal(inBlock, false);
    assert.ok(names > 0);
    // The same names on stderr stay on their lines
    assert.ok(
      !stderr.split("\n").some((l) => l.startsWith("## Injected") || l.startsWith("```")),
      stderr,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("GOV.UK の照合: 読めない JSON の誤り（取得した文の改行を含む）は、stderr でも報告でも行の頭に立たない", () => {
  const dir = mkdtempSync(join(tmpdir(), "verify-govuk-"));
  try {
    const input = join(dir, "govuk.json");
    const report = join(dir, "report.md");
    // JSON.parse quotes the start of the text in its message, line break included
    writeFileSync(input, "x\n::error::injected\n```\n## Injected heading");
    let code = 0;
    let stderr = "";
    try {
      execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("../../scripts/verify-govuk.ts", import.meta.url)),
          "--file",
          input,
          "--report",
          report,
          "--skip-welsh",
        ],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (e) {
      code = (e as { status: number }).status;
      stderr = (e as { stderr: string }).stderr;
    }
    assert.equal(code, 2);
    assert.ok(stderr.includes("not valid JSON"), stderr);
    assert.ok(!stderr.split("\n").some((l) => l.startsWith("::") || l.startsWith("```")), stderr);
    let inBlock = false;
    for (const line of readFileSync(report, "utf8").split("\n")) {
      if (line === "```") {
        inBlock = !inBlock;
        continue;
      }
      if (!inBlock) assert.ok(!line.includes("Injected") && !line.startsWith("::"), line);
    }
    assert.equal(inBlock, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
