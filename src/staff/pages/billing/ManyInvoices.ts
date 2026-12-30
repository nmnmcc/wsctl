/** What staff do with several invoices of the list at once. */
import { Array, Record, Schema, Struct } from "effect";
import { Command, Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Close, Front } from "#components/Front";
import type { IconName } from "#components/Icon";
import * as More from "#components/More";
import * as Several from "#components/Several";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { addDays, isBefore } from "#domain/CalendarDate";
import { isPaying, isRemindable, PaymentAwaited } from "#domain/Hold";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { Deferral, StaffInvoiceEntry, usualDays, Withdrawal } from "#domain/Invoices";
import { Purchase } from "#domain/Purchases";
import { Refusals } from "#domain/Several";
import { addressIn } from "#domain/Site";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { Assigning } from "../planning/Assigning.ts";
import { Reminders } from "./Reminders.ts";
import { TimeField } from "./TimeField.ts";

class Resend extends UiHttpApi.CommandService<Resend>()("staff/ResendInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "resendSeveral",
}) {}
class Hold extends UiHttpApi.CommandService<Hold>()("staff/HoldInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "holdSeveral",
}) {}
class Defer extends UiHttpApi.CommandService<Defer>()("staff/DeferInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "deferSeveral",
}) {}
class Charge extends UiHttpApi.CommandService<Charge>()("staff/ChargeInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "chargeSeveral",
}) {}
class Suspend extends UiHttpApi.CommandService<Suspend>()("staff/SuspendForInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "suspendSeveral",
}) {}
class Cancel extends UiHttpApi.CommandService<Cancel>()("staff/CancelInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "cancelSeveral",
}) {}
class Merge extends UiHttpApi.CommandService<Merge>()("staff/MergeChosenInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "mergeInvoices",
}) {}

const Invoices = Schema.Array(InvoiceId);
/** The invoices, and the customer of the first of them. They are merged only if that is the one of all. */
const Subject = Schema.Struct({ invoices: Invoices, customerId: CustomerId });
type Subject = typeof Subject.Type;
const needs = "billing.change";

const Deeds = More.make("InvoicesDeeds", Subject, {
  resend: More.doing({ command: Resend, needs, args: ({ invoices }: Subject) => ({ payload: { invoices } }) }),
  charge: More.doing({ command: Charge, needs, args: ({ invoices }: Subject) => ({ payload: { invoices } }) }),
  suspend: More.doing({
    command: Suspend,
    needs: "services.commands",
    args: ({ invoices }: Subject) => ({ payload: { invoices } }),
  }),
  collect: More.doing({
    command: Hold,
    needs,
    args: ({ invoices }: Subject) => ({ payload: { invoices, hold: { _tag: "Collections" as const } } }),
  }),
  merge: More.doing({
    command: Merge,
    needs,
    args: ({ customerId, invoices }: Subject) => ({ params: { id: customerId }, payload: { invoices } }),
    leadsTo: (id) => StaffRoute.Invoice.href({ params: { id } }),
  }),
});

const DeferForm = Form.about("DeferInvoicesForm", Invoices, {
  input: Deferral,
  command: Defer,
  args: (deferral, invoices) => ({ payload: { invoices, ...deferral } }),
});
const AwaitForm = Form.about("AwaitInvoicesForm", Invoices, {
  input: PaymentAwaited,
  command: Hold,
  args: (hold, invoices) => ({ payload: { invoices, hold } }),
});
const CancelForm = Form.about("CancelInvoicesForm", Invoices, {
  input: Withdrawal,
  command: Cancel,
  args: (withdrawal, invoices) => ({ payload: { invoices, ...withdrawal } }),
});

const Refused = { refused: Refusals(Schema.String) };
const Message = UiSchema.TaggedEnum({ Done: Refused, Sent: Refused });

