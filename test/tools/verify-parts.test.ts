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
import {
  commitLines,
  datasetIds,
  fitIssueBody,
  reportLine,
  reportLines,
} from "../../scripts/verify-parts.ts";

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

test("報告の行: 書式文字（双方向の制御・幅のない文字・BOM）と U+0020 でない空白も \\u の形にし、BMP の外の文字は 2 つの単位で書く", () => {
  assert.equal(
    reportLine("a\u202eb\u2066c\u200bd\u200ee\ufefff\u00adg"),
    "a\\u202eb\\u2066c\\u200bd\\u200ee\\ufefff\\u00adg",
  );
  assert.equal(reportLine("tag\u{e0041}"), "tag\\udb40\\udc41");
  assert.equal(reportLine("emoji \u{1f600}"), "emoji \u{1f600}");
  assert.equal(reportLine("a\u00a0b\u3000c d"), "a\\u00a0b\\u3000c d");
});

test("GOV.UK のコミットの行: 見出しは 1 行目だけを \\u の形にしてインラインコードに入れ、どの形の本文でも止まらない", () => {
  const commit = (message: unknown, i = 0) => ({
    sha: `${i}`.padStart(40, "0"),
    html_url: `https://github.com/alphagov/frontend/commit/${i}`,
    commit: {
      committer: { date: "2026-12-08T00:00:00Z" },
      ...(message === undefined ? {} : { message }),
    },
  });
  const messages: unknown[] = [
    "Add x\r# Heading [l](http://e) @someone",
    "a`b```c",
    "line\u2028two\u2029three",
    "nel\u0085x",
    "nul\u0000x",
    "",
    "emoji \u{1f600} `x`\r\nsecond",
    "tab\tdel\u007fc1\u009b",
    "bidi \u202e evil",
    undefined,
    null,
    42,
    "\n",
    "\nsecond line",
  ];
  const lines = commitLines(messages.map((m, i) => commit(m, i)));
  assert.equal(lines.length, messages.length);
  for (const [i, line] of lines.entries()) {
    assert.match(
      line,
      /^- 2026-12-08 \[0{7}\d\]\(https:\/\/github\.com\/alphagov\/frontend\/commit\/\d+\) `[^`]*`$/,
      line,
    );
    const bad = [...line].filter((c) => {
      const code = c.charCodeAt(0);
      return (
        code < 0x20 ||
        (code >= 0x7f && code <= 0x9f) ||
        code === 0x2028 ||
        code === 0x2029 ||
        code === 0x202e
      );
    });
    assert.deepEqual(bad, [], `line ${i}`);
  }
  assert.equal(
    lines[0],
    "- 2026-12-08 [00000000](https://github.com/alphagov/frontend/commit/0) `Add x\\u000d# Heading [l](http://e) @someone`",
  );
  assert.equal(lines[1]!.endsWith("`a\\u0060b\\u0060\\u0060\\u0060c`"), true);
  for (const i of [5, 9, 10, 11, 12]) assert.equal(lines[i]!.endsWith(" ``"), true, `line ${i}`);
  assert.equal(lines[13]!.endsWith(" ``"), true);
});

