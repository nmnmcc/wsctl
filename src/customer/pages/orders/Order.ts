/**
 * An order: how it stands, how it is paid, what is in it with what each costs, and what happened to it. Whoever orders
 * comes here at once, so all that is left to do for them is here as well.
 */
import { Array, Effect, Option, Schema, Stream, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, Subscription, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlCommand } from "effect/ui/html";

import { DownloadButton, LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Detail, Figures, Part } from "#components/Record";
import { Day, Moment, Notice, Status } from "#components/Show";
import { Stages } from "#components/Stages";
import { HoldBadge, InvoiceBadge } from "#components/Status";
import { TermsLink } from "#components/TermsAccepted";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import type { OwnInvoiceView } from "#domain/Invoices";
import { moduleName } from "#localization/Cells";

import { addresses, queries } from "../../Client.ts";
import { History } from "../../History.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { OpenLinks } from "../billing/OpenLinks.ts";
import { OtherWay } from "../billing/OtherWay.ts";
import { OutcomeNotice, outcomeOf } from "../billing/Outcome.ts";
import { canBePaid } from "../billing/OwnInvoice.ts";
import { Payment } from "../billing/Payment.ts";
import { ShareForm } from "../billing/ShareForm.ts";
import { GetTransfer, Payee, Remarks } from "../billing/Transferring.ts";
import { LookUpDomain } from "../store/Queries.ts";
import { Recommendations } from "../store/Recommendations.ts";
import { Ask } from "../support/Ask.ts";
import { Running } from "../withdrawals/Running.ts";
import { Unreserved } from "../withdrawals/Told.ts";
import { FirstKeys, GetKeys, hasNoKey } from "./FirstKeys.ts";
import { OrderMenu } from "./GetOrder.ts";
import { NotesForm } from "./NotesForm.ts";
import { cancelling, OrderContents } from "./OrderContents.ts";
import { OrderState } from "./OrderState.ts";

/** An order while somebody looks at it who has just placed it: it goes on by itself once it is paid. */
class WatchOrder extends UiHttpApi.QueryService<WatchOrder>()("customer/WatchOrder", {
  ...queries,
  group: "orders",
  endpoint: "get",
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && result.value.status !== "pending" ? undefined : "10 seconds",
}) {}
class WatchInvoice extends UiHttpApi.QueryService<WatchInvoice>()("customer/WatchInvoice", {
  ...queries,
  group: "billing",
  endpoint: "invoice",
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && result.value.status !== "unpaid" ? undefined : "10 seconds",
}) {}

/** With what it was paid, or is to be paid, or was tried to. Nothing if nobody has chosen anything yet. */
const wayOf = ({ awaited, failures, payments, status }: OwnInvoiceView) => {
  const [one] = status === "unpaid" ? failures : Array.filter(payments, ({ kind }) => kind === "payment");
  if (awaited !== null) return awaited.gateway === null ? null : { gateway: awaited.gateway, method: "" };
  return one === undefined ? null : { gateway: one.gateway, method: one.method };
};

const Message = UiSchema.TaggedEnum({
  Begun: {},
  Finished: {},
  /** The money of a transfer is no longer waited for, as somebody wants to pay in this way instead. */
  ChoseOther: { way: Schema.String },
  /** And they can now. */
  Payable: {},
  Led: {},
});

const Title = Html.ref("Order", "h1");
const Paying = Html.ref("Paying", "section");

/**
 * What somebody has paid with goes from the page once they have, and how the order stands now is above it. They are led there, as
 * everybody is who has just ordered.
 */
const lead = HtmlCommand.focus(Title, () => Message.Led());
const leadToWays = HtmlCommand.focus(Paying, () => Message.Led());

const { Order: address } = Router.navigable(CustomerRoute);

