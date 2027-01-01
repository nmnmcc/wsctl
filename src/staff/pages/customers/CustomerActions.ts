/** What can be done for a customer: an order at once, acting for them beside it, and everything else in one menu. */
import { Schema } from "effect";
import { Component } from "effect/ui";
import { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import * as More from "#components/More";
import { Words } from "#components/Words";
import { CustomerView } from "#domain/Accounts";
import { CustomerId, UserId } from "#domain/Ids";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListWatched, watchEntryOf, watching, WatchRecord } from "../../Watch.ts";
import { resetting, SendReset } from "./Reset.ts";
import { MarkCustomer, ReturnButton } from "./Standing.ts";

const Subject = Schema.Struct({ id: CustomerId, ownerId: UserId });
type Subject = typeof Subject.Type;

const CustomerMenu = More.make("CustomerMenu", Subject, {
  ...watching(({ id }: Subject) => ({ _tag: "Customer", id })),
  reset: More.doing({ ...resetting, args: ({ ownerId }: Subject) => resetting.args(ownerId) }),
  deactivate: More.doing({
    command: MarkCustomer,
    args: ({ id }: Subject) => ({ params: { id }, payload: { status: "inactive" as const } }),
  }),
});

export const CustomerActions = Html.component({
  name: "CustomerActions",
  props: CustomerView.mapFields(({ id, owner, status }) => ({
    id,
    owner,
    status,
    /** Whether an order is what people come to the page for. The other pages have a button for what they are about. */
    isMain: Schema.Boolean,
  })),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { watched: { query: ListWatched, args: () => ({}) } },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit } = h.reads;
      const { id, isMain, owner, status } = h.props;
      const look = isMain ? "main" : "side";
      const { billing, titles } = texts;
      const { access, call, credit, customer: own, data, erase, merge, state, statement } = texts.customers;
      const { account, bill, sell, support } = own.groups;
      const params = { id };
      const search = { customer: id };
      const isOpen = status !== "closed";

      const page = (entry: Extract<More.Entry, { readonly href: string }>) =>
        isOpen && visit.opens(entry.href) && entry;
      const bills = isOpen && visit.may("billing.change");
      const ends = visit.may("customers.delete");
      const canAct = isOpen && visit.may("customers.act");

      const watched = watchEntryOf(texts, h.queries.watched, id);
      const writing = page({ href: StaffRoute.NewMail.href({ search }), label: own.write, icon: "mail" });
      const entries: ReadonlyArray<More.Entry | false> = [
        writing,
        canAct && {
          href: StaffRoute.Customer.href({ params, search: { form: "look" } }),
          label: own.act,
          icon: "switch",
          group: account,
        },
        page({
          href: StaffRoute.NewService.href({ params }),
          label: titles.NewService,
          icon: "server",
          group: sell,
        }),
        page({
          href: StaffRoute.NewDomain.href({ params }),
          label: titles.NewDomain,
          icon: "domain",
          group: sell,
        }),
        page({
          href: StaffRoute.NewQuote.href({ search }),
          label: titles.NewQuote,
          icon: "file",
          group: sell,
        }),
        page({
          href: StaffRoute.NewInvoice.href({ search }),
          label: titles.NewInvoice,
          icon: "invoice",
          group: bill,
        }),
        page({
          href: StaffRoute.NewBillable.href({ params }),
          label: titles.NewBillable,
          icon: "add",
          group: bill,
        }),
        page({
          href: StaffRoute.NewWork.href({ params }),
          label: titles.NewWork,
          icon: "calendar",
          group: bill,
        }),
        page({
          href: StaffRoute.NewTransaction.href({ params }),
          label: titles.NewTransaction,
          icon: "payment",
          group: bill,
        }),
        bills && {
          href: StaffRoute.Customer.href({ params, search: { form: "due" } }),
          label: billing.ahead.due,
          icon: "calendar",
          group: bill,
        },
        bills && {
          href: StaffRoute.CustomerBilling.href({ params, search: { form: "credit" } }),
          label: credit.change,
          icon: "payment",
          group: bill,
        },
        page({
          href: StaffRoute.CustomerBilling.href({ params }),
          label: statement.open,
          icon: "send",
          group: bill,
        }),
        page({
          href: StaffRoute.NewTicket.href({ search }),
          label: titles.NewTicket,
          icon: "ticket",
          group: support,
        }),
        page({
          href: StaffRoute.NewProject.href({ search }),
          label: titles.NewProject,
          icon: "board",
          group: support,
        }),
        visit.may("customers.access") && {
          href: StaffRoute.Customer.href({ params, search: { form: "call" } }),
          label: call.open,
          icon: "phone",
          group: support,
        },
        isOpen &&
          visit.may(resetting.needs) && {
            name: "reset",
            label: access.sendReset,
            icon: "key",
            group: support,
            success: access.resetSent,
          },
        {
          href: StaffRoute.Queue.href({ search: { edit: "new", of: "Customer", about: id } }),
          label: titles.NewTodo,
          icon: "check",
          group: support,
        },
        {
          href: StaffRoute.Notes.href({ search: { edit: "new", of: "Customer", about: id } }),
          label: titles.NewNote,
          icon: "note",
          group: support,
        },
        watched !== false && { ...watched, group: support },
        status === "active" && { name: "deactivate", label: state.deactivate, icon: "suspend", group: account },
        ends &&
          visit.may("customers.access") && {
            href: StaffRoute.MergeCustomers.href({ params }),
            label: merge.open,
            icon: "link",
            group: account,
          },
        page({
          href: StaffRoute.EndCustomer.href({ params }),
          label: state.close,
          icon: "lock",
          isBad: true,
          group: account,
        }),
        ends &&
          !isOpen && {
            href: StaffRoute.Customer.href({ params, search: { form: "erasing" } }),
            label: erase.day,
            icon: "calendar",
            group: account,
          },
        // Nothing of whoever is still a customer is erased.
        ends &&
          !isOpen && {
            href: StaffRoute.Customer.href({ params, search: { form: "erase" } }),
            label: erase.open,
            icon: "delete",
            isBad: true,
            group: account,
          },
      ];

      return h.div.class("actions").children(
        isOpen &&
          visit.sees("NewOrder") &&
          LinkButton(h, {
            label: titles.NewOrder,
            href: StaffRoute.NewOrder.href({ search: { customer: params.id } }),
            look,
          }),
        !isOpen && ReturnButton(h, { props: { subject: id, label: state.open, look } }),
        !isOpen &&
          visit.may("customers.close") &&
          LinkButton(h, {
            label: data.title,
            href: StaffRoute.CustomerProfile.href({ params, search: { form: "data" } }),
          }),
        CustomerMenu(h, { props: { subject: { id, ownerId: owner.id }, entries, shown: writing === false ? 0 : 1 } }),
      );
    },
  })
  .pipe(Component.provide([ListWatched.layer, WatchRecord.layer, MarkCustomer.layer, SendReset.layer]));
