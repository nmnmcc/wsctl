/** Everything one needs to know when a customer is on the phone: who it is, what they have, and what is open. */
import { Array, Option, Order, pipe, Predicate, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, type View } from "effect/ui";
import { Html } from "effect/ui/html";

import { Brief } from "#components/Brief";
import { permissionsText } from "#components/Contact";
import type { Failure } from "#components/Failure";
import { Front } from "#components/Front";
import { Arriving, Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Prose } from "#components/Prose";
import { Beside, Figures, Part, PartLink } from "#components/Record";
import { Breaking, Day, Recent } from "#components/Show";
import { DomainBadge, ProjectBadge, TicketBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Timeline } from "#components/Timeline";
import { Words } from "#components/Words";
import { contactName } from "#domain/Accounts";
import { type CustomerProduct, termOf } from "#domain/CustomerProducts";
import type { StaffOrderEntry } from "#domain/Orders";
import { hasEnded } from "#domain/Payments";
import type { Term } from "#domain/Reports";
import { isOpenDomain, isOpenService } from "#domain/Vocabulary";
import { moduleName } from "#localization/Cells";
import { counted } from "#localization/Counted";
import { contentsName } from "#localization/Ordered";
import { purchasesName } from "#localization/Purchases";

import { queries } from "../../Client.ts";
import { History } from "../../History.ts";
import { InvoiceNumber, OrderLink, UserLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { PluginSections } from "../../PluginPages.ts";
import { StaffRoute } from "../../routes.ts";
import { isOver, QuoteState, SetupBadge, StateBadge } from "../../States.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { planText } from "../billing/BillableFields.ts";
import { DueInvoices } from "../billing/DueInvoices.ts";
import { InvoiceState } from "../billing/InvoiceState.ts";
import { ListProjects } from "../projects/Queries.ts";
import { Recurring } from "../sales/Recurring.ts";
import { AboutCustomer } from "./About.ts";
import { Calling } from "./Calling.ts";
import { ListProducts, SumProducts } from "./CustomerProducts.ts";
import { Erasing, ErasureOn } from "./Erasing.ts";
import { ErrandForm } from "./ErrandForm.ts";
import { type Customer as Found, CustomerPage, GetCustomer } from "./Frame.ts";
import { GetOrigin, Origin } from "./Origin.ts";
import { ListPayMethods } from "./PayMethodsOf.ts";
import { ListContacts } from "./People.ts";
import * as Records from "./Records.ts";
import { Splitting } from "./Splitting.ts";
import { Standing } from "./Standing.ts";
import { ListNotes } from "./StickyNotes.ts";
import { CustomerTerms } from "./Terms.ts";
import { GetTotals } from "./Totals.ts";

type Listed<A> = AsyncResult.AsyncResult<{ readonly entries: ReadonlyArray<A> }, Failure>;

const isEmpty = (found: Listed<unknown>) =>
  Option.exists(AsyncResult.value(found), ({ entries }) => Array.isReadonlyArrayEmpty(entries));

/** Whether nothing of it is there yet, but will be. What nobody asks for does not come. */
const isComing = (found: AsyncResult.AsyncResult<unknown, unknown>) => AsyncResult.isInitial(found) && found.waiting;

/** Few enough that the parts below are seen too. */
const most = 3;
/** Most customers have no more than that, and see it all at once. */
const mostProducts = 5;
const mostUnpaid = 5;

/** Whether a product goes on, or is still to begin. */
const isOpenProduct = (product: CustomerProduct) =>
  product._tag === "Domain" ? isOpenDomain(product.status) : isOpenService(product.status);

const few = <A>(found: Listed<A>): Listed<A> =>
  AsyncResult.map(found, ({ entries }) => ({ entries: Array.take(entries, most) }));

/** The first few of them, those that wait for something before the others. */
const openFirst = <A>(found: Listed<A>, isOpen: (entry: A) => boolean): Listed<A> =>
  few(
    AsyncResult.map(found, ({ entries }) => ({
      entries: [...Array.filter(entries, isOpen), ...Array.filter(entries, Predicate.not(isOpen))],
    })),
  );

type Ordered = Pick<StaffOrderEntry, "state">;

/** Whether nobody has said yet if an order is accepted. */
const isAwaiting = ({ state }: Ordered) => state === "pending";
/** Whether an order waits for staff: to be accepted, or to be tried again. */
const isForStaff = (order: Ordered) => isAwaiting(order) || order.state === "failed";

class GetMerger extends UiHttpApi.QueryService<GetMerger>()("staff/GetMerger", {
  ...queries,
  group: "customers",
  endpoint: "merger",
}) {}

export const Customer = Html.component({
  name: "Customer",
  props: Schema.Struct({ route: StaffRoute.subset(["Customer"]) }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    customer: { query: GetCustomer, args: ({ props }) => ({ params: props.route.params }) },
    merger: { query: GetMerger, args: ({ props }) => ({ params: props.route.params }) },
    origin: { query: GetOrigin, args: ({ props }) => ({ params: props.route.params }) },
    notes: { query: ListNotes, args: ({ props }) => ({ params: props.route.params }) },
    /** Services, their add-ons and domains, what goes on before what is over. */
    products: {
      query: ListProducts,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("CustomerProducts") ? { params: route.params, query: {} } : undefined,
    },
    renewing: {
      query: SumProducts,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("CustomerProducts") ? { params: route.params, query: {} } : undefined,
    },
    contacts: { query: ListContacts, args: ({ props }) => ({ params: props.route.params }) },
    totals: { query: GetTotals, args: ({ props }) => ({ params: props.route.params }) },
    payMethods: {
      query: ListPayMethods,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("CustomerBilling") ? { params: route.params } : undefined,
    },
    /** What is still to be paid comes first, also where that is an old one. */
    unpaid: {
      query: Records.ListCustomerInvoices,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Invoices")
          ? {
              query: {
                customerId: route.params.id,
                status: "unpaid" as const,
                order: { by: "dueOn" as const, isDescending: false },
              },
            }
          : undefined,
    },
    invoices: {
      query: Records.ListCustomerInvoices,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Invoices") ? { query: { customerId: route.params.id } } : undefined,
    },
    billables: {
      query: Records.ListCustomerBillables,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Billables") ? { query: { customerId: route.params.id } } : undefined,
    },
    quotes: {
      query: Records.ListCustomerQuotes,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Quotes") ? { query: { customerId: route.params.id } } : undefined,
    },
    orders: {
      query: Records.ListCustomerOrders,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Orders") ? { query: { customerId: route.params.id } } : undefined,
    },
    tickets: {
      query: Records.ListCustomerTickets,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Tickets") ? { query: { customerId: route.params.id } } : undefined,
    },
    projects: {
      query: ListProjects,
      args: ({ props: { route }, reads: { visit } }) =>
        visit.sees("Projects") ? { query: { customerId: route.params.id } } : undefined,
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common } = messages;
      const { call, closure, customer: own, erase, fields: labels, notes: noted, people } = texts.customers;
      const { billing, sales, titles } = texts;
      const { billables, contacts, customer, invoices, notes, orders, products, projects, quotes, tickets } = h.queries;
      const { params, search } = h.props.route;
      const ofCustomer = { customerId: params.id };
      const forThem = { customer: params.id };
      const merger = Option.getOrNull(AsyncResult.value(h.queries.merger));
      // Nothing begins in an account that is closed, and what there never was needs no word any more.
      const isClosed = Option.exists(AsyncResult.value(customer), ({ status }) => status === "closed");

      const faint = (text: string) => h.div.class("faint small").children(text);

      /** The first few of something, with the way to the rest and to a new one. */
      const held = <A, R>(
        page: StaffRoute["_tag"],
        found: Listed<A>,
        {
          all,
          isKept = false,
          makes = common.new,
          making: [making, href],
          title,
        }: {
          readonly title: string;
          readonly all: string;
          readonly making: readonly [page: StaffRoute["_tag"], href: string];
          /** What that is called. */
          readonly makes?: string;
          /** Whether it stays with its name while there is nothing of it. */
          readonly isKept?: boolean;
        },
        view: (entries: ReadonlyArray<A>) => View.Content<never, R>,
      ) =>
        visit.sees(page) &&
        !(isEmpty(found) && (isClosed || !isKept)) &&
        Part(
          h,
          {
            title,
            more: h.div
              .class("row")
              .children(
                !isClosed && visit.sees(making) && PartLink(h, words, { href: href, label: makes, of: title }),
                !isEmpty(found) && PartLink(h, words, { href: all, label: common.seeAll, of: title }),
              ),
          },
          Loaded(h, words, found, ({ entries }) => view(entries)),
        );
      const plain = { key: ({ id }: { readonly id: string }) => id, empty: { add: null } } as const;

      const every = (term: Term) =>
        typeof term === "number" ? sales.order.years(format.count(term)) : messages.vocabulary.cycle[term];

      const ordered = held(
        "Orders",
        openFirst(orders, isForStaff),
        {
          title: titles.Orders,
          all: StaffRoute.Orders.href({ search: ofCustomer }),
          making: ["NewOrder", StaffRoute.NewOrder.href({ search: { customer: params.id } })],
        },
        (rows) =>
          Table(h, words, {
            ...plain,
            rows,
            columns: [
              { name: titles.Order, cell: (order) => OrderLink(h, visit, order) },
              { name: sales.orders.contents, room: 14, cell: ({ contents }) => contentsName(words, contents) },
              { name: sales.orderedOn, cell: ({ placedOn }) => Day(h, words, placedOn) },
              { name: sales.state, cell: ({ state }) => StateBadge(h, { texts, words }, state) },
              {
                name: messages.document.total,
                isNumber: true,
                isBeside: true,
                cell: ({ total }) => format.money(total),
              },
              ...(Array.some(rows, isAwaiting)
                ? [
                    {
                      name: null,
                      cell: (order: StaffOrderEntry) =>
                        isAwaiting(order) &&
                        h.div.class("row").children(
                          ...Array.map(["accept", "refuse"] as const, (form) =>
                            Opening(h, {
                              key: form,
                              props: {
                                label: sales.orders.deeds[form],
                                about: order.number,
                                href: StaffRoute.Order.href({ params: { id: order.id }, search: { form } }),
                                look: "text",
                                needs: "orders.change",
                              },
                            }),
                          ),
                        ),
                    },
                  ]
                : []),
            ],
          }),
      );
      /** An order that waits for staff is what they are here for. */
      const isOrderFirst = Option.exists(AsyncResult.value(orders), ({ entries }) => Array.some(entries, isForStaff));

      /** In an account that is closed all that there was, else what goes on. */
      const had = AsyncResult.map(products, ({ entries }) => ({
        entries: isClosed ? entries : Array.filter(entries, isOpenProduct),
      }));
      const nameOf = (product: CustomerProduct) =>
        product._tag === "Domain"
          ? format.host(product.name)
          : counted(words, words.translate(product.product), product.quantity);

      const holdings = held(
        "CustomerProducts",
        AsyncResult.map(had, ({ entries }) => ({ entries: Array.take(entries, mostProducts) })),
        {
          title: titles.CustomerProducts,
          isKept: true,
          all: StaffRoute.CustomerProducts.href({ params }),
          making: ["NewOrder", StaffRoute.NewOrder.href({ search: { customer: params.id } })],
        },
        (rows) =>
          Table(h, words, {
            ...plain,
            rows,
            columns: [
              {
                name: titles.Product,
                cell: (product) =>
                  product._tag === "Domain"
                    ? h.div(
                        h.a
                          .attr("href", StaffRoute.Domain.href({ params: { id: product.id } }))
                          .children(titles.Domain),
                        faint(nameOf(product)),
                      )
                    : h.div(
                        h.a
                          .attr("href", StaffRoute.Service.href({ params: { id: product.id } }))
                          .children(nameOf(product)),
                        product.domain !== null && faint(format.host(product.domain)),
                      ),
              },
              {
                name: titles.Server,
                cell: (product) =>
                  product._tag === "Service"
                    ? (product.server?.name ?? null)
                    : product.registrar === null
                      ? null
                      : moduleName(product.registrar, words.naming),
              },
              ...(isClosed
                ? [
                    {
                      name: texts.customers.products.startedOn,
                      cell: ({ startedOn }: CustomerProduct) => Day(h, words, startedOn),
                    },
                    {
                      name: sales.endedOn,
                      cell: ({ endedOn }: CustomerProduct) => (endedOn === null ? null : Day(h, words, endedOn)),
                    },
                  ]
                : [
                    {
                      name: sales.nextDue,
                      cell: ({ nextDue }: CustomerProduct) => (nextDue === null ? null : Day(h, words, nextDue)),
                    },
                  ]),
              {
                name: sales.state,
                cell: (product) =>
                  product._tag === "Domain"
                    ? DomainBadge(h, words, product.status)
                    : SetupBadge(h, words, texts, product),
              },
              ...(isClosed
                ? []
                : [
                    {
                      name: sales.price,
                      isNumber: true,
                      cell: (product: CustomerProduct) =>
                        Recurring(
                          h,
                          words,
                          product.recurring,
                          every(product._tag === "Domain" ? termOf(product.years) : product.cycle),
                        ),
                    },
                  ]),
            ],
          }),
      );

      const received = Option.getOrUndefined(AsyncResult.value(h.queries.totals))?.money?.received;

      const owed = Option.match(AsyncResult.value(h.queries.unpaid), {
        onNone: () => [],
        onSome: ({ entries }) => entries,
      });
      /** All that is unpaid, with what it comes to, or else the latest. */
      const bills = ({ money }: Found) =>
        held(
          "Invoices",
          Array.isReadonlyArrayNonEmpty(owed)
            ? AsyncResult.map(h.queries.unpaid, ({ entries }) => ({ entries: Array.take(entries, mostUnpaid) }))
            : few(invoices),
          {
            title: titles.Invoices,
            isKept: true,
            all: StaffRoute.Invoices.href({ search: ofCustomer }),
            making: Array.isReadonlyArrayNonEmpty(owed)
              ? ["NewTransaction", StaffRoute.NewTransaction.href({ params })]
              : ["NewInvoice", StaffRoute.NewInvoice.href({ search: forThem })],
            makes: Array.isReadonlyArrayNonEmpty(owed) ? titles.NewTransaction : common.new,
          },
          (rows) =>
            Table(h, words, {
              ...plain,
              rows,
              columns: [
                { name: titles.Invoice, cell: (invoice) => InvoiceNumber(h, words, visit, invoice) },
                {
                  name: sales.orders.contents,
                  room: 14,
                  cell: ({ about }) => Breaking(h, purchasesName(words, about)),
                },
                { name: messages.document.invoicedOn, cell: ({ issuedOn }) => Day(h, words, issuedOn) },
                { name: messages.document.dueOn, cell: ({ dueOn }) => Day(h, words, dueOn) },
                { name: sales.state, cell: (invoice) => InvoiceState(h, words, texts, invoice) },
                {
                  name: messages.document.amount,
                  isNumber: true,
                  cell: ({ balance, status, total }) => format.money(status === "unpaid" ? balance : total),
                },
              ],
              ...(money !== undefined && Array.isReadonlyArrayNonEmpty(owed)
                ? { total: [format.money(money.unpaid)], totalName: labels.unpaid }
                : // Of an account that is closed the sum is what stays of it.
                  isClosed && received !== undefined
                  ? { total: [format.money(received)], totalName: texts.customers.totals.received }
                  : {}),
            }),
        );

      const persons = ({ owner }: Found) =>
        Part(
          h,
          {
            title: titles.Users,
            more: h.div.class("row").children(
              !isClosed &&
                visit.may("customers.access") &&
                PartLink(h, words, {
                  href: StaffRoute.CustomerProfile.href({ params, search: { form: "contact" } }),
                  label: common.new,
                  of: titles.Users,
                }),
              PartLink(h, words, {
                href: StaffRoute.CustomerProfile.href({ params }),
                label: common.seeAll,
                of: titles.Users,
              }),
            ),
          },
          Loaded(h, words, contacts, (others) => {
            const rows = [
              {
                id: owner.id,
                link: UserLink(h, visit, owner),
                email: owner.email,
                role: people.owner,
                may: messages.vocabulary.permissionSet.everything,
                isTwoStep: owner.isTwoStep,
                lastLoginAt: owner.lastLoginAt,
              },
              ...Array.map(others, (contact) => ({
                id: contact.id,
                link: h.a
                  .attr("href", StaffRoute.CustomerProfile.href({ params, search: { form: contact.id } }))
                  .children(contactName(contact)),
                email: contact.email,
                role: people.contact,
                may: contact.rights === null ? null : permissionsText(words, contact.rights.permissions),
                isTwoStep: contact.rights === null ? null : contact.isTwoStep,
                lastLoginAt: contact.lastLoginAt,
              })),
            ];
            return Table(h, words, {
              ...plain,
              rows,
              columns: [
                {
                  name: labels.name,
                  cell: ({ email, link }) => h.div(link, h.div.class("faint small").children(Breaking(h, email))),
                },
                { name: people.role, cell: ({ role }) => role },
                { name: messages.rights.permissions, cell: ({ may }) => may },
                {
                  name: people.twoStep,
                  cell: ({ isTwoStep }) => (isTwoStep === null ? null : isTwoStep ? people.on : people.off),
                },
                {
                  name: labels.lastLogin,
                  isNumber: true,
                  cell: ({ lastLoginAt }) => (lastLoginAt === null ? labels.never : Recent(h, words, lastLoginAt)),
                },
              ],
            });
          }),
        );

      /** What else there is of them. What there is nothing of is begun from the menu. */
      const others = [
        held(
          "Tickets",
          openFirst(tickets, ({ status }) => status.meaning !== "done"),
          {
            title: titles.Tickets,
            all: StaffRoute.Tickets.href({ search: ofCustomer }),
            making: ["NewTicket", StaffRoute.NewTicket.href({ search: forThem })],
          },
          (rows) =>
            Table(h, words, {
              ...plain,
              rows,
              columns: [
                {
                  name: titles.Ticket,
                  cell: ({ id, subject }) =>
                    h.a.attr("href", StaffRoute.Ticket.href({ params: { id } })).children(subject),
                },
                { name: texts.support.tickets.lastReply, cell: ({ lastReplyAt }) => Recent(h, words, lastReplyAt) },
                { name: sales.state, cell: ({ status }) => TicketBadge(h, words, status) },
              ],
            }),
        ),
        held(
          "Quotes",
          few(quotes),
          {
            title: titles.Quotes,
            all: StaffRoute.Quotes.href({ search: ofCustomer }),
            making: ["NewQuote", StaffRoute.NewQuote.href({ search: forThem })],
          },
          (rows) =>
            Table(h, words, {
              ...plain,
              rows,
              columns: [
                {
                  name: titles.Quote,
                  cell: ({ id, number, subject }) =>
                    h.div(h.a.attr("href", StaffRoute.Quote.href({ params: { id } })).children(subject), faint(number)),
                },
                {
                  name: texts.billing.quote.sent,
                  cell: ({ sentOn }) => (sentOn === null ? null : Day(h, words, sentOn)),
                },
                {
                  name: messages.document.validUntil,
                  cell: (quote) => h.span.class(isOver(quote) && "late").children(Day(h, words, quote.validUntil)),
                },
                { name: sales.state, cell: (quote) => QuoteState(h, h.reads, quote) },
                { name: messages.document.amount, isNumber: true, cell: ({ total }) => format.money(total) },
              ],
            }),
        ),
        held(
          "Billables",
          few(billables),
          {
            title: titles.Billables,
            all: StaffRoute.Billables.href({ search: ofCustomer }),
            making: ["NewBillable", StaffRoute.NewBillable.href({ params })],
          },
          (rows) =>
            Table(h, words, {
              ...plain,
              rows,
              columns: [
                {
                  name: titles.Billable,
                  cell: ({ description, id }) =>
                    h.a.attr("href", StaffRoute.Billable.href({ params: { id } })).children(description),
                },
                { name: texts.billing.billables.plan, cell: (entry) => planText({ texts, words }, entry) },
                { name: messages.document.amount, isNumber: true, cell: ({ cost }) => format.money(cost) },
              ],
            }),
        ),
        held(
          "Projects",
          few(projects),
          {
            title: titles.Projects,
            all: StaffRoute.Projects.href({ search: ofCustomer }),
            making: ["NewProject", StaffRoute.NewProject.href({ search: forThem })],
          },
          (rows) =>
            Table(h, words, {
              ...plain,
              rows,
              columns: [
                {
                  name: titles.Project,
                  cell: ({ id, title }) =>
                    h.a.attr("href", StaffRoute.Project.href({ params: { id } })).children(title),
                },
                { name: sales.state, cell: ({ status }) => ProjectBadge(h, words, status) },
              ],
            }),
        ),
      ];

      const noting = StaffRoute.CustomerNotes.href({ params, search: { edit: "new" } });
      /** What sticks to the customer stands above already. */
      const loose = few(AsyncResult.map(notes, (all) => ({ entries: Array.filter(all, ({ sticky }) => !sticky) })));
      /** Whether nothing is left for the side, where nobody is told then that there are no notes. */
      const isAllAbove = Option.exists(
        AsyncResult.value(notes),
        (all) => Array.isReadonlyArrayNonEmpty(all) && Array.every(all, Struct.get("sticky")),
      );
      const beside = (found: Found) =>
        [
          Part(
            h,
            {
              title: own.about,
              more:
                !isClosed &&
                PartLink(h, words, {
                  href: StaffRoute.CustomerProfile.href({ params }),
                  label: common.edit,
                  of: own.about,
                }),
            },
            AboutCustomer(h, { props: { customer: found } }),
          ),
          Option.getOrNull(
            Option.map(Option.flatMap(AsyncResult.value(h.queries.origin), Option.fromNullOr), (origin) =>
              Origin(h, h.reads, origin),
            ),
          ),
          !(isEmpty(loose) && isClosed) &&
            !isAllAbove &&
            Brief(h, words, loose, {
              title: titles.CustomerNotes,
              all: isEmpty(loose)
                ? { label: common.new, href: noting }
                : { label: common.all, href: StaffRoute.CustomerNotes.href({ params }) },
              empty: { add: null },
              what: ({ author, createdAt, text }) =>
                h.div(
                  h.div.class("lines").children(Prose(h, text)),
                  faint(noted.byline(author?.name ?? null, format.instant(createdAt))),
                ),
              state: () => null,
            }),
          NotesAbout(h, { props: { about: { _tag: "Customer", id: found.id } } }),
          // They stand with what they are about, for whoever sees that.
          !isClosed &&
            !visit.sees("CustomerBilling") &&
            CustomerTerms(h, { props: { id: found.id, terms: found.terms, group: found.group } }),
          History(h, { props: { kind: "Customer", id: found.id } }),
        ] as const;

      /** The last days on which products of theirs ended, with what those were called. */
      const ends = pipe(
        Option.match(AsyncResult.value(had), { onNone: () => [], onSome: ({ entries }) => entries }),
        Array.flatMap((product) => (product.endedOn === null ? [] : [{ day: product.endedOn, name: nameOf(product) }])),
        Array.groupBy(({ day }) => day),
        Record.toEntries,
        Array.map(([, those]) => ({ day: those[0].day, names: Array.dedupe(Array.map(those, ({ name }) => name)) })),
        Array.sortWith(({ day }) => day, Order.String),
        Array.takeRight(most),
      );
      /** From the first day of the customer to the one on which nothing tells of them any more. */
      const course = ({ closing, createdAt }: Found) =>
        Timeline(h, words, words.messages.vocabulary.customerStatus.closed, [
          [labels.since, format.dayOf(createdAt)],
          ...Array.map(ends, ({ day, names }) => [closure.ended(format.list(names)), day] as const),
          [closure.closing, closing?.closesOn ?? null],
          [closure.erased, closing?.erasesOn ?? null],
        ]);

      const figures = ({ closing, createdAt, gateway, group, groupId, money }: Found) => {
        const due = money && h.span.class(money.overdue.amount > 0 && "late").children(format.money(money.unpaid));
        const end = isClosed ? closing : null;
        const [regular] = Option.match(AsyncResult.value(h.queries.renewing), {
          onNone: () => [],
          onSome: ({ recurring }) => recurring,
        });
        const [method] = Option.getOrElse(AsyncResult.value(h.queries.payMethods), () => []);
        return Figures(h, [
          [closure.closed, end === null ? null : Day(h, words, end.closesOn)],
          [closure.erased, end === null || end.erasesOn === null ? null : Day(h, words, end.erasesOn)],
          [
            regular === undefined ? "" : every(regular.term),
            regular === undefined
              ? null
              : h.a.attr("href", StaffRoute.CustomerProducts.href({ params })).children(format.money(regular.amount)),
          ],
          [
            labels.unpaid,
            due !== undefined && visit.sees("Invoices")
              ? h.a
                  .attr("href", StaffRoute.Invoices.href({ search: { ...ofCustomer, status: "unpaid" } }))
                  .children(due)
              : (due ?? null),
          ],
          [
            labels.credit,
            money === undefined
              ? null
              : h.a.attr("href", StaffRoute.CustomerBilling.href({ params })).children(format.money(money.credit)),
          ],
          [
            texts.customers.totals.received,
            received === undefined
              ? null
              : h.a.attr("href", StaffRoute.CustomerBilling.href({ params })).children(format.money(received)),
          ],
          [
            messages.document.method,
            method === undefined
              ? gateway === null
                ? null
                : moduleName(gateway, words.naming)
              : h.a
                  .attr("href", StaffRoute.CustomerBilling.href({ params }))
                  .children(
                    hasEnded(method, words.today)
                      ? h.span.class("late").children(billing.invoices.ended(method.label))
                      : method.label,
                  ),
          ],
          [
            labels.group,
            group !== null && groupId !== null && visit.sees("CustomerGroup")
              ? h.a.attr("href", StaffRoute.CustomerGroup.href({ params: { id: groupId } })).children(group.name)
              : (group?.name ?? null),
          ],
          [labels.since, Day(h, words, format.dayOf(createdAt))],
        ]);
      };

      /** What the form in front of the page is about, if the address asks for one that is allowed. */
      const headlineOf = ({ name, status }: Found): string | null => {
        if (search.form === undefined) return null;
        if (search.form === "due") return visit.may("billing.change") ? billing.ahead.due : null;
        if (search.form === "call") return visit.may("customers.access") ? call.open : null;
        if (search.form !== "erase" && search.form !== "erasing") return visit.may("customers.act") ? own.act : null;
        if (status !== "closed" || !visit.may("customers.delete")) return null;
        return search.form === "erase" ? erase.title(name) : erase.day;
      };

      /** All of it comes at once, so that nothing moves away from under the pointer. */
      const isArriving = Array.some(
        [
          contacts,
          invoices,
          orders,
          products,
          tickets,
          h.queries.payMethods,
          h.queries.renewing,
          h.queries.totals,
          h.queries.unpaid,
        ],
        isComing,
      );

      return CustomerPage(h, h.reads, customer, "Customer", (found) =>
        isArriving
          ? Arriving(h, words)
          : h.div.class("stack-l stack").children(
              (found.status === "inactive" || found.closing !== null) && Standing(h, { props: found }),
              merger !== null && Splitting(h, { props: { id: found.id, merger } }),
              figures(found),
              isClosed && course(found),
              Beside(
                h,
                beside(found),
                isOrderFirst && ordered,
                holdings,
                bills(found),
                persons(found),
                !isOrderFirst && ordered,
                ...others,
                ...PluginSections(h, visit, { _tag: "Customer", id: found.id }, h.props.route),
              ),
              Front(h, {
                props: { title: headlineOf(found), name: "form" },
                slots: {
                  form:
                    search.form === undefined
                      ? null
                      : search.form === "due"
                        ? DueInvoices(h, { props: { id: params.id } })
                        : search.form === "call"
                          ? Calling(h, { props: { customer: found } })
                          : search.form === "erase"
                            ? Erasing(h, { props: { id: params.id, name: found.name } })
                            : search.form === "erasing"
                              ? ErasureOn(h, { props: { id: params.id, day: found.closing?.erasesOn ?? null } })
                              : ErrandForm(h, {
                                  props: {
                                    customer: found,
                                    as: search.as ?? null,
                                    mayChange: search.form === "act",
                                  },
                                }),
                },
              }),
            ),
      );
    },
  })
  .pipe(
    Component.provide([
      GetCustomer.layer,
      GetMerger.layer,
      GetOrigin.layer,
      GetTotals.layer,
      ListNotes.layer,
      ListProjects.layer,
      ListProducts.layer,
      SumProducts.layer,
      ListContacts.layer,
      ListPayMethods.layer,
      Records.ListCustomerBillables.layer,
      Records.ListCustomerInvoices.layer,
      Records.ListCustomerQuotes.layer,
      Records.ListCustomerOrders.layer,
      Records.ListCustomerTickets.layer,
    ]),
  );
