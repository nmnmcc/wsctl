/** A quote that nobody has got yet. It is written on its page, which saves itself, and is sent from there. */
import { Schema } from "effect";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button, LinkButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Head } from "#components/Record";
import { spoken } from "#components/Show";
import { Words } from "#components/Words";
import { QuoteId } from "#domain/Ids";
import { QuoteInput, StaffQuoteView } from "#domain/Quotes";
import { addressIn } from "#domain/Site";

import { addresses } from "../../Client.ts";
import { Sticking } from "../../CustomerBar.ts";
import { customerQueries } from "../../CustomerField.ts";
import { ListProductOffers } from "../../ProductField.ts";
import { QuoteState } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { EditQuote, inputOf, SendQuote } from "./EditQuote.ts";
import { QuoteFields } from "./QuoteFields.ts";

const DraftForm = Form.about("QuoteDraftForm", QuoteId, {
  input: QuoteInput,
  command: EditQuote,
  otherwise: {
    make: ({ params, payload: edit }: Parameters<typeof EditQuote.make>[0]) =>
      SendQuote.make({ params, payload: { edit } }),
  },
  args: (payload, id) => ({ params: { id }, payload }),
  savesItself: true,
});

const filled = Form.filled(QuoteInput);

export const QuoteDraft = Html.component({
  name: "QuoteDraft",
  props: Schema.Struct({ quote: StaffQuoteView }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Saved: {} }),
  reads: { words: Words, texts: Texts, visit: Visit },
  /** What it is called, and what else can be done with it. */
  slots: ["title", "menu"],
})
  .make({
    init: () => null,
    update: { Saved: ($) => $.model },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { common } = words.messages;
      const { invoice, quote: own } = texts.billing;
      const { quote } = h.props;
      const { id, isExpired, recipient, writtenAt } = quote;

      return DraftForm(h, {
        key: id,
        props: { subject: id, initial: filled(inputOf(quote)) },
        onEmit: { Sent: () => ({ _tag: "Saved" }) },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          return fields.page(
            h.div.class("form-head").children(
              Head(h, {
                title: h.slots.title,
                state: QuoteState(h, h.reads, quote),
                about: h.span
                  .attr("role", "status")
                  .children(
                    form.savesItself || form.unsaved === 0
                      ? invoice.savedAt(spoken(words, writtenAt))
                      : common.unsaved(words.format.count(form.unsaved)),
                  ),
                actions: [
                  form.maySend &&
                    form.otherwise !== null &&
                    form.otherwise(
                      Button(h, {
                        label: own.send,
                        look: "main",
                        isOff: form.submission._tag === "Pending" || (isExpired && !form.isChanged("validUntil")),
                      }),
                    ),
                  LinkButton(h, {
                    label: own.preview,
                    href: addressIn(visit.site, addresses.staffDocuments.quote({ params: { id } })),
                  }).attr("rel", "external"),
                  h.slots.menu,
                ],
              }),
              fields.trouble,
            ),
            Sticking(h, recipient._tag === "Customer" ? recipient.id : null),
            QuoteFields(h, h.reads, form),
          );
        },
      });
    },
  })
  .pipe(Component.provide([customerQueries, ListProductOffers.layer, EditQuote.layer, SendQuote.layer]));
