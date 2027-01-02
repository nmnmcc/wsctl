/** An invoice: what is open and what can be done about it, what it is for, and beside that the money that came and went. */
import { Array, Option, pipe, Schema, String, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { BelowLine, RateColumn } from "#components/BilledLine";
import { Copyable } from "#components/Copyable";
import { ElectronicLinks } from "#components/Electronic";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { PartyLines } from "#components/PartyLines";
import { Detail, Figures, Head, Part } from "#components/Record";
import { Day, Facts, Notice, Recent, Stated, Status } from "#components/Show";
import { lateText } from "#components/Status";
import { Table } from "#components/Table";
import { Timeline } from "#components/Timeline";
import { offering, told } from "#components/Toasts";
import { undone } from "#components/Undo";
import { Words } from "#components/Words";
import { Collected } from "#domain/Collecting";
import { isReceived } from "#domain/Electronic";
import { Hold, isRemindable, waitsUntil } from "#domain/Hold";
import { InvoiceId } from "#domain/Ids";
import type { InvoiceCourse } from "#domain/InvoiceCourse";
import type { StaffInvoiceView } from "#domain/Invoices";
import { PaymentLink } from "#domain/PaymentLinks";
import { RefundOutcome } from "#domain/Payments";
import { addressIn } from "#domain/Site";
import { moduleName, wayOf } from "#localization/Cells";
import { settlementOf, sumsOf } from "#localization/Sums";

import { addresses, queries } from "../../Client.ts";
import { CustomerBeside, Sticking } from "../../CustomerBar.ts";
import { History } from "../../History.ts";
import { CustomerLink, InvoiceLink, InvoiceNumber, OrderLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { PluginSections } from "../../PluginPages.ts";
import { CorrectionKind, StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { DecisionsOf } from "../logs/DecisionParts.ts";
import { ProjectsOf } from "../projects/ProjectsOf.ts";
import { Clearances } from "./Clearances.ts";
import { CorrectionForms, correctionsOf } from "./CorrectionForms.ts";
import { Deliveries } from "./Deliveries.ts";
import { DisputeNotice } from "./Disputed.ts";
import { Draft } from "./Draft.ts";
import { InvoiceActions } from "./InvoiceActions.ts";
import { InvoiceForms } from "./InvoiceForms.ts";
import { InvoiceState, unmatchedOf, wayText } from "./InvoiceState.ts";
import { TaxRecords } from "./TaxRecords.ts";

class GetInvoice extends UiHttpApi.QueryService<GetInvoice>()("staff/GetInvoice", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoice",
}) {}

class GetInvoiceCourse extends UiHttpApi.QueryService<GetInvoiceCourse>()("staff/GetInvoiceCourse", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoiceCourse",
}) {}

const Message = UiSchema.TaggedEnum({
  Collected: { collected: Collected },
  Finished: {},
  Refunded: { outcome: RefundOutcome },
  /** Somebody wants to see the credit note that was just told of. */
  Followed: {},
  /** Another invoice was made of this one. */
  Written: { id: InvoiceId },
  /** It is to be corrected in another way. */
  Turned: { kind: CorrectionKind },
});

const { Corrections: notesAddress, Invoice: address } = Router.navigable(StaffRoute);

export const Invoice = Html.component({
  name: "Invoice",
  props: Schema.Struct({ route: StaffRoute.subset(["Invoice"]) }),
  model: Schema.Struct({
    /** Whether a processor was asked for something and has not answered yet. */
    isWaiting: Schema.Boolean,
    /** The credit note of the refund that was just made. */
    noted: Schema.NullOr(Schema.String),
    /** The link that was just made, which is told only once. */
    link: Schema.NullOr(PaymentLink),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    invoice: { query: GetInvoice, args: ({ props: { route } }) => ({ params: route.params }) },
    course: { query: GetInvoiceCourse, args: ({ props: { route } }) => ({ params: route.params }) },
  },
})
  .make({
    init: () => ({ isWaiting: false, noted: null, link: null }),
    update: ($, message) => {
      /** Leads back to the invoice without the form. */
      const back = address.push({ params: $.props.route.params }).pipe(Command.asNoop);
      return Message.match(message, {
        Collected: ({ collected }) => {
          const nothing = { ...$.model, isWaiting: false, link: null };
          if (collected._tag === "Linked") return $.set({ ...nothing, link: collected.link }).run(back);
          const next = $.set({ ...nothing, isWaiting: !collected.isBooked }).run(back);
          return collected.isBooked ? next.send(ToastProvider, told($.reads.words.messages.common.saved)) : next;
        },
        Finished: () => $.run(back),
        Refunded: ({ outcome: { corrections, isBooked } }) => {
          const { refunding } = $.reads.texts.billing;
          const [note] = corrections;
          const next = $.set({ ...$.model, isWaiting: !isBooked, noted: note?.number ?? null }).run(back);
          return next.send(
            ToastProvider,
            note === undefined
              ? told($.reads.words.messages.common.saved)
              : offering(note.number, refunding.noted(note.number), $.reads.words.messages.common.show),
          );
        },
        Followed: () =>
          $.model.noted === null
            ? $.model
            : $.run(notesAddress.push({ search: { search: $.model.noted } }).pipe(Command.asNoop)),
        Turned: ({ kind }) =>
          $.run(address.replace({ params: $.props.route.params, search: { form: kind } }).pipe(Command.asNoop)),
        Written: ({ id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
      });
    },
    subscriptions: ({ model: { noted } }) => [noted !== null && undone(noted, () => Message.Followed())],
    view: (h, { isWaiting, link }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, today } = words;
      const { common, document, vocabulary } = messages;
      const { billing, frame, titles } = texts;
      const own = billing.invoice;
      const { cleared, form, refund } = h.props.route.search;

      /** The form that the address asks for, as long as the invoice is in a state for it. */
      const openOf = ({ hold, isProforma, payments, status, ways }: StaffInvoiceView) => {
        if (refund !== undefined && visit.may("billing.refunds")) {
          return pipe(
            Array.findFirst(payments, ({ id, refundable }) => id === refund && refundable > 0),
            Option.map((payment) => ({ _tag: "refund" as const, payment })),
            Option.getOrUndefined,
          );
        }
        if (form === undefined) return undefined;
        const isFinal = !isProforma && status !== "draft";
        const kind = Array.findFirst(correctionsOf({ hold, isProforma, status }), (each) => each === form);
        if (Option.isSome(kind)) return { _tag: "correction" as const, kind: kind.value };
        // What is not possible any more, such as to replace an invoice that is on hold since, is no way to correct it.
        if (form === "credit" || form === "debit" || form === "replace") return undefined;
        if (form === "collect") return ways === null ? undefined : { _tag: form, ways };
        const isPossible = {
          edit: !isFinal && status === "unpaid",
          cancel: !isFinal && (status === "draft" || status === "unpaid"),
          split: status === "draft",
          payment: status === "unpaid",
          way: status === "draft" || status === "unpaid",
          defer: status === "unpaid",
          hold: status === "unpaid",
          remind: status === "unpaid" && isRemindable(hold?._tag),
        };
        return isPossible[form] ? { _tag: form } : undefined;
      };

      const payments = ({ id, payments: all, total: { currency } }: StaffInvoiceView) => {
        const money = (amount: (typeof all)[number]["amount"]) => format.money({ amount, currency });
        return Part(
          h,
          { title: document.payments },
          h.ul.class("brief").children(
            ...Array.map(all, (payment) => {
              const { amount, dispute, fee, isStruck, note, paidOn, reference, refundable } = payment;
              return h.li
                .key(payment.id)
                .children(
                  h.div.children(
                    h.div
                      .class("row")
                      .children(
                        h.a
                          .attr("href", StaffRoute.Transaction.href({ params: { id: payment.id } }))
                          .children(format.day(paidOn)),
                        wayOf(payment, messages, words.naming),
                        isStruck && Status(h, "quiet", billing.money.struck),
                        dispute !== null && Status(h, "bad", billing.disputes.disputed),
                      ),
                    h.div.class("faint small").children(reference),
                    fee !== 0 &&
                      h.div.class("faint small").children(words.messages.common.about(billing.fee, money(fee))),
                    note !== "" && h.div.class("faint small").children(note),
                  ),
                  h.div.children(
                    h.div(money(amount)),
                    refundable > 0 &&
                      visit.may("billing.refunds") &&
                      h.a
                        .attr("href", StaffRoute.Invoice.href({ params: { id }, search: { refund: payment.id } }))
                        .children(billing.refunding.title),
                  ),
                );
            }),
          ),
        );
      };

      const corrections = ({ corrections: all, total: { currency } }: StaffInvoiceView) =>
        Part(
          h,
          { title: titles.Corrections },
          h.ul.class("brief").children(
            ...Array.map(all, ({ id, issuedOn, kind, number, reason, syntaxes, total }) =>
              h.li.key(id).children(
                h.div.children(
                  h.a
                    .attrs({
                      href: addressIn(visit.site, addresses.staffDocuments.correction({ params: { id } })),
                      rel: "external",
                      download: "",
                    })
                    .children(document.numbered(vocabulary.documentKind[kind], number)),
                  h.div.class("faint small").children(format.day(issuedOn)),
                  reason !== "" && h.div.class("faint small").children(reason),
                  Array.isReadonlyArrayNonEmpty(syntaxes) &&
                    h.div
                      .class("small")
                      .children(
                        ElectronicLinks(h, words, syntaxes, (syntax) =>
                          addressIn(visit.site, addresses.staffDocuments.correctionXml({ params: { id, syntax } })),
                        ),
                      ),
                ),
                h.div(format.money({ amount: total, currency })),
              ),
            ),
          ),
        );

      /** What was tried in vain to get it paid. */
      const failed = ({ failures }: InvoiceCourse) =>
        Array.isReadonlyArrayNonEmpty(failures) &&
        Part(
          h,
          { title: texts.sales.order.checks.failedPayments },
          Table(h, words, {
            rows: failures,
            key: ({ id }) => id,
            empty: { add: null },
            columns: [
              { name: texts.logs.when, cell: ({ at }) => Recent(h, words, at) },
              { name: billing.balances.provider, cell: ({ gateway }) => moduleName(gateway, words.naming) },
              { name: document.method, cell: ({ method }) => method },
              {
                name: billing.corrections.reason,
                cell: ({ cause, said }) =>
                  h.div(
                    cause !== null && Status(h, "bad", vocabulary.failureCause[cause]),
                    h.div.class("faint small").children(said),
                  ),
              },
              {
                name: document.amount,
                cell: ({ amount }) => amount !== null && format.money(amount),
                isNumber: true,
              },
            ],
          }),
        );

      /** What else it belongs to. */
      const related = (
        { customer, einvoice, hold, orders, replacedBy, replaces, tickets }: StaffInvoiceView,
        { others, unmatched }: Pick<InvoiceCourse, "others" | "unmatched">,
      ) =>
        (unmatched !== null ||
          isReceived(einvoice) ||
          Array.isReadonlyArrayNonEmpty(others) ||
          hold?._tag === "Payment" ||
          Array.isReadonlyArrayNonEmpty(tickets) ||
          replacedBy !== null ||
          Array.isReadonlyArrayNonEmpty(orders) ||
          Array.isReadonlyArrayNonEmpty(replaces)) &&
        Part(
          h,
          { title: frame.related },
          Facts(h, [
            [
              titles.Order,
              Array.isReadonlyArrayEmpty(orders)
                ? null
                : h.div
                    .class("row")
                    .children(Array.map(orders, (order) => h.span.key(order.id).children(OrderLink(h, visit, order)))),
            ],
            [
              titles.Ticket,
              Array.isReadonlyArrayEmpty(tickets)
                ? null
                : h.div.children(
                    ...Array.map(tickets, ({ id, number, subject }) =>
                      h.div
                        .key(id)
                        .children(
                          visit.sees("Ticket")
                            ? h.a.attr("href", StaffRoute.Ticket.href({ params: { id } })).children(subject)
                            : number,
                        ),
                    ),
                  ),
            ],
            [
              billing.invoices.unmatched,
              unmatched === null ? null : h.a.attr("href", unmatchedOf(customer)).children(format.money(unmatched)),
            ],
            [
              own.others,
              Array.isReadonlyArrayEmpty(others)
                ? null
                : h.div.children(
                    ...Array.map(others, (other) =>
                      h.div
                        .key(other.id)
                        .class("row")
                        .children(
                          InvoiceNumber(h, words, visit, other),
                          h.span.class(other.dueOn < today && "late").children(format.money(other.balance)),
                        ),
                    ),
                  ),
            ],
            [
              common.einvoice.file,
              einvoice === null || !isReceived(einvoice) ? null : vocabulary.einvoiceFormat[einvoice],
            ],
            [own.awaitedReference, hold?._tag === "Payment" ? hold.reference : null],
            [document.replacedBy, replacedBy === null ? null : InvoiceLink(h, words, visit, replacedBy)],
            [
              document.replaces,
              Array.isReadonlyArrayEmpty(replaces)
                ? null
                : h.div
                    .class("row")
                    .children(
                      Array.map(replaces, (other) =>
                        h.span.key(other.id).children(InvoiceLink(h, words, visit, other)),
                      ),
                    ),
            ],
          ]),
        );

      const lines = (invoice: StaffInvoiceView) => {
        const { currency } = invoice.total;
        const money = (amount: (typeof invoice.total)["amount"]) => format.money({ amount, currency });
        // What debit notes added is on them.
        const rows = Array.filter(invoice.lines, ({ correctionId }) => correctionId === null);
        return Table(h, words, {
          rows,
          key: (line) => line.id,
          empty: { add: null },
          columns: [
            {
              name: document.description,
              cell: ({ code, domainId, fields, serviceId, standing, what }) => {
                const href =
                  serviceId !== null && visit.sees("Service")
                    ? StaffRoute.Service.href({ params: { id: serviceId } })
                    : domainId !== null && visit.sees("Domain")
                      ? StaffRoute.Domain.href({ params: { id: domainId } })
                      : undefined;
                const [name, ...details] = String.split(what, "\n");
                return h.div.children(
                  h.div
                    .class("row")
                    .children(
                      href === undefined ? h.span(name) : h.a.attr("href", href).children(name),
                      standing !== "billed" && Status(h, "quiet", vocabulary.standing[standing]),
                    ),
                  ...Array.map(details, (detail, index) =>
                    h.div.key(`${index}`).class("faint small").children(Stated(h, detail)),
                  ),
                  BelowLine(h, words, { code, fields }, invoice.seller),
                );
              },
            },
            ...(Array.some(rows, ({ isTimed }) => isTimed)
              ? [
                  {
                    name: document.period,
                    cell: ({ isTimed, period }: (typeof rows)[number]) =>
                      isTimed && period !== null ? format.period(period) : null,
                  },
                ]
              : []),
            // As long as there is one of everything, its price is the amount.
            ...(Array.some(rows, ({ quantity }) => quantity !== 1)
              ? [
                  {
                    name: document.quantity,
                    cell: ({ quantity }: (typeof rows)[number]) => format.number(quantity),
                    isNumber: true,
                  },
                  {
                    name: document.unitPrice,
                    cell: ({ unitPrice }: (typeof rows)[number]) => unitPrice !== null && money(unitPrice),
                    isNumber: true,
                  },
                ]
              : []),
            ...(Array.some(rows, ({ credited }) => credited !== 0)
              ? [
                  {
                    name: billing.corrections.takenBack,
                    cell: ({ credited }: (typeof rows)[number]) => (credited === 0 ? null : money(credited)),
                    isNumber: true,
                  },
                ]
              : []),
            ...RateColumn(words, rows),
            { name: document.amount, cell: ({ amount }) => money(amount), isNumber: true },
          ],
          sums: [
            ...sumsOf({ ...invoice, currency, total: invoice.total.amount }, words),
            ...settlementOf({ ...invoice, currency, total: invoice.total.amount }, words),
          ],
        });
      };

      return LoadedPage(h, words, h.queries.invoice, (invoice) => {
        const { balance, customer, dueOn, hold, isProforma, issuedOn, number, status, total } = invoice;
        const open = openOf(invoice);
        const disputes = Array.flatMap(invoice.payments, ({ dispute }) => (dispute === null ? [] : [dispute]));
        // What gives the money of an invoice back needs to know of them as well.
        const disputed = Array.map(disputes, (dispute) => DisputeNotice(h, h.reads, dispute).key(dispute.id));
        const title = isProforma
          ? document.numbered(vocabulary.documentKind.proforma, number ?? "")
          : own.title(number ?? "");
        const forms = (asked: Parameters<typeof InvoiceForms>[1]["props"]["open"]) =>
          InvoiceForms(h, {
            key: refund ?? asked?._tag ?? "none",
            props: { invoice, open: asked },
            onEmit: {
              Finished: () => Message.Finished(),
              Written: ({ id }) => Message.Written({ id }),
              Collected: ({ collected }) => Message.Collected({ collected }),
              Refunded: ({ outcome }) => Message.Refunded({ outcome }),
            },
          });
        return Page(h, {
          props: {
            title:
              open?._tag === "correction"
                ? billing.corrections.title(number ?? "")
                : number === null
                  ? own.draftTitle
                  : title,
          },
          view: (page) => {
            const head = {
              title: page.title(h.h1),
              state: InvoiceState(h, words, texts, {
                dueOn,
                hold: hold?._tag ?? null,
                isDisputed: Array.isReadonlyArrayNonEmpty(disputes),
                status,
              }),
              actions: [
                InvoiceActions(h, {
                  props: Struct.pick(invoice, [
                    "customer",
                    "hold",
                    "id",
                    "isProforma",
                    "lines",
                    "status",
                    "syntaxes",
                    "ways",
                  ]),
                }),
              ],
            };
            const isLate = status === "unpaid" && dueOn < today;
            const course = Option.getOrNull(AsyncResult.value(h.queries.course));
            const way = course?.way ?? null;
            const [declined] = course?.failures ?? [];
            const now = isLate ? lateText(words, dueOn) : vocabulary.invoiceStatus.unpaid;
            const whole = Detail(
              h,
              {
                ...head,
                notices: [
                  Sticking(h, customer.id),
                  ...disputed,
                  isWaiting && Notice(h, "warn", own.waiting).attr("role", "status"),
                  link !== null &&
                    Notice(
                      h,
                      "info",
                      h.div
                        .class("row")
                        .children(h.strong(billing.gathering.link), Copyable(h, { props: { text: link.url } })),
                    ).attr("role", "status"),
                  hold !== null &&
                    Notice(
                      h,
                      "info",
                      Hold.match(hold, {
                        Payment: () => own.awaitHint,
                        Transfer: ({ until }) => own.transferHint(format.day(until)),
                        Postponed: ({ until }) => own.postponedHint(format.day(until)),
                        Objection: ({ until }) => own.objectionHint(format.day(until)),
                        Promise: ({ until }) => own.promiseHint(format.day(until)),
                        Collections: () => own.collectHint,
                      }),
                    ),
                ],
                figures: Figures(h, [
                  [titles.Customer, CustomerLink(h, words, visit, customer)],
                  [document.invoicedOn, Day(h, words, issuedOn)],
                  [document.dueOn, h.span.class(isLate && "late").children(Day(h, words, dueOn))],
                  [
                    document.method,
                    way !== null
                      ? h.span.class(way.method?.isEnded === true && "late").children(wayText(words, texts, way))
                      : invoice.gateway === null
                        ? null
                        : moduleName(invoice.gateway, words.naming),
                  ],
                  [document.purchaseOrder, invoice.purchaseOrder],
                  [document.total, format.money(total)],
                  [
                    document.balance,
                    status === "unpaid" ? h.span.class(isLate && "late").children(format.money(balance)) : null,
                  ],
                ]),
                timeline: Timeline(h, words, status === "unpaid" ? now : null, [
                  [document.invoicedOn, issuedOn],
                  [own.opened, course?.openedOn ?? null],
                  [document.dueOn, dueOn],
                  [texts.sales.service.steps.declined, declined === undefined ? null : format.dayOf(declined.at)],
                  ...Array.map(course?.mails ?? [], ({ on, step }) => [vocabulary.pursuitStep[step], on] as const),
                  [own.awaited, waitsUntil(hold)],
                  [document.paidOn, invoice.paidOn],
                  ...Array.map(course?.next ?? [], ({ on, step }) => [vocabulary.pursuitStep[step], on] as const),
                ]),
                aside: [
                  Array.isReadonlyArrayNonEmpty(invoice.payments) && payments(invoice),
                  Array.isReadonlyArrayNonEmpty(invoice.corrections) && corrections(invoice),
                  Part(h, { title: document.billTo }, PartyLines(h, words, invoice.buyer, invoice.fields)),
                  related(invoice, course ?? { others: [], unmatched: null }),
                  CustomerBeside(h, { props: { customer } }),
                  NotesAbout(h, { props: { about: { _tag: "Invoice", id: invoice.id } } }),
                ],
              },
              lines(invoice),
              course !== null && failed(course),
              invoice.notes !== "" && Part(h, { title: document.notes }, h.p.class("written").children(invoice.notes)),
              Array.isReadonlyArrayNonEmpty(invoice.taxRecords) && TaxRecords(h, words, texts, invoice),
              Array.isReadonlyArrayNonEmpty(invoice.clearances) &&
                Clearances(h, {
                  props: { invoiceId: invoice.id, clearances: invoice.clearances, cleared: cleared ?? null },
                }),
              invoice.einvoice === "peppol" && Deliveries(h, { props: { invoiceId: invoice.id } }),
              ProjectsOf(h, { props: { of: { _tag: "Invoice", invoiceId: invoice.id } } }),
              DecisionsOf(h, { props: { kind: "Invoice", id: invoice.id } }),
              ...PluginSections(h, visit, { _tag: "Invoice", id: invoice.id }, h.props.route),
              History(h, { props: { kind: "Invoice", id: invoice.id } }),
            );
            const isWritten = open?._tag === "correction" || open?._tag === "edit";
            return h.div.class("as-is").children(
              // What needs the whole page has nothing to see beside it.
              status === "draft"
                ? h.article
                    .class("stack stack-l")
                    .children(
                      Draft(h, { key: invoice.id, props: { invoice }, slots: { title: page.title(h.h1) } }),
                      NotesAbout(h, { props: { about: { _tag: "Invoice", id: invoice.id } } }),
                      ProjectsOf(h, { props: { of: { _tag: "Invoice", invoiceId: invoice.id } } }),
                      History(h, { props: { kind: "Invoice", id: invoice.id } }),
                    )
                : isWritten
                  ? h.article.class("stack stack-l").children(Head(h, { ...head, actions: [] }), ...disputed)
                  : whole,
              open?._tag === "correction"
                ? CorrectionForms(h, {
                    key: open.kind,
                    props: { invoice, open: open.kind },
                    onEmit: {
                      Finished: () => Message.Finished(),
                      Turned: ({ kind }) => Message.Turned({ kind }),
                      Written: ({ id }) => Message.Written({ id }),
                    },
                  })
                : forms(open ?? null),
            );
          },
        });
      });
    },
  })
  .pipe(Component.provide([GetInvoice.layer, GetInvoiceCourse.layer]));
