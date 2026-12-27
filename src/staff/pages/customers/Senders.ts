/** From whom a mailing comes: how staff choose it, and how they read it back. */
import { Array, Equal, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import type * as Fields from "#components/Fields";
import type * as Form from "#components/Form";
import { Facts } from "#components/Show";
import { Sender, usualSender } from "#domain/Message";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

export class ListSenders extends UiHttpApi.QueryService<ListSenders>()("staff/ListSenders", {
  ...queries,
  group: "campaigns",
  endpoint: "senders",
}) {}

type Written = typeof Sender.Encoded;

/** A sender as mail programs write one. */
const asWritten = ({ address, name }: Written): string =>
  address === null ? (name ?? "") : name === null ? address : `${name} <${address}>`;

/** What stands for it while one chooses. That of the usual one is not empty either, as an empty choice is none. */
const keyOf = ({ address, name }: Written): string => `${name ?? ""} <${address ?? ""}>`;

const Offered = Html.component({
  name: "OfferedSenders",
  model: Schema.Null,
  message: Schema.Never,
  queries: { senders: { query: ListSenders, args: () => ({}) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ queries: { senders } }) => ({ senders: Option.getOrElse(AsyncResult.value(senders), () => []) }),
});

export const SenderInput = <M, Whole extends object>(
  h: Html.H<M>,
  { campaigns: own }: StaffTexts,
  fields: Fields.Fields<M, Whole>,
  { path, set, value }: Form.Cell<Written, Whole>,
) =>
  Offered(h, {
    view: ({ senders }) => {
      const known: ReadonlyArray<{ readonly sender: Written; readonly label: string }> = Array.map(
        senders,
        ({ sender, ...shown }) => ({ sender, label: asWritten(shown) }),
      );
      // One that no template has any more stays until somebody chooses another.
      const all = Array.some(known, ({ sender }) => Equal.equals(sender, value))
        ? known
        : Array.append(known, { sender: value, label: asWritten(value) });
      return fields.select(
        {
          path,
          value: keyOf(value),
          set: (key) =>
            set(
              Option.match(
                Array.findFirst(all, ({ sender }) => keyOf(sender) === key),
                { onNone: () => usualSender, onSome: ({ sender }) => sender },
              ),
            ),
        },
        {
          label: own.sender,
          hint: own.senderHint,
          options: Array.map(all, ({ label, sender }) => ({ value: keyOf(sender), label })),
        },
      );
    },
  });

/** The sender of a mailing that nobody changes now. */
export const SenderFact = Html.component({
  name: "SenderFact",
  props: Schema.Struct({ sender: Sender }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { texts: Texts },
  queries: { senders: { query: ListSenders, args: () => ({}) } },
}).make({
  init: () => null,
  update: ($) => $.model,
  view: (h) => {
    const { sender } = h.props;
    const known = Option.flatMap(AsyncResult.value(h.queries.senders), (senders) =>
      Array.findFirst(senders, (one) => Equal.equals(one.sender, sender)),
    );
    return Facts(h, [[h.reads.texts.campaigns.sender, asWritten(Option.getOrElse(known, () => sender))]]);
  },
});
