// The parts of the @throws check (scripts/throws-parts.ts; T-1 of RELEASING.md, "品質の確認")
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  codesIn,
  type Doc,
  documentedCodes,
  knownCodes,
  linksIn,
  readDocs,
  slashPath,
  throwsTexts,
} from "../../scripts/throws-parts.ts";

const known = new Set(["invalid-date", "invalid-input", "out-of-range", "no-business-day"]);

test("throwsTexts: @throws が最後のタグでも、複数行でも、ほかのタグの前で区切って 1 行にする", () => {
  assert.deepEqual(throwsTexts("/**\n * Text.\n * @throws RangeError `out-of-range`.\n */"), [
    "RangeError `out-of-range`.",
  ]);
  assert.deepEqual(
    throwsTexts(
      "/**\n * @param a - A.\n * @throws RangeError `invalid-date` when\n *   the date is wrong.\n * @public\n */",
    ),
    ["RangeError `invalid-date` when the date is wrong."],
  );
  assert.deepEqual(throwsTexts("/** No tags */"), []);
});

test("codesIn・linksIn: 知っている code だけを数え、「as」「errors of」の形の {@link} だけをたどる（行が折れていても）", () => {
  assert.deepEqual(codesIn("`invalid-date`, `foo`, `out-of-range`", known), [
    "invalid-date",
    "out-of-range",
  ]);
  assert.deepEqual(
    linksIn("As {@link A.b}; the input errors of {@link C.d}; see {@link isProviderThrown}"),
    ["A.b", "C.d"],
  );
  // A link broken over two lines, after throwsTexts joined them
  assert.deepEqual(
    linksIn(
      throwsTexts("/**\n * @throws otherwise as {@link\n *   Calendar.nextBusinessDay}.\n */")[0]!,
    ),
    ["Calendar.nextBusinessDay"],
  );
});

test("documentedCodes: リンクの先（さらにその先）の code を足し、輪になっても止まり、@throws のない先を返す", () => {
  const doc = (...throws: string[]): Doc => ({ throws, file: "x.ts" });
  const docs = new Map<string, Doc>([
    ["A.a", doc("`invalid-date`; as {@link A.b}")],
    ["A.b", doc("`out-of-range`; as {@link A.a}; as {@link A.c}")],
    ["A.c", { throws: undefined, file: "x.ts" }],
    ["jp/f", doc("As {@link g}")],
    ["jp/g", doc("`invalid-input`")],
    ["g", doc("`no-business-day`")],
  ]);
  assert.deepEqual(documentedCodes(docs, "A.a", known), {
    codes: new Set(["invalid-date", "out-of-range"]),
    unresolved: ["A.b -> A.c"],
  });
  // A link without a dot is first a function of the same subpath
  assert.deepEqual([...documentedCodes(docs, "jp/f", known).codes], ["invalid-input"]);
});

test("slashPath: Windows の区切り（\\）を / にし、終わりの区切りを除く（TypeScript のファイルの名前と比べるため）", () => {
  assert.equal(slashPath("C:\\Development\\bizdays-toolkit\\"), "C:/Development/bizdays-toolkit");
  assert.equal(slashPath("C:\\Development\\bizdays-toolkit"), "C:/Development/bizdays-toolkit");
  assert.equal(slashPath("/home/user/bizdays-toolkit/"), "/home/user/bizdays-toolkit");
  assert.equal(slashPath("src\\core\\calendar.ts"), "src/core/calendar.ts");
});

test("readDocs: 根のディレクトリが \\ の区切りや終わりの区切りを持っても、インターフェースのメソッドの説明を読む", () => {
  // Windows では fileURLToPath と process.cwd() が \\ で区切った根を返す。ここでは終わりの区切りで同じ比べを通す
  const docs = readDocs(`${fileURLToPath(new URL("../..", import.meta.url))}/`);
  assert.ok(docs.get("Calendar.nextClosedDay")?.throws !== undefined);
  assert.equal(docs.get("Calendar.nextClosedDay")?.file, "src/core/calendar.ts");
});

test("knownCodes・readDocs: KnownErrorCode の値と、公開の名前の説明を src から読む", () => {
  const root = slashPath(fileURLToPath(new URL("../..", import.meta.url)));
  const codes = knownCodes(readFileSync(`${root}/src/core/errors.ts`, "utf8"));
  assert.ok((codes.has("invalid-input") && codes.has("internal") === false) || codes.size > 10);
  const docs = readDocs(root);
  for (const name of [
    "addDays",
    "provider/createHolidayProvider",
    "Calendar.nextClosedDay",
    "CreatedHolidayProvider.holidaysInYear",
  ])
    assert.ok(docs.get(name)?.throws !== undefined, name);
  assert.equal(docs.get("isBizdaysError")?.throws, undefined);
  assert.ok(documentedCodes(docs, "Calendar.nextClosedDay", codes).codes.has("no-business-day"));
});
