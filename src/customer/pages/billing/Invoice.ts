/** An invoice: how it stands and what comes next, what was tried to pay it, what it bills, and in front the ways to pay it. */
import { Array, DateTime, Schema } from "effect";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { BelowLine, RateColumn } from "#components/BilledLine";
import { DownloadButton, LinkButton } from "#components/Button";
import { ElectronicLinks } from "#components/Electronic";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { PartyLines } from "#components/PartyLines";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Facts, Moment, Notice, Recent, Status } from "#components/Show";
import { InvoiceBadge, lateText } from "#components/Status";
import { Table } from "#components/Table";
import { type Event, Timeline } from "#components/Timeline";
import { type Wording, Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { zero } from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { isReceived } from "#domain/Electronic";
import { InvoiceId } from "#domain/Ids";
import type { OwnInvoiceView, UnderWay } from "#domain/Invoices";
import { isLate } from "#domain/Reference";
import { addressIn } from "#domain/Site";
import { clocksOf, orUtc } from "#domain/Zones";
import { moduleName, paidWith } from "#localization/Cells";
import { settlementOf, sumsOf } from "#localization/Sums";

import { addresses, aside } from "../../Client.ts";
import { History } from "../../History.ts";
import { PluginSections } from "../../PluginPages.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Ask } from "../support/Ask.ts";
import { Amounts } from "./Amounts.ts";
import { Charged } from "./Charged.ts";
import { ChargeDay } from "./ChargeDay.ts";
import { Moves } from "./Moves.ts";
import { ObjectionForm } from "./Objection.ts";
import { OpenLinks } from "./OpenLinks.ts";
import { OutcomeNotice, outcomeOf } from "./Outcome.ts";
import { AwaitPayment, canBePaid, GetInvoice } from "./OwnInvoice.ts";
import { waysToPay } from "./PayLink.ts";
import { Payment } from "./Payment.ts";
import { PurchaseLinks } from "./PurchaseLinks.ts";
import { ShareForm } from "./ShareForm.ts";

class OpenInvoice extends UiHttpApi.CommandService<OpenInvoice>()("customer/OpenInvoice", {
  ...aside,
  group: "billing",
  endpoint: "openInvoice",
}) {}

/** It only leads to the forms in front of the page, so it needs nothing itself. */
const InvoiceMenu = More.make<InvoiceId, string, Readonly<Record<string, never>>>("InvoiceMenu", InvoiceId, {});

/**
 * With what it was paid, and with what it is being paid. As long as nobody knows that of the rest, credit that has paid
 * a part is among the payments alone, or it would seem to pay everything.
 */
const waysOf = (words: Wording, { awaited, paidBy, status, usesCredit }: OwnInvoiceView) => {
  if (status !== "unpaid") return paidWith(words, words.naming, { paidBy, usesCredit });
  const gateway = awaited?.gateway ?? null;
  return gateway === null
    ? null
    : paidWith(words, words.naming, { usesCredit, paidBy: [...paidBy, { gateway, method: "" }] });
};

const Message = UiSchema.TaggedEnum({ Noted: {}, Begun: {}, Finished: {} });

const { Invoice: address } = Router.navigable(CustomerRoute);

export const Invoice = Html.component({
  name: "Invoice",
  props: Schema.Struct({ route: CustomerRoute.subset(["Invoice"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    invoice: {
      query: GetInvoice,
      args: ({ props: { route } }) => (route.search.payment === "pending" ? undefined : { params: route.params }),
    },
    awaited: {
      query: AwaitPayment,
      args: ({ props: { route } }) => (route.search.payment === "pending" ? { params: route.params } : undefined),
    },
  },
})
  .make({
    // A browser that shows it counts, and not whoever only asks for the address.
    init: ($) =>
      $.set(null).run(
        OpenInvoice.make({ params: $.props.route.params }).pipe(
          // It is for the operator, so its reader does not have to know whether that worked.
          Command.match({ onSuccess: () => Message.Noted(), onFailure: () => Message.Noted() }),
          Command.skipOnRestore,
        ),
      ),
    update: {
      Noted: ($) => $.model,
      Begun: ($) =>
        $.run(address.replace({ params: $.props.route.params, search: { payment: "pending" } }).pipe(Command.asNoop)),
      Finished: ($) => $.run(address.replace({ params: $.props.route.params }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages, naming } = words;
      const { document, vocabulary } = messages;
      const {
        corrections: ofNotes,
        invoice: own,
        invoices: list,
        owed,
        share: ofLinks,
        taxIdCheck: ofCheck,
      } = texts.billing;
      const { form, payment, view } = h.props.route.search;

      /** What became of the last attempt, and what stands in the way of the next one. */
      const notice = (invoice: OwnInvoiceView) => {
        if (invoice.hold === "Payment") {
          const on = invoice.awaited?.on ?? null;
          return Notice(h, "info", on === null ? own.awaited : own.awaitedOn(format.day(on)));
        }
        if (invoice.status !== "unpaid") return null;
        const outcome = outcomeOf(payment, invoice);
        if (outcome !== null) return OutcomeNotice(h, texts, { outcome, again: waysToPay(invoice.id) });
        return invoice.hold !== null || canBePaid(invoice) ? null : Notice(h, "info", own.noWay);
      };

      const invoiceLinks = (invoices: OwnInvoiceView["replaces"]) =>
        h.div.class("row").children(
          Array.map(invoices, ({ id, number }) =>
            h.a
              .key(id)
              .attr("href", CustomerRoute.Invoice.href({ params: { id } }))
              .children(number),
          ),
        );

      const triedWith = ({ gateway, method, payMethodId }: OwnInvoiceView["failures"][number]) =>
        payMethodId === null
          ? method === ""
            ? moduleName(gateway, naming)
            : method
          : h.a.attr("href", CustomerRoute.PayMethods.href({ search: { edit: payMethodId } })).children(method);

      return LoadedPage(h, words, payment === "pending" ? h.queries.awaited : h.queries.invoice, (invoice) => {
        const { awaited, charge, corrections, dueOn, failures, id, lines, number, orders, status } = invoice;
        const { movable, objecting, taxIdCheck, together, ways } = invoice;
        const { amount: total, currency } = invoice.total;
        if (view === "amounts") return Amounts(h, words, texts, visit.site, invoice);
        const isUnpaid = status === "unpaid";
        const isCancelled = status === "cancelled";
        const late = isLate(invoice, words.today);
        // Whoever waits for a payment shall not pay twice without meaning to.
        const isPayable = canBePaid(invoice) && outcomeOf(payment, invoice) !== "pending";
        // An objection is a ticket, and not everyone who sees the invoices may write one.
        const mayWrite = visit.session !== null && mayAccess(visit.session, "support");
        const objectable = mayWrite && objecting?._tag === "Possible" ? objecting : null;
        const isMovable = movable !== null && charge !== null && isPayable;
        const title = invoice.isProforma
          ? document.numbered(vocabulary.documentKind.proforma, number ?? "")
          : own.title(number ?? "");
        const failedOn = Array.dedupe(
          Array.map(failures, ({ at }) =>
            CalendarDate.ofInstant(DateTime.setZone(at, orUtc(clocksOf(visit.site.timeZone)))),
          ),
        );
        /** Where it stands today, as long as anything is still to come. */
        const standing = () => {
          if (invoice.hold !== null) return vocabulary.hold[invoice.hold];
          if (late) return lateText(words, dueOn);
          return isUnpaid ? vocabulary.invoiceStatus.unpaid : null;
        };
        const arrivalOf = ({ on, until }: UnderWay): ReadonlyArray<Event> => {
          if (on !== null) return [[own.takenOn, on]];
          // Money that is waited for until the invoice is due has no other day.
          if (until === dueOn) return [];
          return [[invoice.hold === "Transfer" ? own.transfer.until : own.awaitedUntil, until]];
        };
        const events: ReadonlyArray<Event> = [
          [document.invoicedOn, invoice.issuedOn],
          // Once nothing is to be paid any more, nothing is due.
          [document.dueOn, isUnpaid ? dueOn : null],
          ...Array.map(failedOn, (day): Event => [own.failed, day]),
          [document.paidOn, invoice.paidOn],
          ...(isCancelled
            ? Array.map(corrections, ({ issuedOn }): Event => [vocabulary.invoiceStatus.cancelled, issuedOn])
            : []),
          ...(awaited === null ? [] : arrivalOf(awaited)),
          ...Array.map(invoice.steps, ({ on, step }): Event => [vocabulary.pursuitStep[step], on]),
        ];
        return Page(h, {
          props: { title, isPrivate: true },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1),
                state: InvoiceBadge(h, words, invoice),
                actions: [
                  isPayable &&
                    LinkButton(h, {
                      label: own.payAmount(format.money(invoice.balance)),
                      href: waysToPay(id),
                      look: "main",
                    }),
                  isPayable &&
                    together !== null &&
                    LinkButton(h, {
                      label: own.payTogether,
                      href: CustomerRoute.JointPayment.href({ params: { id: together } }),
                    }),
                  invoice.hold === "Transfer" &&
                    awaited !== null &&
                    awaited.gateway !== null &&
                    LinkButton(h, {
                      label: own.transfer.details,
                      href: CustomerRoute.BankTransfer.href({ params: { id, gateway: awaited.gateway } }),
                    }),
                  !invoice.isHeld &&
                    DownloadButton(h, visit.site, {
                      label: "PDF",
                      path: addresses.documents.invoice({ params: { id } }),
                    }),
                  InvoiceMenu(h, {
                    props: {
                      subject: id,
                      entries: [
                        isPayable && {
                          label: ofLinks.title,
                          icon: "link",
                          href: CustomerRoute.Invoice.href({ params: { id }, search: { form: "share" } }),
                        },
                        isMovable && {
                          label: own.later.title,
                          icon: "schedule",
                          href: CustomerRoute.Invoice.href({ params: { id }, search: { form: "later" } }),
                        },
                        objectable !== null && {
                          label: own.objection.title,
                          icon: "ticket",
                          href: CustomerRoute.Invoice.href({ params: { id }, search: { form: "objection" } }),
                        },
                      ],
                    },
                  }),
                ],
                notices: [
                  h.div.attr("role", "status").children(notice(invoice)),
                  invoice.isHeld && Notice(h, "info", own.held),
                  Front(h, {
                    props: { title: isPayable && form === "pay" ? own.pay : null, name: "form" },
                    slots: {
                      form:
                        ways !== null &&
                        Payment(h, {
                          props: {
                            id,
                            about: title,
                            balance: invoice.balance,
                            ways,
                            charge,
                            receipt: invoice.receipt,
                            back: CustomerRoute.Invoice.href({ params: { id } }),
                          },
                          onEmit: { Begun: () => Message.Begun(), Done: () => Message.Finished() },
                        }),
                    },
                  }),
                  Front(h, {
                    key: "share",
                    props: { title: isPayable && form === "share" ? ofLinks.title : null, name: "form" },
                    slots: {
                      form: ShareForm(h, {
                        props: {
                          invoices: [{ id, number: title }],
                          balance: invoice.balance,
                          back: CustomerRoute.Invoice.href({ params: { id } }),
                        },
                      }),
                    },
                  }),
                  Front(h, {
                    key: "later",
                    props: { title: isMovable && form === "later" ? own.later.title : null, name: "form" },
                    slots: {
                      form:
                        movable !== null &&
                        charge !== null &&
                        ChargeDay(h, {
                          props: {
                            id,
                            balance: invoice.balance,
                            charge,
                            movable,
                            back: CustomerRoute.Invoice.href({ params: { id } }),
                          },
                          onEmit: { Saved: () => Message.Finished() },
                        }),
                    },
                  }),
                  Front(h, {
                    key: "objection",
                    props: {
                      title: objectable !== null && form === "objection" ? own.objection.title : null,
                      name: "form",
                    },
                    slots: {
                      form:
                        objectable !== null &&
                        ObjectionForm(h, {
                          props: {
                            id,
                            lines,
                            total: invoice.total,
                            department: objectable.department,
                            until: objectable.until,
                            back: CustomerRoute.Invoice.href({ params: { id } }),
                          },
                          onEmit: { Sent: () => Message.Finished() },
                        }),
                    },
                  }),
                ],
                figures: Figures(h, [
                  [document.invoicedOn, Day(h, words, invoice.issuedOn)],
                  [document.dueOn, isUnpaid ? h.span.class(late && "late").children(Day(h, words, dueOn)) : null],
                  [document.paidOn, invoice.paidOn === null ? null : Day(h, words, invoice.paidOn)],
                  [owed.charge, charge === null ? null : Day(h, words, charge.day)],
                  [
                    document.method,
                    charge === null ? waysOf(words, invoice) : Charged(h, words, charge.method, charge.day),
                  ],
                  [
                    vocabulary.pursuitStep.charge,
                    isUnpaid && Array.isReadonlyArrayNonEmpty(failures)
                      ? h.span.class("late").children(own.timesFailed(format.count(failures.length)))
                      : null,
                  ],
                  [ofNotes.reason, isCancelled ? (corrections[0]?.reason ?? null) : null],
                  [
                    vocabulary.documentKind.credit_note,
                    isCancelled && corrections[0] !== undefined
                      ? h.a
                          .attr("href", CustomerRoute.Correction.href({ params: { id: corrections[0].id } }))
                          .children(corrections[0].number)
                      : null,
                  ],
                  // Nobody owes anything for one that was cancelled.
                  isUnpaid || isCancelled
                    ? [document.balance, format.money(isCancelled ? { amount: zero, currency } : invoice.balance)]
                    : [document.total, format.money(invoice.total)],
                ]),
                timeline: Timeline(h, words, standing(), events),
                aside: [
                  Part(
                    h,
                    { title: own.details },
                    Facts(h, [
                      [own.about, PurchaseLinks(h, words, visit.session, invoice.about)],
                      [
                        own.order,
                        Array.isReadonlyArrayEmpty(orders)
                          ? null
                          : h.div.class("row").children(
                              Array.map(orders, (order) =>
                                h.a
                                  .key(order.id)
                                  .attr("href", CustomerRoute.Order.href({ params: { id: order.id } }))
                                  .children(order.number),
                              ),
                            ),
                      ],
                      [
                        texts.titles.Ticket,
                        mayWrite && objecting?._tag === "Raised"
                          ? h.a
                              .attr("href", CustomerRoute.Ticket.href({ params: { number: objecting.ticket } }))
                              .children(objecting.ticket)
                          : null,
                      ],
                      [document.purchaseOrder, invoice.purchaseOrder],
                      [document.billTo, PartyLines(h, words, invoice.buyer, invoice.fields)],
                      [own.issuer, PartyLines(h, words, invoice.seller)],
                      [document.supplyPlace, invoice.supplyPlace],
                      [
                        own.files,
                        isReceived(invoice.einvoice) && !invoice.isHeld
                          ? ElectronicLinks(h, words, invoice.syntaxes, (syntax) =>
                              addressIn(visit.site, addresses.documents.invoiceXml({ params: { id, syntax } })),
                            )
                          : null,
                      ],
                      [document.replacedBy, invoice.replacedBy === null ? null : invoiceLinks([invoice.replacedBy])],
                      [
                        document.replaces,
                        Array.isReadonlyArrayEmpty(invoice.replaces) ? null : invoiceLinks(invoice.replaces),
                      ],
                    ]),
                  ),
                  taxIdCheck !== null &&
                    Part(
                      h,
                      { title: texts.account.profile.taxId },
                      Facts(h, [
                        [ofCheck.number, taxIdCheck.number],
                        [
                          list.status,
                          Status(
                            h,
                            taxIdCheck.isValid ? "good" : "bad",
                            taxIdCheck.isValid ? ofCheck.valid : ofCheck.unknown,
                          ),
                        ],
                        [ofCheck.checked, Moment(h, words, taxIdCheck.checkedAt)],
                        [ofCheck.next, taxIdCheck.nextOn === null ? null : Day(h, words, taxIdCheck.nextOn)],
                        [ofCheck.name, taxIdCheck.name === "" ? null : taxIdCheck.name],
                      ]),
                    ),
                  Array.isReadonlyArrayNonEmpty(invoice.links) && OpenLinks(h, { props: { links: invoice.links } }),
                  History(h, { props: { about: id } }),
                  Ask(h, { props: { about: { subject: title } } }),
                ],
              },
              Array.isReadonlyArrayNonEmpty(failures) &&
                Part(
                  h,
                  {
                    title: own.failures,
                    more: h.a.attr("href", CustomerRoute.PayMethods.href()).children(texts.titles.PayMethods),
                  },
                  Table(h, words, {
                    rows: failures,
                    key: (one) => one.id,
                    empty: { add: null },
                    columns: [
                      { name: document.day, cell: ({ at }) => Recent(h, words, at) },
                      { name: document.method, cell: triedWith },
                      {
                        name: ofNotes.reason,
                        cell: ({ cause }) => cause !== null && Status(h, "bad", vocabulary.failureCause[cause]),
                      },
                      {
                        name: document.amount,
                        cell: ({ amount }) => amount !== null && format.money(amount),
                        isNumber: true,
                      },
                    ],
                  }),
                ),
              Part(
                h,
                {
                  title: owed.contents,
                  more: h.a
                    .attr("href", CustomerRoute.Invoice.href({ params: { id }, search: { view: "amounts" } }))
                    .children(texts.billing.amounts.title),
                },
                Table(h, words, {
                  rows: lines,
                  key: (line) => line.id,
                  empty: { add: null },
                  columns: [
                    {
                      name: document.description,
                      cell: (line) =>
                        h.div.children(
                          isCancelled ? h.s(line.description) : line.description,
                          BelowLine(h, words, line, invoice.seller),
                        ),
                    },
                    ...RateColumn(words, lines),
                    {
                      name: document.amount,
                      cell: ({ amount }) => {
                        const money = format.money({ amount, currency });
                        return isCancelled ? h.s(money) : money;
                      },
                      isNumber: true,
                    },
                  ],
                  sums: [
                    ...sumsOf({ ...invoice, currency, total }, words),
                    ...settlementOf({ ...invoice, currency, total }, words),
                  ],
                }),
              ),
              Array.isReadonlyArrayNonEmpty(corrections) &&
                Part(
                  h,
                  { title: texts.titles.Corrections },
                  Table(h, words, {
                    rows: corrections,
                    key: (one) => one.id,
                    empty: { add: null },
                    columns: [
                      {
                        name: document.description,
                        cell: ({ id: correction, kind, number: noted }) =>
                          h.a
                            .attr("href", CustomerRoute.Correction.href({ params: { id: correction } }))
                            .children(document.numbered(vocabulary.documentKind[kind], noted)),
                      },
                      { name: document.issuedOn, cell: ({ issuedOn: day }) => Day(h, words, day) },
                      { name: ofNotes.reason, cell: ({ reason }) => reason },
                      {
                        name: document.amount,
                        cell: ({ total: amount }) => format.money({ amount, currency }),
                        isNumber: true,
                      },
                    ],
                  }),
                ),
              Moves(h, words, visit.site, texts, invoice),
              invoice.notes !== "" && Part(h, { title: document.notes }, h.p.class("written").children(invoice.notes)),
              ...PluginSections(h, visit, { _tag: "Invoice", id }, h.props.route),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetInvoice.layer, AwaitPayment.layer, OpenInvoice.layer]));
