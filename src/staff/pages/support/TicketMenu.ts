/** What else can be done with a ticket: to change whose it is, to make two of it, to follow it, and to do away with it. */
import { Array, Option, Order, pipe, Schema } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as More from "#components/More";
import { TicketId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { type StaffReplyView, StaffTicketView } from "#domain/Support";
import { Email } from "#domain/Text";

import { addresses, commands } from "../../Client.ts";
import { ticketKeys } from "../../Navigation.ts";
import { StaffRoute, type TicketForm } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { watchEntry } from "../../Watch.ts";
import { AddMailFilter } from "./Desk.ts";
import { EditTicket } from "./Filing.ts";

class RemoveTicket extends UiHttpApi.CommandService<RemoveTicket>()("staff/RemoveTicket", {
  ...commands,
  group: "staffTickets",
  endpoint: "remove",
}) {}

class WatchTicket extends UiHttpApi.CommandService<WatchTicket>()("staff/WatchTicket", {
  ...commands,
  group: "staffTickets",
  endpoint: "watch",
}) {}

const Subject = Schema.Struct({ id: TicketId, sender: Email });
type Subject = typeof Subject.Type;

const watching = (watches: boolean) =>
  More.doing({ command: WatchTicket, args: ({ id }: Subject) => ({ params: { id }, payload: { watches } }) });

const pinning = (pinned: boolean) =>
  More.doing({ command: EditTicket, args: ({ id }: Subject) => ({ params: { id }, payload: { pinned } }) });

const Entries = More.make("TicketEntries", Subject, {
  pin: pinning(true),
  unpin: pinning(false),
  watch: watching(true),
  unwatch: watching(false),
  block: More.doing({
    command: AddMailFilter,
    args: ({ sender }: Subject) => ({
      payload: { field: "sender" as const, operator: "is" as const, value: sender, sparesCustomers: false },
    }),
  }),
  remove: More.doing({
    command: RemoveTicket,
    needs: "support.delete",
    args: ({ id }: Subject) => ({ params: { id } }),
    backTo: () => StaffRoute.Tickets.href(),
  }),
});

const Message = UiSchema.TaggedEnum({ Done: { name: Schema.String } });
const Events = UiSchema.TaggedEnum({ Removed: {} });

const latestFirst = Order.mapInput(Order.flip(Order.String), ({ id }: StaffReplyView) => id);

/** The message in which what is to be blacked out most likely stands: the last one of whoever asked, or else the last of all. */
const suspect = (replies: ReadonlyArray<StaffReplyView>) => {
  const sorted = Array.sort(replies, latestFirst);
  return Option.orElse(
    Array.findFirst(sorted, ({ author }) => author !== "staff"),
    () => Array.head(sorted),
  );
};

export const TicketMenu = Html.component({
  name: "TicketMenu",
  props: Schema.Struct({ ticket: StaffTicketView }),
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Done: ($, { name }) => (name === "remove" ? $.emit(Events.Removed()) : $.model) },
    view: (h) => {
      const { texts, visit } = h.reads;
      const { ticket: own } = texts.support;
      const { id, pinned, replies, requester, status, watchers } = h.props.ticket;
      const customerId = requester._tag === "Customer" ? requester.id : null;
      const mayChange = visit.may("support.change");
      const at = (form: TicketForm) => StaffRoute.Ticket.href({ params: { id }, search: { form } });
      const isWatched = Array.some(watchers, (watcher) => watcher.id === visit.session?.id);
      return Entries(h, {
        props: {
          subject: { id, sender: requester.email },
          entries: [
            { ...watchEntry(texts, isWatched), shortcut: visit.hinted(ticketKeys.watch) },
            {
              ...(pinned
                ? { name: "unpin", label: texts.support.tickets.deeds.unpin }
                : { name: "pin", label: texts.support.tickets.deeds.pin }),
              icon: "flag",
              shortcut: visit.hinted(ticketKeys.pin),
            },
            mayChange && {
              label: texts.support.plans.add,
              icon: "schedule",
              href: at("plan"),
              shortcut: visit.hinted(ticketKeys.plan),
            },
            mayChange && { label: own.describe, icon: "edit", href: at("description") },
            mayChange && { label: texts.support.people.title, icon: "team", href: at("people") },
            mayChange && {
              label: texts.support.merging.title,
              icon: "switch",
              href: at("merge"),
              shortcut: visit.hinted(ticketKeys.merge),
            },
            mayChange &&
              replies.length > 1 && {
                label: texts.titles.SplitTicket,
                icon: "copy",
                href: StaffRoute.SplitTicket.href({ params: { id } }),
              },
            ...pipe(
              suspect(replies),
              Option.filter(() => mayChange),
              Option.map(({ id: reply }) => ({
                label: own.redact,
                icon: "shield" as const,
                href: StaffRoute.Ticket.href({ params: { id }, search: { reply } }),
              })),
              Option.toArray,
            ),
            customerId !== null &&
              visit.sees("NewOrder") && {
                label: texts.titles.NewOrder,
                icon: "cart",
                href: StaffRoute.NewOrder.href({ search: { customer: customerId, ticket: id } }),
              },
            customerId !== null &&
              visit.may("billing.change") && {
                label: texts.titles.NewBillable,
                icon: "file",
                href: at("bill"),
                shortcut: visit.hinted(ticketKeys.bill),
              },
            visit.sees("NewProject") && {
              label: texts.titles.NewProject,
              icon: "board",
              href: StaffRoute.NewProject.href({ search: { ticket: id } }),
            },
            visit.sees("NewArticle") && {
              label: texts.titles.NewArticle,
              icon: "book",
              href: StaffRoute.NewArticle.href({ search: { ticket: id } }),
            },
            {
              label: texts.titles.NewTodo,
              icon: "check",
              href: StaffRoute.Queue.href({ search: { edit: "new", of: "Ticket", about: id } }),
            },
            {
              label: texts.titles.NewNote,
              icon: "note",
              href: StaffRoute.Notes.href({ search: { edit: "new", of: "Ticket", about: id } }),
            },
            // It is the next thing to do with a ticket that is closed, and then stands beside this menu.
            status.id !== "closed" && {
              label: texts.billing.pdf,
              icon: "download",
              isFile: true,
              href: addressIn(visit.site, addresses.staffTickets.document({ params: { id } })),
            },
            {
              name: "block",
              label: own.block.label,
              icon: "suspend",
              isBad: true,
              doubt: { question: own.block.question(requester.email), consequence: own.block.consequence },
              success: own.block.blocked,
            },
            {
              name: "remove",
              label: own.remove,
              icon: "delete",
              isBad: true,
              doubt: { question: own.remove, consequence: own.removeConsequence },
            },
          ],
        },
        onEmit: { Done: ({ name }) => Message.Done({ name }) },
      });
    },
  })
  .pipe(Component.provide([RemoveTicket.layer, WatchTicket.layer, AddMailFilter.layer, EditTicket.layer]));
