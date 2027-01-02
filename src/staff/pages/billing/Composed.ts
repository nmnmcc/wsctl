/** What a new invoice is put together from: who pays for it, what waits to be invoiced, and the invoice as it would be. */
import { Array, Option, Schema } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Composition } from "#domain/Composing";
import { CustomerId } from "#domain/Ids";

import { queries } from "../../Client.ts";
import { GetBillablePayer } from "./BillablePayer.ts";
import { withWritten } from "./InvoiceFields.ts";

export class ListRenewals extends UiHttpApi.QueryService<ListRenewals>()("staff/ListRenewals", {
  ...queries,
  group: "staffBilling",
  endpoint: "renewals",
}) {}
export class PreviewInvoice extends UiHttpApi.QueryService<PreviewInvoice>()("staff/PreviewInvoice", {
  ...queries,
  group: "staffBilling",
  endpoint: "previewInvoice",
}) {}

const decode = Schema.decodeUnknownOption(Composition);

/** What a form holds, once there is something on it that can be issued. */
export const readComposition = (written: typeof Composition.Encoded) =>
  Option.getOrNull(
    Option.filter(decode(withWritten(written)), ({ billables, domains, lines, services }) =>
      Array.some([billables, domains, lines, services], (some) => some.length > 0),
    ),
  );

export const Composed = Html.component({
  name: "Composed",
  /** Nothing is asked for before somebody is chosen who pays. */
  props: Schema.Struct({ customer: Schema.NullOr(CustomerId), composition: Schema.NullOr(Composition) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    payer: {
      query: GetBillablePayer,
      args: ({ props: { customer: id } }) => (id === null ? undefined : { params: { id } }),
    },
    upcoming: {
      query: ListRenewals,
      args: ({ props: { customer: id } }) => (id === null ? undefined : { params: { id } }),
    },
    preview: {
      query: PreviewInvoice,
      args: ({ props: { composition, customer: id } }) =>
        composition === null || id === null ? undefined : { params: { id }, payload: composition },
      debounce: "300 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ payer: p.queries.payer, preview: p.queries.preview, upcoming: p.queries.upcoming }),
});
