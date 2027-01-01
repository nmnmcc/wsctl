/**
 * The languages wsctl speaks. They are named by language and script. A region is
 * part of a name only where the written language itself differs by region.
 *
 * Seven come with wsctl, and plugins bring others. What is stored in the
 * language of a plugin stays readable when the plugin is gone, so that a
 * language is any name of one, and whoever needs its words looks whether they
 * are there.
 */
import { Array, Option, Result, Schema, String } from "effect";

import { expects } from "./Problem.ts";

/** Those that come with wsctl. They are always there. */
export const OwnLanguage = Schema.Literals(["en", "zh-Hans", "zh-Hant", "ja", "de", "fr", "pt-BR"]);
export type OwnLanguage = typeof OwnLanguage.Type;

/**
 * The name of another one: a language, and where it matters its script and its region, such as `es` or `sr-Latn-RS`.
 * It is the same in a form and on the way as it is here, as those of wsctl are.
 */
export const BroughtLanguage = Schema.toType(
  Schema.String.check(
    Schema.isPattern(/^[a-z]{2,3}(?:-[A-Z][a-z]{3})?(?:-(?:[A-Z]{2}|\d{3}))?$/u, expects("language")),
  ).pipe(Schema.brand("Language")),
);
export type BroughtLanguage = typeof BroughtLanguage.Type;

export const Language = Schema.Union([OwnLanguage, BroughtLanguage]);
export type Language = typeof Language.Type;

const endonyms: Readonly<Record<OwnLanguage, string>> = {
  en: "English",
  "zh-Hans": "简体中文",
  "zh-Hant": "繁體中文",
  ja: "日本語",
  de: "Deutsch",
  fr: "Français",
  "pt-BR": "Português (Brasil)",
};

const monograms: Readonly<Record<OwnLanguage, string>> = {
  en: "EN",
  "zh-Hans": "简",
  "zh-Hant": "繁",
  ja: "日",
  de: "DE",
  fr: "FR",
  "pt-BR": "PT",
};

const colons: Readonly<Record<OwnLanguage, string>> = {
  en: ": ",
  "zh-Hans": "：",
  "zh-Hant": "：",
  ja: "：",
  de: ": ",
  fr: "\u202f: ",
  "pt-BR": ": ",
};

const isOneOfOurs = Schema.is(OwnLanguage);

export const isOwn = (language: Language): language is OwnLanguage => isOneOfOurs(language);

/**
 * The language that a plugin names in small letters, as it names all that it brings: `sr-latn` is `sr-Latn`. Those that
 * come with wsctl are none of them.
 */
export const broughtAs = (name: string): Option.Option<BroughtLanguage> =>
  Result.try(() => Intl.getCanonicalLocales(name)).pipe(
    Result.getSuccess,
    Option.flatMap(Array.head),
    Option.filter(Schema.is(BroughtLanguage)),
    Option.filter((language) => !isOwn(language)),
  );

/** Languages in the order in which people find them everywhere: those that come with wsctl, and then the others. */
export const inOrder = (languages: ReadonlyArray<Language>): ReadonlyArray<Language> => [
  ...Array.filter(OwnLanguage.literals, (own) => Array.contains(languages, own)),
  ...Array.dedupe(Array.filter(languages, (language) => !isOwn(language))),
];

/** Those in which a company writes: all that come with wsctl, and the others that it offers its customers. */
export const writtenWith = (offered: ReadonlyArray<Language>): Array.NonEmptyReadonlyArray<Language> =>
  Array.appendAll(
    OwnLanguage.literals,
    Array.filter(offered, (language) => !isOwn(language)),
  );

/** A language by its own name, which is how people look for theirs. Names of others are as CLDR has them. */
export const endonymOf = (language: Language): string => {
  if (isOwn(language)) return endonyms[language];
  const name = new Intl.DisplayNames(language, { type: "language" }).of(language) ?? language;
  return `${String.toLocaleUpperCase(language)(String.takeLeft(1)(name))}${String.slice(1)(name)}`;
};

/** A sign for each where there is room for no more, such as in a row of all of them. */
export const monogramOf = (language: Language): string =>
  isOwn(language) ? monograms[language] : String.toUpperCase(new Intl.Locale(language).language);

/** The scripts that are written from right to left and have languages of today. */
const fromTheRight = ["Adlm", "Arab", "Hebr", "Nkoo", "Rohg", "Syrc", "Thaa"];

/** Where a line of it begins, as HTML says it. */
export const directionOf = (language: Language): "ltr" | "rtl" => {
  const { script = "Latn" } = new Intl.Locale(language).maximize();
  return Array.contains(fromTheRight, script) ? "rtl" : "ltr";
};

/** Puts a name in front of a value, with the colon of a language. */
export const naming =
  (language: Language) =>
  (name: string, value: string): string =>
    `${name}${isOwn(language) ? colons[language] : ": "}${value}`;

/** Where browsers find the texts of pages in a language that a plugin brings. */
export const CatalogPlace = Schema.Struct({
  /** The path of the module that has them, below the address of the installation. */
  path: Schema.TemplateLiteral(["/", Schema.String]),
  /** Whether it has all of them. What it lacks is said in English. */
  isWhole: Schema.Boolean,
});
export type CatalogPlace = typeof CatalogPlace.Type;
