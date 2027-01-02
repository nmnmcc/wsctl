/** The invoices of all customers, with what comes next for those that are unpaid. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Filter, FilterChoice, FilterOrder, FilterSpan, FilterText } from "#components/Filter";
import { Close, Front } from "#components/Front";
import { List } from "#components/List";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { currencyChoices } from "#components/Profile";
import { Figures, Head } from "#components/Record";
import { Several } from "#components/Several";
import { Status, Day } from "#components/Show";
import { Words } from "#components/Words";
import type { CustomerId } from "#domain/Ids";
import { InvoiceOrder, type InvoiceShelf, type StaffInvoiceEntry } from "#domain/Invoices";
import { InvoiceStatus } from "#domain/Vocabulary";
import { gatewayChoices } from "#localization/Cells";
import { purchasesName } from "#localization/Purchases";

import { queries } from "../../Client.ts";
import { CustomerLink } from "../../Links.ts";
import { countOf, Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { SavedViews } from "../../SavedViews.ts";
import { Selection } from "../../Selection.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Worth } from "../../Worth.ts";
import { WhoseCondition } from "../overview/Narrowing.ts";
import { ListAssignees } from "../planning/Assignees.ts";
import { Debtors } from "./Debtors.ts";
import { InvoiceExport } from "./InvoiceExport.ts";
import { InvoiceState, LastMailText, wayText } from "./InvoiceState.ts";
import { InvoicesActions } from "./ManyInvoices.ts";

const Route = StaffRoute.subset(["Invoices"]);

class ListInvoices extends UiHttpApi.QueryService<ListInvoices>()("staff/ListInvoices", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoices",
}) {}
class SumInvoices extends UiHttpApi.QueryService<SumInvoices>()("staff/SumInvoices", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoiceSums",
}) {}

type Search = (typeof Route.Type)["search"];

/** Only what is overdue stands below its customers. */
const isGrouped = ({ group, status }: Pick<Search, "group" | "status">) => group !== undefined && status === "overdue";

/** From how many days on people ask what is late for long. */
const long = [7, 14, 30, 60, 90];

/** What has no tab is looked for among all of them. */
const Untabbed = InvoiceStatus.pick(["paid", "cancelled", "refunded"]);
const isUntabbed = Schema.is(Untabbed);

const Message = UiSchema.TaggedEnum({ Exported: {} });

