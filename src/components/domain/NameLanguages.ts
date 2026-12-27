/** The languages that a name in other letters than a to z can be in, by their names in the language of the reader. */
import { Array, Struct } from "effect";

import { NameLanguage } from "#domain/Text";

import type { Wording } from "../Words.ts";

/** What a language is called. Browsers know the names of most, and those that they leave out are in our texts. */
export const nameLanguageOf = ({ format, messages }: Wording, language: NameLanguage): string => {
  const rare: Readonly<Partial<Record<NameLanguage, string>>> = messages.registry.rareLanguages;
  return rare[language] ?? format.language(language);
};

export const nameLanguages = (words: Wording) =>
  Array.sortWith(
    Array.map(NameLanguage.literals, (value) => ({ value, label: nameLanguageOf(words, value) })),
    Struct.get("label"),
    words.format.order,
  );
