# 移行ガイド

マイナーバージョンの間を移るときに、利用者がする作業をまとめます（1.0.0 までは、破壊的変更をマイナーバージョンで出します。パッチバージョンでは出しません）。バージョンを飛ばして移るときは、移り先までの各バージョンの作業をすべて行ってください。変更の全体は [CHANGELOG](../CHANGELOG.md) を見てください。0.9.0 以降は、CHANGELOG の各マイナーバージョンにも「Migration」の小見出し（0.31.0 から英語。それより前のバージョンは日本語）で同じ内容を書きます。

パッチバージョン（0.x.y の y）は、公式データの反映と不具合の修正なので、文書・型の説明のとおりに使っていれば作業は要りません。文書にない結果（呼び出しによって違っていた code など）に頼っていた場合は、そのバージョンの CHANGELOG の Fixed を確かめてください。

## 1.0.0 で削除する予定の API

今は、削除する予定の API はありません。1.0.0 で削除する予定だった非推奨の API と設定の旧名は、0.35.0 で削除しました（0.35.0 の節）。

## 0.36.0

英語の手順は CHANGELOG の 0.36.0 の Migration にあります（同じ内容）。このバージョンには破壊的変更があります。作業が要るのは、次のいずれかに当たる場合です。祝日のデータ（日付・名前・種別・確定・識別子）は変わりません。

- **`bizdays-toolkit/jp` の `isHoliday`・`holidayOn`・`holidaysInYear`・`holidaysBetween` を使っている**: カレンダーを 1 回作り、同じ名前のメソッドを呼びます。対応年（1955〜2099 年）のすべての日で、`isHoliday` の結果は同じで、`holidayOn`・`holidaysInYear`・`holidaysBetween` は同じ日に同じ祝日を返します（祝日の形は、このバージョンの新しい形です。6 つのキーを持ち、`nameEn` はありません）。カレンダーは呼ぶたびに作らず、モジュールの頭などで 1 回だけ作ります
- **祝日の `nameEn` を読んでいる**: 日本とフランスの提供元では `names?.en` を読みます。どの提供元でも英語の名前が欲しいときは、提供元の `language` が `"en"` なら `name`、違えば `names?.en` を読みます
- **祝日の提供元を自分で書いている**: `language`（`name` の言葉。BCP 47 の言語のタグの正規の形）を足し、`nameEn` を `names: { en: … }` に移します（`language` が英語なら書きません）。`withSubstituteDays` の `renameSubstitute` は `{ name }` か `{ name, names }` を返します。`createHolidayProvider` で作ると、祝日が確かめられ、年ごとに覚えられます（オブジェクトで書いた提供元も、今までどおり使えます）。祝日のキーは、祝日の自分の項目として書きます（プロトタイプの項目と、数えられない項目は読みません）
- **テストで、祝日を `names`・`key` のないオブジェクトと深く比べている。`"key" in holiday` を確かめている**: 期待の値に `names: undefined`・`key: undefined` を足すか、要る項目だけを比べます。返す祝日は、6 つのキー（`date`・`name`・`names`・`kind`・`confirmed`・`key`）をいつも持ちます。値が `undefined` のキーは `JSON.stringify` に出ないので、`names`・`key` が `undefined` でも JSON の文字列は増えません（日本とフランスの祝日は、`nameEn` が `names.en` に移るので、JSON の文字列が変わります）
- **ID `"JP"` の提供元を含む設定の `kinds` に `"national"` がある**: 例外は出なくなり、どの祝日にも当たらない種別になります（診断は `never-matches`）。今までどおり書き換えます（`"regular"`。ほかの提供元と合わせた設定では、日本の祝日の `keys`）。書き換えた後に、診断が `never-matches` を返さないことを確かめます

| 0.35.x の書き方                                                    | 0.36.0 の書き方                                                                        |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| `import { isHoliday } from "bizdays-toolkit/jp"; isHoliday(date)`  | `const japan = createCalendar({ holidayProvider: jp }); japan.isHoliday(date)`         |
| `holidayOn(date)`・`holidaysInYear(year)`・`holidaysBetween(a, b)` | `japan.holidayOn(date)`・`japan.holidaysInYear(year)`・`japan.holidaysBetween(a, b)`   |
| `holiday.nameEn`                                                   | `holiday.names?.en`（日本・フランス）。英語が主な言葉の提供元では `holiday.name`       |
| 提供元の `{ id, timeZone, supportedYears, … }`                     | `createHolidayProvider({ id, timeZone, language, supportedYears, … })`                 |
| 祝日の `{ name: "Noël", nameEn: "Christmas Day", … }`              | `{ name: "Noël", names: { en: "Christmas Day" }, … }`（提供元の `language` は `"fr"`） |
| `renameSubstitute: (h) => ({ name: …, nameEn: … })`                | `renameSubstitute: (h) => ({ name: … })`（ほかの言葉の名前を変えるなら `names` も）    |

日本の 4 つの関数の書き換え:

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

// 0.35.x: import { holidayOn, isHoliday } from "bizdays-toolkit/jp";
const japan = createCalendar({ holidayProvider: jp }); // 作るのは 1 回だけ
japan.isHoliday("2026-11-23"); // true
japan.holidayOn("2026-11-23")?.name; // "勤労感謝の日"
japan.holidaysBetween("2026-05-03", "2026-05-06").length; // 4
```

英語の名前の読み方（`nameEn` の代わり）:

```ts
import { createCalendar, type Holiday, type HolidayProvider } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";
import { england } from "bizdays-toolkit/uk";

// 0.35.x: holiday.nameEn
const englishName = (provider: HolidayProvider, holiday: Holiday): string | undefined =>
  provider.language === "en" ? holiday.name : holiday.names?.en;
englishName(jp, createCalendar({ holidayProvider: jp }).holidayOn("2026-01-01")!); // "New Year's Day"
englishName(england, createCalendar({ holidayProvider: england }).holidayOn("2026-01-01")!); // "New Year’s Day"
```

自分で書いた提供元の書き換え:

```ts
import { createCalendar } from "bizdays-toolkit";
import { createHolidayProvider, withSubstituteDays } from "bizdays-toolkit/provider";

