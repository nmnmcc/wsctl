import { assert, describe, it } from "@effect/vitest";
import { Array, DateTime, Duration, Effect, Option, Schema, String } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { type Language, OwnLanguage } from "#domain/Language";
import { Quantity } from "#domain/Metering";
import * as Rate from "#domain/Rate";
import { CountryCode, CurrencyCode, HostName } from "#domain/Text";
import * as Format from "#localization/Format";
import { accepted, languageFor, regionFor } from "#localization/Negotiation";
import * as Words from "#localization/Words";

const formatFor = (language: Language, region: string | null = null) =>
  Format.make({
    language,
    region: region === null ? null : CountryCode.make(region),
    timeZone: DateTime.zoneMakeNamedUnsafe("Asia/Tokyo"),
  });

const money = (amount: number, code: string, decimals: number) => ({
  amount: Amount.Amount.make(amount),
  currency: { code: CurrencyCode.make(code), decimals },
});

/** Spaces of all widths read alike. */
const plain = (text: string) => String.replaceAll(/\s/gu, " ")(text);

describe("Format", () => {
  it("writes the size of a file", () => {
    const sizes = [1, 2000, 1024 ** 2, 1.5 * 1024 ** 2, 8 * 1024 ** 2];
    assert.deepStrictEqual(
      Array.map(sizes, (size) => plain(formatFor("de").fileSize(size))),
      ["1 kB", "2 kB", "1 MB", "1,5 MB", "8 MB"],
    );
    assert.strictEqual(plain(formatFor("fr").fileSize(1.5 * 1024 ** 2)), "1,5 Mo");
  });

  it("keeps a number in one line with its unit", () => {
    for (const language of OwnLanguage.literals) {
      const { fileSize, quantity } = formatFor(language);
      assert.notInclude(fileSize(8 * 1024 ** 2), " ");
      assert.notInclude(quantity(Quantity.make(10_000)), " ");
    }
    const { translate } = Words.make(
      { language: "de", region: null, timeZone: null },
      { language: "en", timeZone: null },
      null,
    );
    assert.strictEqual(translate({ de: "10 GB mehr Speicher" }), "10\u00a0GB mehr Speicher");
    assert.strictEqual(translate({ en: "3 Boxes" }), "3 Boxes");
  });

  it("has a space beside the word between Chinese names and those in other letters", () => {
    const { duration, list } = formatFor("zh-Hans");
    assert.strictEqual(list(["INV-2", "INV-5"]), "INV-2 和 INV-5");
    assert.strictEqual(list(["入门版", "注册"]), "入门版和注册");
    assert.strictEqual(list(["3 天", "6 天", "9 天"]), "3 天、6 天和 9 天");
    assert.strictEqual(list(["入门版（3）", "“和”"]), "入门版（3）和“和”");
    assert.strictEqual(duration(Duration.minutes(185)), "3 小时和 5 分钟");
    assert.strictEqual(formatFor("zh-Hant").list(["SPF", "DMARC 紀錄"]), "SPF 和 DMARC 紀錄");
  });

  it("calls every place as an address there does", () => {
    const called = (code: string) =>
      Array.map(OwnLanguage.literals, (language) => formatFor(language).country(CountryCode.make(code)));
    assert.deepStrictEqual(called("HK"), ["Hong Kong", "香港", "香港", "香港", "Hongkong", "Hong Kong", "Hong Kong"]);
    assert.deepStrictEqual(called("MO"), ["Macao", "澳门", "澳門", "マカオ", "Macau", "Macao", "Macau"]);
    assert.strictEqual(formatFor("en").country(CountryCode.make("GB")), "United Kingdom");
  });

  it("writes what is below zero with a minus, except where it is typed over", () => {
    const { amount, money: told, moneyChange, offset, parseAmount, shareChange } = formatFor("en");
    const credited = money(-5355, "EUR", 2);
    assert.deepStrictEqual(Array.map([told(credited), moneyChange(credited), offset(-7), shareChange(4, 3)], plain), [
      "−€53.55",
      "−€53.55",
      "−7 days",
      "−25%",
    ]);
    assert.strictEqual(amount(credited), "-53.55");
    // Whoever copies one into a field has it read all the same.
    assert.deepStrictEqual(parseAmount("−53.55", 2), Option.some(credited.amount));
  });

  it("writes hours of work with their minutes", () => {
    assert.deepStrictEqual(Array.map([0, 5, 424, 60_600], formatFor("de").worked), [
      "0:00",
      "0:05",
      "7:04",
      "1.010:00",
    ]);
  });

  it("reads some time however people write it down", () => {
    const { parseWorked } = formatFor("en");
    const quarter = [
      "1:15",
      "01:15",
      "1 h 15",
      "1h15min",
      "1 Std. 15 Min.",
      "75 min",
      "75分",
      "1時間15分",
      "1小时15分钟",
      "１：１５",
      "1.25",
    ];
    assert.deepStrictEqual(Array.dedupe(Array.map(quarter, parseWorked)), [Option.some(75)]);
    // A number alone counts hours, with the decimals of the reader.
    assert.deepStrictEqual(Array.map(["2", "2 h", "0,5 heures", "1.5"], formatFor("fr").parseWorked), [
      Option.some(120),
      Option.some(120),
      Option.some(30),
      Option.none(),
    ]);
    assert.deepStrictEqual(
      Array.map(["", "1:75", "soon", "1:", "h"], parseWorked),
      Array.makeBy(5, () => Option.none()),
    );
  });

  it("writes amounts as the reader does", () => {
    const told = Array.map(
      [formatFor("en", "IN"), formatFor("de"), formatFor("de", "CH"), formatFor("fr"), formatFor("pt-BR")],
      (format) => plain(format.money(money(1_234_567_50, "EUR", 2))),
    );
    assert.deepStrictEqual(told, [
      "€12,34,567.50",
      "1.234.567,50 €",
      "EUR 1'234'567.50",
      "1 234 567,50 €",
      "€ 1.234.567,50",
    ]);
  });

  it("writes all numbers of English with the same signs, wherever its reader is", () => {
    for (const region of [null, "DE", "FR", "SE", "BR", "IN", "ZA", "CH"]) {
      const format = formatFor("en", region);
      const amount = format.money(money(9, "EUR", 2));
      const sign = String.includes(",")(amount) ? "," : ".";
      const others = [
        format.quantity(Quantity.make(402)),
        format.rate(Rate.Rate.make(125)),
        format.decimal(0.5),
        format.fileSize(1.5 * 1024 ** 2),
        format.duration(Duration.millis(1500)),
        format.amount(money(9, "EUR", 2)),
        format.percentage(Rate.Rate.make(125)),
      ];
      for (const text of others) assert.include(text, sign, `${region}`);
      assert.deepStrictEqual(format.parseDecimal(`0${sign}5`), Option.some(0.5));
    }
  });

  it("writes amounts with the decimals of their currency", () => {
    assert.strictEqual(formatFor("ja").money(money(1500, "JPY", 0)), "￥1,500");
    assert.strictEqual(plain(formatFor("en").money(money(1_234_567, "KWD", 3))), "KWD 1,234.567");
  });

  it("never writes an estimate as if it were exact", () => {
    const sum = { ...money(1040, "EUR", 2), isEstimate: true } as const;
    const ways = (format: ReturnType<typeof formatFor>) =>
      Array.map([format.money(sum), format.shortMoney(sum), format.moneyChange(sum), format.amount(sum)], plain);
    assert.deepStrictEqual(ways(formatFor("en")), ["~€10.40", "~€10.40", "~+€10.40", "~10.40"]);
    assert.deepStrictEqual(ways(formatFor("de")), ["≈10,40 €", "≈10,40 €", "≈+10,40 €", "≈10,40"]);
    assert.deepStrictEqual(
      Array.map([formatFor("fr"), formatFor("ja"), formatFor("zh-Hans")], (format) => plain(format.money(sum))),
      ["≃10,40 €", "約€10.40", "~€10.40"],
    );
  });

  it("keeps every digit of the greatest amounts", () => {
    assert.strictEqual(formatFor("en").amount(money(Number.MAX_SAFE_INTEGER, "EUR", 2)), "90071992547409.91");
  });

  it("writes periods with their last day", () => {
    const period = { start: CalendarDate.make("2027-01-01"), end: CalendarDate.make("2028-01-01") };
    const told = Array.map(OwnLanguage.literals, (language) => plain(formatFor(language).period(period)));
    for (const text of told) {
      assert.include(text, "2027");
      assert.notInclude(text, "2028");
    }
  });

  it("writes a span with the same signs as a day, and what lasts in whole words", () => {
    const span = { from: CalendarDate.make("2026-12-27"), until: CalendarDate.make("2027-01-26") };
    const chinese = Array.map(["zh-Hans", "zh-Hant"] as const, (language) => formatFor(language).span(span));
    assert.deepStrictEqual(
      chinese,
      Array.makeBy(2, () => "2026年12月27日至2027年1月26日"),
    );
    assert.strictEqual(formatFor("zh-Hans").span({ ...span, until: span.from }), "2026年12月27日");
    // A line ends beside the dash only.
    assert.match(formatFor("en").span(span), /^27\u00a0Dec\u00a02026\s–\s26\u00a0Jan\u00a02027$/u);
    const lasting = Array.map(["de", "fr", "zh-Hans", "ja"] as const, (language) =>
      Array.map(["8 hours", "3 days"] as const, (took) =>
        plain(formatFor(language).duration(Duration.fromInputUnsafe(took))),
      ),
    );
    assert.deepStrictEqual(lasting, [
      ["8 Stunden", "3 Tage"],
      ["8 heures", "3 jours"],
      ["8 小时", "3 天"],
      ["8 時間", "3 日"],
    ]);
  });

  it("tells how long people waited in whole minutes, and in one if it was over sooner", () => {
    const from = DateTime.makeUnsafe("2026-12-28T14:00:00Z");
    const told = Array.map(["3 seconds", "80 seconds", "100 seconds", "61 minutes"] as const, (took) =>
      plain(formatFor("en").lasted(from, DateTime.addDuration(from, took))),
    );
    assert.deepStrictEqual(told, ["1 minute", "1 minute", "2 minutes", "1 hour and 1 minute"]);
  });

  it("names days of the week that follow each other", () => {
    // A Monday.
    const from = CalendarDate.make("2001-01-01");
    const week = { from, until: CalendarDate.make("2001-01-05") };
    assert.strictEqual(plain(formatFor("en").weekdays(week)), "Monday – Friday");
    assert.strictEqual(plain(formatFor("de").weekdays({ from, until: from })), "Montag");
    assert.strictEqual(plain(formatFor("pt-BR").weekdays(week)), "segunda a sexta-feira");
    assert.strictEqual(plain(formatFor("pt-BR").weekdays({ from, until: from })), "segunda-feira");
  });

  it("says which time zone a moment is in", () => {
    const noon = DateTime.makeUnsafe("2027-03-01T03:00:00Z");
    assert.include(formatFor("ja").instantWithZone(noon), "12");
    assert.match(formatFor("en").instantWithZone(noon), /GMT\+9|UTC\+9|JST/u);
  });

  it("tells times in UTC, and says so once, where nobody knows the zone of the reader", () => {
    const startedAt = DateTime.makeUnsafe("2027-03-01T03:00:00Z");
    const endedAt = DateTime.makeUnsafe("2027-03-01T04:30:00Z");
    const written = Format.make({ language: "de", region: null, timeZone: null });
    assert.deepStrictEqual(
      Array.map(
        [
          written.instant(startedAt),
          written.recent(startedAt, endedAt),
          written.time(startedAt),
          written.times({ startedAt, endedAt }),
          written.instantWithZone(startedAt),
          written.day(CalendarDate.make("2027-03-01")),
        ],
        plain,
      ),
      [
        "01.03.2027, 03:00 UTC",
        "1. März, 03:00 UTC",
        "03:00 UTC",
        "03:00–04:30 Uhr UTC",
        "01.03.2027, 03:00 UTC",
        "01.03.2027",
      ],
    );
  });

  it("writes a time the same way with a day, without its year, and alone, and never breaks it", () => {
    const night = DateTime.makeUnsafe("2026-12-27T15:05:00Z");
    const written = (language: Language, region: string | null = null) => {
      const { instant, recent, time } = formatFor(language, region);
      return { time: time(night), moments: [instant(night), recent(night, night)] };
    };
    for (const language of OwnLanguage.literals) {
      for (const region of [null, "US", "CA", "GB", "CH", "TW"]) {
        const { moments, time } = written(language, region);
        assert.notMatch(time, / /u);
        for (const moment of moments) assert.isTrue(String.endsWith(time)(moment), moment);
      }
    }
    assert.deepStrictEqual(written("en").moments, ["28 Dec 2026, 12:05\u00a0am", "28 Dec, 12:05\u00a0am"]);
    assert.deepStrictEqual(written("de").moments, ["28.12.2026, 00:05", "28. Dez., 00:05"]);
    assert.deepStrictEqual(written("zh-Hant").moments, ["2026年12月28日 凌晨12:05", "12月28日 凌晨12:05"]);
  });

  it("leaves out the year of a recent moment, and the time of one long ago", () => {
    const now = DateTime.makeUnsafe("2026-12-28T03:00:00Z");
    const written = (moment: string) => plain(formatFor("en").recent(DateTime.makeUnsafe(moment), now));
    assert.strictEqual(written("2026-01-02T03:04:00Z"), "2 Jan, 12:04 pm");
    assert.strictEqual(written("2025-12-28T03:00:00Z"), "28 Dec 2025");
    // It is another year already where the reader is.
    assert.strictEqual(written("2025-12-31T15:00:00Z"), "1 Jan, 12:00 am");
  });

  it("has moments in fields on the clocks of the reader, and reads them back", () => {
    const { localTime, parseLocalTime } = formatFor("en");
    const moment = DateTime.makeUnsafe("2026-01-11T22:30:00Z");
    assert.strictEqual(localTime(moment), "2026-01-12T07:30");
    assert.deepStrictEqual(parseLocalTime("2026-01-12T07:30"), Option.some(moment));
    assert.deepStrictEqual(parseLocalTime(""), Option.none());
  });

  it("shows domains in the script they were registered in", () => {
    assert.strictEqual(formatFor("de").host(HostName.make("xn--bcher-kva.example")), "bücher.example");
  });

  it("does not take the separator of groups for that of decimals", () => {
    const parsed = Array.map(
      [
        formatFor("de").parseAmount("1.234,50", 2),
        formatFor("de").parseAmount("12.50", 2),
        formatFor("en").parseAmount("1,234.50", 2),
        formatFor("en").parseAmount("12,50", 2),
        formatFor("fr").parseAmount("1 234,5", 2),
        formatFor("de", "CH").parseAmount("1'234.50", 2),
        formatFor("en", "IN").parseAmount("1,23,456", 2),
        formatFor("ja").parseAmount("１，２３４", 0),
      ],
      Option.getOrNull,
    );
    assert.deepStrictEqual<ReadonlyArray<number | null>>(parsed, [
      123_450,
      null,
      123_450,
      null,
      123_450,
      123_450,
      12_345_600,
      1234,
    ]);
  });

  const regions = [null, "US", "IN", "CH", "CA", "ZA", "BR", "PT", "HK", "JP", "AT", "SG", "EG"];
  it.effect.prop(
    "reads back what it writes, in every language and region",
    [Schema.Int.check(Schema.isBetween({ minimum: -1e12, maximum: 1e12 })), Schema.Literals([0, 2, 3])],
    ([amount, decimals]) =>
      Effect.sync(() => {
        for (const language of OwnLanguage.literals) {
          for (const region of regions) {
            const format = formatFor(language, region);
            const written = format.amount(money(amount, "XTS", decimals));
            assert.deepStrictEqual(
              format.parseAmount(written, decimals),
              Option.some(Amount.Amount.make(amount)),
              `${language} ${region ?? ""} ${written}`,
            );
          }
        }
      }),
  );
});

describe("Negotiation", () => {
  it("finds the language that serves a reader best", () => {
    const served = Array.map(
      [
        "zh-TW,zh;q=0.9,en;q=0.8",
        "zh-HK",
        "zh-CN",
        "zh-SG",
        "pt-PT",
        "de-AT",
        "fr-CA,en;q=0.5",
        "ko, ja;q=0.5",
        "*",
        "",
      ],
      (header) => languageFor(accepted(header), "en", OwnLanguage.literals),
    );
    assert.deepStrictEqual(served, ["zh-Hant", "zh-Hant", "zh-Hans", "zh-Hans", "pt-BR", "de", "fr", "ja", "en", "en"]);
  });

  it("takes the region from the language that is shown", () => {
    assert.strictEqual(regionFor(accepted("zh-HK,en-GB;q=0.8"), "zh-Hant"), "HK");
    assert.strictEqual(regionFor(accepted("zh-HK,en-GB;q=0.8"), "en"), "GB");
    assert.isNull(regionFor(accepted("zh-HK,en-GB;q=0.8"), "de"));
    assert.isNull(regionFor(accepted("en"), "en"));
  });
});
