/** What a payment provider says of a payment, and what of it is missing in the books. */
import { Array, Option, Predicate, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Filter, FilterChoice, FilterText } from "#components/Filter";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Empty, type Mood, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { GatewayName } from "#domain/Modules";
import {
  BookedAs,
  type FoundMovement,
  type FoundPayment,
  PaymentSought,
  type PaymentStanding,
} from "#domain/PaymentLookup";
import { moduleName } from "#localization/Cells";

import { commands, outside, queries } from "../../Client.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "staffBilling";

class ListProviders extends UiHttpApi.QueryService<ListProviders>()("staff/ListLookupProviders", {
  ...queries,
  group,
  endpoint: "lookupProviders",
}) {}
class LookUpPayment extends UiHttpApi.QueryService<LookUpPayment>()("staff/LookUpPayment", {
  ...outside,
  group,
  endpoint: "lookUpPayment",
}) {}
class BookPayment extends UiHttpApi.CommandService<BookPayment>()("staff/BookPayment", {
  ...commands,
  group,
  endpoint: "bookPayment",
}) {}

const Sought = Schema.Struct({ gateway: GatewayName, ...PaymentSought.fields });

const BookButton = Action.make("BookPaymentButton", Sought, {
  command: BookPayment,
  args: ({ gateway, reference }) => ({ params: { gateway }, payload: { reference } }),
});

const moods = {
  paid: "good",
  pending: "info",
  failed: "bad",
  unfinished: "quiet",
  foreign: "quiet",
} as const satisfies Readonly<Record<PaymentStanding, Mood>>;

const Here = StaffRoute.subset(["PaymentLookup"]);

/** The provider that is asked: the one in the address, or else the first that can be. */
const chosenIn = (
  { search: { gateway } }: typeof Here.Type,
  providers: AsyncResult.AsyncResult<ReadonlyArray<GatewayName>, unknown>,
): GatewayName | undefined =>
  gateway ?? Option.getOrUndefined(Option.flatMap(AsyncResult.value(providers), Array.head));

export const PaymentLookup = Html.component({
  name: "PaymentLookup",
  props: Schema.Struct({ route: Here }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    providers: { query: ListProviders, args: () => ({}) },
    found: {
      query: LookUpPayment,
      args: ({ props, queries: { providers } }) => {
        const { reference } = props.route.search;
        const gateway = chosenIn(props.route, providers);
        return gateway === undefined || reference === undefined
          ? undefined
          : { params: { gateway }, query: { reference } };
      },
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, naming } = words;
      const { document, vocabulary } = messages;
      const { billing, titles } = texts;
      const own = billing.lookup;
      const { gateway, reference } = h.props.route.search;
      const chosen = chosenIn(h.props.route, h.queries.providers);

      const nameOf = ({ kind, reference: name }: FoundMovement) =>
        kind === "Disputed"
          ? billing.disputes.title(name)
          : document.numbered(vocabulary.transactionKind[kind === "Paid" ? "payment" : "refund"], name);

      const entryOf = (movement: FoundMovement) => {
        const { booked } = movement;
        if (booked === null) return nameOf(movement);
        const href = BookedAs.match(booked, {
          Payment: ({ id }) => StaffRoute.Transaction.href({ params: { id } }),
          Dispute: ({ id }) => StaffRoute.Dispute.href({ params: { id } }),
        });
        return h.a.attr("href", href).children(nameOf(movement));
      };

      const answered = (sought: typeof Sought.Type) => (found: FoundPayment) => {
        const { customer, invoices, movements } = found;
        const isMissing = Array.some(movements, ({ booked }) => booked === null);
        return h.div.class("stack").children(
          h.div
            .class("row")
            .children(
              Status(h, moods[found.standing], own.standings[found.standing]),
              isMissing && BookButton(h, { props: { subject: sought, label: own.record, look: "main" } }),
            ),
          Figures(h, [
            [document.reference, found.reference],
            [document.amount, format.money(found.amount)],
            [document.method, found.method],
            [billing.disputes.reason, found.reason],
            [titles.Customer, customer && CustomerLink(h, words, visit, customer)],
            [
              titles.Invoices,
              Array.isReadonlyArrayEmpty(invoices)
                ? null
                : h.div.children(
                    ...Array.map(invoices, (invoice) =>
                      h.div.key(invoice.id).children(InvoiceNumber(h, words, visit, invoice)),
                    ),
                  ),
            ],
          ]),
          found.standing === "foreign" && h.p.class("faint").children(own.foreign),
          Array.isReadonlyArrayNonEmpty(movements) &&
            Table(h, words, {
              rows: movements,
              key: ({ kind, reference: name }) => `${kind} ${name}`,
              empty: { add: null },
              columns: [
                { name: document.reference, isName: true, cell: entryOf },
                {
                  name: billing.disputes.state,
                  cell: ({ booked }) =>
                    booked === null ? Status(h, "warn", own.missing) : Status(h, "good", billing.billables.recorded),
                },
                {
                  name: document.amount,
                  isNumber: true,
                  cell: ({ amount }) => (Predicate.isString(amount) ? amount : format.money(amount)),
                },
              ],
            }),
        );
      };

      return Page(h, {
        props: { title: titles.PaymentLookup },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, { title: page.title(h.h1) }),
            Loaded(h, words, h.queries.providers, (providers) =>
              Array.isReadonlyArrayNonEmpty(providers)
                ? Filter(
                    h,
                    FilterChoice({
                      label: billing.balances.provider,
                      name: "gateway",
                      value: gateway,
                      usual: providers[0],
                      options: Array.map(providers, (value) => ({ value, label: moduleName(value, naming) })),
                    }),
                    FilterText({ label: own.reference, name: "reference", value: reference }),
                  )
                : Empty(h, { text: own.none }),
            ),
            chosen !== undefined &&
              reference !== undefined &&
              h.div
                .attr("aria-live", "polite")
                .children(Loaded(h, words, h.queries.found, answered({ gateway: chosen, reference }))),
          ),
      });
    },
  })
  .pipe(Component.provide([ListProviders.layer, LookUpPayment.layer, BookPayment.layer]));
