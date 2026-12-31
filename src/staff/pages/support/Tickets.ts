/**
 * The tickets that staff work on, those that are to be answered first at the top. They open beside the list, one after
 * the other, or stand in a table, where several are worked on at once.
 */
import { Array, DateTime, Equal, Option, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { explain, Failure } from "#components/Failure";
import { BriefFilter, Filter, FilterChoice, FilterText, isSaid, ofView } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import type { Found } from "#components/Pager";
import { beside, calledIn, nextAfter, Panes, standingOf, withStanding } from "#components/Panes";
import { Head } from "#components/Record";
import { PatchAddress } from "#components/Searching";
import { Several } from "#components/Several";
import { Day, Empty, Status, Breaking, Tag } from "#components/Show";
import { TicketBadge } from "#components/Status";
import { told } from "#components/Toasts";
import { undoable, undone } from "#components/Undo";
import { Choices } from "#components/Views";
import { Words } from "#components/Words";
import { named } from "#domain/AllBut";
import type { AdminId, TicketId } from "#domain/Ids";
import type { ViewConditions } from "#domain/SavedViews";
import { type Requester, StaffTicketEntry, type TicketCounts, type TicketFilter } from "#domain/Support";
import type { TicketMeaning } from "#domain/Vocabulary";
import { statusName } from "#localization/Statuses";

import { Answering } from "../../Answering.ts";
import { queries } from "../../Client.ts";
import { CustomerLink } from "../../Links.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Selection } from "../../Selection.ts";
import { Texts } from "../../Texts.ts";
import { ticketsAsked } from "../../Viewed.ts";
import { Visit } from "../../Visit.ts";
import { AskedBecauseOf } from "./AnsweringMany.ts";
import { choices, choicesLayer, colleaguesIn, departmentsIn, DueBy, statusesIn } from "./Desk.ts";
import { SeparateTickets } from "./Formers.ts";
import { OpenTicket } from "./Inbox.ts";
import { EditTickets, Former, TicketsActions, TicketsDeed } from "./Many.ts";
import { GetTicket } from "./Ticket.ts";

/** What tells the usual views of the list from each other. */
const kinds = ["status", "assigneeId"] as const;
type Kind = Pick<TicketFilter, (typeof kinds)[number]>;

/** Customers write at any time, and colleagues answer. */
const refetchInterval = "30 seconds";

class ListTickets extends UiHttpApi.QueryService<ListTickets>()("staff/ListTickets", {
  ...queries,
  group: "staffTickets",
  endpoint: "list",
  refetchInterval,
}) {}
class CountStates extends UiHttpApi.QueryService<CountStates>()("staff/CountStates", {
  ...queries,
  group: "staffTickets",
  endpoint: "counts",
  refetchInterval,
}) {}

class ListTags extends UiHttpApi.QueryService<ListTags>()("staff/ListTags", {
  ...queries,
  group: "staffTickets",
  endpoint: "tags",
}) {}

const Message = UiSchema.TaggedEnum({
  Measured: { isWide: Schema.Boolean },
  /** Another ticket is open, or another list is asked for. */
  Asked: { isOfList: Schema.Boolean },
  /** Something was done to several of them. */
  Filed: { deed: TicketsDeed, count: Schema.Int, former: Former },
  TookBack: {},
  Restored: {},
  NotRestored: { failure: Failure },
});

const entriesOf = (found: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<StaffTicketEntry> }, unknown>) =>
  Option.match(AsyncResult.value(found), { onNone: () => [], onSome: Struct.get("entries") });

const standing = (found: Parameters<typeof entriesOf>[0], open: string | undefined) =>
  Option.getOrNull(standingOf(entriesOf(found), open));

/** What of a ticket in the list can have changed by what somebody does to it beside the list. */
const StandingFields = ["status", "assignee", "priority", "pinned", "dueAt", "lastReplyAt"] as const;

/** In which of the numbers above the list a ticket is counted for somebody. */
const countedIn = (
  meaning: TicketMeaning,
  assigneeId: AdminId | null,
  me: AdminId | undefined,
): Readonly<Record<keyof TicketCounts, boolean>> => {
  const isPending = meaning !== "done";
  return {
    waiting: meaning === "waiting",
    mine: isPending && assigneeId === me,
    unassigned: isPending && assigneeId === null,
    resting: meaning === "resting",
    all: isPending,
  };
};

/** What is told of several tickets, whichever they are. */
const ofSeveral = "tickets";