// 0.35.x: const myCountry: HolidayProvider = { id: "XX", …, holidaysInYear: (year) => [{ …, name: "Noël", nameEn: "Christmas Day" }] };
const myCountry = createHolidayProvider({
  id: "XX",
  timeZone: "Europe/Paris",
  language: "fr",
  supportedYears: { from: 2000, to: 2100 },
  dataVersion: "2026-10",
  holidaysInYear: (year) =>
    withSubstituteDays(
      [
        {
          date: `${year}-12-25`,
          name: "Noël",
          names: { en: "Christmas Day" },
          kind: "public",
          confirmed: true,
        },
      ],
      // 0.35.x: renameSubstitute: (h) => ({ name: `${h.name} (observé)`, nameEn: `${h.nameEn} (observed)` })
      {
        directions: { 0: "next" },
        kind: "substitute",
        renameSubstitute: (h) => ({
          name: `${h.name} (observé)`,
          names: { en: `${h.names?.en ?? h.name} (observed)` },
        }),
      },
    ),
});
createCalendar({ holidayProvider: myCountry }).holidayOn("2033-12-26");
// { date: "2033-12-26", name: "Noël (observé)", names: { en: "Christmas Day (observed)" }, kind: "substitute", confirmed: true, key: undefined }
```

## 0.35.0

英語の手順は CHANGELOG の 0.35.0 の Migration にあります（同じ内容）。このバージョンには破壊的変更があります。作業が要るのは、次のいずれかに当たる場合です。

- **保存した設定に 0.30.0 の旧名がある**: 設定を `migrateCalendarOptions`・`migrateScheduleOptions`（`bizdays-toolkit/diagnose`）に 1 回通して、結果を保存し直します。0.35.0 からは、旧名を読むのは移行の関数だけです。旧名のキーは知らないキーとして `invalid-option`（`dueDate` と `withSubstituteDays` のオプションでは `invalid-argument`）、スケジュールの `holidayPolicy` の `"weekday"` は値の誤りとして `invalid-option` になります。コードに書いた設定は、新しい名前に書き換えます。日本の提供元とほかの提供元を合わせた設定の `kinds` の `"national"` は、移行の関数が書き換えません（新しい名前で同じ意味を書けないため）。日本の国民の祝日の `keys` を書いた `holiday: true` の規則か、別の規則に書き換えます。ID `"JP"` の提供元を含む設定の `"national"` は `invalid-option` です。移行の関数は、配列の穴を `undefined` の要素として写します（0.34.2 までは穴のまま写していました）。穴のある配列は、作成のときに今までどおり誤りになります
- **非推奨の関数・定数・メソッド・型・返す項目を使っている**: 下の表の移行先に書き換えます。診断コード `deprecated-option`・`unknown-option` で分岐するコードとテストの期待値を外します。知らないキーは、作成と同じ `invalid-option` の `error` になります
- **設定・オプションに、ライブラリの知らないキーがある**: 独自の項目（メモ・ID など）を取り除いてから渡します。値が `undefined` でも誤りです。入口をまたいでオプションを使い回さないでください（`dueDate` のオプションを `adjust`・`closingPeriod` に渡さず、`{ convention }` だけを渡す。カレンダーの設定を `createCalendarFromSchedule` に渡さない）。新しいバージョンのための設定を、古いバージョンに渡せなくなります
- **祝日の提供元・カレンダー・スケジュールを、設定として渡している**（`createCalendar(jp)`、`{ ...jp, weekdayValues }`）: 提供元は `holidayProvider` に渡します
- **祝日の提供元が返す祝日・`withSubstituteDays` に渡す祝日に、契約にない項目がある。`renameSubstitute` が `name`・`nameEn` のほかの項目を返す**: 取り除きます（結果には写っていませんでした）。省ける項目（`key`・`names`）の綴りを確かめます
- **日付をオブジェクトで渡していて、ほかの項目（`timeZone` など）がある。自分の項目を持つ日付のライブラリの値を渡している**: ほかの項目を取り除くか、`Date` か ISO の文字列にして渡します。`hour` を書かずに `minute` だけを書いた日付は、時 0 の時刻になります。`hour` も書きます
- **設定の項目を、継承・プロトタイプの getter・列挙できない項目で持っていて、無視されることに頼っていた**: その項目を取り除きます（0.35.0 からは、どの段でも効きます）

### 0.35.0 で削除した API

| 削除した API                                                                                                                                                                                                            | 非推奨になったバージョン | 移行先                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toJapanDate`・`toJapanDateTime`（`bizdays-toolkit/jp`）                                                                                                                                                                | 0.10.0                   | ルートの `toDateString(input, "Asia/Tokyo")`・`toDateTimeParts(input, "Asia/Tokyo")`、または営業日カレンダー・スケジュールの `dateOf`・`civilOf`                                                                                                                                                                                                                                                                                                                                                                                    |
| モジュールの定数 `dataVersion`・`confirmedThrough`（`bizdays-toolkit/jp`・`bizdays-toolkit/uk`）                                                                                                                        | 0.12.0                   | 提供元の項目 `jp.dataVersion`・`england.confirmedThrough` など                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `HolidaySourceOptions.holidays`・`HolidaySourceOptions.outOfRange`・`HolidaySourceOptions.unconfirmedHolidays`（営業日カレンダー・スケジュールの設定）                                                                  | 0.30.0                   | `holidays` → `holidayProvider`、`outOfRange` → `outOfRangePolicy`、`unconfirmedHolidays` → `unconfirmedHolidayPolicy`                                                                                                                                                                                                                                                                                                                                                                                                               |
| `CalendarOptions.closedAnnual`・`CalendarOptions.closedRecurring`・`CalendarOptions.openRecurring`・`CalendarOptions.maxSearchDays`                                                                                     | 0.30.0                   | `closedAnnual` → `closedAnnualDates`、`closedRecurring` → `closedRecurringRules`、`openRecurring` → `openRecurringRules`、`maxSearchDays` → `searchDayLimit`                                                                                                                                                                                                                                                                                                                                                                        |
| `ScheduleOptions.holiday`・`ScheduleOptions.recurring`・`ScheduleOptions.annual`                                                                                                                                        | 0.30.0                   | `holiday` → `holidayPolicy`、`recurring` → `recurringRules`、`annual` → `annualDates`                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `RecurringRule.onHolidayRule`・`ScheduleRecurringRule.onHolidayRule`                                                                                                                                                    | 0.30.0                   | どちらも `onHolidayRule` → `holidayOverlapPolicy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `CombineCalendarsOptions.maxSearchDays`・`CalendarFromScheduleOptions.maxSearchDays`                                                                                                                                    | 0.30.0                   | どちらも `maxSearchDays` → `searchDayLimit`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `WithSubstituteDaysOptions.name`・`WithSubstituteDaysOptions.original`                                                                                                                                                  | 0.30.0                   | `name` → `renameSubstitute`、`original` → `originalPolicy`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `DayInfo.businessDay`・`DayInfo.rulePath`・`ScheduleDayInfo.rulePath`                                                                                                                                                   | 0.30.0                   | `businessDay` → `open`、`rulePath` → `optionPath`（2 つの型とも）                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `HolidayLookup.outOfRange`・`HolidayLookup.unconfirmedHolidays`・`HolidayLookup.getHoliday`                                                                                                                             | 0.30.0                   | `outOfRange` → `outOfRangePolicy`、`unconfirmedHolidays` → `unconfirmedHolidayPolicy`、`getHoliday` → `holidayOn`                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Calendar.dayInfo`・`Calendar.businessDaysBetween`・`Calendar.listBusinessDays`・`Schedule.dayInfo`                                                                                                                     | 0.30.0                   | `dayInfo` → `dayInfoOn`（2 つの型とも）、`businessDaysBetween` → `diffBusinessDays`、`listBusinessDays` → `businessDatesBetween`                                                                                                                                                                                                                                                                                                                                                                                                    |
| `BusinessDayOptions`・`CombineOptions`・`HolidayValueRule`・`OnHolidayRule`・`RecurringValue`・`AnnualValue`・`AnnualRangeValue`・`DateValue`・`DateRangeValue`・`ScheduleDay`・`ScheduleReason`・`KnownScheduleReason` | 0.30.0                   | `BusinessDayOptions` → `BusinessDayOnOrAfterOptions`、`CombineOptions` → `CombineCalendarsOptions`、`HolidayValueRule` → `ScheduleHolidayPolicy`、`OnHolidayRule` → `HolidayOverlapPolicy`、`RecurringValue` → `ScheduleRecurringRule`、`AnnualValue` → `ScheduleAnnualDate`、`AnnualRangeValue` → `ScheduleAnnualRange`、`DateValue` → `ScheduleSpecificDate`、`DateRangeValue` → `ScheduleDateRange`、`ScheduleDay` → `ScheduleDayInfo`、`ScheduleReason` → `ScheduleDayReason`、`KnownScheduleReason` → `KnownScheduleDayReason` |
| `getHoliday`・`JapaneseHoliday`・`JapaneseHolidayKind`・`KnownJapaneseHolidayKind`・`KnownJapaneseHolidayKey`（`bizdays-toolkit/jp`）                                                                                   | 0.30.0                   | `getHoliday` → `holidayOn`、`JapaneseHoliday` → `JpHoliday`、`JapaneseHolidayKind` → `JpHolidayKind`、`KnownJapaneseHolidayKind` → `KnownJpHolidayKind`、`KnownJapaneseHolidayKey` → `KnownJpHolidayKey`                                                                                                                                                                                                                                                                                                                            |
| `substituteDays`・`daysInMonth`・`SubstituteDaysOptions`（`bizdays-toolkit/provider`）                                                                                                                                  | 0.30.0                   | `substituteDays` → `withSubstituteDays`、`daysInMonth` → `lengthOfMonth`、`SubstituteDaysOptions` → `WithSubstituteDaysOptions`                                                                                                                                                                                                                                                                                                                                                                                                     |

