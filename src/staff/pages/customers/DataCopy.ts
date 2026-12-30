/** Everything that is kept about a customer, in the parts that staff choose, as one file. */
import { Array, Schema } from "effect";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Check, Legend } from "#components/Control";
import { Download } from "#components/Download";
import { PatchAddress } from "#components/Searching";
import { Words } from "#components/Words";
import { DataPart, DataQuery, partsOf } from "#domain/CustomerData";
import { CustomerId } from "#domain/Ids";
import { addressIn } from "#domain/Site";

import { addresses } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const Message = UiSchema.TaggedEnum({ Toggled: { value: Schema.String } });

export const DataCopy = Html.component({
  name: "DataCopy",
  props: Schema.Struct({ id: CustomerId, chosen: DataQuery }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: {
      // The address keeps what is chosen, and the parts keep their order.
      Toggled: ($, { value }) => {
        const chosen = partsOf($.props.chosen);
        const parts = Array.filter(DataPart.literals, (part) => chosen.includes(part) !== (part === value));
        const patch = { parts: parts.length === DataPart.literals.length ? undefined : Array.join(parts, ",") };
        return $.run(PatchAddress.make({ patch, isStep: false }).pipe(Command.asNoop));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const own = texts.customers.data;
      const { chosen: query, id } = h.props;
      const chosen = partsOf(query);
      return h.div.class("stack").children(
        h.p.children(own.about),
        h.fieldset.class("field").children(
          Legend(h, "field-label", own.parts),
          ...Array.map(DataPart.literals, (value) =>
            Check(h, {
              label: words.messages.vocabulary.dataPart[value],
              isChecked: Array.contains(chosen, value),
              onToggle: () => Message.Toggled({ value }),
            }).key(value),
          ),
        ),
        chosen.length === 0
          ? h.p.class("faint").children(own.nothing)
          : h.div.class("row").children(
              Download(h, {
                props: {
                  label: own.download,
                  href: addressIn(visit.site, addresses.customerData.file({ params: { id }, query })),
                },
              }),
            ),
      );
    },
  })
  .pipe(Component.provide(PatchAddress.layer));
