# 他の国・地域の祝日

<p><a href="./providers.md">English</a> | <b>日本語</b></p>

同梱されていない国・地域（同梱は日本・英国・フランス・シンガポール。[ガイド](./guide.ja.md)の「同梱の祝日の提供元」）の祝日の提供元を書く方法と、そのために `bizdays-toolkit/provider` が公開する暦の計算です。

## 祝日の提供元を書く

`bizdays-toolkit/provider` の `createHolidayProvider` で提供元を作り、`holidayProvider` に渡します。書くのは、提供元のメンバーと、1 年分の祝日を求める関数です。提供元は、作るときにメンバーを確かめ、年ごとの祝日をカレンダーと同じ確かめで確かめ、求めた年を覚えます。同梱の提供元も、これで作っています。複数渡すと和集合になります（タイムゾーンが異なる場合は `timeZone` の指定が必要です）。

```ts
import { createCalendar } from "bizdays-toolkit";
import { createHolidayProvider } from "bizdays-toolkit/provider";

const myCountry = createHolidayProvider({
  id: "XX",
  timeZone: "Europe/Paris",
  language: "fr",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "2026-10",
  holidaysInYear: (year) => [
    {
      date: `${year}-12-25`,
      name: "Noël",
      names: { en: "Christmas Day" },
      kind: "public",
      confirmed: true,
    },
  ],
});
const calendar = createCalendar({ holidayProvider: myCountry, closedWeekdays: [0, 6] });
```

`language` は `name` の言葉です（`"fr"`・`"en"`・`"zh-Hant"` のような、BCP 47 の言語のタグの正規の形）。`names` には、ほかの言葉の名前を、言語のタグをキーにして入れます（英語は `names.en`）。`language` が英語の提供元は `names.en` を持ちません。`language` があるので、ある言葉の名前が欲しいときは、提供元によらず「提供元の `language` がその言葉なら `name`、違えば `names`」と読めます。