型にない旧名（スケジュールの `weekly`、規則の `day`、合成の `businessDay`、期日の `day`、振替の `rules`）も、ほかの知らないキーと同じ誤りになります。

## 0.34.0

英語の手順は CHANGELOG の 0.34.0 の Migration にあります（同じ内容。例のコードも同じ）。作業が要るのは、次のいずれかに当たる場合です。このライブラリで作ったカレンダーと、正しい祝日の提供元を使う判定の結果は変わりません。

- **`combineCalendars`・規則の `calendar`・`createCalendarFromSchedule` に、このライブラリで作っていないオブジェクト、カレンダーの写し、別の読み込みのカレンダーを渡している**: 作成時に `invalid-argument` か `invalid-option` になります。同じ読み込みの bizdays-toolkit でカレンダーを作ります（依存の木にバージョンを 1 つだけ置き、`bizdays-toolkit` と `bizdays-toolkit/diagnose` を同じバンドルに入れる）。自分の営業日の判定を使うには、休業日を返す祝日の提供元に包み、その日に専用の `kind` を付けて、別のカレンダーにします。そのカレンダーを規則の `calendar` に渡すか、ほかのカレンダーと合成します。祝日に従う規則（`"after-holiday"`、祝日の前日・翌日）のあるカレンダーにその提供元を足さないでください（規則がその日に反応し、`holidaysInYear`・`holidaysBetween` にも出る。出たものは `kind` で除く）。テストでカレンダーを差し替えるには、メソッドを差し替えた写しを作らず、設定（個別の日付、祝日の提供元）を変えます

```ts
import { combineCalendars, createCalendar, type HolidayProvider } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";

// 自分の関数の代わり: その年にシステムが休む日（"YYYY-MM-DD"）を返す
const closedDaysOf = (year: number): string[] => [`${year}-12-29`, `${year}-12-30`];
const closures: HolidayProvider = {
  id: "my-closures",
  timeZone: "Asia/Tokyo",
  supportedYears: { from: 2020, to: 2030 },
  dataVersion: "1",
  holidaysInYear: (year) =>
    closedDaysOf(year).map((date) => ({
      date,
      name: "closure",
      nameEn: "closure",
      kind: "closure",
      confirmed: true,
    })),
};
const store = createCalendar({ holidayProvider: jp, closedWeekdays: [0, 6] });
const both = combineCalendars([store, createCalendar({ holidayProvider: closures })], {
  open: "all",
});
both.isBusinessDay("2026-12-29"); // false
store.isBusinessDay("2026-12-29"); // true
```

- **`cycle` に 3287182 を超える値、`interval` に 469597 を超える値を書いている**: `invalid-option` になります。そのような規則は、受け付ける日付の範囲で、位置ごとに（`interval` は 1 日だけ）多くても 1 回しか当たりません。その日を個別の日付で書きます
- **誤りの `name` を `"InternalError"` と比べている**: `"BizdaysInternalError"`（型 `InternalErrorName`）と比べます。`code` がないのは今までどおりです
- **スタックあふれで、診断が内部の誤りを投げることを期待している**: スタックあふれはそのまま伝わります。浅いスタックから診断を呼びます
- **カレンダーを作った後で祝日の提供元を書き換えている、または後から `holidaysInYear` にスパイ・スタブを付けている**: カレンダーは作成時に読んだメンバーを使い続け、後から付けたスパイ・スタブは呼ばれません。提供元を変えたらカレンダーを作り直すか、カレンダーを作る前にスパイを付けます

## 0.33.0

英語の手順は CHANGELOG の 0.33.0 の Migration にあります（同じ内容）。作業が要るのは、次のいずれかに当たる場合です。カレンダーとスケジュールの判定の結果は、下の `modified-…` の調整と `combineCalendars` のほかは変わりません。

- **`diagnoseCalendar`・`diagnoseSchedule` の結果の全体を比べている**（`assert.deepEqual(diagnoseSchedule(options), [])` など）: 0.32.11 では返さなかった項目を返すことがあります。`holidays-ignored`（祝日の提供元を渡し、`holidayPolicy` を書かず、祝日を使う規則もないスケジュール）、`holidayProvider` の `out-of-range`（提供元どうしの対応年が重ならない）、`no-business-day`（判定できる日の範囲の端まで続く臨時休業日で、営業日がない）、`asOf` を渡したときの `no-more-matches`（有効期間の終わりまでに当たる日がない規則）です。期待の値に足すか、設定を直します（`holidays-ignored` は `holidayPolicy: "ignore"` と書けば出ません）

```ts
import { diagnoseSchedule } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

const hours = {
  holidayProvider: jp,
  weekdayValues: [null, "9-17", "9-17", "9-17", "9-17", "9-17", null],
};
diagnoseSchedule(hours).map((d) => d.code); // ["holidays-ignored"]
diagnoseSchedule({ ...hours, holidayPolicy: "ignore" }).map((d) => d.code); // []
```

- **`no-business-day` のメッセージを読んでいる**: 文が変わりました（判定できる日の範囲の年に営業日がないことを言い、「営業日を探すと例外になる」とは言いません）。`code` で分岐します（メッセージは API に含みません）
- **対応年の重ならない祝日の提供元を使っている**: `shadowed` などの規則と個別の日付の項目は出なくなり、代わりに `holidayProvider` の `out-of-range` が出ます（知らないキーの項目、基準日より前に終わった規則・日付の項目、提供元のデータの誤りは今までどおり出ます）。提供元を直してから診断し直します
- **31 日を超えて続く祝日を返す自作の提供元と、`"after-holiday"` の規則と `asOf` を使っている**: その続きが基準日の前日まで続き、規則の有効期間の終わり以前に始まる間は、その規則に `expired` が出なくなります（続きの後の日の判定が例外になり、規則はまだ結果を変えているため）。同梱の提供元は当たりません
- **`searchDayLimit` を 31 未満にして、`"modified-following"`・`"modified-preceding"` の調整を使っている**: 月の中を反対向きに探して、`searchDayLimit` 日より遠い営業日を返していた呼び出し（`adjust`・`dueDate`・調整の方法を渡した `closingMonth`・`closingPeriod`）が、`no-business-day` になります（メッセージの末尾は「in its month」）。0.32.11 と 0.33.0 で同じ日を調整して比べます。前の値がほしければ、`searchDayLimit` を 31 以上にします
- **このライブラリで作っていない、カレンダーの形のオブジェクトを `combineCalendars` に渡している**: 返す `timeZone` が `Intl` の返す名前になり、使えない綴りは作るときに `invalid-time-zone` になります。`Temporal` のない実行環境では、大文字・小文字など綴りの形だけが違う組（`"Asia/Tokyo"` と、その小文字の綴りなど）が、`time-zone-conflict` にならずに合成できるようになります（`Temporal` のある実行環境では、前から合成できました）（0.34.0 からは、そのようなオブジェクトを受けず、作成時に `invalid-argument` になります。0.34.0 の節）