export const Invoices = Html.component({
  name: "Invoices",
  props: Schema.Struct({ route: Route }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    colleagues: {
      query: ListAssignees,
      args: ({ props: { route } }) =>
        route.search.status === "overdue" ? { query: { kind: "Invoice" as const } } : undefined,
    },
    invoices: {
      query: ListInvoices,
      args: ({ props: { route } }) =>
        isGrouped(route.search) ? undefined : { query: Struct.omit(route.search, ["form", "group", "saving"]) },
    },
    sums: {
      query: SumInvoices,
      args: ({ props: { route } }) => ({
        query: Struct.omit(route.search, ["before", "form", "group", "order", "saving"]),
      }),
    },
  },
})
  .make({
    init: () => null,
    update: { Exported: ($) => $.run(Close.make({ name: "form" }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document, vocabulary } = messages;
      const { billing, sales, titles } = texts;
      const own = billing.invoices;
      const { before, form, saving, ...filter } = h.props.route.search;
      const mayChange = visit.may("billing.change");
      const sums = AsyncResult.value(h.queries.sums);
      /** Only what is unpaid has something ahead of it, and something to pay. */
      const areOwed = filter.status === "unpaid" || filter.status === "overdue" || filter.status === "held";

      /** What can be done with the invoices of one customer, which are chosen there. */
      const forCustomer = (id: CustomerId) =>
        Opening(h, {
          key: "gather",
          props: { label: titles.GatherInvoices, href: StaffRoute.GatherInvoices.href({ params: { id } }) },
        });

      const isOfAll = filter.status === undefined || isUntabbed(filter.status);
      const shelf = (name: InvoiceShelf | undefined, label: string) => ({
        label,
        count: Option.getOrUndefined(Option.map(sums, ({ counts }) => format.number(counts[name ?? "all"]))),
        isCurrent: name === undefined ? isOfAll : filter.status === name,
        href: StaffRoute.Invoices.href({
          search: {
            ...Struct.omit(filter, ["assignee", "group", "lateBy", "status"]),
            ...(name === undefined ? {} : { status: name }),
            // Whoever is late is asked for all of it at once.
            ...(name === "overdue" ? { group: "customer" } : {}),
          },
        }),
      });

      const shelves = [
        shelf(undefined, common.all),
        shelf("unpaid", vocabulary.invoiceStatus.unpaid),
        shelf("overdue", billing.overdue),
        shelf("held", own.hold),
        ...(visit.site.einvoices.national === null && filter.status !== "refused"
          ? []
          : [shelf("refused", billing.clearances.refused)]),
        shelf("draft", vocabulary.invoiceStatus.draft),
      ];

      const parts = [
        FilterText({ label: own.search, name: "search", value: filter.search }),
        FilterSpan({
          label: document.invoicedOn,
          from: { name: "issuedFrom", value: filter.issuedFrom },
          until: { name: "issuedUntil", value: filter.issuedUntil },
        }),
        FilterChoice({
          label: document.method,
          name: "gateway",
          value: filter.gateway,
          options: gatewayChoices(words.naming),
        }),
        ...(visit.site.currencies.length > 1
          ? [
              FilterChoice({
                label: billing.balances.currency,
                name: "currency",
                value: filter.currency,
                options: currencyChoices(words, visit.site.currencies),
              }),
            ]
          : []),
      ];
      const lateBy = FilterChoice({
        label: own.lateBy,
        name: "lateBy",
        value: filter.lateBy,
        options: Array.map(long, (days) => ({ value: `${days}`, label: own.lateFor(format.count(days)) })),
      });
      const whose = WhoseCondition(
        texts,
        Option.getOrElse(AsyncResult.value(h.queries.colleagues), Array.empty),
        filter.assignee,
      );
      // The tabs above the list are the same choice.
      const status = FilterChoice({
        label: sales.state,
        name: "status",
        value: filter.status,
        options: [
          { value: "overdue", label: billing.overdue },
          { value: "held", label: own.hold },
          ...Array.map(InvoiceStatus.literals, (value) => ({ value, label: vocabulary.invoiceStatus[value] })),
          { value: "refused", label: billing.clearances.refused },
        ],
      });

      const sorting = InvoiceOrder.sorting(h.props.route.search);
      const nameOf = ({ number }: StaffInvoiceEntry) => number ?? own.draft;

      return Page(h, {
        props: { title: titles.Invoices },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, {
              title: page.title(h.h1),
              actions: [
                Opening(h, {
                  key: "new",
                  props: {
                    label: titles.NewInvoice,
                    look: "main",
                    needs: "billing.change",
                    href: StaffRoute.NewInvoice.href({
                      search: filter.customerId === undefined ? {} : { customer: filter.customerId },
                    }),
                  },
                }),
                Opening(h, {
                  key: "export",
                  props: {
                    label: texts.reports.exports.export,
                    icon: "download",
                    href: StaffRoute.Invoices.href({ search: { ...filter, form: "export" } }),
                  },
                }),
              ],
            }),
            filter.customerId !== undefined && mayChange && forCustomer(filter.customerId),
            // Whichever part is shown, the others say how many of what is looked for are in them.
            SavedViews(h, {
              props: {
                label: own.views,
                tabs: shelves,
                list: "Invoices",
                asked: { _tag: "Invoices", filter: Struct.omit(filter, ["group"]) },
                parts: [status, ...parts, lateBy, whose],
                saving,
              },
            }),
            Filter(
              h,
              ...parts,
              isOfAll &&
                FilterChoice({
                  label: sales.state,
                  name: "status",
                  value: filter.status,
                  options: Array.map(Untabbed.literals, (value) => ({ value, label: vocabulary.invoiceStatus[value] })),
                }),
              filter.status === "overdue" && lateBy,
              filter.status === "overdue" && whose,
              filter.status === "overdue" &&
                FilterChoice({
                  label: own.group,
                  name: "group",
                  value: filter.group,
                  none: own.ungrouped,
                  options: [{ value: "customer", label: titles.Customer }],
                }),
              !isGrouped(filter) &&
                FilterOrder(sorting, {
                  number: titles.Invoice,
                  issuedOn: document.invoicedOn,
                  dueOn: document.dueOn,
                  total: document.total,
                  balance: document.balance,
                }),
            ),
            filter.status === "overdue" &&
              Option.match(sums, {
                onNone: () => null,
                onSome: ({ counts, late, owed, rates, worth }) =>
                  late &&
                  Figures(h, [
                    [titles.Invoices, format.number(counts.overdue)],
                    [titles.Customers, format.number(late.customers)],
                    [document.total, Worth(h, words, { worth, each: owed, rates })],
                    [own.since, Day(h, words, late.since)],
                    [own.suspendsOn, late.suspendsOn && Day(h, words, late.suspendsOn)],
                  ]),
              }),
            Selection(h, {
              props: { customerId: filter.customerId, by: [filter.serviceId], whole: StaffRoute.Invoices.href() },
            }),
            isGrouped(filter) &&
              Debtors(h, {
                props: { route: h.props.route, worth: Option.getOrNull(Option.map(sums, Struct.get("worth"))) },
              }),
            !isGrouped(filter) &&
              Loaded(h, words, h.queries.invoices, ({ entries, next }) =>
                h.div.class("stack").children(
                  Several(
                    h,
                    words,
                    {
                      rows: entries,
                      name: nameOf,
                      actions: (chosen) => [
                        Array.isReadonlyArrayNonEmpty(chosen) &&
                          InvoicesActions(h, { props: { route: h.props.route, chosen } }),
                      ],
                    },
                    List(h, words, {
                      label: titles.Invoices,
                      rows: entries,
                      name: nameOf,
                      href: ({ id }) => StaffRoute.Invoice.href({ params: { id } }),
                      sorting,
                      empty: Array.isReadonlyArrayEmpty(Struct.keys(Struct.omit(filter, ["order"])))
                        ? common.nothing
                        : common.notFound,
                      first: { name: titles.Invoice, by: "number" },
                      total: Option.match(sums, { onNone: () => [], onSome: Struct.get("owed") }),
                      totalName: document.balance,
                      about: (row, { isProforma }) => [
                        isProforma ? Status(row, "quiet", vocabulary.documentKind.proforma) : null,
                      ],
                      columns: [
                        {
                          name: titles.Customer,
                          cell: (row, { customer }) => CustomerLink(row, words, visit, customer),
                        },
                        filter.status === "overdue"
                          ? { name: own.contents, cell: (_row, { about }) => purchasesName(words, about) }
                          : {
                              name: document.invoicedOn,
                              by: "issuedOn",
                              cell: (row, { issuedOn }) => Day(row, words, issuedOn),
                            },
                        {
                          name: document.dueOn,
                          by: "dueOn",
                          cell: (row, { dueOn }) => Day(row, words, dueOn),
                        },
                        {
                          name: sales.state,
                          cell: (row, entry) => InvoiceState(row, words, texts, entry),
                        },
                        areOwed &&
                          filter.status !== "overdue" && {
                            name: document.method,
                            cell: (_row, { way }) => way && wayText(words, texts, way),
                          },
                        filter.status === "overdue" && {
                          name: own.last,
                          cell: (row, { last }) => last && LastMailText(row, words, texts, last),
                        },
                        areOwed && {
                          name: own.next,
                          cell: (row, { next: coming }) =>
                            coming &&
                            row.span.children(
                              Day(row, words, coming.on),
                              " ",
                              words.messages.vocabulary.pursuitStep[coming.step],
                            ),
                        },
                        !areOwed && {
                          name: document.total,
                          by: "total",
                          isNumber: true,
                          cell: (_row, { total }) => format.money(total),
                          isSaid: ({ balance, total }) => balance.amount === total.amount,
                        },
                        {
                          name: document.balance,
                          by: "balance",
                          isNumber: true,
                          cell: (_row, { balance }) => (balance.amount === 0 ? null : format.money(balance)),
                        },
                      ],
                    }),
                  ),
                  Pager(
                    h,
                    before,
                    { entries, next },
                    (more) => StaffRoute.Invoices.href({ search: { ...filter, ...more } }),
                    { all: countOf(shelves) },
                  ),
                ),
              ),
            Front(h, {
              props: { title: form === "export" ? billing.exporting.title : null, name: "form" },
              slots: {
                form: InvoiceExport(h, {
                  props: { route: h.props.route, back: StaffRoute.Invoices.href({ search: filter }) },
                  onEmit: { Finished: () => Message.Exported() },
                }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListAssignees.layer, ListInvoices.layer, SumInvoices.layer, Close.layer]));
