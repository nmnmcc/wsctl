/** Several unpaid invoices of a customer as one: paid at once with a link, or replaced by a single invoice. */
import { Array, Option, pipe, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Action from "#components/Action";
import { Button } from "#components/Button";
import { Segments } from "#components/Control";
import { Copy, Copyable } from "#components/Copyable";
import { LinkDaysField, WrittenDays } from "#components/domain/LinkDays";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Part } from "#components/Record";
import { PatchAddress } from "#components/Searching";
import { Day, Empty, Facts, Notice } from "#components/Show";
import { InvoiceBadge } from "#components/Status";
import { Rows } from "#components/Table";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { isPaying } from "#domain/Hold";
import { CustomerId, InvoiceId } from "#domain/Ids";
import { PaymentLink, StaffPaymentLinkInput, usualDays } from "#domain/PaymentLinks";
import { purchaseName } from "#localization/Purchases";

import { commands, queries } from "../../Client.ts";
import { ChosenCustomer, customerQueries } from "../../CustomerField.ts";
import { CustomerLink, InvoiceNumber } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { unmatchedOf } from "./InvoiceState.ts";

class ListUnpaid extends UiHttpApi.QueryService<ListUnpaid>()("staff/ListPayable", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoices",
}) {}
class GetFirstCourse extends UiHttpApi.QueryService<GetFirstCourse>()("staff/GetFirstCourse", {
  ...queries,
  group: "staffBilling",
  endpoint: "invoiceCourse",
}) {}
class Gather extends UiHttpApi.CommandService<Gather>()("staff/GatherInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "gatherInvoices",
}) {}
class Merge extends UiHttpApi.CommandService<Merge>()("staff/MergeInvoices", {
  ...commands,
  group: "staffBilling",
  endpoint: "mergeInvoices",
}) {}

/** The customer, and which invoices are ticked. */
const Subject = Schema.Struct({ id: CustomerId, invoices: Schema.Array(InvoiceId) });

const LinkForm = Form.about("GatherInvoicesForm", Subject, {
  input: Schema.Struct({
    ...Struct.pick(StaffPaymentLinkInput.fields, ["isEnclosed", "recipient"]),
    days: WrittenDays,
  }),
  command: Gather,
  args: (terms, { id, invoices }) => ({ params: { id }, payload: { ...terms, invoices } }),
});

const MergeButton = Action.make("MergeInvoicesButton", Subject, {
  command: Merge,
  args: ({ id, invoices }) => ({ params: { id }, payload: { invoices } }),
});

const Made = Schema.Struct({ link: PaymentLink, recipient: Schema.NullOr(Schema.String) });

const Message = UiSchema.TaggedEnum({
  Chose: { invoices: Schema.Array(InvoiceId) },
  Turned: { way: Schema.Literals(["link", "merge"]) },
  Linked: { made: Made },
  Tried: { isCopied: Schema.Boolean },
  Merged: { id: InvoiceId },
});

const { Invoice: address } = Router.navigable(StaffRoute);

