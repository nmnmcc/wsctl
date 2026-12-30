/** The kinds of what waits, each with how much there is of it, and what was done. */
import { Array, Number, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { FilterChoice, Part } from "#components/Filter";
import { Words } from "#components/Words";
import type { ViewConditions } from "#domain/SavedViews";
import type { QueueKind } from "#domain/Vocabulary";
import { ListedKind } from "#domain/Workbench";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { queries } from "../../Client.ts";
import { ofNewTodo, StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Texts } from "../../Texts.ts";
import { todosAsked } from "../../Viewed.ts";
import { whoseOf } from "./Narrowing.ts";

type Search = Extract<StaffRoute, { readonly _tag: "Queue" }>["search"];

const Listing = StaffRoute.subset(["Queue", "Todos", "Done"]);

/** Customers write at any time, and so do colleagues. */
export const refetchInterval = "30 seconds";

/** How the page counts what it lists, again and again. */
class CountShown extends UiHttpApi.QueryService<CountShown>()("staff/CountShown", {
  ...queries,
  group: "planning",
  endpoint: "queueCounts",
  refetchInterval,
}) {}

/** What the address asks for, as the server is asked for it. */
export const askedOf = ({
  assignee,
  ...search
}: Omit<Search, "form" | "open" | "saving" | keyof typeof ofNewTodo>) => ({
  ...search,
  ...whoseOf(assignee),
});

/** What is looked for stays the same from one kind to the next, as far as both know it. */
const sameIn = (route: typeof Listing.Type) =>
  route._tag === "Queue"
    ? Struct.pick(route.search, ["assignee", "due", "groupId", "search"])
    : route._tag === "Todos"
      ? Struct.pick(route.search, ["assignee", "due", "search"])
      : {};

/** Every kind is called like the page that has all of it. */
const names = ({ billing, overview, sales, titles }: StaffTexts): Readonly<Record<QueueKind, string>> => ({
  Ticket: titles.Tickets,
  Order: titles.Orders,
  Service: titles.Services,
  Cancellation: sales.transitions.views.cancellations,
  Invoice: titles.Invoices,
  Domain: titles.DomainFindings,
  Dispute: titles.Disputes,
  Payout: billing.payouts.list,
  DataRequest: titles.DataRequests,
  Quote: titles.Quotes,
  DebitFile: titles.Debits,
  TaxReturn: titles.TaxReturns,
  Permission: overview.queue.permissions,
  Todo: titles.Todos,
  Failure: titles.Failure,
});

/** The kind of what waits, as a condition of a view. */
export const KindChoice = (texts: StaffTexts, value: ListedKind | undefined) =>
  FilterChoice({
    label: texts.overview.queue.kind,
    name: "kind",
    value,
    options: Array.map(ListedKind.literals, (kind) => ({ value: kind, label: names(texts)[kind] })),
  });

/** What should not be there at all has a place only as long as some of it is. */
const rare: ReadonlyArray<QueueKind> = [
  "Domain",
  "Dispute",
  "Payout",
  "DataRequest",
  "Quote",
  "DebitFile",
  "TaxReturn",
  "Permission",
  "Failure",
];

/** What the queue is asked, whatever stands in front of it. */
export const listedIn = ({ search }: Extract<StaffRoute, { readonly _tag: "Queue" }>): ViewConditions => ({
  _tag: "Queue",
  filter: askedOf(Struct.omit(search, ["before", "form", "open", "saving", ...Struct.keys(ofNewTodo)])),
});

const todosIn = ({ search }: Extract<StaffRoute, { readonly _tag: "Todos" }>): ViewConditions => ({
  _tag: "Todos",
  filter: Struct.omit(todosAsked(search), ["before"]),
});

export const Shelves = Html.component({
  name: "Shelves",
  props: Schema.Struct({
    route: Listing,
    /** What the list can be asked, for a view of it. */
    parts: Schema.optionalKey(Schema.Array(Part)),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    counts: {
      query: CountShown,
      args: ({ props: { route } }) => ({ query: askedOf(sameIn(route)) }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { parts = [], route } = h.props;
      const counts = AsyncResult.value(h.queries.counts);
      const search = sameIn(route);
      const now = route._tag === "Queue" ? route.search.kind : route._tag === "Todos" ? "Todo" : undefined;
      const tabs = [
        {
          label: words.messages.common.all,
          count: Option.getOrUndefined(
            Option.map(counts, ({ waiting }) =>
              words.format.number(Number.sumAll(Array.map(waiting, Struct.get("entries")))),
            ),
          ),
          isCurrent: route._tag === "Queue" && now === undefined,
          href: StaffRoute.Queue.href({ search }),
        },
        ...Array.flatMap(Option.match(counts, { onNone: () => [], onSome: Struct.get("waiting") }), ({ count, kind }) =>
          count === 0 && kind !== now && Array.contains(rare, kind)
            ? []
            : [
                {
                  label: names(texts)[kind],
                  count: words.format.number(count),
                  isCurrent: kind === now,
                  href:
                    kind === "Todo"
                      ? StaffRoute.Todos.href({
                          search: "groupId" in search ? Struct.omit(search, ["groupId"]) : search,
                        })
                      : StaffRoute.Queue.href({ search: { ...search, kind } }),
                },
              ],
        ),
        {
          label: texts.titles.Done,
          // Of today, as what was done on another day waits for nobody.
          count: Option.getOrUndefined(Option.map(counts, ({ done }) => words.format.number(done))),
          isCurrent: route._tag === "Done",
          href: StaffRoute.Done.href(),
        },
      ];
      return SavedViews(h, {
        props: {
          label: texts.titles.Queue,
          tabs,
          list: "Queue",
          other: "Todos",
          asked: route._tag === "Queue" ? listedIn(route) : route._tag === "Todos" ? todosIn(route) : null,
          parts,
          saving: route._tag === "Done" ? undefined : route.search.saving,
        },
      });
    },
  })
  .pipe(Component.provide(CountShown.layer));