export const Order = Html.component({
  name: "Order",
  props: Schema.Struct({ route: CustomerRoute.subset(["Order"]) }),
  /** In which other way somebody wants to pay, and whether they are led to it once it is there. */
  model: Schema.Struct({ chosen: Schema.NullOr(Schema.String), isLeaving: Schema.Boolean }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    order: { query: WatchOrder, args: ({ props }) => ({ params: props.route.params }) },
    invoice: {
      query: WatchInvoice,
      args: ({ queries: { order }, reads: { visit } }) => {
        const invoice = Option.getOrNull(AsyncResult.value(order))?.invoice ?? null;
        return invoice !== null && visit.session !== null && mayAccess(visit.session, "billing")
          ? { params: { id: invoice.id } }
          : undefined;
      },
    },
    transfer: {
      query: GetTransfer,
      args: ({ queries: { invoice } }) => {
        const found = Option.getOrNull(AsyncResult.value(invoice));
        const gateway = found?.hold === "Transfer" ? (found.awaited?.gateway ?? null) : null;
        return found === null || gateway === null ? undefined : { params: { id: found.id, gateway } };
      },
    },
    signIn: {
      query: GetKeys,
      args: ({ queries: { order }, reads: { visit } }) =>
        AsyncResult.isSuccess(order) && visit.session !== null && mayAccess(visit.session, "self") ? {} : undefined,
    },
  },
})
  .make({
    init: () => ({ chosen: null, isLeaving: false }),
    update: {
      Begun: ($) =>
        $.run(
          address.replace({ params: $.props.route.params, search: { payment: "pending" } }).pipe(Command.asNoop),
        ).run(lead),
      Finished: ($) => $.run(address.replace({ params: $.props.route.params }).pipe(Command.asNoop)).run(lead),
      ChoseOther: ($, { way }) =>
        $.set({ chosen: way, isLeaving: true }).run(
          address.replace({ params: $.props.route.params }).pipe(Command.asNoop),
        ),
      Payable: ($) => $.set({ ...$.model, isLeaving: false }).run(leadToWays),
      Led: ($) => $.model,
    },
    subscriptions: ({ model: { isLeaving }, queries: { invoice } }) => [
      isLeaving &&
        Option.exists(AsyncResult.value(invoice), ({ hold }) => hold === null) &&
        Subscription.make("payable", [], () => Stream.fromEffect(Effect.succeed(Message.Payable()))),
    ],
    view: (h, { chosen }) => {
      const { texts, visit, words } = h.reads;
      const { format, naming } = words;
      const { document, terms, vocabulary } = words.messages;
      const { billing, orders: own, progress } = texts;
      const { params, search } = h.props.route;
      const may = (needed: Parameters<typeof mayAccess>[1]) =>
        visit.session !== null && mayAccess(visit.session, needed);
      const invoice = Option.getOrNull(AsyncResult.value(h.queries.invoice));
      const signIn = Option.getOrNull(AsyncResult.value(h.queries.signIn));
      const transfer = invoice?.hold === "Transfer" ? Option.getOrNull(AsyncResult.value(h.queries.transfer)) : null;

      return LoadedPage(h, words, h.queries.order, (order) => {
        const { givenUpOn, isCancellable, next, notes, number, placedOn, status } = order;
        const isUnpaid = order.invoice?.status === "unpaid";
        const isPaid = order.invoice?.status === "paid";
        const hold = isUnpaid ? (invoice?.hold ?? null) : null;
        /** The last day on which the money of a transfer is waited for. */
        const awaited = hold === "Transfer" ? (invoice?.awaited?.until ?? null) : null;
        const hasBegun = search.payment === "begun" || search.payment === "begun_keeping";
        const outcome = invoice === null ? null : outcomeOf(hasBegun ? undefined : search.payment, invoice);
        // Whoever waits for a payment shall not pay twice without meaning to.
        const isPayable = isUnpaid && invoice !== null && hold === null && canBePaid(invoice) && outcome !== "pending";
        // A transfer that they wanted to make themselves is not waited for any more once somebody else pays.
        const isShareable = invoice !== null && (isPayable || hold === "Transfer");
        const isSharing = isShareable && search.edit === "share";
        const others =
          transfer === null || invoice === null || invoice.instead === null
            ? null
            : { subject: { id: transfer.id, gateway: transfer.way.gateway }, ways: invoice.instead };
        const isChoosing = others !== null && search.edit === "way";
        const failure = isPayable ? Array.head(invoice.failures) : Option.none();
        const hasFailed = isPayable && (outcome === "failed" || Option.isSome(failure));
        const way = invoice === null ? null : wayOf(invoice);

        const state = () => {
          if (hold !== null) return HoldBadge(h, words, hold);
          if (hasFailed) return Status(h, "bad", billing.invoice.failed);
          return status === "pending" && isPaid && invoice !== null
            ? InvoiceBadge(h, words, invoice)
            : OrderState(h, words, order);
        };
        /** What there is to know before anything is done. */
        const notice = () => {
          if (hold === "Transfer" || (isPayable && !hasFailed)) {
            const onceIn =
              order.waitsFor !== null
                ? own.onceWaited(format.count(order.waitsFor))
                : transfer === null
                  ? own.onceArrived
                  : own.afterTransfer(format.money(transfer.amount));
            // Whoever waits for the end of a period reads below what nobody keeps for them until then.
            const unreserved =
              order.waitsFor === null
                ? Array.filter(order.domains, ({ kind, status: now }) => kind === "register" && now === "pending")
                : [];
            return Notice(
              h,
              "info",
              h.div(
                h.p(h.strong(own.received)),
                h.p.class("small").children(order.change === null ? onceIn : texts.services.plan.oncePaid),
                Unreserved(h, words, Array.map(unreserved, Struct.get("name"))),
              ),
            );
          }
          if (!isUnpaid || invoice === null) return null;
          if (hold === "Payment") return Notice(h, "info", billing.invoice.awaited);
          if (outcome === "pending") {
            return OutcomeNotice(h, texts, { outcome, again: CustomerRoute.Order.href({ params }) });
          }
          return hold !== null || canBePaid(invoice) ? null : Notice(h, "info", billing.invoice.noWay);
        };
        return Page(h, {
          props: { title: own.title(number), isPrivate: true },
          view: (page) =>
            Detail(
              h,
              {
                title: page.title(h.h1.ref(Title).attr("tabindex", "-1")),
                state: state(),
                actions: [
                  others !== null &&
                    LinkButton(h, {
                      label: own.otherWay,
                      href: CustomerRoute.Order.href({ params, search: { edit: "way" } }),
                    }),
                  isShareable &&
                    LinkButton(h, {
                      label: billing.share.title,
                      icon: "link",
                      href: CustomerRoute.Order.href({ params, search: { edit: "share" } }),
                    }),
                  isPaid &&
                    invoice !== null &&
                    DownloadButton(
                      h,
                      visit.site,
                      Option.match(
                        Array.findFirst(invoice.payments, ({ kind }) => kind === "payment"),
                        {
                          onNone: () => ({
                            label: "PDF",
                            path: addresses.documents.invoice({ params: { id: invoice.id } }),
                          }),
                          onSome: ({ id }) => ({
                            label: own.receipt,
                            path: addresses.documents.receipt({ params: { id }, query: {} }),
                          }),
                        },
                      ),
                    ),
                  OrderMenu(h, {
                    props: {
                      subject: params.id,
                      entries: [
                        isCancellable &&
                          may("orders") && {
                            name: "cancel",
                            label: own.cancel,
                            icon: "close",
                            isBad: true,
                            doubt: cancelling(words, texts, order),
                            success: own.cancelled,
                          },
                      ],
                    },
                  }),
                ],
                notices: [
                  (status === "pending" || order.isUnderWay) &&
                    Stages(
                      h,
                      [
                        { key: "payment", label: progress.steps.payment },
                        { key: "setup", label: own.setup },
                        { key: "done", label: progress.steps.done },
                      ],
                      isUnpaid ? "payment" : "setup",
                    ),
                  h.div.attr("role", "status").children(notice()),
                  Running(h, { props: { about: params.id } }),
                  Front(h, {
                    props: {
                      title: isSharing
                        ? billing.share.title
                        : isChoosing
                          ? own.otherWay
                          : search.edit === "notes"
                            ? own.notes
                            : null,
                      name: "edit",
                    },
                    slots: {
                      form: isSharing
                        ? ShareForm(h, {
                            props: {
                              invoices: [{ id: invoice.id, number: invoice.number ?? "" }],
                              balance: invoice.balance,
                              isAwaited: hold === "Transfer",
                              back: CustomerRoute.Order.href({ params }),
                            },
                          })
                        : isChoosing
                          ? OtherWay(h, {
                              props: {
                                ...others,
                                balance: invoice?.balance ?? order.total,
                                back: CustomerRoute.Order.href({ params }),
                              },
                              onEmit: { Chosen: ({ way: other }) => Message.ChoseOther({ way: other }) },
                            })
                          : NotesForm(h, { props: { id: params.id, notes } }),
                    },
                  }),
                ],
                figures: Figures(h, [
                  [document.day, isUnpaid && !hasFailed ? Moment(h, words, order.placedAt) : null],
                  [own.by, isUnpaid && !hasFailed ? (order.placedBy?.name ?? null) : null],
                  [document.amount, format.money(invoice?.total ?? order.total)],
                  [
                    document.method,
                    way === null ? null : way.method === "" ? moduleName(way.gateway, naming) : way.method,
                  ],
                  [
                    billing.corrections.reason,
                    hasFailed
                      ? h.span.class("late").children(
                          Option.match(failure, {
                            onNone: () => "–",
                            onSome: ({ cause }) => (cause === null ? "–" : vocabulary.failureCause[cause]),
                          }),
                        )
                      : null,
                  ],
                  [own.triedAt, Option.match(failure, { onNone: () => null, onSome: ({ at }) => format.instant(at) })],
                  [
                    own.invoice,
                    order.invoice === null || hasFailed
                      ? null
                      : may("billing")
                        ? h.a
                            .attr("href", CustomerRoute.Invoice.href({ params: { id: order.invoice.id } }))
                            .children(order.invoice.number)
                        : order.invoice.number,
                  ],
                  [billing.invoice.transfer.until, awaited === null ? null : Day(h, words, awaited)],
                  [
                    document.dueOn,
                    isUnpaid && !hasFailed && invoice !== null && awaited === null
                      ? Day(h, words, invoice.dueOn)
                      : null,
                  ],
                  [own.keptUntil, isUnpaid && givenUpOn !== null ? Day(h, words, givenUpOn) : null],
                  [
                    document.paidOn,
                    isPaid && invoice !== null && invoice.paidOn !== null ? Day(h, words, invoice.paidOn) : null,
                  ],
                  [own.review, status === "pending" && !isUnpaid ? own.checking : null],
                  [own.next, next === null ? null : own.nextPayment(format.day(next.on), format.money(next.total))],
                  [terms.title, TermsLink(h, words, order.acceptedTerms)],
                ]),
                aside: [
                  History(h, { props: { about: params.id } }),
                  Ask(h, { props: { about: { subject: own.title(number) } } }),
                ],
              },
              transfer !== null &&
                Part(h, { title: moduleName(transfer.way.gateway, naming) }, Payee(h, words, texts, transfer)),
              transfer !== null && Remarks(h, words, transfer),
              isUnpaid &&
                invoice !== null &&
                Array.isReadonlyArrayNonEmpty(invoice.links) &&
                OpenLinks(h, { props: { links: invoice.links } }),
              isPayable &&
                invoice.ways !== null &&
                Part(
                  h,
                  { title: billing.invoice.pay },
                  Payment(h, {
                    props: {
                      id: invoice.id,
                      about: own.title(number),
                      balance: invoice.balance,
                      ways: invoice.ways,
                      ...(chosen === null ? {} : { chosen }),
                      charge: invoice.charge,
                      receipt: invoice.receipt,
                      back: null,
                      order: params.id,
                      begins: hasBegun,
                      keeps: search.payment === "begun_keeping",
                    },
                    onEmit: {
                      Begun: () => Message.Begun(),
                      Done: () => Message.Finished(),
                    },
                  }),
                )
                  .ref(Paying)
                  .attr("tabindex", "-1"),
              OrderContents(h, words, texts, order, invoice, may),
              signIn !== null && hasNoKey(signIn) && FirstKeys(h, words, texts, signIn),
              (notes !== "" || (status === "pending" && may("orders"))) &&
                Part(
                  h,
                  {
                    title: own.notes,
                    more:
                      status === "pending" &&
                      may("orders") &&
                      h.a
                        .attr("href", CustomerRoute.Order.href({ params, search: { edit: "notes" } }))
                        .children(own.edit),
                  },
                  h.p.class("written").children(notes === "" ? "–" : notes),
                ),
              // Later on, whoever looks at the order looks for something else.
              placedOn === words.today &&
                Recommendations(h, {
                  props: { products: Array.flatMap(order.services, ({ productId }) => Array.fromNullishOr(productId)) },
                }),
            ),
        });
      });
    },
  })
  .pipe(
    Component.provide([WatchOrder.layer, WatchInvoice.layer, GetTransfer.layer, GetKeys.layer, LookUpDomain.layer]),
  );