## 0.32.0

英語の手順は CHANGELOG の 0.32.0 の Migration にあります（同じ内容）。作業が要るのは、次のどれかに当たる場合だけです。

- **31 日を超えて続く祝日を返す自作の提供元と、`holidayOverlapPolicy: "after-holiday"` の規則を使っている**: 規則の本来の日が、連続が明けた日より 31 日を超えて前にあると、0.31.9 までは黙って振り替わらず、休業日が 1 日も現れませんでした。0.32.0 からは、連続が明けた日の判定が `code: "holiday-run-too-long"` の `RangeError` になります。止まるのは、その日の判定だけではありません。その日を通る探索（`addBusinessDays`・`nextBusinessDay` など）と、その日を含む期間の計算（`diffBusinessDays`・`daysBetween`・`businessDatesBetween`・`nthBusinessDayOfMonth` など）も止まるので、1 日の取りこぼしで、その日を含む 1 年分の集計も止まります。公開の前に、設定を診断（`diagnoseCalendar`・`diagnoseSchedule`）にかけ、`holiday-run-too-long` の `warning` が出ないことを確かめてください。出たら、長い休業（学校の長期休暇・工場の一斉休業など）を、祝日ではなく `closedDates`・`closedAnnualDates` で書きます。同梱の提供元は当たりません（祝日の連続は最長 8 日）。対応年の最初の日から 31 日以上続く祝日を返す提供元では、`outOfRangePolicy: "throw"`（既定）のとき、取りこぼしがなくても、連続が明けた日の判定が `out-of-range` になります（振替元を 31 日より前までさかのぼるようになり、連続より前の日が分からないため。31 日より短い連続は、0.31.9 でも同じ）

```ts
import { diagnoseCalendar } from "bizdays-toolkit/diagnose";
import { jp } from "bizdays-toolkit/jp";

const options = {
  holidayProvider: jp,
  closedRecurringRules: [{ dayOfMonth: 1, holidayOverlapPolicy: "after-holiday" }],
} as const;
diagnoseCalendar(options).map((d) => d.code); // []（"holiday-run-too-long" がないこと）
```

- **`time-zone-conflict` で分岐している**: 同じタイムゾーンの別名どうし（`"UTC"` と `"Etc/UTC"` など）は、Temporal のある実行環境では同じタイムゾーンとして通るようになりました（Bun では例外が出なくなり、Node.js 26・Chrome・Edge でも `"CST6CDT"` と `"America/Chicago"` のような組が通るようになります）。例外を前提にした分岐があれば見直します。Temporal のない実行環境の結果は変わりません
- **`createCalendar` に、祝日の提供元・作成済みのカレンダー・スケジュールをそのまま渡している**（TypeScript）: 型エラーになります。0.31.9 までは型が通り、祝日のないカレンダーが作られていました。提供元は `createCalendar({ holidayProvider: jp })` のように `holidayProvider` に渡します
- **`code` で分岐しているコード**: 新しい `holiday-run-too-long` を「その他」の分岐で受けられるか確かめます（作業は要らないことが多い）
- 作業の要らない変更: `timeZone` に書く UTC からの時差（`"+09:00"` など）の扱いを文書に書きました（挙動は変わりません）

## 0.31.0

英語の手順は CHANGELOG の 0.31.0 の Migration にあります（同じ内容）。

- **診断の結果を丸ごと比べているテスト**: `deepEqual` などで診断の結果全体を期待値にしていれば、新しい結果を期待値にします。`redundant` は、出た規則をまとめて取り除いても結果が変わらない判定（逐次除去）になり、減ることも増えることもあります。`redundant` に `relatedPath`（代わりに決める規則）が付きます。基準のカレンダーを持つスケジュールでは、判定できない月の扱いが日の単位に狭まり、`never-matches`・`redundant` が増える設定があります。出た規則を 1 つずつ外して診断をやり直す手順は要りません（まとめて外せます）
- **`createCalendarFromSchedule` の `isOpen`**: boolean 以外（`1`・`"open"` など）を返していれば、boolean を返すように直します。作成時か、その値の日を判定したときに `code: "invalid-argument"` の `RangeError` になります
- **例外のクラス**: `invalid-input` 以外の `code` はすべて `RangeError` になりました（`bizdays-toolkit/provider` の関数・`migrateCalendarOptions`・`migrateScheduleOptions` の `invalid-argument`、`toInstant` の `invalid-date` は、今まで `TypeError` でした）。`instanceof TypeError` で受けていれば、`isBizdaysError` と `code` で受けます

```ts
import { addDays, isBizdaysError } from "bizdays-toolkit";

let code = "";
try {
  addDays("2026-13-01", 1);
} catch (e) {
  if (isBizdaysError(e)) code = e.code;
}
code; // "invalid-date"
```

- **`withSubstituteDays` の戻り値**: 凍結した `readonly` の配列になりました。`push` などで変えていれば、`[...result]` で複製してから変えます。TypeScript で可変の配列の型（`Holiday[]`）に代入していれば、`readonly Holiday[]` にします
- **`code` で分岐しているコード**: 新しい `no-closed-day`（`nextClosedDay`・`previousClosedDay`）を「その他」の分岐で受けられるか確かめます（作業は要らないことが多い）
- 作業の要らない変更: `cutoff` に `"HH:mm:ss"` が書けます。休業日の探索 `nextClosedDay`・`previousClosedDay` を足しました。0.31.0〜0.34.x は、旧名を引き続き受け付けていました（0.35.0 で削除）

## 0.30.0

> 0.35.0 で旧名をすべて削除しました。0.35.0 以降へ上げる場合、この節の旧名はどれも使えません（設定の旧名は誤り、関数・型・返す項目の旧名はありません）。この節の対応の表で新しい名前に書き換えるか、保存してある設定は `migrateCalendarOptions`・`migrateScheduleOptions` を通します（0.35.0 の節）。

0.30.0 は、公開する名前を 1 つの規則（`etc/naming.md`。decisions.md の 9 番）に合わせて改めたバージョンです。0.23.0〜0.29.0 は欠番です。0.30.0〜0.34.x は、旧名を実行時に受け付けていました。ただし、次の 5 つは 0.30.0 に上げた時点で対応が要ります: 返す値の変更（下の「返す値」）、日本の提供元とほかの提供元を合わせた設定の `kinds` の `"regular"`（「返す値」の注 2）、対応年の端の挙動（「対応年の端で隣の日を見る規則」）、TypeScript で必須のキーの旧名（「設定のキーと値」の 2 つ目の箇条）、`dayInfoOn` の結果を丸ごと比べるテスト（「関数・メソッド・型・返す項目」の表の下）。0.30.0〜0.34.x では、営業日カレンダー・スケジュールの設定の旧名は、TypeScript の取り消し線と診断の `deprecated-option` が書き換え先を示していました。`combineCalendars`・`createCalendarFromSchedule`・`dueDate`・`withSubstituteDays` の設定の旧名は診断の対象外で、JavaScript では 0.34.x まで黙って動いていました（0.35.0 からは `invalid-option`。`dueDate`・`withSubstituteDays` の設定では `invalid-argument`）。`businessDay:`・`maxSearchDays`・`rules:`・`original:` と、`dueDate` の呼び出しの `day:`、`withSubstituteDays` の呼び出しの `name:` を検索して書き換えてください。保存した設定（JSON など）は `migrateCalendarOptions`・`migrateScheduleOptions`（`bizdays-toolkit/diagnose`）で書き換えられます。

