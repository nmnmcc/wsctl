/** The right of a private customer to withdraw from an order, and the form that writes down a withdrawal sent by letter. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { blankAccount } from "#components/BankAccount";
import { Effects } from "#components/Effects";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Day, Empty, Facts, Moment } from "#components/Show";
import { effectsOf, isOpen, StatementFields } from "#components/Withdrawing";
import { Words } from "#components/Words";
import * as CalendarDate from "#domain/CalendarDate";
import { NotedStatement, OrderWithdrawalView } from "#domain/ContractWithdrawals";
import { OrderId } from "#domain/Ids";

import { commands, queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { mailTo } from "./EndingService.ts";

class GetWithdrawal extends UiHttpApi.QueryService<GetWithdrawal>()("staff/GetWithdrawal", {
  ...queries,
  group: "staffOrders",
  endpoint: "withdrawal",
}) {}
class NoteWithdrawal extends UiHttpApi.CommandService<NoteWithdrawal>()("staff/NoteWithdrawal", {
  ...commands,
  group: "staffOrders",
  endpoint: "noteWithdrawal",
}) {}

const Body = Form.about("NoteWithdrawalForm", OrderId, {
  input: NotedStatement,
  command: NoteWithdrawal,
  args: (payload, id) => ({ params: { id }, payload }),
  isOnceOnly: true,
});

/** What goes back for what is chosen, on the day that is chosen. */
const Foreseen = Html.component({
  name: "ForeseenWithdrawal",
  props: Schema.Struct({
    id: OrderId,
    parts: Schema.Array(Schema.String),
    informedOn: Schema.String,
    known: OrderWithdrawalView,
  }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    found: {
      query: GetWithdrawal,
      args: ({ props: { id, informedOn, known, parts } }) => ({
        params: { id },
        query: {
          parts: Array.flatMap(known.parts, (part) => (Array.contains(parts, part.id) ? [part.id] : [])),
          ...Option.match(Schema.decodeOption(CalendarDate.CalendarDate)(informedOn), {
            onNone: () => ({}),
            onSome: (day) => ({ informedOn: day }),
          }),
        },
      }),
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { found } }) => found });

const Events = UiSchema.TaggedEnum({ Noted: {} });

export const NotingWithdrawal = Html.component({
  name: "NotingWithdrawal",
  props: Schema.Struct({
    id: OrderId,
    /** Where the order is without the form. */
    back: Schema.String,
  }),
  model: Schema.Null,
  message: UiSchema.TaggedEnum({ Sent: {} }),
  events: Events,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: GetWithdrawal, args: ({ props: { id } }) => ({ params: { id }, query: {} }) } },
})
  .make({
    init: () => null,
    update: { Sent: ($) => $.emit(Events.Noted()) },
    view: (h) => {
      const { texts, words } = h.reads;
      const { withdrawal: own } = texts.sales.order;
      const { back, id } = h.props;
      return Loaded(h, words, h.queries.found, (found) => {
        const open = Array.filter(found.parts, isOpen);
        if (!Array.isReadonlyArrayNonEmpty(open)) return Empty(h, { text: words.messages.rule.contract_part_not_open });
        return Body(h, {
          props: {
            subject: id,
            initial: {
              informedOn: words.today,
              parts: Array.map(open, Struct.get("id")),
              account: found.refund.transfer.amount > 0 ? blankAccount : null,
            },
          },
          onEmit: { Sent: () => ({ _tag: "Sent" as const }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { account, informedOn, parts } = form.whole.value;
            return Foreseen(h, {
              props: { id, parts, informedOn, known: found },
              view: (now) => {
                const { email, refund } = Option.getOrElse(AsyncResult.value(now), () => found);
                return fields.form(
                  fields.day(fields.cell("informedOn"), { label: own.informedOn }),
                  ...StatementFields(
                    h,
                    words,
                    fields,
                    { parts: fields.cell("parts"), account: fields.cell("account") },
                    open,
                    refund,
                  ),
                  Effects(h, words, [
                    ...effectsOf(words, refund, account !== null),
                    mailTo(words, texts.frame.consequences.mails, [email]),
                  ]),
                  fields.finish(own.record, back, "bad"),
                );
              },
            });
          },
        });
      });
    },
  })
  .pipe(Component.provide([GetWithdrawal.layer, NoteWithdrawal.layer]));

/** Until when the customer can withdraw from the order, and what they have withdrawn from. */
export const WithdrawalRight = Html.component({
  name: "WithdrawalRight",
  props: Schema.Struct({ id: OrderId }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: { found: { query: GetWithdrawal, args: ({ props: { id } }) => ({ params: { id }, query: {} }) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { withdrawal: own } = texts.sales.order;
      return Loaded(h, words, h.queries.found, ({ begins, isOver, made, until }) =>
        Part(
          h,
          { title: own.title },
          Facts(h, [
            [own.until, until === null ? null : isOver ? own.over : Day(h, words, until)],
            [own.begins, own.beginnings[begins]],
            ...Array.flatMap(made, ({ madeAt, parts, refund }) => [
              [messages.document.withdrawal.subject, format.list(parts)] as const,
              [messages.document.day, Moment(h, words, madeAt)] as const,
              [messages.document.withdrawal.refund, format.money(refund)] as const,
            ]),
          ]),
        ),
      );
    },
  })
  .pipe(Component.provide(GetWithdrawal.layer));
