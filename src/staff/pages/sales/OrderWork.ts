/**
 * The work on one order: what it is, what there is to know of it, and what can
 * be done. It is a page of its own and stands beside the queue, where it stays
 * once it is done, so that everybody sees what came of it.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html, HtmlSubscription } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Button, LinkButton } from "#components/Button";
import { explain, Failure } from "#components/Failure";
import { Loaded, LoadedPage } from "#components/Loaded";
import * as More from "#components/More";
import { Page } from "#components/Page";
import { Detail, Figures, Head, Part } from "#components/Record";
import { Rights } from "#components/Rights";
import { Day, Empty, Facts, Moment } from "#components/Show";
import { TermsLink } from "#components/TermsAccepted";
import { told } from "#components/Toasts";
import { undoable, undone } from "#components/Undo";
import { Words } from "#components/Words";
import { BlockInput } from "#domain/Blocks";
import { OrderId } from "#domain/Ids";
import { isDeletion } from "#domain/Job";
import { networkOfVisitor, writtenAs } from "#domain/Network";
import { paymentOf, StaffOrderFilter, type StaffOrderView, WithdrawnStatus } from "#domain/Orders";
import { moduleName, paymentName } from "#localization/Cells";

import { commands, outside, queries } from "../../Client.ts";
import { CustomerBeside, CustomerFront, Sticking } from "../../CustomerBar.ts";
import { History } from "../../History.ts";
import { CustomerLink, InvoiceNumber, QuoteLink, TicketLink } from "../../Links.ts";
import { NotesAbout } from "../../NotesAbout.ts";
import { OrderForm, StaffRoute } from "../../routes.ts";
import { StateBadge } from "../../States.ts";
import { taken } from "../../Taken.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf, watching, WatchRecord } from "../../Watch.ts";
import { DisputeNotice } from "../billing/Disputed.ts";
import { DecisionsOf } from "../logs/DecisionParts.ts";
import { AcceptOrder } from "./Accepting.ts";
import { LabelTag } from "./Labels.ts";
import { WithdrawalRight } from "./NotingWithdrawal.ts";
import { OrderCourse } from "./OrderCourse.ts";
import { Ending, OrderForms } from "./OrderForms.ts";
import { Checks, Items } from "./OrderParts.ts";

const group = "staffOrders";

/** Customers order at any time, and colleagues work on the same orders. */
export const refetchInterval = "30 seconds";

class GetOrder extends UiHttpApi.QueryService<GetOrder>()("staff/GetOrder", {
  ...queries,
  group,
  endpoint: "get",
  refetchInterval,
}) {}
class LookUpNames extends UiHttpApi.QueryService<LookUpNames>()("staff/LookUpNames", {
  ...outside,
  group,
  endpoint: "names",
}) {}
class ReopenOrder extends UiHttpApi.CommandService<ReopenOrder>()("staff/ReopenOrder", {
  ...commands,
  group,
  endpoint: "reopen",
}) {}
class TryAgain extends UiHttpApi.CommandService<TryAgain>()("staff/TryOrderAgain", {
  ...commands,
  group,
  endpoint: "tryAgain",
}) {}
class AssessOrder extends UiHttpApi.CommandService<AssessOrder>()("staff/AssessOrder", {
  ...commands,
  group,
  endpoint: "assess",
}) {}
class RemoveOrder extends UiHttpApi.CommandService<RemoveOrder>()("staff/RemoveOrder", {
  ...commands,
  group,
  endpoint: "remove",
}) {}
class BlockVisitor extends UiHttpApi.CommandService<BlockVisitor>()("staff/BlockVisitor", {
  ...commands,
  group: "setup",
  endpoint: "addBlock",
}) {}

/** An order, and where to go on without it. */
const Subject = Schema.Struct({ id: OrderId, onward: Schema.String });
type Subject = typeof Subject.Type;

const about = ({ id }: Pick<Subject, "id">) => ({ params: { id } });

