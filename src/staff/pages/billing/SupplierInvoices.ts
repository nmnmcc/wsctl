/** What suppliers have sent to the operator as e-invoices, to look at, to keep and to send on to whoever keeps the books. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Attached } from "#components/Attached";
import * as Fields from "#components/Fields";
import { Filter, FilterText } from "#components/Filter";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { Head } from "#components/Record";
import { Day, Facts, Recent } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { SupplierInvoiceId } from "#domain/Ids";
import { addressIn } from "#domain/Site";
import { Forwarding, type SupplierInvoiceView } from "#domain/SupplierInvoices";
import { moduleName } from "#localization/Cells";

import { addresses, commands, queries } from "../../Client.ts";
import { Pager } from "../../Pager.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

const group = "supplierInvoices";

class ListSupplierInvoices extends UiHttpApi.QueryService<ListSupplierInvoices>()("staff/ListSupplierInvoices", {
  ...queries,
  group,
  endpoint: "list",
}) {}
class ListInboxes extends UiHttpApi.QueryService<ListInboxes>()("staff/ListInboxes", {
  ...queries,
  group,
  endpoint: "inboxes",
}) {}
class ForwardSupplierInvoice extends UiHttpApi.CommandService<ForwardSupplierInvoice>()(
  "staff/ForwardSupplierInvoice",
  { ...commands, group, endpoint: "forward" },
) {}

const ForwardForm = Form.about("ForwardSupplierInvoiceForm", SupplierInvoiceId, {
  input: Forwarding,
  command: ForwardSupplierInvoice,
  args: (payload, id) => ({ params: { id }, payload }),
});

const { SupplierInvoices: address } = Router.navigable(StaffRoute);
const Message = UiSchema.TaggedEnum({ Sent: {} });

export const SupplierInvoices = Html.component({
  name: "SupplierInvoices",
  props: Schema.Struct({ route: StaffRoute.subset(["SupplierInvoices"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    invoices: {
      query: ListSupplierInvoices,
      args: ({ props: { route } }) => ({ query: Struct.omit(route.search, ["forward"]) }),
    },
    inboxes: { query: ListInboxes, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: {
      Sent: ($) => $.run(address.push({ search: Struct.omit($.props.route.search, ["forward"]) }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document, vocabulary } = messages;
      const { billing, titles } = texts;
      const own = billing.suppliers;
      const { before, forward, ...filter } = h.props.route.search;
      const hrefOf = (more: typeof h.props.route.search) => StaffRoute.SupplierInvoices.href({ search: more });
      const inThisPart = { ...filter, ...(before === undefined ? {} : { before }) };
      const nameOf = ({ kind, number }: SupplierInvoiceView) =>
        document.numbered(vocabulary.documentKind[kind], number);
      const inboxes = Option.getOrElse(AsyncResult.value(h.queries.inboxes), () => []);
      const open = AsyncResult.value(h.queries.invoices).pipe(
        Option.flatMap(({ entries }) => Array.findFirst(entries, ({ id }) => id === forward)),
      );

      return Page(h, {
        props: { title: titles.SupplierInvoices },
        view: (page) =>
          h.section.class("stack").children(
            Head(h, { title: page.title(h.h1) }),
            Facts(
              h,
              Array.map(inboxes, ({ lookedAt, name }) => [
                own.looked(moduleName(name, words.naming)),
                Recent(h, words, lookedAt),
              ]),
            ),
            Filter(h, FilterText({ label: own.search, name: "search", value: filter.search })),
            Loaded(h, words, h.queries.invoices, (invoices) =>
              h.div.class("stack").children(
                Table(h, words, {
                  rows: invoices.entries,
                  key: ({ id }) => id,
                  empty: {
                    text: Array.isReadonlyArrayEmpty(Struct.keys(filter)) ? own.empty : common.notFound,
                    add: null,
                  },
                  columns: [
                    {
                      name: texts.setup.numbers.document,
                      room: 13,
                      cell: (one) =>
                        h.div(
                          nameOf(one),
                          Attached(h, words, one.files, (id) =>
                            addressIn(visit.site, addresses.supplierInvoices.file({ params: { id } })),
                          ),
                        ),
                    },
                    {
                      name: own.supplier,
                      room: 10,
                      cell: ({ supplier: { name, taxId } }) =>
                        h.div(name, taxId !== null && h.div.class("faint small").children(taxId)),
                    },
                    { name: document.issuedOn, cell: ({ issuedOn }) => Day(h, words, issuedOn) },
                    { name: document.dueOn, cell: ({ dueOn }) => dueOn !== null && Day(h, words, dueOn) },
                    { name: document.total, isNumber: true, cell: ({ total }) => format.money(total) },
                    {
                      name: own.source,
                      cell: ({ arrivedAt, source }) =>
                        h.div(
                          moduleName(source, words.naming),
                          h.div.class("faint small").children(Recent(h, words, arrivedAt)),
                        ),
                    },
                    {
                      name: titles.Expense,
                      cell: (one) =>
                        one.expenseId === null
                          ? Opening(h, {
                              key: `expense:${one.id}`,
                              props: {
                                label: billing.expenses.enter,
                                about: nameOf(one),
                                href: StaffRoute.NewExpense.href({ search: { invoice: one.id } }),
                                look: "text",
                                needs: "billing.change",
                              },
                            })
                          : h.a
                              .attr("href", StaffRoute.Expense.href({ params: { id: one.expenseId } }))
                              .children(billing.expenses.done),
                    },
                    {
                      name: own.forwarded,
                      cell: (one) =>
                        h.div(
                          one.forwardedTo !== null &&
                            h.div(
                              one.forwardedTo,
                              h.div
                                .class("faint small")
                                .children(one.forwardedAt === null ? own.waiting : Recent(h, words, one.forwardedAt)),
                            ),
                          Opening(h, {
                            key: `forward:${one.id}`,
                            props: {
                              label: own.forward,
                              about: nameOf(one),
                              href: hrefOf({ ...inThisPart, forward: one.id }),
                              look: "text",
                              needs: "billing.change",
                            },
                          }),
                        ),
                    },
                  ],
                }),
                Pager(h, before, invoices, (more) => hrefOf({ ...filter, ...more })),
              ),
            ),
            Front(h, {
              props: { title: Option.isSome(open) ? own.forward : null, name: "forward" },
              slots: {
                form: Option.match(open, {
                  onNone: () => null,
                  onSome: ({ forwardedTo, id }) =>
                    ForwardForm(h, {
                      key: id,
                      props: { subject: id, initial: { to: forwardedTo ?? "" } },
                      onEmit: { Sent: () => Message.Sent() },
                      view: (form) => {
                        const fields = Fields.of(h, words, form);
                        return fields.form(
                          fields.text(fields.cell("to"), { label: own.to, type: "email" }),
                          fields.finish(own.forward, hrefOf(inThisPart)),
                        );
                      },
                    }),
                }),
              },
            }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListSupplierInvoices.layer, ListInboxes.layer, ForwardSupplierInvoice.layer]));
