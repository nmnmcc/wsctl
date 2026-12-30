/** The first page of the staff: what waits, of every kind, with what is due first, and what they are at beside it. */
import { Array, Equal, Option, pipe, Predicate, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { DownloadButton, IconButton } from "#components/Button";
import { explain, Failure } from "#components/Failure";
import { Filter, FilterChoice, FilterOrder, FilterText } from "#components/Filter";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import {
  beside,
  calledIn,
  nextAfter,
  opening,
  Panes,
  standingOf,
  turnedBy,
  turning,
  withStanding,
} from "#components/Panes";
import { Head } from "#components/Record";
import { PatchAddress } from "#components/Searching";
import { Several } from "#components/Several";
import { Notice, Recent } from "#components/Show";
import { told } from "#components/Toasts";
import { undoable, undone } from "#components/Undo";
import { Words } from "#components/Words";
import { stepsLeft } from "#domain/Health";
import { TodoId } from "#domain/Ids";
import { QueueLook } from "#domain/Vocabulary";
import { needsOfHanding, QueueEntry, QueueOrder, Waiting } from "#domain/Workbench";

import { addresses, commands, queries } from "../../Client.ts";
import { UnsentList } from "../../Offline.ts";
import { Pager } from "../../Pager.ts";
import { ofNewTodo, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetCounts } from "../../Waiting.ts";
import { ListGroups } from "../customers/Groups.ts";
import { ListAssignees } from "../planning/Assignees.ts";
import { AssignWork } from "../planning/Assigning.ts";
import { FinishButton, Finishing } from "../planning/Finishing.ts";
import { NewTodo, NewTodoButton } from "../planning/NewTodo.ts";
import { draftLabel } from "../setup/Parts.ts";
import { GetFirstSteps } from "./Counts.ts";
import { aboutOf, customerOf, DueText, placeOf, stateOf } from "./Entries.ts";
import { ChoiceOfDue, ChoiceOfWhose, WhoseCondition } from "./Narrowing.ts";
import { Preview } from "./Preview.ts";
import { Former, QueueActions, ScheduleWork } from "./QueueActions.ts";
import { askedOf, KindChoice, listedIn, refetchInterval, Shelves } from "./Shelves.ts";
import { StaffOnline } from "./StaffOnline.ts";

class ListQueue extends UiHttpApi.QueryService<ListQueue>()("staff/ListQueue", {
  ...queries,
  group: "planning",
  endpoint: "queue",
  refetchInterval,
}) {}
class LookAtQueue extends UiHttpApi.CommandService<LookAtQueue>()("staff/LookAtQueue", {
  ...commands,
  group: "planning",
  endpoint: "lookAtQueue",
}) {}

/** An entry as the server knows it: several invoices in one are all of them. There is nothing if they are too many for that. */
const referencesOf = ({ assignee, id, planned, what }: QueueEntry) =>
  Waiting.guards.Invoices(what)
    ? Array.map(what.each ?? [], (invoice) => ({ ...invoice, kind: "Invoice" as const, assignee }))
    : [{ id, kind: what._tag, assignee, planned }];

const entriesOf = (found: AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<QueueEntry> }, unknown>) =>
  Option.match(AsyncResult.value(found), { onNone: () => [], onSome: Struct.get("entries") });

const standing = (found: Parameters<typeof entriesOf>[0], open: string | undefined) =>
  Option.getOrNull(standingOf(entriesOf(found), open));

/** What an address says of the list itself, and not of what stands in front of it or beside it. */
const listed = (search: Extract<StaffRoute, { readonly _tag: "Queue" }>["search"]) =>
  Struct.omit(search, ["form", "open", "saving", ...Struct.keys(ofNewTodo)]);

/** What is told of several of them, whichever they are. */
const ofSeveral = "queue";

const Message = UiSchema.TaggedEnum({
  Measured: { isWide: Schema.Boolean },
  /** They go on without the focus in the list, which hears the same keys itself. */
  Turned: { by: Schema.Int },
  Looked: { look: QueueLook },
  Kept: {},
  Failed: { failure: Failure },
  /** The address asks for another entry, or for another list. */
  Asked: { isOfList: Schema.Boolean },
  /** Something was said of several of them. */
  Changed: { count: Schema.Int, former: Former },
  TookBack: {},
  Restored: {},
  NotRestored: { failure: Failure },
});

