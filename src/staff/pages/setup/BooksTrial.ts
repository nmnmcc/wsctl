/** What the accounts of the draft lead to, beside the form for them: which rates have none, and how an invoice is booked. */
import { Array, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { scrolled, Status } from "#components/Show";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

class GetBooksTrial extends UiHttpApi.QueryService<GetBooksTrial>()("staff/GetBooksTrial", {
  ...queries,
  group: "reports",
  endpoint: "booksTrial",
}) {}

export const BooksTrial = Html.component({
  name: "BooksTrial",
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { trial: { query: GetBooksTrial, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format } = words;
      const { books: own } = texts.setup.settings;
      const { books } = texts.reports;
      const { column } = texts.report;
      return h.aside
        .class("card stack stays")
        .attrs(scrolled(own.postings))
        .children(
          Loaded(h, words, h.queries.trial, ({ invoice, unplaced }) =>
            h.div.class("stack").children(
              ...(Array.isReadonlyArrayNonEmpty(unplaced)
                ? Array.map(unplaced, ({ country, entries, rate }) =>
                    h.div
                      .key(`${rate} ${country}`)
                      .children(
                        Status(
                          h,
                          "bad",
                          country === null
                            ? books.unplaced.at(format.rate(rate))
                            : books.unplaced.from(format.country(country), format.rate(rate)),
                        ),
                        h.div.class("faint small").children(books.count(format.count(entries))),
                      ),
                  )
                : [h.div.key("complete").children(Status(h, "good", own.complete))]),
              invoice !== null &&
                Array.isReadonlyArrayNonEmpty(invoice.postings) &&
                h.div.class("stack").children(
                  h.h2(Array.join([own.postings, invoice.document], " · ")),
                  Rows(h, words, {
                    rows: invoice.postings,
                    key: ({ credit, debit, text }) => `${debit} ${credit} ${text}`,
                    columns: [
                      { name: column.description, cell: ({ text }) => text },
                      { name: column.debitAccount, isShort: true, cell: ({ debit }) => debit },
                      { name: column.creditAccount, isShort: true, cell: ({ credit }) => credit },
                      {
                        name: column.amount,
                        isNumber: true,
                        isBeside: true,
                        cell: ({ amount }) => format.money(amount),
                      },
                    ],
                  }),
                ),
            ),
          ),
        );
    },
  })
  .pipe(Component.provide([GetBooksTrial.layer]));