const OrderMenu = More.make("OrderMenu", Subject, {
  ...watching(({ id }: Subject) => ({ _tag: "Order", id })),
  reopen: More.doing({ command: ReopenOrder, args: about, needs: "orders.change" }),
  remove: More.doing({
    command: RemoveOrder,
    args: about,
    needs: "orders.delete",
    backTo: ({ onward }: Subject) => onward,
  }),
});

/** What can be done about the address that an order came from. */
const VisitorMenu = More.make("VisitorMenu", BlockInput, {
  block: More.doing({
    command: BlockVisitor,
    args: (payload: BlockInput) => ({ payload }),
    needs: "settings.change",
  }),
});

/** An order of which something is told, maybe once another one is open. */
const Told = Schema.Struct({ id: OrderId, number: Schema.String });

const Message = UiSchema.TaggedEnum({
  Accepted: {},
  Began: { form: OrderForm },
  Done: { of: Told, ...Ending.fields },
  Failed: { of: Told, failure: Failure },
  /** A form that leaves the order where it is. */
  Finished: {},
  TookBack: {},
  Reopened: { of: Told },
});

/** Asks the service again that has said how likely the order is a fraud. */
const AssessButton = Action.make("AssessOrderButton", OrderId, {
  command: AssessOrder,
  needs: "orders.change",
  args: (id) => ({ params: { id } }),
}).pipe(Component.provide(AssessOrder.layer));

/** Has all of it done again that a server or a registrar did not do. */
const AgainButton = Action.make("TryOrderAgainButton", OrderId, {
  command: TryAgain,
  needs: "services.commands",
  args: (id) => ({ params: { id } }),
}).pipe(Component.provide(TryAgain.layer));

const { Order: address, Orders: list } = Router.navigable(StaffRoute);

const waitingIn = ({ waiting }: StaffOrderView) => [...waiting.services, ...waiting.domains];

const writingTo = ({ customer }: StaffOrderView) => StaffRoute.NewMail.href({ search: { customer: customer.id } });

const isWithdrawn = Schema.is(WithdrawnStatus);

/** What is told of one order takes the place of what was told of the one before. */
const toast = "order";

/** The queue with an order open in it, if there is one. */
const showing = (queue: { readonly search: StaffOrderFilter } | null, open: OrderId | null) => ({
  ...queue?.search,
  ...(open === null ? {} : { open }),
});

