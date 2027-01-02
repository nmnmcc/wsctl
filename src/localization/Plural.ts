/**
 * The forms a word has with a number. Each language has its own, and the types
 * demand all that the language of a message has.
 */
import type { Language, OwnLanguage } from "#domain/Language";

/** The plural categories of each language, as CLDR defines them. */
export const categories = {
  en: ["one", "other"],
  "zh-Hans": ["other"],
  "zh-Hant": ["other"],
  ja: ["other"],
  de: ["one", "other"],
  fr: ["one", "many", "other"],
  "pt-BR": ["one", "many", "other"],
} as const satisfies Record<OwnLanguage, ReadonlyArray<Intl.LDMLPluralRule>>;

/** The same for any language, as the program that runs wsctl knows them. */
export const categoriesOf = (language: Language): ReadonlyArray<Intl.LDMLPluralRule> =>
  new Intl.PluralRules(language).resolvedOptions().pluralCategories;

/** A number, and how the reader writes it. */
export interface Count {
  readonly value: number;
  readonly text: string;
}

type Category<L extends OwnLanguage> = (typeof categories)[L][number];

/** A word in each of the forms that a language has. */
export type FormsOf<C extends Intl.LDMLPluralRule> = { readonly other: string } & Readonly<
  Record<Exclude<C, "other">, string>
>;

export type Forms<L extends OwnLanguage> = FormsOf<Category<L>>;

/**
 * Chooses the form of a language for a count: `plural(n, { one: "day", other: "days" })`.
 *
 * **Example** (French counts in three forms)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { pluralOf } from "#localization/Plural";
 *
 * const days = { one: "jour", many: "de jours", other: "jours" };
 * const plural = pluralOf("fr");
 *
 * deepStrictEqual(plural({ value: 0, text: "0" }, days), "jour");
 * deepStrictEqual(plural({ value: 2, text: "2" }, days), "jours");
 * deepStrictEqual(plural({ value: 1_000_000, text: "1 000 000" }, days), "de jours");
 * ```
 */
export const pluralOf = <L extends OwnLanguage>(language: L) => pluralsOf<Category<L>>(language);

/** Which form goes with a number. Brazil writes "0 arquivos", where CLDR has the zero of Portuguese as one thing. */
export const formWith = (language: string) => {
  const rules = new Intl.PluralRules(language);
  return (value: number): Intl.LDMLPluralRule => (value === 0 && language === "pt-BR" ? "other" : rules.select(value));
};

/** The same for a language that wsctl itself does not have, whose forms are named along with it. */
export const pluralsOf = <C extends Intl.LDMLPluralRule>(language: string) => {
  const formOf = formWith(language);
  return (count: Count, forms: FormsOf<C>): string => {
    const byCategory: Partial<Record<Intl.LDMLPluralRule, string>> = forms;
    return byCategory[formOf(count.value)] ?? forms.other;
  };
};
