/** A text of wsctl that customers read, to be said in the words of the operator, in every language. */
import { Array, type Option, String, Struct } from "effect";
import { UiHttpApi } from "effect/ui";
import type { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Unfold } from "#components/Unfold";
import type { Wording } from "#components/Words";
import { endonymOf, type Language } from "#domain/Language";
import { OwnTextInput, placesIn, type UsualText, type Word, type WordState } from "#domain/OwnWords";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands, queries } from "../../Client.ts";

/** The text that is changed, in every language. */
export class FindText extends UiHttpApi.QueryService<FindText>()("staff/FindText", {
  ...queries,
  group: "look",
  endpoint: "texts",
}) {}
export class SaveText extends UiHttpApi.CommandService<SaveText>()("staff/SaveText", {
  ...commands,
  group: "look",
  endpoint: "saveText",
}) {}

/** Asks for the one with a key, among those that have the same letters in them. */
export const askedFor = (id: string, { languages }: Pick<Wording, "languages">) => ({
  query: { languages, view: "all" as const, search: id },
});
export const foundBy = (
  id: string,
  { texts }: { readonly texts: ReadonlyArray<UsualText> },
): Option.Option<UsualText> => Array.findFirst(texts, (text) => text.id === id);

const TextForm = Form.about("TextForm", OwnTextInput.fields.id, {
  input: OwnTextInput.mapFields(Struct.pick(["words"])),
  command: SaveText,
  args: ({ words }, id) => ({ payload: { id, words } }),
});

/** What is wrong with how a text is said, if something is. */
export const troubleOf = ({ setup: { ownWords: own } }: StaffTexts, state: WordState): string | null =>
  ({ own: null, usual: null, outdated: own.outdated, wrong: own.wrong })[state];

type Written = Pick<typeof OwnTextInput.Encoded, "words">;

export const OwnTextForm = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  { id, words: all }: UsualText,
  sent: M,
  {
    end,
    first = words.languages,
  }: {
    /** The languages that stand open. The others unfold. */
    readonly first?: ReadonlyArray<Language>;
    readonly end: (fields: Fields.Fields<M, Written>) => Form.Drawn<M>;
  },
) => {
  const own = texts.setup.ownWords;
  return TextForm(h, {
    key: id,
    props: {
      subject: id,
      initial: {
        words: Array.reduce(all, {}, (some, { language, own: text }) =>
          text === null ? some : { ...some, [language]: text },
        ),
      },
      success: texts.setup.versions.waits,
    },
    onEmit: { Sent: () => sent },
    view: (form) => {
      const fields = Fields.of(h, words, form);
      const cell = fields.cell("words");
      const field = ({ language, state, usual }: Word) =>
        fields.optionalText(
          {
            path: `words.${language}`,
            value: cell.value[language] ?? null,
            // What is left out stays as it was, so what is empty is said.
            set: (text) => cell.set({ ...cell.value, [language]: text ?? "" }),
          },
          {
            label: endonymOf(language),
            none: usual,
            hint: Array.join(
              Array.filter(
                [Array.isReadonlyArrayNonEmpty(placesIn(usual)) ? own.textHint : "", troubleOf(texts, state) ?? ""],
                String.isNonEmpty,
              ),
              " · ",
            ),
          },
        );
      const open = Array.flatMap(first, (language) => Array.filter(all, (word) => word.language === language));
      const others = Array.filter(all, ({ language }) => !Array.contains(first, language));
      return fields.form(
        ...Array.map(open, field),
        Array.isReadonlyArrayNonEmpty(others) &&
          Unfold(h, own.others(words.format.count(others.length)), ...Array.map(others, field)),
        end(fields),
      );
    },
  });
};
