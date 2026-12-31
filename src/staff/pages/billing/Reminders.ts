/** The form with which staff remind customers of invoices: one mail for each of them, and what comes of it. */
import { Array, Option, Order, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { Reminder } from "#domain/Debtors";
import { type CustomerId, InvoiceId } from "#domain/Ids";
import { StaffInvoiceEntry } from "#domain/Invoices";
import { Refusals } from "#domain/Several";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class Remind extends UiHttpApi.CommandService<Remind>()("staff/Remind", {
  ...commands,
  group: "staffBilling",
  endpoint: "remind",
}) {}
class ForeseeReminders extends UiHttpApi.QueryService<ForeseeReminders>()("staff/ForeseeReminders", {
  ...queries,
  group: "staffBilling",
  endpoint: "foreseeReminders",
}) {}

const Asked = Schema.Struct({ invoices: Schema.Array(InvoiceId), ...Reminder.fields });

const ReminderForm = Form.about("ReminderForm", Schema.Array(InvoiceId), {
  input: Reminder,
  command: Remind,
  args: (reminder, invoices) => ({ payload: { invoices, ...reminder } }),
});

class ListReminderTemplates extends UiHttpApi.QueryService<ListReminderTemplates>()("staff/ListReminderTemplates", {
  ...queries,
  group: "staffBilling",
  endpoint: "reminderTemplates",
}) {}

/** Whom the reminders would reach, and what would come of them. */
const Foreseen = Html.component({
  name: "RemindersForeseen",
  props: Schema.Struct({ asked: Schema.NullOr(Asked) }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    found: {
      query: ForeseeReminders,
      args: ({ props: { asked } }) => (asked === null ? undefined : { payload: asked }),
      debounce: "400 millis",
    },
  },
}).make({
  init: () => null,
  update: ($) => $.model,
  parts: ({ queries: { found } }) => ({ found }),
});

/** What the form says of each invoice. */
const Reminded = Schema.Struct(Struct.pick(StaffInvoiceEntry.fields, ["balance", "customer", "id", "number"]));

const read = Schema.decodeOption(Reminder);

const Refused = { refused: Refusals(Schema.String) };
const Message = UiSchema.TaggedEnum({ Sent: Refused });

export const Reminders = Html.component({
  name: "Reminders",
  props: Schema.Struct({ chosen: Schema.NonEmptyArray(Reminded), back: Schema.String }),
  model: Schema.Null,
  message: Message,
  events: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { templates: { query: ListReminderTemplates, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($, sent) => $.set(null).emit(sent),
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { reminder: own } = texts.billing;
      const { back, chosen } = h.props;
      const invoices = Array.map(chosen, Struct.get("id"));
      const mails = Array.groupWith(
        Array.sortWith(chosen, ({ customer }) => customer.id, Order.String),
        (one, other) => one.customer.id === other.customer.id,
      );
      return ReminderForm(h, {
        props: {
          subject: invoices,
          initial: { until: null, hasLink: true, isEnclosed: visit.mailsCarryDocuments, templateId: null },
          success: null,
        },
        onEmit: { Sent: ({ result }) => Message.Sent({ refused: result }) },
        view: (within) => {
          const fields = Fields.of(h, words, within);
          const draft = Option.getOrNull(read(within.whole.value));
          const templates = Option.getOrElse(AsyncResult.value(h.queries.templates), () => []);
          return Foreseen(h, {
            props: { asked: draft === null ? null : { invoices, ...draft } },
            view: ({ found }) => {
              const readers = Option.match(AsyncResult.value(found), {
                onNone: () => [],
                onSome: (all) => all.readers,
              });
              const addressesOf = (id: CustomerId) =>
                Array.flatMap(readers, ({ addresses, customerId }) => (customerId === id ? addresses : []));
              return fields.form(
                Table(h, words, {
                  rows: mails,
                  key: ([{ customer }]) => customer.id,
                  columns: [
                    {
                      name: own.to,
                      cell: ([{ customer }]) =>
                        h.div(
                          customer.name,
                          ...Array.map(addressesOf(customer.id), (address) =>
                            h.div.key(address).class("faint small").children(address),
                          ),
                        ),
                    },
                    {
                      name: texts.titles.Invoices,
                      cell: (all) => words.format.list(Array.map(all, ({ number }) => number ?? "")),
                    },
                    {
                      name: words.messages.document.balance,
                      isNumber: true,
                      cell: (all) =>
                        words.format.money({
                          amount: Amount.sumAll(Array.map(all, ({ balance }) => balance.amount)),
                          currency: all[0].balance.currency,
                        }),
                    },
                  ],
                }),
                h.div.class("columns columns-s").children(
                  Array.isReadonlyArrayNonEmpty(templates) &&
                    fields.optionalSelect(fields.cell("templateId"), {
                      label: texts.customers.mailing.template,
                      none: texts.templates.title.PaymentReminder,
                      options: Array.map(templates, ({ id, name }) => ({ value: id, label: name })),
                    }),
                  fields.optionalDay(fields.cell("until"), { label: own.until, hint: own.untilHint }),
                ),
                fields.checkbox(fields.cell("hasLink"), { label: own.link }),
                fields.checkbox(fields.cell("isEnclosed"), { label: own.files }),
                h.div.attr("role", "status").children(
                  Consequences(
                    h,
                    words,
                    texts,
                    AsyncResult.map(found, ({ consequences }) => consequences),
                  ),
                ),
                fields.finish(own.send(words.format.count(mails.length)), back),
              );
            },
          });
        },
      });
    },
  })
  .pipe(Component.provide([Remind.layer, ForeseeReminders.layer, ListReminderTemplates.layer]));