export const Queue = Html.component({
  name: "Queue",
  props: Schema.Struct({ route: StaffRoute.subset(["Queue"]) }),
  model: Schema.Struct({
    /** Whether an entry has room beside the list, which nobody knows before scripts run. */
    isWide: Schema.Boolean,
    /** What they have just chosen, until the server has it. */
    look: Schema.NullOr(QueueLook),
    /** The entry that is open beside the list, as it stood there when it was opened. */
    stood: Schema.NullOr(Schema.Struct({ entry: QueueEntry, place: Schema.Int })),
    /** What was said before of those of which something was said last, as long as it can be taken back. */
    former: Schema.NullOr(Former),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    queue: {
      query: ListQueue,
      args: ({ props: { route } }) => ({ query: askedOf(listed(route.search)) }),
    },
    colleagues: {
      query: ListAssignees,
      args: ({ props: { route } }) => ({
        query: route.search.kind === undefined ? {} : { kind: route.search.kind },
      }),
    },
    groups: { query: ListGroups, args: ({ reads: { visit } }) => (visit.sees("Customers") ? {} : undefined) },
    counts: { query: GetCounts, args: () => ({}) },
    steps: { query: GetFirstSteps, args: ({ reads: { visit } }) => (visit.sees("FirstSteps") ? {} : undefined) },
  },
})
  .make({
    init: () => ({ isWide: false, look: null, stood: null, former: null }),
    onPropsChange: ({ route }, { route: earlier }) => {
      const isOfList = Equal.equals(askedOf(listed(route.search)), askedOf(listed(earlier.search)));
      return isOfList && route.search.open === earlier.search.open ? undefined : Message.Asked({ isOfList });
    },
    update: {
      Measured: ($, { isWide }) => ({
        ...$.model,
        isWide,
        stood: $.model.stood ?? standing($.queries.queue, $.props.route.search.open),
      }),
      Asked: ($, { isOfList }) =>
        $.evolve({ stood: () => (isOfList ? standing($.queries.queue, $.props.route.search.open) : null) }),
      Turned: ($, { by }) => {
        const { open } = $.props.route.search;
        return Option.match(turnedBy(withStanding(entriesOf($.queries.queue), open, $.model.stood), open, by), {
          onNone: () => $.model,
          onSome: ({ id }) => $.run(opening(id)),
        });
      },
      Changed: ($, { count, former }) => {
        const { texts, words } = $.reads;
        const text = texts.overview.queue.changed(words.format.count(count));
        return $.evolve({ former: () => former }).send(ToastProvider, undoable(words, ofSeveral, text));
      },
      TookBack: ($) => {
        const settled = Command.match({
          onSuccess: () => Message.Restored(),
          onFailure: (failure: Failure) => Message.NotRestored({ failure }),
        });
        return $.evolve({ former: () => null }).run(
          ...Array.map($.model.former ?? [], (payload) =>
            "dueOn" in payload
              ? ScheduleWork.make({ payload }).pipe(settled)
              : AssignWork.make({ payload }).pipe(settled),
          ),
        );
      },
      Restored: ($) => $.send(ToastProvider, told($.reads.words.messages.common.undone)),
      NotRestored: ($, { failure }) => $.send(ToastProvider, told(explain(failure, $.reads.words))),
      Looked: ($, { look }) => {
        const next = $.evolve({ look: () => look }).run(
          LookAtQueue.make({ payload: { look } }).pipe(
            Command.match({ onSuccess: () => Message.Kept(), onFailure: (failure) => Message.Failed({ failure }) }),
          ),
        );
        return look === "list"
          ? next.run(PatchAddress.make({ patch: { open: undefined }, isStep: false }).pipe(Command.asNoop))
          : next;
      },
      Kept: ($) => $.model,
      Failed: ($, { failure }) =>
        $.evolve({ look: () => null }).send(ToastProvider, told(explain(failure, $.reads.words))),
    },
    subscriptions: ({ model: { former, isWide }, props: { route } }) => [
      former !== null && undone(ofSeveral, () => Message.TookBack()),
      HtmlSubscription.onMediaQuery(beside, (matches) => Message.Measured({ isWide: matches })),
      isWide && route.search.open !== undefined && turning((by) => Message.Turned({ by })),
    ],
    view: (h, { isWide, look: wished, stood }) => {
      const { reads } = h;
      const { texts, visit, words } = reads;
      const { format, messages } = words;
      const { common, vocabulary } = messages;
      const { overview, planning, titles } = texts;
      const { queue: own } = overview;
      const { todos } = planning;
      const { route } = h.props;
      const { open: opened } = route.search;
      const { before, ...filter } = listed(route.search);
      // Whoever comes by a link to an entry sees that one, whatever they have chosen for themselves.
      const look = opened === undefined ? (wished ?? visit.session?.queueLook ?? "list") : "beside";
      const sorting = QueueOrder.sorting(route.search);

      const left = pipe(
        AsyncResult.value(h.queries.steps),
        Option.map(({ steps }) => stepsLeft(steps).length),
        Option.getOrElse(() => 0),
      );
      const counts = AsyncResult.value(h.queries.counts);
      const isLate = Option.exists(counts, ({ daily }) => daily?.isLate === true);
      const drafts = Option.getOrElse(counts, () => ({ settingDrafts: 0 })).settingDrafts ?? 0;
      const colleagues = Option.getOrElse(AsyncResult.value(h.queries.colleagues), () => []);
      const groups = Option.getOrElse(AsyncResult.value(h.queries.groups), () => []);

      /** Whether they may give it away, and say until when it has to be done. */
      const isTheirs = (entry: QueueEntry) =>
        Array.some(referencesOf(entry), ({ kind }) => {
          const need = needsOfHanding[kind];
          return need === "any" || visit.may(need);
        });
      const nameOf = (entry: QueueEntry) => placeOf(reads, entry).name;

      const search = FilterText({ label: own.search, name: "search", value: filter.search });
      const rest = [
        ChoiceOfDue(texts, filter.due),
        ...(Array.isReadonlyArrayNonEmpty(groups)
          ? [
              FilterChoice({
                label: texts.customers.fields.group,
                name: "groupId",
                value: filter.groupId,
                options: Array.map(groups, ({ id, name }) => ({ value: id, label: name })),
              }),
            ]
          : []),
      ];
      const narrowing = Filter(
        h,
        search,
        ChoiceOfWhose(texts, colleagues, filter.assignee),
        ...rest,
        FilterOrder(sorting, { due: todos.dueOn }),
      );
      const conditions = [search, KindChoice(texts, filter.kind), WhoseCondition(texts, colleagues), ...rest];

      const actions = (chosen: ReadonlyArray<QueueEntry>) => {
        const references = Array.flatMap(chosen, referencesOf);
        const [only, ...others] = chosen;
        const done = Array.flatMap(chosen, ({ id, what }) => (Waiting.guards.Todo(what) ? [TodoId.make(id)] : []));
        return [
          Array.isReadonlyArrayNonEmpty(references) &&
            QueueActions(h, {
              props: { route, chosen: references },
              onEmit: { Changed: ({ count, former }) => Message.Changed({ count, former }) },
            }),
          done.length === chosen.length &&
            Array.isReadonlyArrayNonEmpty(done) &&
            FinishButton(h, {
              props: { todos: done, title: only !== undefined && others.length === 0 ? nameOf(only) : null },
            }),
        ];
      };

      const shown = listed(route.search);
      const { queue: result } = h.queries;
      // One that is dealt with stays where it stood, and the way on goes from there.
      const waiting = withStanding(entriesOf(result), opened, stood);
      // Somebody may just be done with the first one, as long as the list is asked for anew.
      const open = opened ?? (AsyncResult.isWaiting(result) ? undefined : waiting[0]?.id);
      const after = nextAfter(waiting, open);
      const kindOf = ({ what }: QueueEntry) =>
        vocabulary.queueKind[Waiting.guards.Invoices(what) ? "Invoice" : what._tag];

      /** All that waits. Where what they are at stands beside it, that says all but the name, whose it is and the day. */
      const list = (hasBeside: boolean) =>
        Loaded(h, words, h.queries.queue, ({ entries, next }) =>
          h.div.class("stack").children(
            Several(
              h,
              words,
              { rows: Array.filter(entries, isTheirs), name: nameOf, actions },
              List(h, words, {
                label: titles.Queue,
                rows: hasBeside ? withStanding(entries, opened, stood) : entries,
                assign: "assign",
                name: nameOf,
                href: (entry) =>
                  hasBeside
                    ? StaffRoute.Queue.href({ search: { ...route.search, open: entry.id } })
                    : placeOf(reads, entry).href,
                open: hasBeside ? (open ?? null) : undefined,
                canChoose: isTheirs,
                sorting,
                empty: Array.isReadonlyArrayEmpty(Struct.keys(Struct.omit(filter, ["kind", "order"])))
                  ? overview.quiet
                  : common.notFound,
                first: { name: own.subject },
                about: (row, entry) => {
                  const about = hasBeside
                    ? Array.join(Array.filter([kindOf(entry), customerOf(reads, entry)], Predicate.isNotNull), " · ")
                    : aboutOf(reads, entry);
                  return [about === "" ? null : row.div.class("small faint").children(about)];
                },
                columns: [
                  !hasBeside && {
                    name: own.kind,
                    cell: (row, entry) => row.span.class("words").children(kindOf(entry)),
                  },
                  !hasBeside && { name: titles.Customer, cell: (_row, entry) => customerOf(reads, entry) },
                  !hasBeside && { name: texts.sales.state, cell: (row, entry) => stateOf(row, reads, entry) },
                  !hasBeside && { name: todos.assignee, cell: (_row, { assignee }) => assignee?.name ?? null },
                  !hasBeside && { name: own.since, isShort: true, cell: (row, { since }) => Recent(row, words, since) },
                  {
                    name: todos.dueOn,
                    by: "due",
                    isNumber: true,
                    cell: (row, { due }) => due && DueText(row, words, due),
                  },
                ],
              }),
            ),
            Pager(h, before, { entries, next }, (more) => StaffRoute.Queue.href({ search: { ...filter, ...more } }), {
              asked: listedIn(route),
            }),
          ),
        );

      return Page(h, {
        props: { title: titles.Queue },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                NewTodoButton(h, { props: { route } }),
                DownloadButton(h, visit.site, {
                  label: texts.reports.exports.export,
                  path: addresses.planning.queueFile({ query: Struct.omit(askedOf(filter), ["order"]) }),
                }),
                h.div
                  .class("segments looks")
                  .attrs({ role: "group", "aria-label": own.look.label })
                  .children(
                    ...Array.map(QueueLook.literals, (one) =>
                      IconButton(h, {
                        icon: one === "list" ? "menu" : "board",
                        label: own.look[one],
                        onPress: Message.Looked({ look: one }),
                      })
                        .key(one)
                        .attr("aria-pressed", `${one === look}`),
                    ),
                  ),
              ],
            }),
            left > 0 &&
              Notice(
                h,
                "info",
                texts.health.first.left(format.count(left)),
                " ",
                h.a.attr("href", StaffRoute.FirstSteps.href()).children(texts.health.first.go),
              ),
            drafts > 0 &&
              Notice(
                h,
                "warn",
                texts.setup.versions.unused(format.count(drafts)),
                " ",
                h.a
                  .attr("href", StaffRoute.SettingsDraft.href())
                  .children(draftLabel(texts, visit.may, format.count(drafts))),
              ),
            isLate &&
              Notice(
                h,
                "bad",
                texts.logs.daily.late,
                " ",
                visit.sees("DailyWork") && h.a.attr("href", StaffRoute.DailyWork.href()).children(texts.logs.daily.see),
              ),
            UnsentList(h, {}),
            Shelves(h, { props: { route, parts: conditions } }),
            look === "list" && narrowing,
            filter.kind === "Invoice" &&
              visit.sees("Invoices") &&
              h.p(
                h.a
                  .attr("href", StaffRoute.Invoices.href({ search: { status: "overdue", group: "customer" } }))
                  .children(own.byCustomer),
              ),
            filter.kind === "Order" &&
              visit.sees("Orders") &&
              h.p(h.a.attr("href", StaffRoute.Orders.href({ search: { status: "pending" } })).children(own.byOrder)),
            Finishing(
              h,
              look === "list"
                ? list(false)
                : Panes(h, {
                    open,
                    called: calledIn(waiting, open, nameOf),
                    isOffered: opened === undefined,
                    back: { label: own.back, href: StaffRoute.Queue.href({ search: shown }) },
                    list: (hasBeside) => h.div.class("stack").children(narrowing, list(hasBeside)),
                    // Where there is no room beside the list, what nobody has opened is not even loaded.
                    entry:
                      open === undefined || (opened === undefined && !isWide)
                        ? null
                        : Preview(h, {
                            key: open,
                            props: {
                              next: StaffRoute.Queue.href({
                                search: Option.match(after, {
                                  onNone: () => shown,
                                  onSome: ({ id }) => ({ ...shown, open: id }),
                                }),
                              }),
                              isOffered: opened === undefined,
                              entry: Option.getOrNull(Array.findFirst(waiting, ({ id }) => id === open)),
                            },
                          }),
                  }),
            ),
            StaffOnline(h, {}),
            NewTodo(h, { props: { route } }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListQueue.layer,
      AssignWork.layer,
      ScheduleWork.layer,
      ListAssignees.layer,
      ListGroups.layer,
      GetCounts.layer,
      GetFirstSteps.layer,
      LookAtQueue.layer,
      PatchAddress.layer,
    ]),
  );
