/**
 * What staff can do with an invoice now. One button stands out, the two that
 * its state asks for are beside it, and a menu has all others under headings.
 */
import { Array, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import type { IconName } from "#components/Icon";
import * as More from "#components/More";
import { Opening } from "#components/Opening";
import { Words } from "#components/Words";
import { Syntax } from "#domain/Electronic";
import { isRemindable, waitsUntil } from "#domain/Hold";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { StaffInvoiceView } from "#domain/Invoices";
import { isLate } from "#domain/Reference";
import { addressIn } from "#domain/Site";

import { addresses, commands } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf, watching, WatchRecord } from "../../Watch.ts";

class IssueInvoice extends UiHttpApi.CommandService<IssueInvoice>()("staff/IssueInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "issueInvoice",
}) {}
class ResendInvoice extends UiHttpApi.CommandService<ResendInvoice>()("staff/ResendInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "resendInvoice",
}) {}
class HoldInvoice extends UiHttpApi.CommandService<HoldInvoice>()("staff/HoldInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "holdInvoice",
}) {}
class ReleaseInvoice extends UiHttpApi.CommandService<ReleaseInvoice>()("staff/ReleaseInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "releaseInvoice",
}) {}
class CopyInvoice extends UiHttpApi.CommandService<CopyInvoice>()("staff/CopyInvoice", {
  ...commands,
  group: "staffBilling",
  endpoint: "copyInvoice",
}) {}
class RemoveDraft extends UiHttpApi.CommandService<RemoveDraft>()("staff/RemoveDraft", {
  ...commands,
  group: "staffBilling",
  endpoint: "removeDraft",
}) {}

const IssueButton = Action.make("IssueButton", InvoiceId, {
  command: IssueInvoice,
  args: (id) => ({ params: { id }, payload: { announce: true } }),
});

const Subject = Schema.Struct({ id: InvoiceId, customerId: CustomerId });
const about = ({ id }: typeof Subject.Type) => ({ params: { id } });

const Deeds = More.make("InvoiceDeeds", Subject, {
  ...watching(({ id }: typeof Subject.Type) => ({ _tag: "Invoice", id })),
  issueQuietly: More.doing({
    command: IssueInvoice,
    args: ({ id }: typeof Subject.Type) => ({ params: { id }, payload: { announce: false } }),
  }),
  resend: More.doing({ command: ResendInvoice, args: about }),
  collect: More.doing({
    command: HoldInvoice,
    args: ({ id }: typeof Subject.Type) => ({ params: { id }, payload: { _tag: "Collections" as const } }),
  }),
  release: More.doing({ command: ReleaseInvoice, args: about }),
  copy: More.doing({
    command: CopyInvoice,
    args: about,
    leadsTo: (id) => StaffRoute.Invoice.href({ params: { id } }),
  }),
  remove: More.doing({
    command: RemoveDraft,
    needs: "billing.delete",
    args: about,
    backTo: ({ customerId }) => StaffRoute.Invoices.href({ search: { customerId } }),
  }),
});

type FormName = NonNullable<Extract<StaffRoute, { readonly _tag: "Invoice" }>["search"]["form"]>;

