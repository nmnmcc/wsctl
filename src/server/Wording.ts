/** Words, numbers and dates for someone in particular, and the operator's own texts in their language. */
import { Array, Context, Effect, Option, pipe } from "effect";

import { inOrder, isOwn, type Language, OwnLanguage, writtenWith } from "#domain/Language";
import { inUse } from "#domain/OwnWords";
import { languagesOffered, type Settings } from "#domain/Settings";
import { catalogs } from "#localization/Catalogs";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import type { RegistryFieldWords } from "#localization/catalogs/en/registryFields";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import type { Messages, SharedMessages } from "#localization/Messages";
import { inOwnWords } from "#localization/OwnWords";
import * as Words from "#localization/Words";

export type { Reads } from "#localization/Words";

/** The texts of the pages of a side. */
export interface PagesCatalog<Texts> {
  readonly shared: SharedMessages;
  readonly texts: Texts;
}

/** All that a plugin says in a language. */
export interface BroughtCatalog {
  readonly messages: Messages;
  /** What registries ask for with some domains. */
  readonly registryFields: RegistryFieldWords;
  readonly customer: PagesCatalog<CustomerTexts>;
  /** That for staff, if there is one. Without it no administrator can choose the language. */
  readonly staff: PagesCatalog<StaffTexts> | null;
}

type Brought = ReadonlyMap<Language, BroughtCatalog>;

const none: Brought = new Map();

/**
 * The catalogs of the languages that plugins bring, as far as these are on. Those of wsctl are always there, and are
 * not among them.
 */
export const BroughtCatalogs = Context.Reference<Effect.Effect<Brought>>("wsctl/server/Wording/BroughtCatalogs", {
  defaultValue: () => Effect.succeed(none),
});

const brought = Effect.flatten(BroughtCatalogs);

/** Every language of which the words are here. */
export const languagesHere = Effect.map(brought, (others): ReadonlyArray<Language> => [
  ...OwnLanguage.literals,
  ...others.keys(),
]);

/** In which languages somebody can read. */
export interface Readable {
  /** Those that they can choose. */
  readonly offered: ReadonlyArray<Language>;
  /** Those that there are, for whoever has chosen one that is not offered any more. */
  readonly here: ReadonlyArray<Language>;
  /** The one for whoever reads none of them: that of the company, or English where its plugin is gone. */
  readonly otherwise: Language;
}

const readableIn = (here: ReadonlyArray<Language>, offered: ReadonlyArray<Language>, { language }: Settings) => {
  const otherwise = Array.contains(here, language) ? language : "en";
  return { here, otherwise, offered: inOrder([otherwise, ...Array.intersection(offered, here)]) } satisfies Readable;
};

export const readableByCustomers = (settings: Settings) =>
  Effect.map(languagesHere, (here) => readableIn(here, languagesOffered(settings), settings));

/** Those in which the company writes. */
export const languagesWritten = (settings: Settings) =>
  Effect.map(readableByCustomers(settings), ({ offered }) => writtenWith(offered));

export const readableByStaff = (settings: Settings) =>
  Effect.map(brought, (others) => {
    const here = [
      ...OwnLanguage.literals,
      ...Array.flatMap([...others], ([language, { staff }]) => (staff === null ? [] : [language])),
    ];
    return readableIn(here, here, settings);
  });

/** A catalog, and the language that it is in. */
export interface Spoken {
  readonly language: Language;
  readonly messages: Messages;
}

/**
 * Finds the catalog of a language. Where its plugin is not there any more, it is the one of the language that the
 * company prefers, and if that is gone as well, the English one.
 */
const catalogAmong =
  (others: Brought, house: Language) =>
  (language: Language): Spoken =>
    pipe(
      [language, house],
      Array.map((one): Option.Option<Spoken> =>
        Option.map(Option.fromNullishOr(isOwn(one) ? catalogs[one] : others.get(one)?.messages), (messages) => ({
          language: one,
          messages,
        })),
      ),
      Option.firstSomeOf,
      Option.getOrElse((): Spoken => ({ language: "en", messages: catalogs.en })),
    );

export const catalogsBeside = (house: Language) => Effect.map(brought, (others) => catalogAmong(others, house));

/** The same for one language. */
export const catalogFor = (language: Language, house: Language): Effect.Effect<Spoken> =>
  isOwn(language)
    ? Effect.succeed({ language, messages: catalogs[language] })
    : Effect.map(catalogsBeside(house), (catalogIn) => catalogIn(language));

export const wordingFor = (reads: Words.Reads, settings: Settings) =>
  Effect.map(catalogFor(reads.language, settings.language), ({ language, messages }) =>
    Words.make({ ...reads, language }, settings, inOwnWords(language, inUse(settings.ownWords[language]), messages)),
  );
export type Wording = Effect.Success<ReturnType<typeof wordingFor>>;