export const OrderWork = Html.component({
  name: "OrderWork",
  props: Schema.Struct({
    /** The order. Nothing, if the queue has none. */
    id: Schema.NullOr(OrderId),
    form: Schema.optionalKey(OrderForm),
    /** The queue that it stands beside, and what comes before and after it there. */
    queue: Schema.NullOr(
      Schema.Struct({
        search: StaffOrderFilter,
        previous: Schema.NullOr(OrderId),
        next: Schema.NullOr(OrderId),
      }),
    ),
  }),
  model: Schema.Struct({
    /** Those that are being accepted, which happens once however often somebody presses. */
    underway: Schema.Array(OrderId),
    /** What can be taken back. */
    last: Schema.NullOr(Told),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit, rights: Rights },
  queries: {
    order: { query: GetOrder, args: ({ props: { id } }) => (id === null ? undefined : { params: { id } }) },
    /** The one that comes next is there before anybody asks for it. */
    ahead: {
      query: GetOrder,
      args: ({ props: { queue } }) =>
        queue === null || queue.next === null ? undefined : { params: { id: queue.next } },
    },
    watched: { query: ListWatched, args: () => ({}) },
    /** Where its names lead is worth a look before it is accepted. */
    names: {
      query: LookUpNames,
      args: ({ props: { id }, queries: { order } }) => {
        const found = Option.getOrNull(AsyncResult.value(order));
        return id !== null && found?.id === id && found.state === "pending" ? { params: { id } } : undefined;
      },
    },
  },
})
  .make({
    init: () => ({ underway: [], last: null }),
    update: ($, message) => {
      const { model } = $;
      const { form: shown, id, queue } = $.props;
      const { rights, texts, words } = $.reads;
      const own = texts.sales.order;
      const order = Option.getOrNull(AsyncResult.value($.queries.order));
      const isWaiting = order !== null && order.id === id && order.state === "pending" && rights.may("orders.change");

      /** Shows an order of the queue. The way back leads out of the queue, and not through all that was looked at. */
      const goTo = (open: OrderId | null) => list.replace({ search: showing(queue, open) }).pipe(Command.asNoop);
      /** Opens a form in front of the order, or closes it. */
      const put = (which?: OrderForm) => {
        const form = which === undefined ? {} : { form: which };
        return (
          queue === null
            ? id === null
              ? list.push()
              : address.push({ params: { id }, search: form })
            : list.push({ search: { ...queue.search, ...(id === null ? {} : { open: id }), ...form } })
        ).pipe(Command.asNoop);
      };

      const accept = () => {
        if (!isWaiting || Array.contains(model.underway, order.id)) return model;
        const of = Struct.pick(order, ["id", "number"]);
        const begins = Array.some(waitingIn(order), ({ waitsFor }) => waitsFor === "acceptance");
        return $.set({ ...model, underway: [...model.underway, order.id] }).run(
          AcceptOrder.make({ params: { id: order.id }, payload: { services: [], domains: [] } }).pipe(
            Command.match({
              onSuccess: () => Message.Done({ of, deed: "accepted", isUndoable: !begins }),
              onFailure: (failure) => Message.Failed({ of, failure }),
            }),
          ),
        );
      };

      const without = (done: OrderId) => Array.filter(model.underway, (each) => each !== done);

      return Message.match(message, {
        Accepted: () => accept(),
        Began: ({ form }) => (isWaiting ? $.run(put(form)) : model),
        Done: ({ deed, isUndoable, of }) => {
          const said = own.told[deed](of.number);
          const next = $.set({ underway: without(of.id), last: isUndoable ? of : null }).send(
            ToastProvider,
            isUndoable ? undoable(words, toast, said) : told(said),
          );
          // Whoever has gone on meanwhile stays where they are.
          return of.id !== id || shown === undefined ? next : next.run(put());
        },
        Failed: ({ failure, of }) => {
          const why = explain(failure, words);
          return $.set({ ...model, underway: without(of.id) }).send(
            ToastProvider,
            // Beside another order it would read as if it were about that one.
            told(of.id === id ? why : words.messages.common.about(own.title(of.number), why)),
          );
        },
        Finished: () => $.run(put()),
        TookBack: () => {
          const { last } = model;
          return last === null
            ? model
            : $.set({ ...model, last: null }).run(
                ReopenOrder.make(about(last)).pipe(
                  Command.match({
                    onSuccess: () => Message.Reopened({ of: last }),
                    onFailure: (failure) => Message.Failed({ of: last, failure }),
                  }),
                ),
              );
        },
        Reopened: ({ of }) => {
          const next = $.set(model).send(ToastProvider, told(words.messages.common.undone));
          return queue === null ? next : next.run(goTo(of.id));
        },
      });
    },
    subscriptions: () => [
      undone(toast, () => Message.TookBack()),
      HtmlSubscription.shortcuts([
        { key: "a", message: Message.Accepted() },
        { key: "r", message: Message.Began({ form: "refuse" }) },
      ]),
    ],
    view: (h) => {
      const { rights, texts, visit, words } = h.reads;
      const { common } = words.messages;
      const { catalog, sales, titles } = texts;
      const { order: own, orders } = sales;
      const { form, id, queue } = h.props;
      const mayChange = rights.may("orders.change");
      const names = Option.getOrElse(AsyncResult.value(h.queries.names), Array.empty);
      const none = h.span.class("faint").children("–");

      if (id === null) return Empty(h, { text: orders.allDone });

      const { write } = texts.customers.customer;
      const at = (which?: OrderForm) => {
        const search = which === undefined ? {} : { form: which };
        return queue === null
          ? StaffRoute.Order.href({ params: { id }, search })
          : StaffRoute.Orders.href({ search: { ...queue.search, open: id, ...search } });
      };

      /** What comes of it gives money back and ends what runs. */
      const mayWithdraw = ({ status, withdrawal }: StaffOrderView) =>
        withdrawal !== null &&
        !isWithdrawn(status) &&
        mayChange &&
        visit.may("billing.refunds") &&
        visit.may("services.commands");

      const more = (order: StaffOrderView) => {
        const { domains, number, services, state, status, waiting } = order;
        return OrderMenu(h, {
          props: {
            subject: {
              id,
              onward: StaffRoute.Orders.href({ search: showing(queue, queue?.next ?? queue?.previous ?? null) }),
            },
            entries: [
              mayChange &&
                state === "pending" &&
                waiting.services.length + waiting.domains.length > 0 && {
                  label: own.choose,
                  icon: "settings",
                  href: at("accept"),
                },
              mayChange &&
                state !== "pending" &&
                !isWithdrawn(status) && { label: own.cancel, icon: "close", href: at("refuse"), isBad: true },
              mayWithdraw(order) && { label: own.withdrawal.record, icon: "undo", href: at("withdrawal") },
              mayChange && { label: own.label, icon: "coupon", href: at("label") },
              watchEntryOf(texts, h.queries.watched, id),
              // On its own page an accepted order has a button for that.
              visit.sees("NewMail") &&
                (queue !== null || state === "pending") && { label: write, icon: "mail", href: writingTo(order) },
              mayChange &&
                visit.may("billing") &&
                Array.isReadonlyArrayNonEmpty(services) && {
                  label: titles.Affiliate,
                  icon: "handshake",
                  href: at("affiliate"),
                },
              // An order that only renews or changes something is over together with its invoice.
              status !== "pending" &&
                !(isWithdrawn(status) && services.length + domains.length === 0) && {
                  name: "reopen",
                  label: own.reopen,
                  icon: "undo",
                  doubt: { question: own.reopenQuestion(number), consequence: own.reopenConsequence },
                },
              isWithdrawn(status) && {
                name: "remove",
                label: own.remove,
                icon: "delete",
                isBad: true,
                doubt: { question: own.removeQuestion(number), consequence: own.removeConsequence },
              },
            ],
          },
        });
      };

      /** The address from which it was ordered, with what can be done about it. */
      const visitor = ({ ip, number }: StaffOrderView) =>
        Option.match(Option.flatMap(Option.fromNullOr(ip), networkOfVisitor), {
          onNone: () => null,
          onSome: (network) =>
            h.div.class("row").children(
              ip,
              VisitorMenu(h, {
                props: {
                  subject: {
                    subject: { _tag: "Network", at: network, areas: ["everything"] },
                    reason: own.title(number),
                    until: null,
                  },
                  about: own.visitor.title,
                  entries: [
                    {
                      label: own.visitor.orders,
                      icon: "domain",
                      href: StaffRoute.Orders.href({ search: { network } }),
                    },
                    {
                      name: "block",
                      label: own.visitor.block,
                      icon: "lock",
                      isBad: true,
                      doubt: {
                        question: own.visitor.question(writtenAs(network)),
                        consequence: own.visitor.consequence,
                      },
                      success: own.visitor.blocked,
                    },
                  ],
                },
              }),
            ),
        });

      /** Where it comes from. */
      const source = (order: StaffOrderView) =>
        Part(
          h,
          { title: own.source },
          Facts(h, [
            [orders.placedBy, order.placedBy === null ? none : orders.placers[order.placedBy.as](order.placedBy.name)],
            [titles.Ticket, order.ticket === null ? null : TicketLink(h, visit, order.ticket)],
            [titles.Quote, order.quote === null ? null : QuoteLink(h, visit, order.quote)],
            [sales.ip, visitor(order) ?? none],
            [
              titles.Promotion,
              order.promotion === null
                ? none
                : own.promotion({
                    code: order.promotion.code,
                    taken: taken(words, catalog, [order.total.currency], order.promotion.discount),
                  }),
            ],
            [titles.Affiliate, order.affiliate === null ? none : CustomerLink(h, words, visit, order.affiliate)],
            [
              titles.TrackingLink,
              order.trackingLink === null
                ? null
                : visit.sees("TrackingLink")
                  ? h.a
                      .attr("href", StaffRoute.TrackingLink.href({ params: { id: order.trackingLink.id } }))
                      .children(order.trackingLink.name)
                  : order.trackingLink.name,
            ],
            [
              titles.Bundle,
              Array.isReadonlyArrayEmpty(order.bundles)
                ? null
                : h.div.children(
                    ...Array.map(order.bundles, (bundle) =>
                      h.div
                        .key(bundle.id)
                        .children(
                          visit.sees("Bundle")
                            ? h.a
                                .attr("href", StaffRoute.Bundle.href({ params: { id: bundle.id } }))
                                .children(words.translate(bundle.name))
                            : words.translate(bundle.name),
                        ),
                    ),
                  ),
            ],
            [words.messages.terms.title, TermsLink(h, words, order.acceptedTerms)],
            [own.label, order.label === null ? none : LabelTag(h, order.label)],
          ]),
        );

      const notesOf = ({ notes }: StaffOrderView) =>
        notes !== "" && Part(h, { title: words.messages.document.ordered.notes }, h.p.class("written").children(notes));

      /** What else is known of it, for which the queue has no room. */
      const aside = (order: StaffOrderView) =>
        [
          source(order),
          order.withdrawal !== null && WithdrawalRight(h, { props: { id: order.id } }),
          notesOf(order),
          CustomerBeside(h, { props: { customer: order.customer } }),
          NotesAbout(h, { props: { about: { _tag: "Order", id: order.id } } }),
        ] as const;

      const again = ({ failures, id: failed, retried, state }: StaffOrderView) => {
        const tasks = Array.map([...failures, ...retried], Struct.get("task"));
        const { retried: started, retriedAll } = texts.logs.failures;
        return (
          Array.isReadonlyArrayNonEmpty(tasks) &&
          AgainButton(h, {
            key: failed,
            props: {
              subject: failed,
              label: Array.every(tasks, isDeletion) ? own.deleteAgain : common.retry,
              look: state === "pending" ? "side" : "main",
              // Whether it works is not known yet.
              success: tasks.length === 1 ? started : retriedAll,
            },
          })
        );
      };

      const assessing = ({ checks, id: assessed }: StaffOrderView) =>
        checks.assessment !== null &&
        AssessButton(h, {
          key: assessed,
          props: { subject: assessed, label: sales.order.checks.assessAgain, look: "side" },
        });

      const disputed = ({ payment }: StaffOrderView) =>
        payment !== null && payment.dispute !== null && DisputeNotice(h, h.reads, payment.dispute);

      /** The forms in front of it. One for which it is too late is not there. */
      const front = (order: StaffOrderView) => {
        const isOffered =
          form !== undefined &&
          mayChange &&
          {
            accept: order.state === "pending",
            refuse: !isWithdrawn(order.status),
            withdrawal: mayWithdraw(order),
            label: true,
            affiliate: true,
          }[form];
        const titleOf = {
          accept: own.accept,
          refuse: order.state === "pending" ? own.refuse : own.cancel,
          withdrawal: own.withdrawal.record,
          label: own.label,
          affiliate: titles.Affiliate,
        };
        return CustomerFront(h, order.customer.id, {
          key: "form",
          props: { name: "form", title: isOffered ? own.about({ deed: titleOf[form], order: order.number }) : null },
          slots: {
            form: isOffered
              ? OrderForms(h, {
                  key: `${order.id} ${form}`,
                  props: { order, form, back: at() },
                  onEmit: {
                    Ended: ({ deed, isUndoable }) =>
                      Message.Done({ of: Struct.pick(order, ["id", "number"]), deed, isUndoable }),
                    Finished: () => Message.Finished(),
                  },
                })
              : null,
          },
        });
      };

      const head = (order: StaffOrderView) => ({
        state: h.span
          .class("row")
          .children(StateBadge(h, h.reads, order.state), queue !== null && LabelTag(h, order.label)),
        actions: [
          mayChange &&
            order.state === "pending" &&
            Button(h, { label: orders.deeds.accept, look: "main", onPress: Message.Accepted() })
              .key("accept")
              .attr("aria-keyshortcuts", visit.hinted("a")),
          again(order),
          mayChange &&
            order.state === "pending" &&
            LinkButton(h, { label: orders.deeds.refuse, href: at("refuse") }).attr(
              "aria-keyshortcuts",
              visit.hinted("r"),
            ),
          visit.sees("NewMail") &&
            queue === null &&
            order.state !== "pending" &&
            LinkButton(h, { label: write, href: writingTo(order) }),
          more(order),
        ],
      });

      const figures = (order: StaffOrderView) => {
        const { customer, gateway, invoice, payment, placedAt, placedOn, total } = order;
        const { naming } = words;
        const paidWith =
          payment !== null && payment.paidBy !== null
            ? paymentName(payment.paidBy, naming)
            : gateway === null
              ? null
              : moduleName(gateway, naming);
        return Figures(h, [
          [titles.Customer, CustomerLink(h, words, visit, customer)],
          // Beside the queue there is no timeline that would say when it was.
          [sales.orderedOn, queue === null ? Day(h, words, placedOn) : Moment(h, words, placedAt)],
          [titles.Invoice, invoice === null ? null : InvoiceNumber(h, words, visit, invoice)],
          [orders.payment, payment === null ? orders.payments[paymentOf(order)] : Day(h, words, payment.paidOn)],
          [common.payMethods.method, paidWith],
          [words.messages.document.total, words.format.money(total)],
        ]);
      };

      if (queue === null) {
        return LoadedPage(h, words, h.queries.order, (order) =>
          Page(h, {
            props: { title: own.title(order.number) },
            view: (page) =>
              h.div.class("as-is").children(
                Detail(
                  h,
                  {
                    ...head(order),
                    title: page.title(h.h1),
                    notices: [Sticking(h, order.customer.id), disputed(order)],
                    figures: figures(order),
                    timeline: OrderCourse(h, h.reads, order),
                    across: Items(h, h.reads, order, names),
                    aside: aside(order),
                  },
                  Checks(h, h.reads, order, assessing(order)),
                  DecisionsOf(h, { props: { kind: "Order", id: order.id } }),
                  History(h, { props: { kind: "Order", id: order.id } }),
                ),
                front(order),
              ),
          }),
        );
      }

      return Loaded(h, words, h.queries.order, (order) =>
        h.div.class("as-is").children(
          h.article.class("stack stack-l").children(
            Head(h, {
              ...head(order),
              title: h.h2(
                h.a.attr("href", StaffRoute.Order.href({ params: { id: order.id } })).children(own.title(order.number)),
              ),
            }),
            Sticking(h, order.customer.id),
            disputed(order),
            figures(order),
            Items(h, h.reads, order, names),
            order.state === "pending" && Checks(h, h.reads, order, assessing(order)),
            notesOf(order),
          ),
          front(order),
        ),
      );
    },
  })
  .pipe(
    Component.provide([
      GetOrder.layer,
      ListWatched.layer,
      WatchRecord.layer,
      LookUpNames.layer,
      ReopenOrder.layer,
      RemoveOrder.layer,
      BlockVisitor.layer,
      AcceptOrder.layer,
    ]),
  );