test("GOV.UK のコミットの行: 配列でない JSON は止まり、欠けた欄は空にする", () => {
  assert.throws(() => commitLines({ message: "Not Found" }), TypeError);
  assert.deepEqual(commitLines([{}, null, { sha: 1, html_url: "https://x/(a) b" }]), [
    "-  []() ``",
    "-  []() ``",
    "-  [](https://x/ab) ``",
  ]);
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

test("commit-lines.ts: 読めない JSON の誤りは stderr の 1 行で、行の頭に立たず、stdout には何も出さない", () => {
  const dir = mkdtempSync(join(tmpdir(), "commit-lines-"));
  try {
    const input = join(dir, "commits.json");
    writeFileSync(input, "x\n::error::injected\n");
    let code = 0;
    let stdout = "";
    let stderr = "";
    try {
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("../../scripts/commit-lines.ts", import.meta.url)), input],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    } catch (e) {
      code = (e as { status: number }).status;
      stdout = (e as { stdout: string }).stdout;
      stderr = (e as { stderr: string }).stderr;
    }
    assert.equal(code, 1);
    assert.equal(stdout, "");
    assert.equal(stderr.trimEnd().split("\n").length, 1, stderr);
    assert.ok(
      stderr.startsWith("could not make the commit lines: ") && stderr.includes("::error::"),
      stderr,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const utf8 = (s: string) => Buffer.byteLength(s, "utf8");
const cutNote = (total: number) =>
  `(The report of ${total} bytes was cut to fit the issue; the whole report is in the job log.)\n`;

test("issue の本文: 上限以下（上限ちょうどを含む）は、そのまま返す", () => {
  const text = "Result: 2 differences\n\n### 祝日\n\n```\n2026-12-25 Christmas Day\n```\n";
  assert.equal(fitIssueBody(text, utf8(text)), text);
  assert.equal(fitIssueBody(text, utf8(text) + 1), text);
});

test("issue の本文: 上限を超えると、行の境で切り、開いた囲みを閉じて、切ったことの行を足す（UTF-8 のバイトで数える）", () => {
  const lines = ["Result: many differences", "", "### 祝日", "", "```"];
  for (let i = 0; i < 2000; i++)
    lines.push(`2026-12-${String((i % 28) + 1).padStart(2, "0")} 天皇誕生日 ${i}`);
  lines.push("```", "");
  const text = lines.join("\n");
  const limit = 50_000;
  // Over the limit in bytes of UTF-8, within it in UTF-16 units
  assert.ok(text.length < limit && utf8(text) > limit, `${text.length} ${utf8(text)}`);
  const out = fitIssueBody(text, limit);
  assert.ok(utf8(out) <= limit, String(utf8(out)));
  const outLines = out.split("\n");
  // Every line but the last two (closing fence, note) and the final empty one is a whole line of the report
  const body = outLines.slice(0, -3);
  assert.deepEqual(body, lines.slice(0, body.length));
  assert.equal(outLines.at(-3), "```");
  assert.equal(outLines.at(-2), cutNote(utf8(text)).trimEnd());
  assert.equal(outLines.at(-1), "");
  assert.equal(fitIssueBody(text, limit), out);
});

test("issue の本文: 囲みの外で切るときは閉じる行を足さず、行がちょうど入るところまで残す", () => {
  const head = "Result: 1 difference\n\n```\nx\n```\n";
  const text = `${head}${"y".repeat(100)}\n${"z".repeat(50_000)}\n`;
  const total = utf8(text);
  // The room for the lines is the limit less the note and a closing fence, so the head and the y line fit exactly
  const limit = utf8(head) + 101 + utf8(cutNote(total)) + utf8("```\n");
  assert.equal(fitIssueBody(text, limit), `${head}${"y".repeat(100)}\n${cutNote(total)}`);
  assert.equal(fitIssueBody(text, limit - 1), `${head}${cutNote(total)}`);
});

test("issue の本文: 上限より長い 1 行から後は切り、切ったことの行だけになりうる", () => {
  const text = `${"n".repeat(70_000)}\n\`\`\`\nrest\n\`\`\`\n`;
  assert.equal(fitIssueBody(text, 60_000), cutNote(utf8(text)));
});

test("fit-issue-body.ts: ない報告のファイルは何もしない。ある報告は全体を stop-commands で囲んでログに書き、切り詰めて書き戻す", () => {
  const dir = mkdtempSync(join(tmpdir(), "fit-issue-body-"));
  try {
    const input = join(dir, "govuk.json");
    const report = join(dir, "report.md");
    writeFileSync(input, "x\n::error::hi\n```\n## Injected heading");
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
      assert.fail("the check should stop with code 2");
    } catch (e) {
      assert.equal((e as { status: number }).status, 2);
    }
    const before = readFileSync(report, "utf8");
    // The message of JSON.parse quotes the input, so a line of the code block starts with "::error:"
    assert.ok(
      before.split("\n").some((l) => l.startsWith("::error:")),
      before,
    );
    const run = (files: string[]) =>
      execFileSync(
        process.execPath,
        [fileURLToPath(new URL("../../scripts/fit-issue-body.ts", import.meta.url)), ...files],
        { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
      );
    assert.equal(run([join(dir, "missing.md")]), "");
    const stdout = run([join(dir, "missing.md"), report]);
    const commands = stdout.split("\n").filter((l) => l.startsWith("::"));
    // Only the two lines that stop and resume the commands start a line with "::" outside the stopped part
    const stop = /^::stop-commands::([0-9a-f-]{36})$/.exec(commands[0] ?? "");
    assert.ok(stop, stdout);
    const token = stop[1]!;
    assert.equal(commands.at(-1), `::${token}::`);
    const start = stdout.indexOf(commands[0]!) + commands[0]!.length + 1;
    assert.equal(stdout.slice(start, stdout.lastIndexOf(`::${token}::`)), `${before}\n`);
    assert.ok(!before.includes(token));
    // A short report is written back as it is
    assert.equal(readFileSync(report, "utf8"), before);
    writeFileSync(report, `${before}${"w".repeat(70_000)}\n`);
    run([report]);
    assert.ok(utf8(readFileSync(report, "utf8")) <= 60_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
