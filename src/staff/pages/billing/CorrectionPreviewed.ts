/** What an invoice is corrected with while it is written: the document that it would become, and what comes of it. */
import { Option, Schema, String } from "effect";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Correcting } from "#domain/Correcting";
import { InvoiceId } from "#domain/Ids";

import { queries } from "../../Client.ts";

export class PreviewCorrection extends UiHttpApi.QueryService<PreviewCorrection>()("staff/PreviewCorrection", {
  ...queries,
  group: "staffBilling",
  endpoint: "previewCorrection",
}) {}

const decode = Schema.decodeUnknownOption(Correcting);

/** What a form holds, once it can be issued. What is only missing is a reason, and who gets a mail is said by the form. */
export const readCorrection = (_tag: Correcting["_tag"], written: { readonly reason: string }) =>
  Option.getOrNull(decode({ ...written, _tag, reason: String.trim(written.reason) || "–", notify: false }));

export const CorrectionPreviewed = Html.component({
  name: "CorrectionPreviewed",
  props: Schema.Struct({
    id: InvoiceId,
    /** Nothing as long as something of it is not written yet. */
    correction: Schema.NullOr(Correcting),
  }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    preview: {
      query: PreviewCorrection,
      args: ({ props: { correction, id } }) =>
        correction === null ? undefined : { params: { id }, payload: correction },
      debounce: "300 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: (p) => ({ preview: p.queries.preview }),
});