定義は素のオブジェクトで、作るときに自分のキーを 1 回だけ読みます。知らないキーは `invalid-argument`、正しくないメンバー（文字列でない `id`、正規の形でない `language` など）は `invalid-provider` です。`holidaysInYear` は定義の項目として書いてください（クラスのメソッドは読みません）。提供元は凍結され、その `holidaysInYear` は、6 つのキー（`date`・`name`・`names`・`kind`・`confirmed`・`key`。ない `names`・`key` は `undefined`）をすべて持つ凍結した祝日を、日付の順の凍結した配列で返します。`HolidayProvider` を自分で実装したオブジェクトも、今までどおり `holidayProvider` に渡せます（[提供元の約束と誤りの扱い](#提供元の約束と誤りの扱い)）。

他の国・地域の祝日の多くは「月の第 n 何曜日」（米国の連邦祝日）か「復活祭からの日数」（ヨーロッパの多くの国）で決まります。`bizdays-toolkit/provider` は、同梱の提供元が使っているこの暦の計算をそのまま公開するもので、提供元を書く人が各自に実装して検証し直す必要がなくなります。`nthWeekdayOfMonth(year, month, weekday, n)`（`n` は 1〜5 と -1（最後））、`easterSunday(year)`（グレゴリオ暦。同梱の提供元の公式データと照合済み）、`lengthOfMonth(year, month)`、`isLeapYear(year)`、`withSubstituteDays`（下記）があり、ルートの `addDays`・`weekdayOf` と組み合わせます。

```ts
import { addDays, createCalendar } from "bizdays-toolkit";
import { createHolidayProvider, easterSunday, nthWeekdayOfMonth } from "bizdays-toolkit/provider";

const bavaria = createHolidayProvider({
  id: "DE-BY",
  timeZone: "Europe/Berlin",
  language: "de",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "example",
  holidaysInYear: (year) => {
    const easter = easterSunday(year);
    const day = (date: string, name: string, english: string) => ({
      date,
      name,
      names: { en: english },
      kind: "public" as const,
      confirmed: true,
    });
    return [
      day(addDays(easter, -2), "Karfreitag", "Good Friday"),
      day(addDays(easter, 1), "Ostermontag", "Easter Monday"),
      day(addDays(easter, 60), "Fronleichnam", "Corpus Christi"),
    ];
  },
});
createCalendar({ holidayProvider: bavaria }).isHoliday("2026-06-04"); // true（Fronleichnam）
nthWeekdayOfMonth(2026, 11, 4, 4); // "2026-11-26"（11 月第 4 木曜: 米国の Thanksgiving Day）
nthWeekdayOfMonth(2026, 5, 1, -1); // "2026-05-25"（5 月最終月曜: 米国の Memorial Day）
```

週末に当たった祝日は別の日に振り替えられることが多くあります（日本の振替休日、英国の substitute day、シンガポールの翌日の休日、米国の連邦祝日の observed）。`withSubstituteDays(holidays, options)` は、1 年分の祝日に振替日を足して返します。定義は同梱の提供元と同じで、`directions` に書いた曜日に当たる祝日ごとに、指定の向きで「入力の祝日でも、それまでに決めた振替日でも、`directions` に書いた曜日でもない最初の日」を振替日にします（Christmas Day と Boxing Day のように 1 つの週末に 2 つの祝日が重なれば、日付順に先へ送られます）。振替日は元の祝日の `key`・`names`・`confirmed` を引き継ぎ、`kind` は設定で与え、名称は `renameSubstitute` を省略すれば元の祝日のまま（GOV.UK・シンガポールの告示の流儀）です。`originalPolicy: "drop"` にすると、GOV.UK の一覧と同じく週末の日そのものを結果から外します。この関数が同梱の日本（2007 年以降）・英国・シンガポールの提供元の振替日を再現することをテストで確かめています。日本の国民の休日（2 つの祝日に挟まれた日）のような国に固有の規則は含みません。振替日は前後の年に移ることがあります（日曜日の 12 月 31 日の祝日の振替日は翌年の 1 月 1 日、`"previous"` で土曜日の 1 月 1 日の祝日の振替日は前年の 12 月 31 日）。`holidaysInYear` はその年の日付だけを返す契約なので、提供元では、振替日をその日が属する年の分として返します。`renameSubstitute` は振替日の `name` と、省ける `names` を返します。`names` を返さなければ、振替日は元の祝日の `names` を引き継ぎます。

```ts
import { withSubstituteDays } from "bizdays-toolkit/provider";

const federal = [
  {
    date: "2026-07-04",
    name: "Independence Day",
    kind: "federal",
    confirmed: true,
  },
];
// 米国の連邦祝日: 土曜日なら前の金曜日、日曜日なら次の月曜日に observed
withSubstituteDays(federal, {
  directions: { 6: "previous", 0: "next" },
  kind: "observed",
  renameSubstitute: (h) => ({ name: `${h.name} (observed)` }),
}).map((h) => `${h.date} ${h.kind}`);
// ["2026-07-03 observed", "2026-07-04 federal"]

// 日本・シンガポール: 日曜日の祝日だけを、次の祝日でない日へ
withSubstituteDays(federal, { directions: { 0: "next" }, kind: "substitute" }).length; // 1（2026 年 7 月 4 日は土曜日）
// 英国: 土曜日・日曜日とも振り替え、GOV.UK の一覧は振替日だけを載せる
withSubstituteDays(federal, {
  directions: { 6: "next", 0: "next" },
  kind: "substitute",
  originalPolicy: "drop",
}).map((h) => h.date);
// ["2026-07-06"]
```

祝日が持つのは、契約の項目 `date`・`name`・`kind`・`confirmed` と、省ける `key`・`names` だけです。提供元が返す祝日のほかのキーは `invalid-provider-data`、`withSubstituteDays` に渡す祝日のほかのキーは `invalid-argument` です（省ける項目の打ち間違いを黙って落とさないため）。`renameSubstitute` が返すのは `name`・`names` だけです。祝日のキーは、自分の数えられるキーだけを読みます（プロトタイプのキーと、数えられないキーは、ないものとして読みます）。`names` に提供元の `language` と同じキーがあれば `invalid-provider-data` です（その言葉の名前は `name` です）。`names` のキー（言語のタグ）は限りません。提供元が 1 年に返す祝日は 366 個までです。

提供元は、祝日ごとに安定した識別子を `key` で付けられます（小文字の英字・数字・ハイフン。`/^[a-z0-9][a-z0-9-]*$/`）。規則の `{ holiday: true, keys: [...] }` で祝日を個別に指すためのものです。同梱の提供元は、最初に付けるときに、その時点の英語名から導きます。小文字にし、空白をハイフンに、アポストロフィ・先頭の "The"・括弧書きを除き、末尾の "Day"・"bank holiday" を落とします（`coming-of-age`・`respect-for-the-aged`・`early-may`・`battle-of-the-boyne`）。規則どおりだと複数形や一般語になる 4 つだけは、規則と違う形にします。`boxing-day`・`labour-day`・`national-day` は末尾の "Day" を残し、`new-year` は所有格の "s" も落とします（規則どおりなら `new-years`）。以後は公式の名称や日付が変わっても変えません。振替日は元の祝日の `key` を持ち、一度きりの祝日と日本の国民の休日は持ちません。検証するのは形式だけで、同じ `key` が同じ年に複数回現れることがあります。同梱の `key` の一覧はガイドの[祝日の識別子](./guide.ja.md#祝日の識別子)にあります。

祝日には、ほかの言語の名称を `names` で付けられます。キーは BCP 47 の言語タグの正規の形（`"en"`・`"zh-Hant"`・`"ko"` など）です。同梱の日本とフランスの祝日は、英語の名前を `names.en` に持ちます。英国では Wales だけが名前（ウェールズ語。`names.cy`）を持ち、`language` が英語のほかの英国の提供元とシンガポールは持ちません。同梱するのは、公式の出典がある名前だけです。必要な場合は、同梱の提供元から提供元を作って付けます。

```ts
import { jp } from "bizdays-toolkit/jp";
import { createHolidayProvider } from "bizdays-toolkit/provider";

const zhHant: Record<string, string> = { "2026-01-01": "元日" /* … 利用者が用意した訳 */ };
const jpWithNames = createHolidayProvider({
  ...jp,
  holidaysInYear: (year) =>
    jp.holidaysInYear(year).map((h) => {
      const name = zhHant[h.date];
      return name === undefined ? h : { ...h, names: { ...h.names, "zh-Hant": name } };
    }),
});
createCalendar({ holidayProvider: jpWithNames }).holidayOn("2026-01-01")?.names;
// { en: "New Year's Day", "zh-Hant": "元日" }
```

### 提供元の約束と誤りの扱い

- カレンダーは、提供元のメンバー（`id`・`timeZone`・`language`・`supportedYears`・`confirmedThrough` と関数の `holidaysInYear`）を作るときに 1 回だけ読み、提供元のオブジェクトそのものを持ちます（`providers` はそれを返します）。後から提供元を書き換えても何も変わらず、後から `holidaysInYear` に付けたスパイやスタブも呼ばれません。新しいデータを使うには、カレンダーを作り直してください。`holidaysInYear` は提供元を `this` にして呼ぶので、クラスで書いた提供元も動きます。返したデータの各祝日の項目（`names` と `key` を含む）も、1 回ずつ読みます
- `holidaysInYear` は、同じ年には毎回同じ結果を返してください（呼び出しの回数や時刻で結果や例外が変わらないこと）。この約束を守らない提供元（途中から投げる・結果が変わる）では、判定・診断の結果は決まりません。たとえば、1 回目だけ誤ったデータを返し、後で正しいデータを返す提供元は、カレンダーを作り直すまで、その年が `invalid-provider-data` のままです（次の項目）
- 返したデータの誤り（日付の書式の誤り・同じ日の重複・オブジェクトでない項目や配列の穴など）: その年を使う判定は `invalid-provider-data` の例外になります。カレンダーはそれをその年について覚え、その年には提供元を呼び直しません（`names` の誤りは毎回調べ直します。言語タグの確かめが実行環境に頼るためです）。作成では `holidaysInYear` を呼ばないので、データに誤りがあっても作成は通ります。その年を初めて使う判定のときに調べます。先にすべての年を確かめるには、設定の診断を使います。合成したカレンダーも、どれかのカレンダーが投げるなら投げます（並び順によりません）。設定の診断は、対応年のうち診断の範囲（ガイドを参照）に入るすべての年を調べて、`error` の `invalid-provider-data` を返します
- `holidaysInYear` が投げた例外と、返した結果を読むときに投げた例外（投げる getter や `Proxy`）: その年を使う判定・合成は、例外を包まずにそのまま投げます（`code` も提供元の例外のまま）。次の判定では、その提供元をもう一度呼びます（その提供元だけで、ほかの提供元から読んだ年はそのまま使います）。設定の診断は、`code` によらず `error` の `invalid-provider-data` を返します（`message` は例外のメッセージ）。提供元が尋ねた別のカレンダーの `out-of-range` も、この提供元の誤りです
- 提供元の対応年の外の年（`outOfRangePolicy: "throw"`）: どの提供元も呼ぶ前に `out-of-range` を投げます（提供元の並び順によりません）
- 長く続く祝日: `"after-holiday"` の規則が連続の明けた日に振り替わるのは、規則の本来の日が明けた日の 31 日前までにあるときだけです（`skipWeekdays` を書いた規則では、飛ばす曜日も含めて数える）。ライブラリが振替元をさかのぼって探すのは 31 日までだからです。それより長い連続では、明けた日より 31 日を超えて前にある本来の日は振り替えられません。休業日を黙って取りこぼさないように、明けた日の判定は `holiday-run-too-long` の例外になり（その日を通る探索と、`diffBusinessDays` のようにその日を含む期間の計算も同じ）、設定の診断は同じ code の `warning` でその規則を知らせます（0.31.9 までは、黙って振り替わらず、1 日も現れなかった）。連続が 1 年を超えて続くときも、振替元を確かめられないので同じ code になります。祝日の前後の規則は影響を受けず、連続の長さによらず、連続の前日と明けた日に当てはまります。長い休業（学校の長期休暇・工場の一斉休業など）は、祝日ではなく `closedDates`・`closedAnnualDates` で書いてください。同梱の提供元の祝日の連続は最長 8 日（日本の 2019 年）で、土日を含めても 31 日には届きません
- `confirmedThrough`（省略できる）: 祝日が公式に確定している最後の年です。それより後の年は、予測の祝日（`confirmed: false`）を含むことがあります。すべての年が確定しているなら省略します。省略すると、診断（`no-more-matches`）は、その年の祝日の `confirmed` で確定かを決めます
- 未確定の祝日（`confirmed: false`）: 設定の診断は未確定の祝日を常にそのまま使って調べるので、`unconfirmedHolidayPolicy: "throw"` でも未確定の祝日を報告しません。判定で投げる日は `holidaysBetween` で列挙できます
