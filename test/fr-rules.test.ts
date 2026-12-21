import assert from "node:assert/strict";
import { test } from "node:test";
import { createCalendar, isBizdaysError } from "../src/index.ts";
import { alsaceMoselle, metropole, type KnownFrHolidayKey } from "../src/fr/index.ts";
import { easterSunday } from "../src/provider/index.ts";

test("フランス: 本土は 11 日、Alsace-Moselle は 13 日。振替はなく、すべて confirmed: true", () => {
  assert.equal(metropole.id, "FR");
  assert.equal(alsaceMoselle.id, "FR-AM");
  assert.equal(metropole.timeZone, "Europe/Paris");
  assert.equal(metropole.confirmedThrough, undefined, "年ごとの告示がないので持たない");
  for (let y = 2000; y <= 2099; y++) {
    const m = metropole.holidaysInYear(y);
    const a = alsaceMoselle.holidaysInYear(y);
    // With Easter on March 23, Ascension falls on May 1; on March 30, on May 8
    const coincide = /-03-(23|30)$/.test(easterSunday(y)) ? 1 : 0;
    assert.equal(m.length, 11 - coincide, `metropole ${y}`);
    assert.equal(a.length, 13 - coincide, `alsace-moselle ${y}`);
    for (const h of [...m, ...a]) {
      assert.equal(h.kind, "regular");
      assert.equal(h.confirmed, true);
      assert.ok(h.key !== undefined);
    }
    // Alsace-Moselle contains every holiday of the mainland
    const mDates = new Set(m.map((h) => h.date));
    assert.ok(
      m.every((h) => a.some((x) => x.date === h.date && x.name === h.name)),
      String(y),
    );
    const extra = a.filter((h) => !mDates.has(h.date)).map((h) => h.key);
    assert.deepEqual(extra, ["good-friday", "saint-stephens"], String(y));
  }
});

test("フランス: 2 つの祝日が同じ日に当たる年は復活祭から決まる祝日の名称で 1 件（2008 年の 5 月 1 日）", () => {
  const may = metropole.holidaysInYear(2008).filter((h) => h.date === "2008-05-01");
  assert.deepEqual(
    may.map((h) => [h.name, h.key]),
    [["Ascension", "ascension"]],
  );
  // keys: ["labour-day"] does not match in 2008 (there is only one key)
  const c = createCalendar({
    holidayProvider: metropole,
    openRecurringRules: [{ holiday: true, keys: ["labour-day"] }],
  });
  assert.equal(c.isBusinessDay("2008-05-01"), false);
  assert.equal(c.isBusinessDay("2009-05-01"), true);
});

test("フランス: 識別子と英語名、復活祭から決まる日付の例", () => {
  const keys: KnownFrHolidayKey[] = [
    "new-year",
    "easter-monday",
    "labour-day",
    "victory-in-europe",
    "ascension",
    "pentecost-monday",
    "bastille",
    "assumption",
    "all-saints",
    "armistice",
    "christmas",
  ];
  assert.deepEqual(
    metropole.holidaysInYear(2026).map((h) => h.key),
    keys,
  );
  const by = (p: typeof metropole, date: string) =>
    p.holidaysInYear(Number(date.slice(0, 4))).find((h) => h.date === date);
  assert.deepEqual(by(metropole, "2026-04-06"), {
    date: "2026-04-06",
    name: "Lundi de Pâques",
    names: { en: "Easter Monday" },
    kind: "regular",
    confirmed: true,
    key: "easter-monday",
  });
  assert.equal(by(metropole, "2026-05-14")?.key, "ascension");
  assert.equal(by(metropole, "2026-05-25")?.key, "pentecost-monday");
  assert.equal(by(alsaceMoselle, "2026-04-03")?.name, "Vendredi saint");
  assert.equal(by(alsaceMoselle, "2026-12-26")?.name, "2ème jour de Noël");
  assert.equal(by(metropole, "2026-04-03"), undefined, "本土に Vendredi saint はない");
});

test("フランス: 連帯の日（Lundi de Pentecôte を出勤日にする企業）は祝日の規則で書く", () => {
  const company = createCalendar({
    holidayProvider: metropole,
    closedWeekdays: [0, 6],
    openRecurringRules: [
      { holiday: true, keys: ["pentecost-monday"], name: "Journée de solidarité" },
    ],
  });
  assert.equal(company.dayInfoOn("2026-05-25").reason, "open-recurring");
  assert.equal(
    company.dayInfoOn("2026-05-25").holiday?.name,
    "Lundi de Pentecôte",
    "法律上は祝日のまま",
  );
  assert.equal(company.isBusinessDay("2026-05-14"), false, "Ascension は休業のまま");
  // A Date is judged in Europe/Paris (daylight saving time: May 24 22:30Z is the 25th 00:30)
  assert.equal(company.isHoliday(new Date("2026-05-24T22:30:00Z")), true);
});

test("フランス: 対応年の外は out-of-range", () => {
  for (const y of [1999, 2100]) {
    assert.throws(
      () => metropole.holidaysInYear(y),
      (e: unknown) => isBizdaysError(e) && e.code === "out-of-range",
    );
  }
  assert.ok(Object.isFrozen(metropole.holidaysInYear(2026)));
  assert.ok(Object.isFrozen(metropole.holidaysInYear(2026)[0]));
});

test("フランス: 対応年（2000〜2099 年）で 2 つの祝日が同じ日に当たるのは、2008 年の 5 月 1 日と、2059・2070・2081・2092 年の 5 月 8 日だけ（ガイドの記述）", () => {
  // Counts from the rules the days on which a holiday tied to Easter (including Vendredi saint of
  // Alsace-Moselle) falls on a fixed-date holiday
  const fixed = ["01-01", "05-01", "05-08", "07-14", "08-15", "11-01", "11-11", "12-25", "12-26"];
  const found: string[] = [];
  for (let y = 2000; y <= 2099; y++) {
    const easter = Date.parse(`${easterSunday(y)}T00:00:00Z`);
    for (const offset of [-2, 1, 39, 50]) {
      const date = new Date(easter + offset * 86_400_000).toISOString().slice(0, 10);
      if (fixed.includes(date.slice(5))) found.push(date);
    }
  }
  assert.deepEqual(found, ["2008-05-01", "2059-05-08", "2070-05-08", "2081-05-08", "2092-05-08"]);
  // The provider returns that day as one entry (Ascension)
  for (const date of found) {
    const same = metropole.holidaysInYear(Number(date.slice(0, 4))).filter((h) => h.date === date);
    assert.deepEqual(
      same.map((h) => h.key),
      ["ascension"],
      date,
    );
  }
});