export const InvoiceActions = Html.component({
  name: "InvoiceActions",
  props: Schema.Struct(
    Struct.pick(StaffInvoiceView.fields, [
      "customer",
      "dueOn",
      "einvoice",
      "hold",
      "id",
      "isProforma",
      "lines",
      "status",
      "ways",
    ]),
  ),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { watched: { query: ListWatched, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { messages, today } = words;
      const { common } = messages;
      const { collecting, corrections, invoice: own, pdf, reminder } = texts.billing;
      const { customer, dueOn, einvoice, hold, id, isProforma, lines, status, ways } = h.props;
      const { combine, correct, collect } = own.groups;
      const params = { id };
      const isDraft = status === "draft";
      const isUnpaid = status === "unpaid";
      /** What it says is final as soon as it is issued, and is corrected by other documents from then on. */
      const isFinal = !isProforma && (isUnpaid || status === "paid");

      const opening = (form: FormName, label: string, icon: IconName, group: string) =>
        ({ label, icon, group, href: StaffRoute.Invoice.href({ params, search: { form } }) }) satisfies More.Entry;

      const file: More.Entry = {
        label: pdf,
        icon: "download",
        isFile: true,
        href: addressIn(visit.site, addresses.staffDocuments.invoice({ params })),
      };
      const resending: More.Entry = {
        name: "resend",
        label: isUnpaid ? own.resend : own.receipt,
        icon: "send",
        success: own.resent,
      };
      const editing = opening("edit", common.edit, "edit", correct);
      const deferring = opening("defer", own.defer, "schedule", collect);
      const releasing: More.Entry = {
        name: "release",
        label: waitsUntil(hold) === null ? own.collectNoMore : own.awaitNoMore,
        icon: "undo",
        group: collect,
      };
      const isOverdue = isLate({ dueOn, status }, today);
      const reminding = isUnpaid && isRemindable(hold?._tag) && opening("remind", reminder.title, "mail", collect);
      const recording = opening("payment", own.enter, "payment", collect);
      const copying: More.Entry = { name: "copy", label: own.copy, icon: "copy", group: combine };

      /** What its state asks for first. */
      const first = (): ReadonlyArray<More.Entry | false> => {
        if (isDraft) return [editing, file];
        if (status === "paid") return [resending, file];
        if (!isUnpaid) return [file, copying];
        return [
          ways !== null && recording,
          hold !== null && releasing,
          isOverdue ? reminding : resending,
          hold === null && isOverdue ? deferring : file,
        ];
      };
      const changes: ReadonlyArray<More.Entry | false> = [
        isDraft && { name: "issueQuietly", label: own.issueQuietly, icon: "mail" },
        (isUnpaid || status === "paid") && resending,
        (isDraft || (isUnpaid && isProforma)) && editing,
        isFinal && opening("credit", corrections.credit, "minus", correct),
        isFinal && opening("debit", corrections.debit, "add", correct),
        isFinal && hold === null && opening("replace", own.replace, "switch", correct),
        (isDraft || isUnpaid) && { ...opening("cancel", own.cancel, "close", correct), isBad: true },
        isDraft && {
          name: "remove",
          label: own.remove,
          icon: "delete",
          group: correct,
          isBad: true,
          doubt: { question: own.remove, consequence: own.removeConsequence },
        },
        reminding,
        isUnpaid && deferring,
        (isDraft || isUnpaid) && opening("way", common.payMethods.chooseWay, "payment", collect),
        isUnpaid && hold === null && opening("await", own.await, "schedule", collect),
        isUnpaid &&
          hold === null && {
            name: "collect",
            label: own.collect,
            icon: "shield",
            group: collect,
            doubt: { question: own.collect, consequence: own.collectConsequence },
          },
        hold !== null && releasing,
        isUnpaid &&
          hold === null && {
            label: own.merge,
            icon: "link",
            group: combine,
            href: StaffRoute.GatherInvoices.href({
              params: { id: customer.id },
              search: { chosen: [id], way: "merge" },
            }),
          },
        ways !== null && {
          label: own.gather,
          icon: "link",
          group: combine,
          href: StaffRoute.GatherInvoices.href({ params: { id: customer.id }, search: { chosen: [id] } }),
        },
        isDraft && lines.length > 1 && opening("split", own.split, "copy", combine),
        copying,
      ];
      const reads: ReadonlyArray<More.Entry | false> = [
        file,
        ...Array.map(
          Syntax.literals,
          (syntax) =>
            einvoice !== null && {
              label: common.einvoice[syntax],
              icon: "download" as const,
              isFile: true,
              href: addressIn(visit.site, addresses.staffDocuments.invoiceXml({ params: { id, syntax } })),
            },
        ),
        !isDraft &&
          visit.sees("NewMail") && {
            label: texts.customers.customer.write,
            icon: "mail",
            href: StaffRoute.NewMail.href({ search: { invoice: id } }),
          },
        visit.sees("NewTicket") && {
          label: texts.titles.NewTicket,
          icon: "ticket",
          href: StaffRoute.NewTicket.href({ search: { customer: customer.id, invoice: id } }),
        },
        watchEntryOf(texts, h.queries.watched, id),
      ];
      const mayChange = visit.may("billing.change");
      const all = Array.filter(mayChange ? [...first(), ...reads, ...changes] : reads, (entry) => entry !== false);

      /** What brings the money: nobody is charged while a payment is under way, which staff can only note. */
      const paying = ways === null ? recording : opening("collect", collecting.title, "payment", collect);

      return h.div
        .class("actions")
        .children(
          isDraft && IssueButton(h, { props: { subject: id, label: own.issue, look: "main" } }),
          isUnpaid && mayChange && Opening(h, { props: { label: paying.label, look: "main", href: paying.href } }),
          Deeds(h, { props: { subject: { id, customerId: customer.id }, entries: Array.dedupe(all), shown: 2 } }),
        );
    },
  })
  .pipe(
    Component.provide([
      ListWatched.layer,
      WatchRecord.layer,
      IssueInvoice.layer,
      ResendInvoice.layer,
      HoldInvoice.layer,
      ReleaseInvoice.layer,
      CopyInvoice.layer,
      RemoveDraft.layer,
    ]),
  );
