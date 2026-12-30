/**
 * Where a visitor is taken to be for the taxes of what they order, and in which currency they pay. The account of a customer
 * says both.
 */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListPlaces } from "#components/Address";
import { SelectField } from "#components/Control";
import { Choose } from "#components/Rereading";
import { Words } from "#components/Words";
import { countries } from "#localization/Names";

import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const Message = UiSchema.TaggedEnum({
  Picked: { choice: Schema.Literals(["country", "currency"]), value: Schema.String },
});

export const TaxPlace = Html.component({
  name: "TaxPlace",
  props: Schema.Struct({
    /** Whether a form beside it asks where they are. */
    isAsked: Schema.optionalKey(Schema.Boolean),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { places: { query: ListPlaces, args: ({ reads }) => (reads.visit.session === null ? {} : undefined) } },
})
  .make({
    init: () => null,
    update: { Picked: ($, chosen) => $.run(Choose.make(chosen).pipe(Command.asNoop)) },
    view: (h) => {
      const { isAsked = false } = h.props;
      const {
        texts: { store },
        visit: { reading, session, site },
        words,
      } = h.reads;
      const places = Option.getOrNull(AsyncResult.value(h.queries.places));
      const country = reading.country ?? site.companyCountry;
      const fields = [
        !isAsked &&
          places !== null &&
          country !== null &&
          SelectField(h, words, {
            id: h.id("country"),
            name: "country",
            label: words.messages.common.country,
            isRequired: true,
            value: country,
            options: countries(words.format, places.countries),
            onPick: (value) => Message.Picked({ choice: "country", value }),
          }),
        reading.currency !== null &&
          site.currencies.length > 1 &&
          SelectField(h, words, {
            id: h.id("currency"),
            name: "currency",
            label: store.currency,
            isRequired: true,
            value: reading.currency,
            options: Array.map(site.currencies, ({ code }) => ({ value: code, label: code })),
            onPick: (value) => Message.Picked({ choice: "currency", value }),
          }),
      ] as const;
      return session !== null || Array.every(fields, (field) => field === false)
        ? h.div.attr("hidden", "")
        : h.div.class("order-taxed").children(...fields);
    },
  })
  .pipe(Component.provide([ListPlaces.layer, Choose.layer]));
