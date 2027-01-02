/**
 * Puts an invoice together for a customer: what waits to be invoiced, what is renewed early, and anything else. Beside the
 * form is the invoice that it would issue.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import { Composition } from "#domain/Composing";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { usualDays } from "#domain/Invoices";
import type { UpcomingRenewals } from "#domain/Renewals";

import { commands } from "../../Client.ts";
import { CustomerField, customerQueries } from "../../CustomerField.ts";
import { InvoiceLink } from "../../Links.ts";
import { ListProductOffers } from "../../ProductField.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { planText, quantityText } from "./BillableFields.ts";
import { GetBillablePayer } from "./BillablePayer.ts";
import { Composed, ListRenewals, PreviewInvoice, readComposition } from "./Composed.ts";
import { LineFields } from "./InvoiceFields.ts";
import { InvoiceSheet } from "./Sheets.ts";

class AddInvoice extends UiHttpApi.CommandService<AddInvoice>()("staff/AddInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "addInvoice",
}) {}

const InvoiceForm = Form.make("NewInvoiceForm", {
  input: Schema.Struct({ ...Composition.fields, customer: CustomerId }),
  command: AddInvoice,
  args: ({ customer, ...payload }) => ({ params: { id: customer }, payload }),
});

const decodeCustomer = Schema.decodeOption(CustomerId);

/** What of the customer nobody has to choose, and what of another one would be nothing. */
const nothingChosen = { services: [], domains: [], billables: [] };

/** Services and domains stand in one table, and each of them is chosen as what it is. */
const goingOn = ({ domains, services }: UpcomingRenewals) => [
  ...Array.map(services, (service) => ({ kind: "service" as const, ...service })),
  ...Array.map(domains, (domain) => ({ kind: "domain" as const, ...domain })),
];

const Message = UiSchema.TaggedEnum({ Added: { id: InvoiceId } });

const { Invoice: address } = Router.navigable(StaffRoute);