### 設定のキーと値

| 場所                                      | 旧名                                                                | 新しい名前                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 営業日カレンダー・スケジュール            | `holidays`・`outOfRange`・`unconfirmedHolidays`                     | `holidayProvider`・`outOfRangePolicy`・`unconfirmedHolidayPolicy`                   |
| 営業日カレンダー                          | `closedAnnual`・`closedRecurring`・`openRecurring`・`maxSearchDays` | `closedAnnualDates`・`closedRecurringRules`・`openRecurringRules`・`searchDayLimit` |
| スケジュール                              | `weekly`・`holiday`・`annual`・`recurring`                          | `weekdayValues`・`holidayPolicy`・`annualDates`・`recurringRules`                   |
| スケジュールの `holidayPolicy` の値       | `"weekday"`                                                         | `"ignore"`                                                                          |
| 繰り返しの規則                            | `day`・`onHolidayRule`                                              | `dayOfMonth`・`holidayOverlapPolicy`                                                |
| 日本の祝日を使う設定の規則の `kinds` の値 | `"national"`                                                        | `"regular"`                                                                         |
| `combineCalendars`                        | `businessDay`・`maxSearchDays`                                      | `open`・`searchDayLimit`                                                            |
| `createCalendarFromSchedule`              | `maxSearchDays`                                                     | `searchDayLimit`                                                                    |
| `dueDate`                                 | `day`                                                               | `dayOfMonth`                                                                        |
| `withSubstituteDays`                      | `rules`・`name`・`original`                                         | `directions`・`renameSubstitute`・`originalPolicy`                                  |

- 旧名と新しい名前の両方を書くと `invalid-option` です（どちらを使うか読み取れないため）
- 0.30.0〜0.34.x の TypeScript の型が旧名を持っていたのは、省略可能なキーだけでした。必須のキー（スケジュールの `weekly`・合成の `businessDay`・期日の `day`・振替の `rules`）と規則の `day` は、型では新しい名前に書き換える必要がありました（実行時は 0.34.x まで受け付けていました）。旧名の `onHolidayRule` に `skipWeekdays` を組み合わせた規則も同じでした（`skipWeekdays` は `holidayOverlapPolicy: "after-holiday"` とだけ書けるため）
- `kinds` の `"national"` を扱うのは、ID が `"JP"` の提供元（包んだ `jp` を含む。ID は大文字・小文字を区別して比べる）を使う設定だけです。その設定では、0.22.x と同じく「種別が `"national"` の祝日と、日本の提供元が返した `"regular"` の祝日」に当てます（0.30.0 では日本と他国の提供元を合わせた設定で他国の `"regular"` にも当たっていました。0.30.1 で直しました）
- 日本の提供元だけの設定では、`"national"` を `"regular"` に書き換えれば同じ結果です。`migrate…` もこの場合だけ書き換えます。保存した設定に提供元が入っていなければ書き換えないので、読み込み時に付ける提供元を入れてから呼び、保存の前に外します（ガイドの「0.30.0 より前に保存した設定」）
- 日本の提供元とほかの提供元を合わせた設定では、`"regular"` がほかの提供元の祝日にも当たるので、`"national"` は新しい名前では書けず、`migrate…` も書き換えません（自動では移行できません）。1.0.0 では ID `"JP"` の提供元を含む設定の `"national"` は `invalid-option` になるので、日本の提供元を包んで種別を付け替えてください。自作の提供元が `"national"` を返している場合は、その種別の名前を変えてください:

  ```ts
  import { createCalendar } from "bizdays-toolkit";
  import { jp } from "bizdays-toolkit/jp";
  import { england } from "bizdays-toolkit/uk";

  // 日本の毎年の祝日だけに別の種別を付ける（ID は "JP" のまま）
  const jpOnly = {
    ...jp,
    holidaysInYear: (year: number) =>
      jp.holidaysInYear(year).map((h) => (h.kind === "regular" ? { ...h, kind: "jp-regular" } : h)),
  };
  const tokyoAndLondon = createCalendar({
    holidayProvider: [jpOnly, england],
    timeZone: "Asia/Tokyo",
    holidayPolicy: "open",
    closedRecurringRules: [{ holiday: true, kinds: ["jp-regular"] }], // 日本の国民の祝日だけ休業
  });
  tokyoAndLondon.isBusinessDay("2026-11-23"); // false（勤労感謝の日）
  tokyoAndLondon.isBusinessDay("2026-05-25"); // true（英国の Spring bank holiday）
  ```

### 関数・メソッド・型・返す項目

| 旧名                                                                                            | 新しい名前                                                                                                        |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `businessDaysBetween`（from 以上 to 未満の営業日の数。逆順なら負の値）                          | `diffBusinessDays`                                                                                                |
| `listBusinessDays`（期間内の営業日の一覧）                                                      | `businessDatesBetween`                                                                                            |
| `dayInfo`・`getHoliday`（カレンダー・スケジュール・`bizdays-toolkit/jp`）                       | `dayInfoOn`・`holidayOn`                                                                                          |
| `daysInMonth`・`substituteDays`（`bizdays-toolkit/provider`）                                   | `lengthOfMonth`・`withSubstituteDays`                                                                             |
| `DayInfo.businessDay`・`DayInfo.rulePath`（スケジュールの `rulePath` も）                       | `open`・`optionPath`                                                                                              |
| `HolidayLookup.outOfRange`・`unconfirmedHolidays`                                               | `outOfRangePolicy`・`unconfirmedHolidayPolicy`                                                                    |
| `JapaneseHoliday`・`JapaneseHolidayKind`・`KnownJapaneseHolidayKind`・`KnownJapaneseHolidayKey` | `JpHoliday`・`JpHolidayKind`・`KnownJpHolidayKind`・`KnownJpHolidayKey`                                           |
| `CombineOptions`・`BusinessDayOptions`・`SubstituteDaysOptions`                                 | `CombineCalendarsOptions`・`BusinessDayOnOrAfterOptions`・`WithSubstituteDaysOptions`                             |
| `HolidayValueRule`・`OnHolidayRule`                                                             | `ScheduleHolidayPolicy`・`HolidayOverlapPolicy`                                                                   |
| `RecurringValue`・`AnnualValue`・`AnnualRangeValue`・`DateValue`・`DateRangeValue`              | `ScheduleRecurringRule`・`ScheduleAnnualDate`・`ScheduleAnnualRange`・`ScheduleSpecificDate`・`ScheduleDateRange` |
| `ScheduleDay`・`ScheduleReason`・`KnownScheduleReason`                                          | `ScheduleDayInfo`・`ScheduleDayReason`・`KnownScheduleDayReason`                                                  |

0.30.0〜0.34.x は、旧名を `@deprecated` の別名として残し、新しい名前と同じ結果を返していました。`DayInfo` などの返す項目も、0.30.0〜0.34.x は新旧の両方を同じ値で持っていたので、`dayInfoOn` の結果を `deepEqual` で比べているテストは、期待値に `open` と、`rulePath` があれば `optionPath` を足し、`reason` が `"regular"` なら `"default"`（`createCalendarFromSchedule` のカレンダーでは `"open-weekday"`）に直す必要があります。

### 引数の名前

引数の名前は呼び出しに影響しませんが、エディターの補完に出ます。

