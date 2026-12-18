// The forms of the rows of the kind "record" of the table of numbers of the documents (scripts/check-doc-numbers.ts;
// T-4 of the design of the inspection tools)
import assert from "node:assert/strict";
import { test } from "node:test";
import { RECORD_FORMS, recordFormProblems } from "../../scripts/check-doc-numbers.ts";

const RECORDED = "記録の値（決めたとき・測ったときの数・時間・件数。比べる相手がない）";
const VERSION = "バージョンの名前（変更の記録・参照）";

test("RECORD_FORMS: 記録の値は日付かバージョンのある行、バージョンはバージョンの形、規格・サイズ・時間は名前と単位を求める", () => {
  assert.equal(RECORD_FORMS[RECORDED]!("12", "0.34.2 で 12 件を直した"), true);
  assert.equal(RECORD_FORMS[RECORDED]!("12", "2026-12-16 に 12 件"), true);
  assert.equal(RECORD_FORMS[RECORDED]!("12", "12 件を直した"), false);
  assert.equal(RECORD_FORMS[VERSION]!("0.30.0", ""), true);
  assert.equal(RECORD_FORMS[VERSION]!("22", ""), false);
  assert.equal(
    RECORD_FORMS["規格の番号（ISO 8601・RFC 3339・BCP 47・ISO 3166 の名前の一部）"]!(
      "8601",
      "ISO 8601 の形",
    ),
    true,
  );
  assert.equal(
    RECORD_FORMS["規格の番号（ISO 8601・RFC 3339・BCP 47・ISO 3166 の名前の一部）"]!(
      "8601",
      "8601 の形",
    ),
    false,
  );
  assert.equal(
    RECORD_FORMS["測った値（min+gzip のサイズの目安。測り方が check-size と違うので比べない）"]!(
      "16.4",
      "16.4 KB",
    ),
    true,
  );
  assert.equal(RECORD_FORMS["測った値の目安（実行時間と、その比）"]!("33", "約 33 秒"), true);
  assert.equal(RECORD_FORMS["測った値の目安（実行時間と、その比）"]!("33", "33 件"), false);
  // 比（倍）も測った値の目安。数の中の "." はすべて文字として比べる（"1.2.5" の 2 つ目の "." を任意の文字にしない）
  assert.equal(RECORD_FORMS["測った値の目安（実行時間と、その比）"]!("1.6", "約 1.6 倍遅い"), true);
  assert.equal(RECORD_FORMS["測った値の目安（実行時間と、その比）"]!("1.2.5", "1.235 秒"), false);
  assert.equal(
    RECORD_FORMS["測った値（min+gzip のサイズの目安。測り方が check-size と違うので比べない）"]!(
      "1.2.5",
      "1.235 KB",
    ),
    false,
  );
});

test("recordFormProblems: 記録の行だけを見て、分類にない理由・形に合わない数・年でない事実と同じ値を返す", () => {
  const lines = new Map<string, [string, string, string][]>([
    [
      "a.md",
      [
        ["⟨12⟩ 件", "12", "12 件を直した"],
        ["⟨3287182⟩ 日", "3287182", "0.35.0 で 3287182 日"],
        ["⟨2026⟩ 年", "2026", "2026 年"],
        ["⟨5⟩ つ", "5", "5 つ"],
        ["⟨7⟩ x", "7", "7 x"],
      ],
    ],
  ]);
  const table = {
    "a.md": [
      { at: "⟨12⟩ 件", kind: "record" as const, reason: RECORDED },
      { at: "⟨3287182⟩ 日", kind: "record" as const, reason: RECORDED },
      { at: "⟨2026⟩ 年", kind: "record" as const, reason: "資料の説明の年（法令・告示の年）" },
      { at: "⟨5⟩ つ", kind: "count" as const, reason: "数え言葉" },
      { at: "⟨7⟩ x", kind: "record" as const, reason: "自由な理由" },
    ],
  };
  assert.deepEqual(recordFormProblems(lines, table, { days: 3287182, year: 2026 }), [
    { file: "a.md", at: "⟨12⟩ 件", problem: "理由の形に合わない" },
    { file: "a.md", at: "⟨3287182⟩ 日", problem: "事実（days）と同じ値" },
    { file: "a.md", at: "⟨7⟩ x", problem: "理由が決まった分類にない" },
  ]);
});
