/**
 * Withdraws from the contract of an order. All that has to be said is there already, as whoever is signed in is known: who
 * they are, from what they withdraw, and where the acknowledgement goes. The button that confirms it is the statement.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { blankAccount } from "#components/BankAccount";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Day, Facts, Notice, Status } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { effectsOf, isOpen, StatementFields } from "#components/Withdrawing";
import { Words } from "#components/Words";
import { type ContractPart, OrderWithdrawalView, WithdrawalStatement } from "#domain/ContractWithdrawals";
import { OrderId } from "#domain/Ids";
import { purchaseName } from "#localization/Purchases";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { ListWithdrawals } from "./Queries.ts";

class GetWithdrawal extends UiHttpApi.QueryService<GetWithdrawal>()("customer/GetWithdrawal", {
  ...queries,
  group: "orders",
  endpoint: "withdrawal",
}) {}
class Withdraw extends UiHttpApi.CommandService<Withdraw>()("customer/WithdrawFromContract", {
  ...commands,
  group: "orders",
  endpoint: "withdraw",
}) {}

const Body = Form.about("WithdrawalForm", OrderId, {
  input: WithdrawalStatement,
  command: Withdraw,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});

const Message = UiSchema.TaggedEnum({ Withdrawn: {} });
const here = Router.navigable(CustomerRoute);

/** What comes back for the parts that are chosen at the moment. */
const Returning = Html.component({
  name: "WithdrawalReturning",
  props: Schema.Struct({ id: OrderId, parts: Schema.Array(Schema.String), known: OrderWithdrawalView }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    found: {
      query: GetWithdrawal,
      args: ({ props: { id, known, parts } }) => ({
        params: { id },
        query: { parts: Array.flatMap(known.parts, (part) => (Array.contains(parts, part.id) ? [part.id] : [])) },
      }),
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { found } }) => found });

export const Withdrawal = Html.component({
  name: "Withdrawal",
  props: Schema.Struct({ route: CustomerRoute.subset(["Withdrawal"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: GetWithdrawal, args: ({ props }) => ({ params: props.route.params, query: {} }) } },
})
  .make({
    init: () => null,
    update: {
      Withdrawn: ($) =>
        $.run(here.Withdrawals.replace({}).pipe(Command.asNoop)).send(
          ToastProvider,
          told($.reads.texts.withdrawals.received),
        ),
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { titles, withdrawals: own } = texts;
      const { format, messages } = words;
      const { id } = h.props.route.params;

      const table = (parts: ReadonlyArray<ContractPart>) =>
        Table(h, words, {
          rows: parts,
          key: (part) => part.id,
          empty: { text: own.empty, add: null },
          columns: [
            {
              name: messages.document.withdrawal.subject,
              cell: ({ kind, what }) =>
                h.div(purchaseName(words, what), h.div.class("small faint").children(own.kind[kind])),
            },
            {
              name: titles.Withdrawal,
              cell: ({ standing }) => Status(h, standing === "open" ? "good" : "quiet", own.standing[standing]),
            },
            { name: own.paid, isNumber: true, cell: ({ paid }) => format.money(paid) },
            { name: own.used, isNumber: true, cell: ({ kept }) => format.money(kept) },
            { name: messages.document.withdrawal.refund, isNumber: true, cell: ({ refund }) => format.money(refund) },
          ],
        });

      return LoadedPage(h, words, h.queries.found, (found) => {
        const { email, isOver, name, order, parts, placedOn, until } = found;
        const open = Array.filter(parts, isOpen);
        const statement = (chosen: Array.NonEmptyReadonlyArray<ContractPart>) =>
          Body(h, {
            props: {
              success: null,
              subject: id,
              initial: {
                parts: Array.map(chosen, Struct.get("id")),
                account: found.refund.transfer.amount > 0 ? blankAccount : null,
              },
            },
            onEmit: { Sent: () => Message.Withdrawn() },
            view: (form) => {
              const fields = Fields.of(h, words, form);
              const { value } = form.whole;
              return Returning(h, {
                props: { id, parts: value.parts, known: found },
                view: (now) => {
                  // What was told of all of it stands until there is an answer for what is chosen.
                  const { refund } = Option.getOrElse(AsyncResult.value(now), () => found);
                  return fields.beside(
                    h.div.class("stack").children(
                      Facts(h, [
                        [own.by, name],
                        [titles.Order, order.number],
                        [own.receipt, email],
                      ]),
                      ...StatementFields(
                        h,
                        words,
                        fields,
                        { parts: fields.cell("parts"), account: fields.cell("account") },
                        chosen,
                        refund,
                      ),
                    ),
                    h.div
                      .class("stack")
                      .children(
                        Effects(h, words, effectsOf(words, refund, value.account !== null)),
                        fields.finish(own.confirm, CustomerRoute.Order.href({ params: { id } }), "main"),
                      ),
                  );
                },
              });
            },
          });

        return Page(h, {
          props: { title: messages.common.about(titles.Withdrawal, own.order(order.number)), isPrivate: true },
          view: (page) =>
            h.article.class("stack stack-l").children(
              Head(h, { title: page.title(h.h1) }),
              Figures(h, [
                [messages.document.day, Day(h, words, placedOn)],
                [own.until, until === null ? null : Day(h, words, until)],
              ]),
              table(parts),
              isOver
                ? Notice(h, "info", messages.rule.withdrawal_over)
                : Array.isReadonlyArrayNonEmpty(open)
                  ? statement(open)
                  : Notice(h, "info", own.empty),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetWithdrawal.layer, Withdraw.layer, ListWithdrawals.layer]));
