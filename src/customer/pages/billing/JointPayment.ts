/** Several invoices that are paid at once: how much that is, how to pay it, and which they are. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { Front } from "#components/Front";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Beside, Head, Part } from "#components/Record";
import { Day, Notice } from "#components/Show";
import { HoldBadge, InvoiceBadge } from "#components/Status";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { isPaying } from "#domain/Hold";
import type { JointPaymentView } from "#domain/Invoices";
import { keyOf } from "#domain/Purchases";
import { purchasesName } from "#localization/Purchases";
import { owedOf } from "#localization/Sums";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Moves } from "./Moves.ts";
import { OutcomeNotice, outcomeOf } from "./Outcome.ts";
import { Payment } from "./Payment.ts";
import { PurchaseLinks } from "./PurchaseLinks.ts";
import { ShareForm } from "./ShareForm.ts";

class GetJointPayment extends UiHttpApi.QueryService<GetJointPayment>()("customer/GetJointPayment", {
  ...queries,
  group: "billing",
  endpoint: "jointPayment",
}) {}
/** The same while the payment is on its way. */
class AwaitJointPayment extends UiHttpApi.QueryService<AwaitJointPayment>()("customer/AwaitJointPayment", {
  ...queries,
  group: "billing",
  endpoint: "jointPayment",
  refetchInterval: (result) =>
    AsyncResult.isSuccess(result) && (result.value.ways === null || result.value.lastFailed) ? undefined : "5 seconds",
}) {}

const Message = UiSchema.TaggedEnum({ Begun: {}, Paid: {} });

const { JointPayment: address } = Router.navigable(CustomerRoute);

export const JointPayment = Html.component({
  name: "JointPayment",
  props: Schema.Struct({ route: CustomerRoute.subset(["JointPayment"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    joint: {
      query: GetJointPayment,
      args: ({ props: { route } }) => (route.search.payment === "pending" ? undefined : { params: route.params }),
    },
    awaited: {
      query: AwaitJointPayment,
      args: ({ props: { route } }) => (route.search.payment === "pending" ? { params: route.params } : undefined),
    },
  },
})
  .make({
    init: () => null,
    update: {
      Begun: ($) =>
        $.run(address.replace({ params: $.props.route.params, search: { payment: "pending" } }).pipe(Command.asNoop)),
      Paid: ($) => $.run(address.replace({ params: $.props.route.params }).pipe(Command.asNoop)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format } = words;
      const { document, vocabulary } = words.messages;
      const { invoice, invoices: list, joint: own, owed, share } = texts.billing;
      const { params, search } = h.props.route;
      const { payment } = search;

      /** What became of the last attempt, or why nothing is to be paid any more. */
      const notice = ({ invoices, lastFailed, ways }: JointPaymentView) => {
        if (ways !== null) {
          const outcome = outcomeOf(payment, { lastFailed });
          return (
            outcome !== null && OutcomeNotice(h, texts, { outcome, again: CustomerRoute.JointPayment.href({ params }) })
          );
        }
        if (Array.some(invoices, ({ hold }) => isPaying(hold))) {
          return Notice(h, "info", invoice.awaited);
        }
        return Array.every(invoices, ({ status }) => status === "paid")
          ? Notice(h, "good", own.paid)
          : Notice(h, "info", own.over);
      };

      return LoadedPage(h, words, payment === "pending" ? h.queries.awaited : h.queries.joint, (joint) => {
        const { awaited, balance, fromCredit, id, invoices, payments, receipt, stakes, ways } = joint;
        // Whoever waits for a payment shall not pay twice without meaning to.
        const isOpen = ways !== null && outcomeOf(payment, joint) !== "pending";
        const unpaid = Array.filter(invoices, ({ status }) => status === "unpaid");
        const Invoices = Part(
          h,
          { title: texts.titles.Invoices },
          Table(h, words, {
            rows: invoices,
            key: (one) => one.id,
            empty: { add: null },
            columns: [
              {
                name: list.invoice,
                cell: ({ id: billed, number }) =>
                  h.a.attr("href", CustomerRoute.Invoice.href({ params: { id: billed } })).children(number),
              },
              { name: owed.contents, cell: ({ about }) => purchasesName(words, about) },
              {
                name: list.status,
                cell: ({ hold, status }) =>
                  hold === null ? InvoiceBadge(h, words, status) : HoldBadge(h, words, hold),
              },
              { name: document.dueOn, cell: ({ dueOn }) => Day(h, words, dueOn) },
              { name: document.balance, cell: ({ balance: left }) => format.money(left), isNumber: true },
            ],
            sums: owedOf(joint, words),
          }),
        );
        const Stakes =
          Array.isReadonlyArrayNonEmpty(stakes) &&
          Part(
            h,
            { title: texts.titles.Products },
            Table(h, words, {
              rows: stakes,
              key: ({ what }) => keyOf(what),
              empty: { add: null },
              columns: [
                {
                  name: texts.titles.Product,
                  isBeside: true,
                  cell: ({ what }) => PurchaseLinks(h, words, visit.session, { first: [what], count: 1 }),
                },
                { name: own.unpaid, cell: ({ next }) => next !== null && vocabulary.pursuitStep[next.step] },
                { name: document.day, cell: ({ next }) => next !== null && Day(h, words, next.on) },
                {
                  name: texts.renewals.form.until,
                  cell: ({ until }) => until !== null && Day(h, words, until),
                },
              ],
            }),
          );
        const hold = Option.getOrNull(Array.findFirst(invoices, (one) => isPaying(one.hold)))?.hold ?? null;
        const Paid = Moves(h, words, visit.site, texts, { awaited, balance, charge: null, fromCredit, hold, payments });
        return Page(h, {
          props: { title: texts.titles.JointPayment },
          view: (page) =>
            h.section.class("stack stack-l").children(
              Head(h, {
                title: page.title(h.h1),
                actions: [
                  hold === "Transfer" &&
                    awaited !== null &&
                    awaited.gateway !== null &&
                    LinkButton(h, {
                      label: invoice.transfer.details,
                      href: CustomerRoute.BankTransfer.href({ params: { id, gateway: awaited.gateway } }),
                    }),
                  isOpen &&
                    LinkButton(h, {
                      label: share.title,
                      icon: "link",
                      href: CustomerRoute.JointPayment.href({ params, search: { form: "share" } }),
                    }),
                ],
              }),
              h.div.attr("role", "status").children(notice(joint)),
              Front(h, {
                props: { title: isOpen && search.form === "share" ? share.title : null, name: "form" },
                slots: {
                  form:
                    Array.isReadonlyArrayNonEmpty(unpaid) &&
                    ShareForm(h, {
                      props: {
                        invoices: Array.map(unpaid, ({ id: billed, number }) => ({ id: billed, number: number ?? "" })),
                        balance,
                        back: CustomerRoute.JointPayment.href({ params }),
                      },
                    }),
                },
              }),
              !isOpen
                ? h.div.class("stack stack-l").children(Invoices, Stakes, Paid)
                : Beside(
                    h,
                    [Invoices, Stakes, Paid],
                    h.div.class("card").children(
                      Payment(h, {
                        props: { id, about: document.total, balance, ways, receipt, charge: null, back: null },
                        onEmit: { Begun: () => Message.Begun(), Done: () => Message.Paid() },
                      }),
                    ),
                  ),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetJointPayment.layer, AwaitJointPayment.layer]));
