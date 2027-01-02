/** The words of plugins, as the loader reads them: each in English, and in every other language that has it. */
import { Array, Option, Predicate, Record, Schema, String, Struct } from "effect";

import { checksIn } from "#domain/Checks";
import { type Field, fieldsOf, type SettingsSchema, type Words } from "#domain/Modules";
import { ofCheck } from "#domain/Problem";
import { languagesOf } from "#domain/Translated";
import type { Plugin } from "#plugin/Plugin";
import { isDemanding, isSetting } from "#plugin/Setting";

export const Text = Schema.NonEmptyString;

export const SettingWords = Schema.Struct({
  label: Text,
  hint: Schema.optionalKey(Text),
  choices: Schema.optionalKey(Schema.Record(Schema.String, Text)),
});

/** A text of the plugin in a language, if the words of that language have it where English does. */
const textAt = (words: unknown, path: ReadonlyArray<string>): Option.Option<string> =>
  Array.reduce(path, Option.some(words), (at, key) =>
    Option.flatMap(at, (value) => (Predicate.hasProperty(value, key) ? Option.some(value[key]) : Option.none())),
  ).pipe(Option.filter(Predicate.isString), Option.filter(String.isNonEmpty));

/** A text of the plugin in every language that has it. English always does. */
export const inEvery = (texts: Plugin["texts"], english: string, path: ReadonlyArray<string>): Words => ({
  ...Record.fromEntries(
    Array.flatMap(languagesOf(texts), (language) =>
      Option.match(textAt(texts[language], path), { onNone: () => [], onSome: (text) => [[language, text] as const] }),
    ),
  ),
  en: english,
});

/** A text of a module in every language, which is this one in English and stands there among its words. */
export type Say = (english: string, ...path: ReadonlyArray<string>) => Words;

/** What is wrong with a setting that is asked for on an occasion only. */
const wrongOccasion = (
  { occasion }: ReturnType<typeof fieldsOf>[number],
  fields: ReadonlyArray<ReturnType<typeof fieldsOf>[number]>,
  settings: SettingsSchema,
): ReadonlyArray<string> => {
  if (occasion === null) return [];
  const other = Array.findFirst(fields, ({ name }) => name === occasion.setting);
  const canBe = Option.exists(other, ({ input }) =>
    Predicate.isBoolean(occasion.is)
      ? input._tag === "Flag"
      : input._tag === "Choice" && Array.contains(input.choices, occasion.is),
  );
  return [
    ...(canBe ? [] : [`is asked for when ${occasion.setting} is ${occasion.is}, which nobody can choose.`]),
    ...(!occasion.isDemanded || isDemanding(settings)
      ? []
      : ["is demanded on an occasion, which only settings made with Setting.Struct do."]),
  ];
};

/** What is wrong with the settings of something, apart from their words. */
export const wrongSettings = (settings: SettingsSchema, of: string): ReadonlyArray<string> => {
  const fields = fieldsOf(settings);
  const unnamed = Array.filter(checksIn(settings.ast, of), ({ check }) => Option.isNone(ofCheck(check)));
  return [
    ...Array.map(
      unnamed,
      ({ check, path }) =>
        `A check of ${path} has no words for what is wrong: ${check.annotations?.expected ?? "it expects something"}. Setting.like shows an example instead.`,
    ),
    ...Array.flatMap(fields, (field) => [
      ...(isSetting(Struct.get(settings.fields, field.name))
        ? []
        : [`The setting ${field.name} of ${of} is no shape of Setting, so no form can draw it.`]),
      ...Array.map(
        wrongOccasion(field, fields, settings),
        (problem) => `The setting ${field.name} of ${of} ${problem}`,
      ),
    ]),
  ];
};

/** Whether a choice says by itself what it is, as a currency does by its code. */
const isCode = (choice: string): boolean => /^[A-Z\d]+$/u.test(choice);

/** Settings with the words that stand at them, and those whose words are missing. */
export const labelled = (
  fields: ReturnType<typeof fieldsOf>,
  {
    of,
    ours = {},
    say,
    words,
  }: {
    readonly words: Readonly<Record<string, typeof SettingWords.Type>>;
    /** What wsctl itself has the words for. */
    readonly ours?: Readonly<Record<string, Pick<Field, "choices" | "hint" | "label">>>;
    readonly say: Say;
    readonly of: string;
  },
): { readonly fields: ReadonlyArray<Field>; readonly missing: ReadonlyArray<string> } => ({
  fields: Array.map(fields, ({ name, ...shape }): Field => {
    const own = ours[name];
    if (own !== undefined) return { name, ...shape, ...own };
    const { choices = {}, hint, label = name } = words[name] ?? {};
    return {
      name,
      ...shape,
      label: say(label, "settings", name, "label"),
      hint: hint === undefined ? null : say(hint, "settings", name, "hint"),
      choices: Record.map(choices, (text, value) => say(text, "settings", name, "choices", value)),
    };
  }),
  missing: Array.flatMap(fields, ({ input, name }) => {
    if (ours[name] !== undefined) return [];
    const own = words[name];
    if (own === undefined) return [`The English words of the setting ${name} of ${of} are missing.`];
    return Array.map(
      Array.filter(
        input._tag === "Choice" ? input.choices : [],
        (choice) => !isCode(choice) && !Record.has(own.choices ?? {}, choice),
      ),
      (choice) => `The English words of the choice ${choice} of the setting ${name} of ${of} are missing.`,
    );
  }),
});
