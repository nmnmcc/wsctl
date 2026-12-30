/** The address at which other calendar programs get the calendar of whoever looks. It is only told when they ask for it. */
import { Redacted, Schema } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Copy, Copyable } from "#components/Copyable";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import { CalendarAddress } from "#domain/Calendar";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";

const group = "staffSignIn";

class GetCalendarSharing extends UiHttpApi.QueryService<GetCalendarSharing>()("staff/GetCalendarSharing", {
  ...queries,
  group,
  endpoint: "calendarSharing",
}) {}
class ShareCalendar extends UiHttpApi.CommandService<ShareCalendar>()("staff/ShareCalendar", {
  ...commands,
  group,
  endpoint: "shareCalendar",
}) {}
class UnshareCalendar extends UiHttpApi.CommandService<UnshareCalendar>()("staff/UnshareCalendar", {
  ...commands,
  group,
  endpoint: "unshareCalendar",
}) {}

const ShowButton = Action.make("ShowCalendarAddress", Schema.Null, { command: ShareCalendar, args: () => ({}) });
const EndButton = Action.make("EndCalendarAddress", Schema.Null, { command: UnshareCalendar, args: () => ({}) });

/** What becomes of the address on the page. */
const Seen = UiSchema.TaggedEnum({ Shown: { address: CalendarAddress }, Ended: {} });
const Message = UiSchema.TaggedEnum({ Shared: { address: CalendarAddress }, Ended: {}, Copied: {}, NotCopied: {} });

/**
 * The address, as long as it is shown. The part of the page does not hold it itself: the server sends nothing of what may
 * hold a secret, so that all of it would go and come back before the eyes of whoever opens the calendar.
 */
const ShownAddress = Component.define({
  name: "ShownAddress",
  model: Schema.NullOr(CalendarAddress),
  message: Seen,
  shares: { value: ({ model }) => model, receives: ["Shown", "Ended"] },
  restore: false,
}).make({ init: () => null, update: { Shown: (_, { address }) => address, Ended: () => null } });

export const Subscription = Html.component({
  name: "Subscription",
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, address: ShownAddress },
  queries: { sharing: { query: GetCalendarSharing, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($, message) =>
      Message.match(message, {
        Shared: ({ address }) =>
          $.send(ShownAddress, Seen.Shown({ address })).run(
            Copy.make({ text: Redacted.value(address.href) }).pipe(
              Command.map((isCopied) => (isCopied ? Message.Copied() : Message.NotCopied())),
            ),
          ),
        Ended: () => $.send(ShownAddress, Seen.Ended()),
        Copied: () => $.send(ToastProvider, told($.reads.words.messages.common.copied)),
        // It stands there, with a button of its own.
        NotCopied: () => $.model,
      }),
    view: (h) => {
      const { address, texts, words } = h.reads;
      const { calendar: own } = texts.planning;
      return Part(
        h,
        { title: own.subscription },
        Loaded(h, words, h.queries.sharing, ({ isShared }) =>
          h.div.class("stack stack-s").children(
            h.div.class("row-apart").children(
              h.span(own.address),
              address === null &&
                ShowButton(h, {
                  props: { subject: null, label: words.messages.common.copy, object: own.address, look: "text" },
                  onEmit: { Done: ({ result }) => Message.Shared({ address: result }) },
                }),
            ),
            address !== null && Copyable(h, { props: { text: Redacted.value(address.href), about: own.address } }),
            address !== null && h.p.class("faint small").children(own.addressHint),
            isShared &&
              EndButton(h, {
                props: {
                  subject: null,
                  label: own.endAddress,
                  look: "text",
                  doubt: { question: own.endQuestion, consequence: own.endConsequence },
                },
                onEmit: { Done: () => Message.Ended() },
              }),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide([GetCalendarSharing.layer, ShareCalendar.layer, UnshareCalendar.layer, ShownAddress]));