export const GatherInvoices = Html.component({
  name: "GatherInvoices",
  props: Schema.Struct({ route: StaffRoute.subset(["GatherInvoices"]) }),
  model: Schema.Struct({
    /** Nothing until a box is ticked or cleared. */
    chosen: Schema.NullOr(Schema.Array(InvoiceId)),
    made: Schema.NullOr(Made),
  }),
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    unpaid: {
      query: ListUnpaid,
      args: ({ props: { route } }) => ({ query: { customerId: route.params.id, status: "unpaid" as const } }),
    },
    // Each of them says what probably came from the customer.
    course: {
      query: GetFirstCourse,
      args: ({ queries: { unpaid } }) =>
        pipe(
          AsyncResult.value(unpaid),
          Option.flatMap(({ entries }) => Array.head(entries)),
          Option.map(({ id }) => ({ params: { id } })),
          Option.getOrUndefined,
        ),
    },
  },
})
  .make({
    init: () => ({ chosen: null, made: null }),
    update: {
      Chose: ($, { invoices }) => ({ ...$.model, chosen: invoices }),
      Turned: ($, { way }) =>
        $.run(
          PatchAddress.make({ patch: { way: way === "merge" ? way : undefined }, isStep: false }).pipe(Command.asNoop),
        ),
      // Without a recipient the link is for whoever has pressed the button.
      Linked: ($, { made }) => {
        const next = $.set({ ...$.model, made });
        return made.recipient === null
          ? next.run(Copy.make({ text: made.link.url }).pipe(Command.map((isCopied) => Message.Tried({ isCopied }))))
          : next;
      },
      // Where the browser does not let the page copy it, it stands there with a button.
      Tried: ($, { isCopied }) =>
        isCopied ? $.set($.model).send(ToastProvider, told($.reads.words.messages.common.copied)) : $.model,
      Merged: ($, { id }) => $.run(address.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h, { chosen, made }) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { document } = messages;
      const { billing, sales, titles } = texts;
      const own = billing.gathering;
      const { params, search } = h.props.route;
      const isMerged = search.way === "merge";
      const back = StaffRoute.Invoices.href({ search: { customerId: params.id } });
      const unmatched = Option.match(AsyncResult.value(h.queries.course), {
        onNone: () => null,
        onSome: (course) => course.unmatched,
      });

      return ChosenCustomer(h, {
        props: { chosen: params.id },
        view: ({ card }) =>
          LoadedPage(
            h,
            words,
            AsyncResult.all({ customer: card, unpaid: h.queries.unpaid }),
            ({ customer, unpaid: { entries } }) => {
              const wanted = chosen ?? search.chosen;
              // Money that is on its way is not asked for again, and an invoice that waits for something stays as it is.
              const isOff = ({ hold }: (typeof entries)[number]) => (isMerged ? hold !== null : isPaying(hold));
              const taken = Array.filter(
                entries,
                (one) => !isOff(one) && (wanted === undefined || Array.contains(wanted, one.id)),
              );
              const total = format.money({
                amount: Amount.sumAll(Array.map(taken, ({ balance }) => balance.amount)),
                currency: customer.currency,
              });
              const subject = { id: params.id, invoices: Array.map(taken, ({ id }) => id) };

              const link = LinkForm(h, {
                props: {
                  subject,
                  initial: { recipient: customer.email, days: `${usualDays}`, isEnclosed: visit.mailsCarryDocuments },
                },
                onEmit: {
                  Sent: ({ result, values }) => Message.Linked({ made: { link: result, recipient: values.recipient } }),
                },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const recipient = fields.cell("recipient");
                  return fields.form(
                    fields.optionalText(recipient, { label: own.recipient, type: "email" }),
                    LinkDaysField(words, own, fields, fields.cell("days")),
                    recipient.value !== null &&
                      fields.checkbox(fields.cell("isEnclosed"), { label: billing.reminder.files }),
                    recipient.value === null
                      ? fields.finish(own.copy, back)
                      : fields.finish(
                          billing.collecting.send,
                          back,
                          "main",
                          form.sends(Button(h, { label: own.copy }), recipient.set(null)),
                        ),
                  );
                },
              });
              const merging = h.div.class("stack").children(
                h.p(billing.merging.hint),
                MergeButton(h, {
                  props: { subject, label: billing.merging.submit, look: "main", isOff: taken.length < 2 },
                  onEmit: { Done: ({ result }) => Message.Merged({ id: result }) },
                }),
              );

              return Page(h, {
                props: { title: titles.GatherInvoices },
                view: (page) =>
                  h.section.class("stack").children(
                    page.title(h.h1),
                    Facts(h, [
                      [titles.Customer, CustomerLink(h, words, visit, customer)],
                      [
                        billing.invoices.unmatched,
                        unmatched === null
                          ? null
                          : h.a.attr("href", unmatchedOf(customer)).children(format.money(unmatched)),
                      ],
                    ]),
                    Array.isReadonlyArrayNonEmpty(entries)
                      ? h.div.class("parts").children(
                          Part(
                            h,
                            { title: titles.Invoices },
                            Rows(h, words, {
                              rows: entries,
                              key: ({ id }) => id,
                              choosing: {
                                chosen: taken,
                                isOff: (one) => made !== null || isOff(one),
                                name: ({ number }) => number ?? "",
                                onChosen: (rows) => Message.Chose({ invoices: Array.map(rows, ({ id }) => id) }),
                              },
                              columns: [
                                {
                                  name: titles.Invoice,
                                  cell: (invoice) =>
                                    h.div(
                                      InvoiceNumber(h, words, visit, invoice),
                                      h.div
                                        .class("faint small")
                                        .children(
                                          format.list(
                                            Array.map(invoice.about.first, (what) => purchaseName(words, what)),
                                          ),
                                        ),
                                    ),
                                },
                                { name: document.dueOn, cell: ({ dueOn }) => Day(h, words, dueOn) },
                                { name: sales.state, cell: (invoice) => InvoiceBadge(h, words, invoice) },
                                {
                                  name: document.balance,
                                  isNumber: true,
                                  cell: ({ balance }) => format.money(balance),
                                },
                              ],
                              total: [total],
                            }),
                          ),
                          Part(
                            h,
                            { title: document.method },
                            made === null &&
                              Segments(h, {
                                label: document.method,
                                name: "way",
                                value: isMerged ? "merge" : "link",
                                options: [
                                  { value: "link", label: own.link },
                                  { value: "merge", label: billing.merging.title },
                                ],
                                onPick: (way) => Message.Turned({ way }),
                              }),
                            made === null
                              ? isMerged
                                ? merging
                                : Array.isReadonlyArrayNonEmpty(taken) && link
                              : h.div
                                  .class("stack")
                                  .children(
                                    Notice(
                                      h,
                                      "good",
                                      made.recipient === null ? own.made : own.sentTo(made.recipient),
                                    ).attr("role", "status"),
                                    Copyable(h, { props: { text: made.link.url } }),
                                    Facts(h, [[document.validUntil, Day(h, words, made.link.until)]]),
                                  ),
                          ),
                        )
                      : Empty(h, { text: own.none }),
                  ),
              });
            },
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      customerQueries,
      ListUnpaid.layer,
      GetFirstCourse.layer,
      Gather.layer,
      Merge.layer,
      PatchAddress.layer,
    ]),
  );
