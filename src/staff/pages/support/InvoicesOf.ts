/** The invoices of a customer that a ticket can be about. Not everyone who answers tickets sees them. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Words } from "#components/Words";
import { CustomerId, InvoiceId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { Visit } from "../../Visit.ts";
import { ListCustomerInvoices } from "../customers/Records.ts";

export class GetInvoiceNamed extends UiHttpApi.QueryService<GetInvoiceNamed>()("staff/GetInvoiceNamed", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoice",
}) {}

const decode = Schema.decodeOption(CustomerId);

export const InvoicesOf = Html.component({
  name: "InvoicesOf",
  props: Schema.Struct({
    chosen: Schema.String,
    /** The one that is named already, which may be an old one. */
    named: Schema.NullOr(InvoiceId),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { visit: Visit, words: Words },
  queries: {
    invoices: {
      query: ListCustomerInvoices,
      args: ({ props: { chosen }, reads: { visit } }) =>
        visit.may("billing")
          ? Option.getOrUndefined(Option.map(decode(chosen), (customerId) => ({ query: { customerId } })))
          : undefined,
    },
    named: {
      query: GetInvoiceNamed,
      args: ({ props: { named }, reads: { visit } }) =>
        named !== null && visit.may("billing") ? { params: { id: named } } : undefined,
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ props: { named }, queries: { invoices, named: found }, reads: { words } }) => {
    const { format, messages } = words;
    const known = Option.toArray(Option.filter(AsyncResult.value(found), ({ id }) => id === named));
    const latest = Option.match(AsyncResult.value(invoices), { onNone: () => [], onSome: ({ entries }) => entries });
    const all = Array.map([...known, ...latest], ({ id, number, total }) => ({
      value: id,
      label: `${number ?? messages.document.invoice} · ${format.money(total)}`,
    }));
    return {
      /** Nothing until it is known what the one is called that is named already. */
      options:
        named !== null && !Array.some(all, ({ value }) => value === named)
          ? []
          : Array.dedupeWith(all, (one, other) => one.value === other.value),
    };
  },
});