| 関数・メソッド                                        | 旧名         | 新しい名前          |
| ----------------------------------------------------- | ------------ | ------------------- |
| `addDays`                                             | `days`       | `n`                 |
| `isValidDate`                                         | `value`      | `input`             |
| `closingMonth`・`closingPeriod`（ルートとカレンダー） | `closingDay` | `closingDayOfMonth` |

### 返す値（移行期間なし）

2 つの値を同時には返せないので、次の値は 0.30.0 で変わります。TypeScript では `KnownDayReason`・`KnownJpHolidayKind`・`KnownErrorCode` から旧値が消えて型エラーになります。JavaScript では `"regular"`・`"national"`・`"invalid-month-day"` を検索してください。

| 変わるもの                                                            | 0.22.x                   | 0.30.0                                                                                                                            |
| --------------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| 営業日カレンダーの `reason`（どの設定にも当たらなかった営業日）       | `"regular"`              | `"default"`                                                                                                                       |
| `createCalendarFromSchedule` の `reason`（曜日の値で営業日）          | `"regular"`              | `"open-weekday"`                                                                                                                  |
| 日本の祝日の `kind`（国民の祝日。下の注 1・注 2）                     | `"national"`             | `"regular"`                                                                                                                       |
| エラーコード（毎年の月日 `"MM-DD"` の誤り）                           | `"invalid-month-day"`    | `"invalid-annual-date"`                                                                                                           |
| 設定の中の位置（`optionPath`・診断の `path`・例外のメッセージの先頭） | `"closedAnnual[0]"` など | `"closedAnnualDates[0]"` など（旧名で書いた設定でも新しい名前。0.30.0〜0.34.x の `deprecated-option` の `path` だけは旧名の位置） |

注 1: 日本の提供元を包んで `id` を変えている場合（`{ ...jp, id: "JP-company" }` など）、`kinds` の `"national"` は扱いの対象にならず、何にも当たらなくなります。`"regular"` に書き換えてください。診断では `never-matches` で見つかり、そのメッセージが改名の可能性を示します。

注 2: 日本の提供元とほかの提供元を合わせた設定で、規則（祝日・祝日の翌日・祝前日）の `kinds` に `"regular"` を書いていた場合、0.30.0 から日本の国民の祝日にも当たります。0.22.x の `"regular"` はほかの提供元（英国・フランス・シンガポール）の毎年の祝日だけを指していました。旧名を使っていないので、診断も `migrate…` も知らせません。`"regular"` を検索して見つけてください。0.22.x と同じ結果にするには、和集合の `"national"` と同じく日本の提供元を包んで種別を付け替えます（`kinds` は `["regular"]` のまま）:

```ts
import { createCalendar } from "bizdays-toolkit";
import { jp } from "bizdays-toolkit/jp";
import { england } from "bizdays-toolkit/uk";

// 日本の毎年の祝日に別の種別を付けると、"regular" はほかの提供元の祝日だけに当たる
const jpOnly = {
  ...jp,
  holidaysInYear: (year: number) =>
    jp.holidaysInYear(year).map((h) => (h.kind === "regular" ? { ...h, kind: "jp-regular" } : h)),
};
const tokyoAndLondon = createCalendar({
  holidayProvider: [jpOnly, england],
  timeZone: "Asia/Tokyo",
  holidayPolicy: "open",
  closedRecurringRules: [{ holiday: true, kinds: ["regular"] }], // 英国の毎年の祝日だけ休業
});
tokyoAndLondon.isBusinessDay("2026-11-23"); // true（勤労感謝の日は営業）
tokyoAndLondon.isBusinessDay("2026-05-25"); // false（英国の Spring bank holiday）
```

日本の提供元だけの設定では、0.22.x の `"regular"` は何にも当たらず、診断が `never-matches` を出していました。そのため、意図して書いた設定はほとんどないはずです。

### 対応年の端で隣の日を見る規則（挙動の変更）

`outOfRangePolicy: "throw"`（既定）のとき、隣の日を見る規則（`dayAfterHoliday`・`dayBeforeHoliday`・`skipWeekdays`・`"after-holiday"` の振替元）が対応年の外の日を見ると、`out-of-range` を投げるようになりました。0.22.x までは外を黙って「祝日でない」とみなしていました。シンガポール（対応年の終わりが毎年動く）の最後の 12 月 31 日の祝前日などが該当します。週の第 n 営業日の規則（0.30.0 で追加）も、週が対応年の外にかかる日（シンガポールでは対応年の最後の年の 12 月の最後の週と、2020 年の最初の週）は投げます。これまでの結果のままでよければ `outOfRangePolicy: "ignore"` にしてください。

### 型の整理

規則の形ごとに受ける項目を型で分けました（実行時の検証はこれまでどおり）。0.22.x では型が通って実行時に `invalid-option` になっていた次の書き方が、型エラーになります: 祝日・祝日の前後の規則の `holidayOverlapPolicy`、周期・第 n 営業日の `"after-holiday"`、`"after-holiday"` のない `skipWeekdays`、カレンダーの第 n 営業日の規則の `calendar`。スケジュールの第 n 営業日の規則は、型でも `calendar` が必須です。この型の約束は新しい名前についてのもので、旧名の `onHolidayRule` は形を問わず受けていました（0.35.0 で削除）。

### 新しい機能

- 週の第 n 営業日の規則 `{ businessDayOfWeek, weekStart }`（ガイドの「繰り返しの規則」）
- `migrateCalendarOptions`・`migrateScheduleOptions`（ガイドの「設定の診断」）

## 0.22.0

動作が変わる既存の API はありません（日単位の周期の規則 `{ cycle, anchor, positions }`、祝日の翌日・祝前日の `kinds`・`keys`・`skipWeekdays` の追加。提供元向けの関数と祝日の識別子の型を `@public` にした）。

