/** An order that staff place for a customer, such as on the phone, with what it comes to while they write it. */
import { Array, Option, pipe, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { WayField } from "#components/PayMethods";
import { registrantOf } from "#components/Registrant";
import { RegistrantFields } from "#components/Registrant";
import { Facts } from "#components/Show";
import type { Submission } from "#components/Submission";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import type { CustomerCard } from "#domain/Accounts";
import { CustomerId, OrderId, TicketId } from "#domain/Ids";
import { endonyms } from "#domain/Language";
import { hasEnded } from "#domain/Payments";
import { type Assortment, Sold } from "#domain/Selling";
import { refusalText } from "#localization/Refusals";

import { commands } from "../../Client.ts";
import { ChosenCustomer, customerQueries } from "../../CustomerField.ts";
import { CustomerLink, TicketLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetTicket } from "../support/Ticket.ts";
import { GetAssortment } from "./Assortment.ts";
import { lacksDomain, OrderInput, saleOf, soFar, type Written } from "./OrderInput.ts";
import { OrderSum, Quoted, QuoteOrder } from "./OrderSum.ts";
import {
  AddProduct,
  blankDomain,
  GetChoosable,
  ProductFields,
  productName,
  ReductionFields,
  SoldDomainFields,
} from "./SoldFields.ts";

class Sell extends UiHttpApi.CommandService<Sell>()("staff/Sell", {
  ...commands,
  group: "selling",
  endpoint: "placeOrder",
}) {}

const Subject = Schema.Struct({ customerId: CustomerId, ticketId: Schema.optionalKey(TicketId) });

const OrderForm = Form.about("NewOrderForm", Subject, {
  input: OrderInput,
  command: Sell,
  args: (input, { customerId, ...asked }) => ({
    params: { id: customerId },
    payload: { ...saleOf(input), ...asked },
  }),
});

const noTicket = AsyncResult.success(null);

const Message = UiSchema.TaggedEnum({ Ordered: { id: OrderId, refusal: Sold.fields.refusal } });

type Billed = Written["invoicing"];

/** What is chosen, by one name for each. No payment method is called like the others. */
const nameOf = (invoicing: Billed): string => (invoicing._tag === "Charged" ? invoicing.payMethodId : invoicing._tag);
const namedBy = (name: string): Billed =>
  name === "Sent" || name === "Silent" || name === "None" ? { _tag: name } : { _tag: "Charged", payMethodId: name };

const { Order: address } = Router.navigable(StaffRoute);

export const NewOrder = Html.component({
  name: "NewOrder",
  props: Schema.Struct({ route: StaffRoute.subset(["NewOrder"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    assortment: { query: GetAssortment, args: ({ props: { route } }) => ({ params: route.params }) },
    ticket: {
      query: GetTicket,
      args: ({ props: { route } }) =>
        route.search.ticket === undefined ? undefined : { params: { id: route.search.ticket } },
    },
  },
})
  .make({
    init: () => null,
    update: {
      Ordered: ($, { id, refusal }) => {
        const { texts, words } = $.reads;
        const next = $.run(address.push({ params: { id } }).pipe(Command.asNoop));
        return refusal === null
          ? next
          : next.send(ToastProvider, told(texts.sales.sell.unpaid(refusalText(refusal, words.messages))));
      },
    },
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { sales, titles } = texts;
      const own = sales.sell;
      const { params, search } = h.props.route;
      const { id } = params;
      const { ticket: ticketId } = search;

      const ordering = (
        { contact, currency, extensions, payMethods, products }: Assortment,
        customer: CustomerCard,
      ) => {
        const scene = { id, words, texts, currency, extensions };
        const initial: Written = {
          products: [],
          domains: [],
          reduction: null,
          registrant: null,
          gateway: null,
          notes: "",
          isAccepted: true,
          isConfirmed: true,
          beginsAtOnce: false,
          invoicing: { _tag: "Sent" },
        };
        const isUnnamed = lacksDomain(products);
        /** The names of what has no price yet, as it is not filled in. */
        const openIn = ({ isReductionOpen, openItems, openNames }: ReturnType<typeof soFar>) => [
          ...Array.map(openItems, ({ productId }) =>
            pipe(
              Array.findFirst(products, ({ id: each }) => each === productId),
              Option.match({ onNone: () => titles.Product, onSome: (product) => productName(words, texts, product) }),
            ),
          ),
          ...Array.map(openNames, (name) => (name === "" ? titles.Domain : name)),
          ...(isReductionOpen ? [texts.catalog.promotions.discount] : []),
        ];

        const summary = (written: Written, submission: Submission) => {
          const read = soFar(written);
          const { cart } = read;
          return Quoted(h, {
            props: { id, cart },
            view: (quoted) =>
              OrderSum(h, words, texts, {
                isUnnamed: (place) => Option.exists(Array.get(cart?.products ?? [], place), isUnnamed),
                note:
                  written.invoicing._tag === "None" || customer.language === words.language
                    ? null
                    : own.written(endonyms[customer.language]),
                open: openIn(read),
                // What was filled in before has a price that nobody asks for any more.
                quoted: cart === null ? null : quoted,
                submission,
              }),
          });
        };
        return OrderForm(h, {
          props: { subject: { customerId: id, ...(ticketId === undefined ? {} : { ticketId }) }, initial },
          onEmit: { Sent: ({ result: { id: made, refusal } }) => Message.Ordered({ id: made, refusal }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { value: whole } = form.whole;
            const registrant = fields.cell("registrant");
            const domains: Form.Cell<Written["domains"], Written> = {
              ...fields.cell("domains"),
              // Domains are registered for somebody, who is most likely the customer.
              set: (next) => ({
                ...whole,
                domains: next,
                registrant: Array.isReadonlyArrayEmpty(next)
                  ? null
                  : (whole.registrant ?? registrantOf(contact, visit.site.companyCountry)),
              }),
            };
            const chosen = fields.cell("products");
            const invoicing = fields.cell("invoicing");
            // An order has a product or a domain. As long as it has neither, both are asked for.
            const isEmpty = Array.isReadonlyArrayEmpty(whole.products) && Array.isReadonlyArrayEmpty(whole.domains);
            const parts = [
              Array.isReadonlyArrayNonEmpty(products) &&
                fields.added(
                  chosen,
                  {
                    label: titles.Products,
                    isDemanded: isEmpty,
                    entry: (item) => ProductFields(h, scene, fields, item, products),
                  },
                  AddProduct(scene, fields, chosen, products, isEmpty),
                ),
              fields.entries(domains, {
                label: titles.Domains,
                isDemanded: isEmpty,
                add: own.addDomain,
                blank: blankDomain,
                entry: (domain) => SoldDomainFields(h, scene, fields, domain),
              }),
              registrant.value !== null &&
                h.fieldset
                  .class("stack")
                  .children(
                    h.legend(h.h2(sales.domain.registrant)),
                    RegistrantFields(h, words, fields, { ...registrant, value: registrant.value }),
                  ),
              ...ReductionFields(scene, fields, fields.cell("reduction")),
              WayField(fields, words, fields.cell("gateway")),
              fields.area(fields.cell("notes"), { label: words.messages.document.ordered.notes }),
              fields.checkbox(fields.cell("isAccepted"), { label: own.accepted }),
              fields.checkbox(fields.cell("isConfirmed"), { label: own.confirmed }),
              visit.site.withdrawals &&
                fields.checkbox(fields.cell("beginsAtOnce"), {
                  label: sales.order.withdrawal.asked,
                  hint: sales.order.withdrawal.askedHint,
                }),
              fields.radios(
                { path: "invoicing._tag", value: nameOf(invoicing.value), set: (name) => invoicing.set(namedBy(name)) },
                {
                  label: titles.Invoice,
                  options: [
                    // One that has expired is refused by most banks, but not by all.
                    ...Array.map(payMethods, (method) => ({
                      value: method.id,
                      label: own.charging(
                        hasEnded(method, words.today) ? texts.billing.invoices.ended(method.label) : method.label,
                      ),
                    })),
                    { value: "Sent", label: own.invoicings.Sent },
                    { value: "Silent", label: own.invoicings.Silent },
                    { value: "None", label: own.invoicings.None, about: own.invoicingHint },
                  ],
                },
              ),
            ] as const;
            return fields.beside(h.div.class("form").children(...parts), summary(whole, form.submission));
          },
        });
      };

      return ChosenCustomer(h, {
        props: { chosen: id },
        view: ({ card }) =>
          LoadedPage(
            h,
            words,
            AsyncResult.all({
              customer: card,
              assortment: h.queries.assortment,
              ticket: ticketId === undefined ? noTicket : h.queries.ticket,
            }),
            ({ assortment, customer, ticket }) =>
              Page(h, {
                props: { title: titles.NewOrder },
                view: (page) =>
                  h.section.class("stack").children(
                    page.title(h.h1),
                    Facts(h, [
                      [titles.Customer, CustomerLink(h, words, visit, customer)],
                      [titles.Ticket, ticket === null ? null : TicketLink(h, visit, ticket)],
                      [
                        texts.customers.fields.unpaid,
                        assortment.owed === undefined ? null : words.format.money(assortment.owed),
                      ],
                    ]),
                    ordering(assortment, customer),
                  ),
              }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      customerQueries,
      GetAssortment.layer,
      GetTicket.layer,
      GetChoosable.layer,
      QuoteOrder.layer,
      Sell.layer,
    ]),
  );
