/** The fields of what people say about themselves, which are the same wherever they are filled in. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Html } from "effect/ui/html";

import { endonymOf, inOrder, type Language } from "#domain/Language";
import type { CurrencyCode } from "#domain/Text";
import { NewsChoice } from "#domain/Vocabulary";
import { timeZones } from "#localization/Names";

import { ListPlaces } from "./Address.ts";
import type { Fields, Labelled } from "./Fields.ts";
import type * as Form from "./Form.ts";
import type { Wording } from "./Words.ts";

/** The languages to choose from, each by its own name. What somebody has already is among them, also where it is offered no more. */
export const languageOptions = (offered: ReadonlyArray<Language>, current: ReadonlyArray<Language> = []) =>
  Array.map(inOrder([...offered, ...current]), (value) => ({ value, label: endonymOf(value) }));

/** How many mails with news and offers somebody can want. */
export const newsChoices = ({ messages }: Wording) =>
  Array.map(NewsChoice.literals, (value) => ({ value, label: messages.vocabulary.newsChoice[value] }));

export const currencyChoices = (words: Wording, codes: ReadonlyArray<{ readonly code: CurrencyCode }>) =>
  Array.map(codes, ({ code }) => ({ value: code, label: currencyName(words, code) }));
export const currencyName = ({ format }: Wording, code: CurrencyCode): string => `${format.currency(code)} (${code})`;

/** How a name is read. In Japan everybody is asked for that, and elsewhere only who has said it already. */
export const ReadingField = <M, Whole extends object>(
  fields: Fields<M, Whole>,
  cell: Form.Cell<string | undefined, Whole>,
  address: { readonly country: string } | null,
  texts: { readonly label: string; readonly hint: string },
  said = "",
) => (said !== "" || address?.country === "JP") && fields.text({ ...cell, value: cell.value ?? "" }, texts);

const Zones = Html.component({
  name: "Zones",
  props: Schema.Struct({}),
  model: Schema.Null,
  message: Schema.Never,
  queries: { list: { query: ListPlaces, args: () => ({}) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ queries }) =>
    Option.match(AsyncResult.value(queries.list), { onNone: () => [], onSome: ({ timeZones: zones }) => zones }),
});

/** The one that was chosen stays a choice, even before the list is there. */
const zonesWith = (words: Wording, zones: ReadonlyArray<string>, chosen: string | null) =>
  timeZones(
    words.format,
    chosen === null || Array.contains(zones, chosen) ? zones : [chosen, ...zones],
    words.openedAt,
  );

/** The time zone of something that needs one. */
export const OwnZoneField = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<string, Whole>,
  labelled: Labelled,
) =>
  Zones(h, {
    view: (zones) => fields.select(cell, { ...labelled, options: zonesWith(words, zones, cell.value) }),
  });

/** A time zone, or none for the one that the browser tells. */
export const ZoneField = <M, Whole extends object>(
  h: Html.H<M>,
  words: Wording,
  fields: Fields<M, Whole>,
  cell: Form.Cell<string | null, Whole>,
  texts: { readonly label: string; readonly none: string },
) =>
  Zones(h, {
    view: (zones) =>
      fields.optionalSelect(cell, {
        ...texts,
        options: zonesWith(words, zones, cell.value),
      }),
  });
