/** Where a visitor is taken to be for the taxes of what they order, as long as no form asks for their address. */
import { Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListPlaces } from "#components/Address";
import { SelectField } from "#components/Control";
import { Choose } from "#components/Rereading";
import { Words } from "#components/Words";
import { countries } from "#localization/Names";

import { Visit } from "../../Visit.ts";

const Message = UiSchema.TaggedEnum({ Picked: { country: Schema.String } });

export const TaxPlace = Html.component({
  name: "TaxPlace",
  model: Schema.Null,
  message: Message,
  reads: { words: Words, visit: Visit },
  // The account of a customer says where they are.
  queries: { places: { query: ListPlaces, args: ({ reads }) => (reads.visit.session === null ? {} : undefined) } },
})
  .make({
    init: () => null,
    update: {
      Picked: ($, { country }) => $.run(Choose.make({ choice: "country", value: country }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { visit, words } = h.reads;
      const places = Option.getOrNull(AsyncResult.value(h.queries.places));
      const country = visit.reading.country ?? visit.site.companyCountry;
      return visit.session === null && places !== null && country !== null
        ? SelectField(h, words, {
            id: h.id("country"),
            name: "country",
            label: words.messages.common.country,
            isRequired: true,
            value: country,
            options: countries(words.format, places.countries),
            onPick: (picked) => Message.Picked({ country: picked }),
          })
        : h.div.attr("hidden", "");
    },
  })
  .pipe(Component.provide([ListPlaces.layer, Choose.layer]));