export const Tickets = Html.component({
  name: "Tickets",
  props: Schema.Struct({ route: StaffRoute.subset(["Tickets"]) }),
  /** Whether a ticket has room beside the list, which nobody knows before scripts run. */
  model: Schema.Struct({
    isWide: Schema.Boolean,
    /** What those were to which something was done last, as long as it can be taken back. */
    former: Former,
    /** The ticket that is open beside the list, as it stood there when it was opened. */
    stood: Schema.NullOr(Schema.Struct({ entry: StaffTicketEntry, place: Schema.Int })),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, answering: Answering },
  queries: {
    tickets: { query: ListTickets, args: ({ props: { route } }) => ({ query: ticketsAsked(route.search) }) },
    counts: { query: CountStates, args: () => ({}) },
    tags: { query: ListTags, args: () => ({}) },
    // It is what stands beside the list, and says how the ticket is now once the list has it no more.
    standing: {
      query: GetTicket,
      args: ({ model: { stood } }) => (stood === null ? undefined : { params: { id: stood.entry.id } }),
    },
    ...choices,
  },
})
  .make({
    init: () => ({ isWide: false, former: null, stood: null }),
    onPropsChange: ({ route }, { route: before }) => {
      const isOfList = Equal.equals(ticketsAsked(route.search), ticketsAsked(before.search));
      return isOfList && route.search.open === before.search.open ? undefined : Message.Asked({ isOfList });
    },
    update: {
      Measured: ($, { isWide }) => ({
        ...$.model,
        isWide,
        stood: $.model.stood ?? standing($.queries.tickets, $.props.route.search.open),
      }),
      Asked: ($, { isOfList }) => ({
        ...$.model,
        stood: isOfList ? standing($.queries.tickets, $.props.route.search.open) : null,
      }),
      Filed: ($, { count, deed, former }) => {
        const { texts, words } = $.reads;
        const text = texts.support.tickets.filed[deed](words.format.count(count));
        return $.set({ ...$.model, former }).send(
          ToastProvider,
          former === null ? told(text) : undoable(words, ofSeveral, text),
        );
      },
      TookBack: ($) => {
        const { former } = $.model;
        const back = {
          onSuccess: () => Message.Restored(),
          onFailure: (failure: Failure) => Message.NotRestored({ failure }),
        };
        const next = $.set({ ...$.model, former: null });
        if (former === null) return next;
        return former._tag === "Apart"
          ? next.run(SeparateTickets.make({ payload: { tickets: former.tickets } }).pipe(Command.match(back)))
          : next.run(...Array.map(former.edits, (payload) => EditTickets.make({ payload }).pipe(Command.match(back))));
      },
      Restored: ($) => $.send(ToastProvider, told($.reads.words.messages.common.undone)),
      NotRestored: ($, { failure }) => $.send(ToastProvider, told(explain(failure, $.reads.words))),
    },
    subscriptions: ({ model: { former } }) => [
      former !== null && undone(ofSeveral, () => Message.TookBack()),
      HtmlSubscription.onMediaQuery(beside, (matches) => Message.Measured({ isWide: matches })),
    ],
    view: (h, { isWide, stood }) => {
      const { answering, texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { common, vocabulary } = messages;
      const { newTicket, tickets: own } = texts.support;
      const { route } = h.props;
      const { as, open: opened } = route.search;
      const looks = as === undefined ? {} : { as };
      const filter = ticketsAsked(route.search);
      const { assigneeId, before, conditions, customerId, departmentId, order, search, status, tag } = filter;
      const kept = Struct.omit(filter, ["before", ...kinds]);
      const isNarrowed = Array.isReadonlyArrayNonEmpty(Struct.keys(Struct.omit(kept, ["order"])));
      const usualTags = Option.getOrElse(AsyncResult.value(h.queries.tags), Array.empty);
      const departments = Option.getOrElse(AsyncResult.value(h.queries.departments), () => []);
      const statuses = Option.getOrElse(AsyncResult.value(h.queries.statuses), Array.empty);
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), Array.empty);
      const now = Struct.pick(filter, kinds);

      const { sent } = answering;
      const answered = Array.findFirst(entriesOf(h.queries.tickets), ({ id }) => id === sent?.ticketId);
      const next = Array.findFirst(statuses, ({ id }) => id === sent?.sending.status);
      /** An answer that goes out in a moment counts as given, in the numbers as in the list. */
      const counts = Option.getOrNull(
        Option.map(AsyncResult.value(h.queries.counts), (known): TicketCounts => {
          if (sent === null || Option.isNone(answered)) return known;
          const { assignee, status: state } = answered.value;
          const { meaning } = Option.getOrElse(next, () => state);
          const me = visit.session?.id;
          const was = countedIn(state.meaning, assignee?.id ?? null, me);
          const is = countedIn(meaning, sent.sending.assigneeId, me);
          return Record.map(known, (count, name) => count - Number(was[name]) + Number(is[name]));
        }),
      );

      const view = (label: string, count: number | undefined, kind: Kind) => ({
        label,
        // The numbers are those of all tickets, and would be wrong beside a list that is narrowed down.
        count: isNarrowed || count === undefined ? undefined : format.number(count),
        isCurrent: Equal.equals(now, kind),
        href: StaffRoute.Tickets.href({ search: { ...looks, ...kept, status: "any", ...kind } }),
      });
      const tabs = [
        view(own.waiting, counts?.waiting, { status: "waiting" }),
        ...(visit.session === null
          ? []
          : [view(own.mine, counts?.mine, { status: "pending", assigneeId: visit.session.id })]),
        view(own.unassigned, counts?.unassigned, { status: "pending", assigneeId: "nobody" }),
        view(own.resting, counts?.resting, { status: "resting" }),
        view(own.pending, counts?.all, { status: "pending" }),
        view(own.closed, undefined, { status: "closed" }),
        // Whoever looks for something finds it in all of them.
        ...(status === undefined ? [view(own.all, undefined, {})] : []),
      ];

      const states = [
        { value: "waiting", label: own.waiting },
        { value: "resting", label: own.resting },
        { value: "pending", label: own.pending },
        ...statusesIn(words, statuses),
      ];
      const isOfTab = Array.some(tabs, ({ isCurrent }) => isCurrent);
      const text = FilterText({ label: own.search, name: "search", value: search });
      const choicesOf = (byState: ReturnType<typeof FilterChoice>) => [
        FilterChoice({
          label: own.department,
          name: "departmentId",
          value: departmentId,
          options: departmentsIn(words, departments),
        }),
        ofView(
          isOfTab,
          FilterChoice({
            label: own.assignee,
            name: "assigneeId",
            value: assigneeId,
            options: [{ value: "nobody", label: own.nobody }, ...colleaguesIn(colleagues, visit.session, own.me)],
          }),
        ),
        ofView(isOfTab, byState),
        ...(tag !== undefined || Array.isReadonlyArrayNonEmpty(usualTags)
          ? [
              FilterChoice({
                label: own.tag,
                name: "tag",
                value: tag,
                options: Array.map(Array.union(usualTags, tag === undefined ? [] : [named(tag)]), (value) => ({
                  value,
                  label: value,
                })),
              }),
            ]
          : []),
      ];
      const choice = { label: own.state, name: "status" };
      // The list has those that wait unless it is asked for others, so that going back to them clears the choice.
      const usual = ticketsAsked(Struct.omit(route.search, ["status"])).status;
      const ofState =
        usual === undefined
          ? FilterChoice({ ...choice, value: status, options: states })
          : FilterChoice({
              ...choice,
              usual,
              value: status ?? "any",
              options: [{ value: "any", label: common.all }, ...states],
            });
      // Open ones stand as they are to be answered, and all others by the last message.
      const isOpenWork =
        conditions !== undefined || status === "waiting" || status === "resting" || status === "pending";
      const byLast = { value: "lastReply" as const, label: own.lastReply };
      const byPriority = { value: "priority" as const, label: newTicket.priority };
      const ofOrder = ofView(
        true,
        FilterChoice({
          label: common.order.label,
          name: "order",
          none: isOpenWork ? own.dueAt : own.lastReply,
          value: order,
          options: isOpenWork ? [byLast, byPriority] : [byPriority],
        }),
      );

      const Asking = <M>(row: Html.H<M>, asking: Requester) =>
        asking._tag === "Guest"
          ? row.div(asking.name, row.div.class("faint small").children(Breaking(row, asking.email)))
          : row.div(
              CustomerLink(row, words, visit, asking),
              asking.contact !== null && row.div.class("faint small").children(asking.contact.name),
            );

      const add = {
        label: texts.titles.NewTicket,
        href: StaffRoute.NewTicket.href({ search: customerId === undefined ? {} : { customer: customerId } }),
      };
      const parts = [text, ...choicesOf(FilterChoice({ ...choice, value: status, options: states }))];
      const shown = Struct.omit(route.search, ["form", "open", "saving"]);
      const { tickets: result } = h.queries;
      const listed: ViewConditions = { _tag: "Tickets", filter: Struct.omit(filter, ["before"]) };
      const pager = (found: Found<TicketId>) =>
        Pager(
          h,
          before,
          found,
          (more) => StaffRoute.Tickets.href({ search: { ...Struct.omit(shown, ["before"]), ...more } }),
          { asked: listed },
        );

      const brief = (at: DateTime.Utc) => format.recent(at, words.openedAt);
      // Where the last message is what the list is in the order of, that is the time that a ticket has.
      const isByLast = order === "lastReply" || !isOpenWork;

      /** A moment where many stand below each other. */
      const Short = <M>(row: Html.H<M>, at: DateTime.Utc) =>
        row.time.attr("datetime", DateTime.formatIso(at)).children(brief(at));

      /** What there is to know of a ticket where it has no columns: only what is not as one expects it there. */
      const toldOf = <M>(
        row: Html.H<M>,
        { assignee, dueAt, isNew, pinned, priority, status: state, waitsSince }: StaffTicketEntry,
      ) => {
        const facts = [
          ...(isByLast || dueAt !== null || waitsSince === null ? [] : [own.waitsSince(brief(waitsSince))]),
          ...(state.meaning === "waiting" || state.id === status ? [] : [statusName(words, state)]),
          ...(priority === "medium" ? [] : [own.urgency[priority]]),
          ...(assignee === null || assignee.id === assigneeId ? [] : [assignee.name]),
        ];
        return isNew || pinned || Array.isReadonlyArrayNonEmpty(facts)
          ? [
              row.div
                .class("row small faint")
                .children(
                  isNew && Status(row, "info", own.unread),
                  pinned && Tag(row, null, own.pinned),
                  Array.isReadonlyArrayNonEmpty(facts) && row.span(Array.join(facts, " · ")),
                ),
            ]
          : [];
      };

      /** The tickets of the list as they are now: an answer that goes out in a moment counts as given. */
      const inPlace = (entries: ReadonlyArray<StaffTicketEntry>) => {
        const changed = Option.match(AsyncResult.value(h.queries.standing), {
          onNone: () => ({}),
          onSome: (ticket) => ({ ...Struct.pick(ticket, StandingFields), isNew: false, waitsSince: null }),
        });
        const all = withStanding(
          entries,
          opened,
          stood === null ? null : { ...stood, entry: { ...stood.entry, ...changed } },
        );
        return Array.map(all, (entry) =>
          entry.id === sent?.ticketId && Option.isSome(next)
            ? { ...entry, status: next.value, waitsSince: null, dueAt: null }
            : entry,
        );
      };
      const waiting = inPlace(entriesOf(result));
      // Somebody may just be done with the first one, as long as the list is asked for anew.
      const open = opened ?? (AsyncResult.isWaiting(result) ? undefined : waiting[0]?.id);

      const split = Panes(h, {
        open,
        called: calledIn(waiting, open, ({ subject }) => subject),
        isSlim: true,
        isOffered: opened === undefined,
        back: { label: own.everyone, href: StaffRoute.Tickets.href({ search: shown }) },
        list: (hasBeside) =>
          h.div.class("inbox").children(
            hasBeside
              ? BriefFilter(
                  h,
                  FilterText({ label: common.search, name: "search", value: search }),
                  ofOrder,
                  // What else somebody has asked for in the table, or a view.
                  ...Array.filter(
                    choicesOf(ofState),
                    (part) => isSaid(part) && !(isOfTab && part._tag === "Choice" && part.isOfView),
                  ),
                )
              : // There the list is all there is, and has to do what the table does.
                Filter(h, text, ...choicesOf(ofState), ofOrder),
            Loaded(h, words, result, (found) =>
              h.div.class("stack").children(
                Several(
                  h,
                  words,
                  { rows: waiting, name: ({ subject }) => subject, actions: false },
                  List(h, words, {
                    label: texts.titles.Tickets,
                    rows: waiting,
                    name: ({ subject }) => subject,
                    href: ({ id }) =>
                      hasBeside
                        ? StaffRoute.Tickets.href({ search: { ...shown, open: id } })
                        : StaffRoute.Ticket.href({ params: { id } }),
                    open: hasBeside ? (open ?? null) : undefined,
                    empty: common.notFound,
                    first: { name: own.ticket },
                    about: (row, entry) => [
                      row.div
                        .class("row-apart small faint")
                        .children(
                          row.span(entry.requester.name),
                          isByLast
                            ? Short(row, entry.lastReplyAt)
                            : entry.dueAt !== null && DueBy(row, words, entry.dueAt, brief),
                        ),
                      ...toldOf(row, entry),
                    ],
                    columns: [],
                  }),
                ),
                pager(found),
              ),
            ),
          ),
        // Where there is no room beside the list, what nobody has opened is not even loaded.
        entry:
          open === undefined || (opened === undefined && !isWide)
            ? null
            : OpenTicket(h, {
                key: open,
                props: {
                  id: open,
                  isOffered: opened === undefined,
                  next: StaffRoute.Tickets.href({
                    search: Option.match(nextAfter(waiting, open), {
                      onNone: () => shown,
                      onSome: ({ id }) => ({ ...shown, open: id }),
                    }),
                  }),
                },
              }),
      });

      const table = h.div.class("stack").children(
        Filter(h, text, ...choicesOf(ofState), order !== undefined && ofOrder),
        Loaded(h, words, result, (tickets) =>
          h.div.class("stack").children(
            Several(
              h,
              words,
              {
                rows: tickets.entries,
                name: ({ subject }) => subject,
                actions:
                  visit.may("support.change") &&
                  ((chosen) => [
                    TicketsActions(h, {
                      props: { route, chosen, departments, statuses },
                      onEmit: { Filed: ({ count, deed, former }) => Message.Filed({ count, deed, former }) },
                    }),
                  ]),
              },
              List(h, words, {
                label: texts.titles.Tickets,
                rows: tickets.entries,
                assign: "hand",
                name: ({ subject }) => subject,
                href: ({ id }) => StaffRoute.Ticket.href({ params: { id } }),
                empty: common.notFound,
                first: { name: own.ticket },
                about: (row, { isNew, number, pinned }) => [
                  row.div
                    .class("row faint small")
                    .children(number, isNew && Status(row, "info", own.unread), pinned && Tag(row, null, own.pinned)),
                ],
                columns: [
                  { name: texts.titles.Customer, cell: (row, { requester }) => Asking(row, requester) },
                  { name: own.department, cell: (_, { department }) => translate(department) },
                  { name: own.state, cell: (row, { status: state }) => TicketBadge(row, words, state) },
                  { name: own.assignee, cell: (_, { assignee }) => assignee?.name ?? null },
                  { name: newTicket.priority, isShort: true, cell: (_, { priority }) => vocabulary.priority[priority] },
                  isByLast
                    ? { name: own.lastReply, cell: (row, { lastReplyAt }) => Short(row, lastReplyAt) }
                    : {
                        name: texts.overview.queue.since,
                        cell: (row, { waitsSince }) => (waitsSince === null ? null : Short(row, waitsSince)),
                      },
                  {
                    name: own.dueAt,
                    isNumber: true,
                    isBeside: true,
                    cell: (row, { dueAt }) => (dueAt === null ? null : DueBy(row, words, dueAt, brief)),
                  },
                  {
                    name: own.closesAt,
                    isNumber: true,
                    cell: (row, { closesAt }) => (closesAt === null ? null : Day(row, words, format.dayOf(closesAt))),
                  },
                ],
              }),
            ),
            pager(tickets),
          ),
        ),
      );
      const isEmpty =
        !isNarrowed &&
        opened === undefined &&
        before === undefined &&
        Option.exists(AsyncResult.value(result), ({ entries }) => entries.length === 0);

      return Page(h, {
        props: { title: texts.titles.Tickets },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                h.div.class("looks").children(
                  Choices(h, own.look.label, [
                    {
                      label: own.look.split,
                      isCurrent: as === undefined,
                      href: StaffRoute.Tickets.href({ search: Struct.omit(shown, ["as"]) }),
                    },
                    {
                      label: own.look.table,
                      isCurrent: as === "table",
                      href: StaffRoute.Tickets.href({ search: { ...shown, as: "table" } }),
                    },
                  ]),
                ),
                Opening(h, { props: { ...add, look: "side", icon: "add" } }),
              ],
            }),
            SavedViews(h, {
              props: {
                label: own.states,
                tabs,
                list: "Tickets",
                asked: listed,
                parts,
                ...looks,
                saving: route.search.saving,
              },
            }),
            Selection(h, {
              props: {
                customerId,
                whole: StaffRoute.Tickets.href({ search: Struct.omit(shown, ["before", "customerId"]) }),
              },
            }),
            AskedBecauseOf(h, {
              props: {
                issueId: filter.issueId,
                whole: StaffRoute.Tickets.href({ search: Struct.omit(shown, ["before", "issueId"]) }),
              },
            }),
            isEmpty ? Empty(h, { text: own.empty, add }) : as === "table" ? table : split,
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListTickets.layer,
      CountStates.layer,
      ListTags.layer,
      GetTicket.layer,
      EditTickets.layer,
      SeparateTickets.layer,
      PatchAddress.layer,
      choicesLayer,
    ]),
  );