export const NewInvoice = Html.component({
  name: "NewInvoice",
  props: Schema.Struct({ route: StaffRoute.subset(["NewInvoice"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: { Added: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)) },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, translate } = words;
      const { common, document, vocabulary } = messages;
      const { billing, sales, titles } = texts;
      const own = billing.newInvoice;
      const { customer: asked } = h.props.route.search;
      const back = StaffRoute.Invoices.href({ search: asked === undefined ? {} : { customerId: asked } });

      return Page(h, {
        props: { title: titles.NewInvoice },
        view: (page) =>
          h.section.class("stack").children(
            page.title(h.h1),
            InvoiceForm(h, {
              props: {
                subject: null,
                initial: {
                  ...nothingChosen,
                  customer: asked ?? "",
                  due: CalendarDate.addDays(words.today, usualDays),
                  lines: [],
                  notes: "",
                  isDraft: false,
                  notify: true,
                },
              },
              onEmit: { Sent: ({ result }) => Message.Added({ id: result }) },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                const { whole } = form;
                const written = whole.value;
                const forWhom = h.section.class("columns").children(
                  CustomerField(
                    h,
                    { texts, words },
                    form,
                    {
                      ...fields.cell("customer"),
                      set: (customer) => whole.set({ ...written, ...nothingChosen, customer }),
                    },
                    { label: titles.Customer },
                  ),
                  fields.day(fields.cell("due"), { label: document.dueOn }),
                );
                const customer = Option.getOrNull(decodeCustomer(written.customer));
                return Composed(h, {
                  props: { customer, composition: readComposition(written) },
                  view: ({ payer, preview, upcoming }) => {
                    const seen = Option.getOrNull(AsyncResult.value(preview));
                    return fields.beside(
                      h.div.class("form").children(
                        forWhom,
                        customer !== null &&
                          Loaded(h, words, AsyncResult.all({ payer, upcoming }), (known) => {
                            const { billables } = known.upcoming;
                            const { currency, email, language, nextInvoiceOn } = known.payer;
                            const renewals = goingOn(known.upcoming);
                            return h.div.class("stack stack-l").children(
                              Array.isReadonlyArrayNonEmpty(billables) &&
                                h.section.class("stack").children(
                                  h.h2(titles.Billables),
                                  form.control(h, "billables", (within, tell) =>
                                    Table(within, words, {
                                      rows: billables,
                                      key: Struct.get("id"),
                                      empty: { add: null },
                                      choosing: {
                                        chosen: Array.filter(billables, ({ id }) =>
                                          Array.contains(written.billables, id),
                                        ),
                                        onChosen: (rows) =>
                                          tell(whole.set({ ...written, billables: Array.map(rows, Struct.get("id")) })),
                                        name: Struct.get("description"),
                                      },
                                      columns: [
                                        { name: document.description, cell: Struct.get("description") },
                                        { name: document.quantity, cell: (item) => quantityText(h.reads, item) },
                                        {
                                          name: billing.billables.plan,
                                          cell: ({ plan }) => planText(h.reads, { plan, nextOn: nextInvoiceOn }),
                                        },
                                        {
                                          name: document.amount,
                                          isNumber: true,
                                          cell: ({ cost }) => format.money(cost),
                                        },
                                      ],
                                    }),
                                  ),
                                ),
                              Array.isReadonlyArrayNonEmpty(renewals) &&
                                h.section.class("stack").children(
                                  h.h2(common.returning.renewals),
                                  form.control(h, "renewals", (within, tell) => {
                                    const nameOf = (one: (typeof renewals)[number]) =>
                                      one.kind === "domain"
                                        ? format.host(one.name)
                                        : one.domain === null
                                          ? translate(one.product)
                                          : sales.named(translate(one.product), format.host(one.domain));
                                    const everyOf = (one: (typeof renewals)[number]) =>
                                      one.kind === "service"
                                        ? vocabulary.cycle[one.cycle]
                                        : one.years === 1
                                          ? vocabulary.cycle.annually
                                          : common.returning.years(format.count(one.years));
                                    return Table(within, words, {
                                      rows: renewals,
                                      key: Struct.get("id"),
                                      empty: { add: null },
                                      choosing: {
                                        chosen: Array.filter(renewals, ({ id }) =>
                                          Array.contains<string>([...written.services, ...written.domains], id),
                                        ),
                                        isOff: ({ unpaid }) => unpaid !== null,
                                        onChosen: (rows) =>
                                          tell(
                                            whole.set({
                                              ...written,
                                              services: Array.flatMap(rows, (row) =>
                                                row.kind === "service" ? [row.id] : [],
                                              ),
                                              domains: Array.flatMap(rows, (row) =>
                                                row.kind === "domain" ? [row.id] : [],
                                              ),
                                            }),
                                          ),
                                        name: nameOf,
                                      },
                                      columns: [
                                        { name: document.description, cell: nameOf },
                                        {
                                          name: own.period,
                                          cell: (one) => common.returning.from(everyOf(one), format.day(one.begins)),
                                        },
                                        {
                                          name: sales.state,
                                          cell: ({ unpaid }) =>
                                            unpaid === null ? null : InvoiceLink(within, words, visit, unpaid),
                                        },
                                        {
                                          name: document.amount,
                                          isNumber: true,
                                          cell: ({ price }) => format.money(price),
                                        },
                                      ],
                                    });
                                  }),
                                ),
                              h.section.class("stack").children(
                                LineFields(h, h.reads, form, fields.cell("lines"), {
                                  currency,
                                  language,
                                  payer: null,
                                  title: own.others,
                                }),
                              ),
                              h.section
                                .class("stack")
                                .children(
                                  fields.area(fields.cell("notes"), { label: document.notes, rows: 2 }),
                                  fields.checkbox(fields.cell("notify"), { label: billing.money.mailTo(email) }),
                                ),
                            );
                          }),
                      ),
                      customer !== null &&
                        h.div
                          .class("stack stack-l sheet-side")
                          .children(
                            h.div.attr("aria-live", "polite").children(seen !== null && InvoiceSheet(h, h.reads, seen)),
                            fields.finish(
                              seen === null ? own.issue : own.issueOf(format.money(seen.total)),
                              back,
                              "main",
                              form.sends(Button(h, { label: own.save }), { ...written, isDraft: true }),
                            ),
                          ),
                    );
                  },
                });
              },
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      customerQueries,
      ListProductOffers.layer,
      GetBillablePayer.layer,
      ListRenewals.layer,
      PreviewInvoice.layer,
      AddInvoice.layer,
    ]),
  );