| 変更                                                                                    | 対応                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 年ごとに `closedDates` で列挙していた交替制の休日・点検日                               | 任意: `{ cycle, anchor, positions }` に書き換えると年ごとの更新が要らなくなる。判定の段階が個別の日付（ガイドの[営業日カレンダー](./guide.ja.md#営業日カレンダー)の優先順位の 2 番目）から繰り返しの規則（6 番目）に移るので、`holidayPolicy: "open"` なら `onHolidayRule: "over-holiday"` を付ける（付けないと、祝日に当たった休みが営業日になる）。`openRecurring` の規則と重なる日は営業日になる（祝日では、その `openRecurring` の規則も `"over-holiday"` の場合だけ）。書き換えの前後で `daysBetween` の結果を比べる |
| 年ごとに列挙していた「旧正月の前日」「月曜日の祝日の前の金曜日」                        | 任意: `{ dayBeforeHoliday: true, keys: [...] }`・`{ dayBeforeHoliday: true, skipWeekdays: [0, 6] }`。`closedDates` から書き換える場合は判定の段階が 6 番目に移るので、`openRecurring` の規則と重なる日は営業日になる（祝前日は祝日でない日なので、祝日での順番の違いは関係しない）                                                                                                                                                                                                                                        |
| 祝日の翌日・祝前日の規則に `kinds`・`keys`・`skipWeekdays` を付けて例外を確かめるテスト | 例外にならなくなる。テストを書き換える                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| エラーの `message` の文字列で分岐しているコード                                         | 形の数の誤りの文に `"cycle"` が増える。`code`・`path` で分岐していれば変更不要                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## 0.21.0

動作が変わる既存の API はありません（英国の 4 つの提供元の対応年を 1974 年まで広げた）。

| 変更                                                                  | 対応                                                                                                                                             |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 英国の `supportedYears.from` が 2012 → 1974                           | 1974〜2011 年の日付が `out-of-range` にならず結果を返す。`outOfRange: "ignore"` でその年を「祝日なし」として扱っていたなら、祝日が付くようになる |
| 1974〜2011 年の振替日の名称・`key` が今の GOV.UK の流儀と違う年がある | `keys` でその年の 12 月 27・28 日や Scotland の 1 月 3・4 日を指す場合は、ガイドの英国の節の説明を参照                                           |

## 0.20.0

動作が変わる既存の API はありません（フランスの祝日の提供元 `bizdays-toolkit/fr` の追加）。

| 変更                                   | 対応                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| サブパス `bizdays-toolkit/fr` が増える | 使う場合だけ `import { metropole, alsaceMoselle } from "bizdays-toolkit/fr"`。既存のコードは変更不要 |

## 0.19.0

動作が変わる既存の API はありません（月の第 n 営業日の規則 `businessDayOfMonth`、振替で曜日も飛ばす `skipWeekdays`、診断コード `counting-basis` の追加）。

| 変更                                                                      | 対応                                                                                                |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 年ごとに `closedDates` で列挙していた「月末最終営業日」「第 n 営業日」    | 任意: `{ businessDayOfMonth: -1 }` などに書き換えると年ごとの更新が要らなくなる                     |
| 年ごとに `closedDates` で列挙していた「創立記念日（土日祝なら翌営業日）」 | 任意: `{ day: 15, months: [6], onHolidayRule: "after-holiday", skipWeekdays: [0, 6] }` に書き換える |
| 診断のコードで分岐しているコード                                          | `counting-basis`（info）が増える。「その他」を扱う分岐なら変更不要                                  |

```ts
const branch = createCalendar({
  holidays: jp,
  closedWeekdays: [0, 6],
  closedRecurring: [
    { businessDayOfMonth: -1, name: "月末最終営業日は来店予約を停止" },
    {
      day: 15,
      months: [6],
      name: "創立記念日",
      onHolidayRule: "after-holiday",
      skipWeekdays: [0, 6],
    },
  ],
});
```

## 0.18.0

動作が変わる既存の API はありません（祝日の識別子 `key` と規則の `keys`、`bizdays-toolkit/provider` の `substituteDays` の追加）。

| 変更                                                                                     | 対応                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同梱の提供元が返す祝日（`holidaysInYear`・`dayInfo` の `holiday` など）に `key` が加わる | `deepEqual` で祝日のオブジェクトを比べているテストは期待値に `key` を足す（国民の休日・臨時の祝日には付かない）。`name` や `kind` で分岐しているコードは変えなくてよい |
| 年ごとに `dates` で列挙していた「特定の祝日だけの例外」                                  | 任意: `{ holiday: true, keys: [...] }` に書き換えると年ごとの更新が要らなくなる（下の例）                                                                              |

```ts
// 祝日は定休だが、春分の日・秋分の日だけは営業（これまでは年ごとに openDates に列挙していた）
const florist = createCalendar({
  holidays: jp,
  openRecurring: [{ holiday: true, keys: ["vernal-equinox", "autumnal-equinox"] }],
});
```

## 0.17.0

動作が変わる既存の API はありません（未確定の祝日のガード `unconfirmedHolidays`、診断の第 2 引数 `asOf`、サブパス `bizdays-toolkit/sg` の追加）。

| 変更                                                                                | 対応                                                                                                         |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `Calendar`・`Schedule`・`HolidayLookup` に項目 `unconfirmedHolidays` が加わる       | 自前で `Calendar` の形のオブジェクトを作っている場合（モックなど）は項目を足す。`dayInfo` の結果は変わらない |
| 監視のワークフロー `govuk-watch.yml` が `data-watch.yml` になる（リポジトリの運用） | cron-job.org のジョブの URL を `…/actions/workflows/data-watch.yml/dispatches` に直す（RELEASING.md）        |

```ts
// 予測の祝日に依存した結果を出したくない計算では
const strict = createCalendar({
  holidays: jp,
  closedWeekdays: [0, 6],
  unconfirmedHolidays: "throw",
});
```

## 0.16.0

日時の文字列の区切りが 1 点変わります。ほかは動作が変わりません（祝前日の規則 `dayBeforeHoliday`、サブパス `bizdays-toolkit/provider`、合成の `dayInfo` の `decidedByPath` の追加）。

| 変更                                                                                                                                                                          | 対応                                                                                                                     |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 空白で区切った日時の文字列（`"2026-11-23 10:00"`）を渡すと `invalid-time` の Error になる（これまでは実行時だけ受け付けていた。型 `DateTimeInput` は以前から `T` 区切りだけ） | `"2026-11-23T10:00"` のように `T` で区切る（小文字の `t` も可）。`Date` や Temporal の値を渡している呼び出しは変わらない |

```ts
// 0.15.x: 実行時には受け付けていた（型では string | null になっていた）
calendar.civilOf("2026-11-23 10:00");

// 0.16.0 から
calendar.civilOf("2026-11-23T10:00"); // time の型も string になる
```

- 型で守れない入力を実行時だけ通していた不具合として直しました（decisions.md の 6 番）
- 合成した `dayInfo` に `decidedByPath` が加わりました。`dayInfo` の結果を `deepEqual` で比べているテストは期待値に足してください（`decidedBy` は変わりません）

## 0.15.0

`businessDayOnOrAfter` の `cutoff` の扱いが 1 点変わります。ほかは動作が変わりません（規則の絞り込み `weekdays`、営業日を考慮した締め日 `calendar.closingMonth`・`calendar.closingPeriod`、`kinds` の型引数の追加）。

| 変更                                                                                                                                                                                                                                       | 対応                                                                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `businessDayOnOrAfter(input, { cutoff })` で、時刻を持たない `input`（暦日の文字列 `"YYYY-MM-DD"`、Temporal の `PlainDate`）を渡すと `invalid-argument` の Error になる（これまでは暦日を 0 時として扱い、締め時刻が黙って無視されていた） | 締め時刻で判定したい呼び出しには、時刻を持つ入力（`Date`、`"YYYY-MM-DDTHH:mm"`、時刻を持つ Temporal の値）を渡す。暦日だけで判定したい呼び出しは `cutoff` を外す |

```ts
// 0.14.x: 締め時刻は無視され、当日が返っていた
shipping.businessDayOnOrAfter("2026-10-21", { cutoff: "14:00" });

// 0.15.0 から
shipping.businessDayOnOrAfter(new Date(), { cutoff: "14:00" }); // 受付時刻で判定する
shipping.businessDayOnOrAfter("2026-10-21"); // 暦日だけで判定する
```

- 注文の受付時刻を `Date` で渡すつもりが、フォームの日付文字列をそのまま渡してしまう事故を、出荷が間に合わなかったあとではなく呼び出した時点で分かるようにするためです（decisions.md の 6 番）
- `RecurringRule` などに既定値付きの型引数 `Kind` が加わりました。型引数なしの `RecurringRule` は `RecurringRule<string>` と同じで、既存のコードは変わりません

## 0.14.0

作業は要りません（`closingPeriod` と、`toInstant`・`instantOf` の追加。どちらも新しい関数・メソッドで、既存の動作は変わりません）。

- 営業日カレンダー・スケジュール（`HolidayLookup`）に `instantOf` が加わりました。読む側には影響しません

## 0.13.0

作業は要りません（スケジュールから営業日カレンダーを作る `createCalendarFromSchedule` と、判定の理由 `"open-annual"` の追加。CI の改善）。

- `DayReason` に `"open-annual"` が加わりました。`createCalendarFromSchedule` で作ったカレンダーの `dayInfo` にだけ現れます。`reason` の値で分岐しているコードは「その他」も扱う約束（RELEASING.md の互換性の約束）どおりなら、そのまま動きます。`KnownDayReason` を `switch` で網羅しているコードは、`"open-annual"` の分岐を足してください

## 0.12.0

動作は変わりません（繰り返しの規則の祝日の形 `{ holiday: true, kinds?, months? }` と、`dayInfo` の `rulePath` の追加。診断・CI の改善）。`bizdays-toolkit/jp`・`bizdays-toolkit/uk` の 2 つの定数が非推奨になったので、使っていれば書き換えてください（1.0.0 で削除します）。

| 非推奨                                              | 移行先（同じ値）                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `jp` モジュールの `dataVersion`・`confirmedThrough` | 提供元の項目 `jp.dataVersion`・`jp.confirmedThrough`                                                                   |
| `uk` モジュールの `dataVersion`・`confirmedThrough` | 提供元の項目 `england.dataVersion`・`england.confirmedThrough` など（`scotland`・`wales`・`northernIreland` も同じ値） |

```ts
// 0.11.x
import { confirmedThrough, dataVersion } from "bizdays-toolkit/jp";

// 0.12.0 から
import { jp } from "bizdays-toolkit/jp";
jp.dataVersion;
jp.confirmedThrough;
```

- 同じ値が定数と提供元の項目の 2 経路にあり、英国は 4 つの提供元に 1 組の定数という歪みがあったため、提供元の項目に集約します（decisions.md の 33 番）
- `DayInfo`・`ScheduleDay` に省略可能な `rulePath` が加わりました。読む側には影響しません

## 0.11.0

作業は要りません（繰り返しの規則の祝日の翌日の形 `{ dayAfterHoliday: true }` と、カレンダーを合成する `combineCalendars` の追加）。

- `DayInfo` に省略可能な `decidedBy` が、`HolidayLookup`（営業日カレンダー・スケジュール）に `outOfRange` が加わりました。読む側には影響しません。`DayInfo` を自分で組み立てて `DayInfo` 型に代入しているコードも、どちらも省略可能・読み取り専用の項目なのでそのまま通ります

## 0.10.0

動作は変わりません（繰り返しの規則・毎年の月日の規則への有効期間 `effectiveFrom`・`effectiveTo` と、曜日の規則への周期 `interval`・`anchor` の追加。診断の改善）。`bizdays-toolkit/jp` の 2 つの関数が非推奨になったので、使っていれば書き換えてください（1.0.0 で削除します）。

| 非推奨                   | 移行先（同じ変換・同じ型）                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `toJapanDate(input)`     | ルートの `toDateString(input, "Asia/Tokyo")`、または営業日カレンダー・スケジュールの `dateOf(input)`     |
| `toJapanDateTime(input)` | ルートの `toDateTimeParts(input, "Asia/Tokyo")`、または営業日カレンダー・スケジュールの `civilOf(input)` |

```ts
// 0.9.x
import { toJapanDate, toJapanDateTime } from "bizdays-toolkit/jp";
toJapanDate(new Date());
toJapanDateTime(new Date()).time;

// 0.10.0 から
import { toDateString, toDateTimeParts } from "bizdays-toolkit";
toDateString(new Date(), "Asia/Tokyo");
toDateTimeParts(new Date(), "Asia/Tokyo").time;
// 営業日カレンダーを作っているなら、そのタイムゾーンで同じ変換ができる
calendar.dateOf(new Date());
calendar.civilOf(new Date()).time;
```

- 同じ変換が `bizdays-toolkit/jp` の関数・ルートの関数・カレンダーのメソッドの 3 経路にあり、国ごとの関数は日本だけの特別扱い（英国には対応物がない）だったため、国に依らない 2 経路に集約します（decisions.md の 7 番）
- 規則の診断（`diagnoseCalendar`・`diagnoseSchedule`）で、規則の有効期間が祝日の提供元の対応年の外にあるときも `out-of-range` の warning になります。新しい `code` はありません

## 0.9.0

作業は要りません（機能の追加だけ）。

- 時刻を必ず持つ入力（`Date`、Temporal の `Instant`・`ZonedDateTime`・`PlainDateTime`、`"YYYY-MM-DDTHH:mm…"` の文字列）では、`civilOf`・`toDateTimeParts`・`toJapanDateTime` の `time` の型が `string` になりました。これまで書いていた `?? "00:00"` のような `null` の分岐は、不要になります（残しても動きます）。lint の設定によっては、通らない分岐として指摘されることがあります
- `CivilDateTimeParts` は、時刻の型を引数に取る型（`CivilDateTimeParts<string>` など）になりました。引数を省略すると、これまでと同じ `string | null` です

## 0.8.0

作業は要りません（英国の提供元 `bizdays-toolkit/uk` の追加）。

- 公式データの反映（祝日の新設・移動、春分・秋分の日の確定など）は、これまでのマイナーバージョンではなく、パッチバージョンで公開します。`^0.8.0` のように指定していれば、0.x の間も自動で届きます

## 0.7.0

ほとんどの場合、作業は要りません。

- 祝日に、ほかの言語の名称 `names` が加わりました。**自分で提供元（`HolidayProvider`）を実装していて、祝日に `names` という項目を付けている場合**は、キーが BCP 47 の言語タグの正規の形（`"zh-Hant"`・`"ko"` など）になっていることを確かめてください。正しくないと、提供元のデータの誤り（`invalid-provider-data`）になります

## 0.6.0

作業は要りません（日付の調整・月の期日・月の計算の追加）。

## 0.5.0

- `HolidayRule` 型を削除しました。`HolidayValueRule` に書き換えてください（0.4.0 で改名し、旧名を残していました）

## 0.4.0

- `HolidayRule` 型を `HolidayValueRule` に改名しました（旧名は 0.4.0 では別名として使えます）。0.5.0 で旧名を削除したので、このときに書き換えておくのがおすすめです

## 0.3.0

- **判定の理由（`DayReason`・`ScheduleReason`）と祝日の種別（`JapaneseHolidayKind`）が「開いた型」になりました**。将来のバージョンで値が増えても、コンパイルエラーにはなりません。値を列挙して分岐している（`switch` ですべての値を書いている）コードは、「その他」の分岐を足してください。すべての値を網羅したことを型で確かめたい場合は、`KnownDayReason`・`KnownScheduleReason`・`KnownJapaneseHolidayKind` を使います
- `vernalEquinoxDay`・`autumnalEquinoxDay`（`bizdays-toolkit/jp`）と `nthWeekdayOfMonth` を非公開にしました。使っていた場合は、春分・秋分の日は `holidaysInYear` の結果から、第 n 曜日は繰り返しの規則（`{ weekday, nth }`）で求めてください
- 設定は作る時点で複製するようになりました。作ったあとに元の配列やオブジェクトを書き換えても、カレンダー・スケジュールの結果は変わりません。設定を後から書き換えて反映させていた場合は、作り直してください
- 提供元が返した祝日は、契約の項目（`date`・`name`・`nameEn`・`kind`・`confirmed`。0.7.0 から `names`）だけを持つ、変更できないオブジェクトとして返します。自分の提供元で独自の項目を付けていた場合は、`getHoliday` などの結果からは取り出せなくなります

## 0.2.0

作業は要りません（スケジュール `createSchedule` の追加。営業日カレンダーの判定の優先順位と結果は変わらない）。
