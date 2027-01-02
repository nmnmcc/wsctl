/** Which language and which conventions someone gets. */
import { match } from "@formatjs/intl-localematcher";
import { Array, Option, pipe, Result, Schema, String } from "effect";
import Negotiator from "negotiator";

import type { Language } from "#domain/Language";
import { CountryCode } from "#domain/Text";

const isCountry = Schema.is(CountryCode);

const parse = (tag: string): Option.Option<Intl.Locale> =>
  Result.getSuccess(Result.try({ try: () => new Intl.Locale(tag), catch: () => undefined }));

/** Nobody reads so many languages that more is needed to name them. A header may be as long as the mail that has it. */
const longest = 1000;

/** The languages a browser asks for, the preferred one first. */
export const accepted = (header: string | undefined): ReadonlyArray<string> =>
  pipe(
    new Negotiator({ headers: { "accept-language": String.takeLeft(longest)(header ?? "") } }).languages(),
    Array.filter((tag) => Option.isSome(parse(tag))),
  );

/**
 * The language that serves someone best who reads the languages of `tags`. A
 * language that is not available may be served by one that its readers
 * understand, as CLDR knows them.
 */
export const languageFor = <L extends Language>(
  tags: ReadonlyArray<string>,
  fallback: L,
  offered: ReadonlyArray<L>,
): L => {
  const matched = match(tags, offered, fallback);
  return Option.getOrElse(
    Array.findFirst(offered, (language) => language === matched),
    () => fallback,
  );
};

/** The same for somebody of whom only the country is known, by the language that most people there read. */
export const languageIn = <L extends Language>(country: CountryCode, fallback: L, offered: ReadonlyArray<L>): L =>
  languageFor([new Intl.Locale("und", { region: country }).maximize().baseName], fallback, offered);

const spoken = (locale: Intl.Locale): string => {
  const { language, script } = locale.maximize();
  return `${language}-${script ?? ""}`;
};

/** The region that the browser names along with the language, if it does. */
export const regionFor = (tags: ReadonlyArray<string>, language: Language): CountryCode | null =>
  pipe(
    tags,
    Array.map(parse),
    Array.getSomes,
    Array.filter((locale) => spoken(locale) === spoken(new Intl.Locale(language))),
    Array.findFirst((locale) => isCountry(locale.region)),
    Option.map((locale) => locale.region),
    Option.filter(isCountry),
    Option.getOrNull,
  );
