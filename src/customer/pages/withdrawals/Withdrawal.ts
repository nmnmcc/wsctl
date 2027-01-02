/**
 * Withdraws from the contract of an order. All that has to be said is there already, as whoever is signed in is known: who
 * they are, from what they withdraw, and where the acknowledgement goes. The button that confirms it is the statement.
 */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Figures, Head } from "#components/Record";
import { Day, Facts, Notice, Status } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { effectsOf, isOpen, PartsField } from "#components/Withdrawing";
import { Words } from "#components/Words";
import { type CustomerNeed, mayAccess } from "#domain/Access";
import { type ContractPart, OrderWithdrawalView, WithdrawalStatement } from "#domain/ContractWithdrawals";
import { OrderId } from "#domain/Ids";
import { purchaseName } from "#localization/Purchases";

import { commands, queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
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

const Message = UiSchema.TaggedEnum({
  /** Of what was paid with a transfer, nobody here knows to which account it is to go. */
  Withdrawn: { isAccountWanted: Schema.Boolean },
});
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
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { found: { query: GetWithdrawal, args: ({ props }) => ({ params: props.route.params, query: {} }) } },
})
  .make({
    init: () => null,
    update: {
      Withdrawn: ($, { isAccountWanted }) =>
        $.run(
          (isAccountWanted ? here.Credit.replace({ search: { form: "payout" } }) : here.Withdrawals.replace({})).pipe(
            Command.asNoop,
          ),
        ).send(ToastProvider, told($.reads.texts.withdrawals.received)),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { titles, withdrawals: own } = texts;
      const { format, messages } = words;
      const { id } = h.props.route.params;
      const may = (need: CustomerNeed) => visit.session !== null && mayAccess(visit.session, need);
      const { forbidden } = messages.denial;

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
            ...(Array.some(parts, ({ setup }) => setup.amount > 0)
              ? [{ name: own.setup, isNumber: true, cell: ({ setup }: ContractPart) => format.money(setup) }]
              : []),
            { name: own.used, isNumber: true, cell: ({ used }) => format.money(used) },
            { name: messages.document.withdrawal.refund, isNumber: true, cell: ({ refund }) => format.money(refund) },
          ],
        });

      return LoadedPage(h, words, h.queries.found, (found) => {
        const { email, isOver, name, order, parts, placedOn, until } = found;
        const open = Array.filter(parts, isOpen);
        // Whoever may order something may not end it for that, unless they could do so without this right.
        const theirs = Array.filter(open, ({ needs }) => needs === null || may(needs));
        const statement = (chosen: Array.NonEmptyReadonlyArray<ContractPart>) =>
          Body(h, {
            props: {
              success: null,
              subject: id,
              initial: { parts: Array.map(chosen, Struct.get("id")) },
            },
            onEmit: {
              Sent: ({ result }) =>
                Message.Withdrawn({ isAccountWanted: result.transfer.amount > 0 && may("billing") }),
            },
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
                      PartsField(words, fields, fields.cell("parts"), chosen),
                    ),
                    h.div
                      .class("stack")
                      .children(
                        Effects(h, words, effectsOf(words, refund)),
                        refund.transfer.amount > 0 &&
                          may("billing") &&
                          h.p.class("faint small").children(messages.document.withdrawal.toBankLater),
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
                : !may("self")
                  ? Notice(h, "info", forbidden.in_person)
                  : Array.isReadonlyArrayNonEmpty(theirs)
                    ? statement(theirs)
                    : Notice(h, "info", Array.isReadonlyArrayEmpty(open) ? own.empty : forbidden.permission),
            ),
        });
      });
    },
  })
  .pipe(Component.provide([GetWithdrawal.layer, Withdraw.layer, ListWithdrawals.layer]));