/** The likeliest of what can be done with them are buttons, and a menu has the rest. What fits only some is not offered. */
export const InvoicesActions = Html.component({
  name: "InvoicesActions",
  props: Schema.Struct({
    route: StaffRoute.subset(["Invoices"]),
    chosen: Schema.NonEmptyArray(StaffInvoiceEntry),
  }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
})
  .make({
    init: () => null,
    update: {
      Done: ($, { refused }) => $.send(Several.Chosen, Several.Worked({ refused })),
      Sent: ($, { refused }) =>
        $.run(Close.make({ name: "form" }).pipe(Command.asNoop)).send(Several.Chosen, Several.Worked({ refused })),
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, today } = words;
      const { save } = words.messages.common;
      const { invoice: own, many, pdf } = texts.billing;
      const { chosen, route } = h.props;
      const subject = Array.map(chosen, Struct.get("id"));
      const customerId = chosen[0].customer.id;
      const mayChange = visit.may(needs);
      const areIn = (...states: ReadonlyArray<StaffInvoiceEntry["status"]>) =>
        Array.every(chosen, ({ status }) => Array.contains(states, status));
      const areOwed = areIn("unpaid");
      const areFree = areOwed && Array.every(chosen, ({ hold }) => hold === null);
      const areWaited = areOwed && Array.every(chosen, ({ hold }) => !isPaying(hold));
      const areOverdue = areOwed && Array.every(chosen, ({ dueOn }) => isBefore(dueOn, today));
      const areForServices =
        areWaited && areOverdue && Array.every(chosen, ({ about }) => Array.some(about.first, Purchase.guards.Service));
      const areOfOne = chosen.length > 1 && Array.every(chosen, ({ customer }) => customer.id === customerId);

      const titles = {
        remind: texts.billing.reminder.title,
        defer: own.defer,
        await: own.await,
        assign: texts.overview.queue.assign,
        cancel: many.cancel,
      };
      const isPossible = {
        remind: mayChange && Array.every(chosen, ({ hold, status }) => status === "unpaid" && isRemindable(hold)),
        defer: mayChange && areOwed,
        await: mayChange && areOwed,
        // Only what is overdue waits for somebody.
        assign: mayChange && areOverdue,
        cancel: mayChange && areIn("draft", "unpaid"),
      };
      /** What they come to together, in each currency for itself. */
      const sums = format.list(
        Array.map(Record.values(Array.groupBy(chosen, ({ balance }) => balance.currency.code)), (group) =>
          format.money({
            ...group[0].balance,
            amount: Amount.sumAll(Array.map(group, ({ balance }) => balance.amount)),
          }),
        ),
      );
      const { form: asked } = route.search;
      const open = asked !== undefined && isPossible[asked] ? asked : undefined;
      const opening = (form: keyof typeof titles, icon: IconName): More.Entry | false =>
        isPossible[form] && {
          label: titles[form],
          icon,
          isBad: form === "cancel",
          href: StaffRoute.Invoices.href({ search: { ...route.search, form } }),
        };
      const entries: ReadonlyArray<More.Entry | false> = [
        opening("remind", "mail"),
        areWaited &&
          Array.every(chosen, ({ way }) => way?.method?.isEnded === false) && {
            name: "charge",
            label: texts.billing.collecting.title,
            icon: "payment",
            doubt: { question: texts.billing.collecting.submit(sums), consequence: many.chargeConsequence },
          },
        areOfOne &&
          areWaited && {
            label: texts.titles.GatherInvoices,
            icon: "link",
            href: StaffRoute.GatherInvoices.href({ params: { id: customerId }, search: { chosen: subject } }),
          },
        areForServices && {
          name: "suspend",
          label: many.suspend,
          icon: "suspend",
          doubt: { question: many.suspendQuestion(format.count(chosen.length)), consequence: many.suspendConsequence },
        },
        areIn("paid", "unpaid") && { name: "resend", label: own.resend, icon: "send" },
        opening("defer", "schedule"),
        Array.every(chosen, ({ number }) => number !== null) && {
          label: pdf,
          icon: "download",
          isFile: true,
          href: addressIn(visit.site, addresses.staffDocuments.invoices({ query: { invoices: subject } })),
        },
        opening("await", "schedule"),
        opening("assign", "customer"),
        areFree && {
          name: "collect",
          label: own.collect,
          icon: "shield",
          doubt: { question: own.collect, consequence: own.collectConsequence },
        },
        areFree && {
          name: "merge",
          label: texts.billing.merging.title,
          icon: "link",
          ...(areOfOne
            ? {
                doubt: {
                  question: many.mergeQuestion(format.number(chosen.length)),
                  consequence: texts.billing.merging.hint,
                },
              }
            : { why: many.mergeWhich }),
        },
        opening("cancel", "close"),
      ];

      const onEmit = {
        Sent: ({ result }: { readonly result: typeof Refused.refused.Type }) => Message.Sent({ refused: result }),
      };
      const back = StaffRoute.Invoices.href({ search: Struct.omit(route.search, ["form"]) });
      const form = {
        remind: () => Reminders(h, { props: { chosen, back }, onEmit: { Sent: Message.Sent } }),
        defer: () =>
          DeferForm(h, {
            props: { subject, initial: { due: addDays(today, usualDays) }, success: null },
            onEmit,
            view: (within) => {
              const fields = Fields.of(h, words, within);
              return fields.form(
                h.p(own.deferHint),
                fields.day(fields.cell("due"), { label: own.deferUntil }),
                fields.finish(save, back),
              );
            },
          }),
        await: () =>
          AwaitForm(h, {
            props: {
              subject,
              initial: { _tag: "Payment", until: addDays(today, visit.paymentWaitDays) },
              success: null,
            },
            onEmit,
            view: (within) => {
              const fields = Fields.of(h, words, within);
              return fields.form(
                h.p(own.awaitHint),
                fields.day(fields.cell("until"), { label: own.awaitUntil }),
                fields.finish(save, back),
              );
            },
          }),
        assign: () =>
          Assigning(h, {
            props: { entries: Array.map(chosen, ({ id }) => ({ kind: "Invoice" as const, id })), back },
            onEmit: { Sent: Message.Sent },
          }),
        cancel: () =>
          CancelForm(h, {
            props: { subject, initial: { time: "rebilled", reason: "" }, success: null },
            onEmit,
            view: (within) => {
              const fields = Fields.of(h, words, within);
              return fields.form(
                h.p(own.cancelConsequence),
                fields.text(fields.cell("reason"), { label: own.cancelReason }),
                TimeField(fields, texts, fields.cell("time")),
                fields.finish(many.cancel, back),
              );
            },
          }),
      };

      return h.div.class("as-is").children(
        Deeds(h, {
          props: {
            subject: { invoices: subject, customerId },
            entries: Array.filter(entries, (entry) => entry !== false),
            shown: 2,
          },
          onEmit: { Done: ({ refused }) => Message.Done({ refused }) },
        }),
        Front(h, {
          props: { name: "form", title: open === undefined ? null : titles[open] },
          slots: { form: open === undefined ? null : form[open]() },
        }),
      );
    },
  })
  .pipe(
    Component.provide([
      Resend.layer,
      Charge.layer,
      Suspend.layer,
      Hold.layer,
      Defer.layer,
      Cancel.layer,
      Merge.layer,
      Close.layer,
    ]),
  );
