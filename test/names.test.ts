import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { createCalendar, type HolidayProvider } from "../src/index.ts";
import { jp } from "../src/jp/index.ts";
import { diagnoseCalendar } from "../src/diagnose/index.ts";
import { testProvider } from "./support/provider.ts";

/** The calendar of Japan with the default options (bizdays-toolkit/jp has no functions of its own from 0.36.0) */
const jpCalendar = createCalendar({ holidayProvider: jp });

/** A provider whose only holiday is December 25, with `names` */
const provider = (names: unknown): HolidayProvider =>
  testProvider({
    id: "XX",
    timeZone: "UTC",
    supportedYears: { from: 2000, to: 2100 },
    dataVersion: "1",
    holidaysInYear: (year) => [
      {
        date: `${year}-12-25`,
        name: "Christmas Day",
        kind: "public",
        confirmed: true,
        names: names as Record<string, string>,
      },
    ],
  });

test("names: 提供元が付けたほかの言語の名称を、複製・凍結して返す", () => {
  const source = { "zh-Hant": "聖誕節", ko: "크리스마스" };
  const calendar = createCalendar({ holidayProvider: provider(source) });
  const holiday = calendar.holidayOn("2026-12-25")!;
  assert.deepEqual(holiday.names, { "zh-Hant": "聖誕節", ko: "크리스마스" });
  assert.ok(Object.isFrozen(holiday.names));
  source.ko = "changed";
  assert.equal(holiday.names?.["ko"], "크리스마스", "元のオブジェクトを書き換えても変わらない");
  // A plain object created in another realm (vm) is accepted too
  const foreign = runInNewContext('({ "zh-Hant": "聖誕節" })') as unknown;
  assert.deepEqual(
    createCalendar({ holidayProvider: provider(foreign) }).holidayOn("2026-12-25")?.names,
    { "zh-Hant": "聖誕節" },
  );
});

test("names: 省略した祝日では自分の項目で値が undefined（0.36.0 から。同梱の日本の祝日は英語名を names.en に持つ）", () => {
  const calendar = createCalendar({ holidayProvider: provider(undefined) });
  const holiday = calendar.holidayOn("2026-12-25")!;
  assert.ok(Object.hasOwn(holiday, "names") && holiday.names === undefined);
  assert.ok(
    jpCalendar
      .holidaysInYear(2026)
      .every(
        (h) => Object.keys(h.names ?? {}).join() === "en" && typeof h.names!["en"] === "string",
      ),
  );
});

test("names: 誤りは invalid-provider-data（言語タグは正規の形で書く）", () => {
  const bad: unknown[] = [
    { "zh-hant": "聖誕節" }, // the canonical form is zh-Hant
    { "not a tag": "x" },
    { ko: "" },
    { ko: 1 },
    ["x"],
    "x",
    null,
    Object.create({ ko: "継承した項目" }) as unknown,
  ];
  for (const names of bad) {
    const calendar = createCalendar({ holidayProvider: provider(names) });
    assert.throws(
      () => calendar.holidayOn("2026-12-25"),
      { code: "invalid-provider-data" },
      String(JSON.stringify(names)),
    );
  }
  // The diagnostics find it as an error also in years that are not used
  assert.deepEqual(
    diagnoseCalendar({ holidayProvider: provider({ "zh-hant": "聖誕節" }) }).map((d) => d.code),
    ["invalid-provider-data"],
  );
});
