/** An order that staff place for a customer, such as on the phone, with what it comes to while they write it. */
import { Array, Option, pipe, Predicate, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button } from "#components/Button";
import type { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { WayField } from "#components/PayMethods";
import { type Content, Figures, Part } from "#components/Record";
import { registrantOf } from "#components/Registrant";
import { RegistrantFields } from "#components/Registrant";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import type { CustomerCard } from "#domain/Accounts";
import { isOrderable } from "#domain/Cart";
import { CustomerId, OrderId, QuoteId, TicketId } from "#domain/Ids";
import { endonymOf } from "#domain/Language";
import { type Assortment, SaleToQuote, Sold } from "#domain/Selling";
import type { TicketName } from "#domain/Support";
import { refusalText } from "#localization/Refusals";

import { commands } from "../../Client.ts";
import { ChosenCustomer, CustomerField, customerQueries, WhichCustomer } from "../../CustomerField.ts";
import { TicketLink } from "../../Links.ts";
import { StaffRoute } from "../../routes.ts";
import { taxesText } from "../../Taxes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetTicket } from "../support/Ticket.ts";
import { GetAssortment } from "./Assortment.ts";
import { InvoicingField } from "./InvoicingField.ts";
import {
  askedFor,
  blankDomain,
  lacksDomain,
  nextDomain,
  OrderInput,
  registering,
  registrationOf,
  saleOf,
  soFar,
  usual,
  withBundle,
  withDomains,
  withoutRests,
  withProducts,
  type Written,
  type WrittenItem,
} from "./OrderInput.ts";
import { OrderSum, Quoted, QuoteOrder, totalOf } from "./OrderSum.ts";
import {
  AddProduct,
  GetChoosable,
  ProductFields,
  productName,
  ReductionFields,
  type Registration,
  SoldDomainFields,
} from "./SoldFields.ts";

class Sell extends UiHttpApi.CommandService<Sell>()("staff/Sell", {
  ...commands,
  group: "selling",
  endpoint: "placeOrder",
}) {}
class QuoteSale extends UiHttpApi.CommandService<QuoteSale>()("staff/QuoteSale", {
  ...commands,
  group: "selling",
  endpoint: "quoteSale",
}) {}

const Subject = Schema.Struct({ customerId: CustomerId, ticketId: Schema.optionalKey(TicketId) });

const OrderForm = Form.about("NewOrderForm", Subject, {
  input: Schema.Struct({ ...OrderInput.fields, isQuote: Schema.Boolean }).check(...isOrderable),
  command: {
    success: Schema.toType(Schema.Union([Sold, QuoteId])),
    make: ({
      isQuote,
      params,
      payload,
    }: { readonly isQuote: boolean } & Parameters<typeof Sell.make>[0]): Command.Unmatched<
      Sold | QuoteId,
      Failure,
      QuoteSale | Sell,
      "Effect"
    > => (isQuote ? QuoteSale.make({ params, payload: Struct.pick(payload, quoted) }) : Sell.make({ params, payload })),
  },
  args: ({ isQuote, ...input }, { customerId, ...asked }) => ({
    isQuote,
    params: { id: customerId },
    payload: { ...saleOf(input), ...asked },
  }),
});
/** What of an order a quote says as well. The rest is for whoever places it. */
const quoted = Struct.keys(SaleToQuote.fields);

const noTicket = AsyncResult.success(null);

const Message = UiSchema.TaggedEnum({
  Chosen: { id: CustomerId },
  Ordered: { id: OrderId, refusal: Sold.fields.refusal },
  Quoted: { id: QuoteId },
});

const { NewOrder: here, Order: address, Quote: quoteAddress } = Router.navigable(StaffRoute);

export const NewOrder = Html.component({
  name: "NewOrder",
  props: Schema.Struct({ route: StaffRoute.subset(["NewOrder"]) }),
  model: Schema.Null,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    assortment: {
      query: GetAssortment,
      args: ({
        props: {
          route: {
            search: { customer },
          },
        },
      }) => (customer === undefined ? undefined : { params: { id: customer } }),
    },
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
      // What was asked for in a ticket is nothing for somebody else.
      Chosen: ($, { id }) =>
        $.run(
          here
            .replace({ search: { customer: id, ...Struct.pick($.props.route.search, ["domain"]) } })
            .pipe(Command.asNoop),
        ),
      Quoted: ($, { id }) => $.run(quoteAddress.push({ params: { id } }).pipe(Command.asNoop)),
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
      const { format, messages } = words;
      const { sales, titles } = texts;
      const own = sales.sell;
      const { customer: id, domain: wanted, ticket: ticketId } = h.props.route.search;

      /** For whom it is, which decides about the currency, the prices and the taxes. */
      const forWhom = (
        known: { readonly assortment: Assortment; readonly ticket: typeof TicketName.Type | null } | null,
      ) =>
        Part(
          h,
          { title: titles.Customer },
          WhichCustomer(h, {
            props: {
              ...(id === undefined ? {} : { chosen: id }),
              adds: { next: "NewOrder", ...(wanted === undefined ? {} : { domain: wanted }) },
            },
            onEmit: { Picked: (picked) => Message.Chosen({ id: picked.id }) },
          }),
          known !== null &&
            Figures(h, [
              [
                messages.common.country,
                known.assortment.contact.address === null
                  ? null
                  : format.country(known.assortment.contact.address.country),
              ],
              [texts.customers.fields.currency, known.assortment.currency.code],
              [texts.customers.taxIds.taxes, taxesText(words, known.assortment.taxes) ?? messages.common.none],
              [
                texts.customers.fields.unpaid,
                known.assortment.owed === undefined ? null : format.money(known.assortment.owed),
              ],
              [titles.Ticket, known.ticket === null ? null : TicketLink(h, visit, known.ticket)],
            ]),
        );

      const ordering = <Title extends Content<typeof Message.Type>>(
        customer: CustomerCard,
        assortment: Assortment,
        ticket: typeof TicketName.Type | null,
        title: Title,
      ) => {
        const { bundles, contact, currency, extensions, payMethods, products } = assortment;
        const scene = { id: customer.id, words, texts, currency, extensions };
        /** Domains are registered for somebody, who is most likely the customer. */
        const ownerOf = (known: typeof contact) => registrantOf(known, visit.site.companyCountry);
        const initial: Written = {
          products: [],
          domains: wanted === undefined ? [] : [{ ...blankDomain, name: wanted }],
          reduction: null,
          registrant: wanted === undefined ? null : ownerOf(contact),
          gateway: null,
          notes: "",
          remark: "",
          affiliateId: null,
          isAccepted: true,
          isConfirmed: true,
          beginsAtOnce: false,
          invoicing: { _tag: "Sent" },
          dueOn: null,
        };
        const isUnnamed = lacksDomain(products);
        const nameIn = (productId: string) =>
          pipe(
            Array.findFirst(products, ({ id: each }) => each === productId),
            Option.match({ onNone: () => titles.Product, onSome: (product) => productName(words, texts, product) }),
          );
        /** The names of what has no price yet, as it is not filled in. */
        const openIn = ({ isReductionOpen, openItems, openNames }: ReturnType<typeof soFar>) => [
          ...Array.map(openItems, ({ productId }) => nameIn(productId)),
          ...Array.map(openNames, (name) => (name === "" ? titles.Domain : name)),
          ...(isReductionOpen ? [texts.catalog.promotions.discount] : []),
        ];
        return OrderForm(h, {
          key: customer.id,
          props: {
            subject: { customerId: customer.id, ...(ticketId === undefined ? {} : { ticketId }) },
            initial: { ...initial, isQuote: false },
          },
          onEmit: {
            Sent: ({ result }) =>
              Predicate.isString(result)
                ? Message.Quoted({ id: result })
                : Message.Ordered({ id: result.id, refusal: result.refusal }),
          },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { value: whole } = form.whole;
            const read = soFar(whole);
            const { cart } = read;
            const registrant = fields.cell("registrant");
            const affiliate = fields.cell("affiliateId");
            const due = fields.cell("dueOn");
            /** Whether there is an invoice that waits for the customer. */
            const isOpen = whole.invoicing._tag === "Sent" || whole.invoicing._tag === "Silent";
            /** The order with other entries. Whoever a domain is registered for is asked only if there is one. */
            const holding = (entries: Pick<Written, "domains" | "products">): typeof whole => ({
              ...whole,
              ...withoutRests(entries, bundles),
              registrant: Array.isReadonlyArrayEmpty(entries.domains) ? null : (whole.registrant ?? ownerOf(contact)),
            });
            const domains: Form.Cell<Written["domains"], typeof whole> = {
              ...fields.cell("domains"),
              set: (next) => holding(withDomains(whole, next, products)),
            };
            const chosen: Form.Cell<Written["products"], typeof whole> = {
              ...fields.cell("products"),
              set: (next) => holding(withProducts(whole, next, assortment)),
            };
            /** How the domain of a product comes along, if it is a name that is sold and no bundle has it. */
            const registration = ({ path, value }: Form.Cell<WrittenItem, typeof whole>) =>
              value.domain === null || value.bundled !== undefined || Option.isNone(askedFor(extensions, value.domain))
                ? null
                : {
                    path: `${path}.registration`,
                    value: Option.match(registrationOf(whole, value), {
                      onNone: (): Registration => "none",
                      onSome: ({ kind }) => kind,
                    }),
                    set: (kind: Registration) =>
                      domains.set(
                        registering(whole.domains, value.domain ?? "", kind === "none" ? null : kind, extensions),
                      ),
                  };
            // An order has a product or a domain. As long as it has neither, both are asked for.
            const isEmpty = Array.isReadonlyArrayEmpty(whole.products) && Array.isReadonlyArrayEmpty(whole.domains);
            return Quoted(h, {
              props: { id: customer.id, cart, gateway: whole.gateway },
              view: (priced) => {
                // What was filled in before has a price that nobody asks for any more.
                const quote = cart !== null && AsyncResult.isSuccess(priced) ? priced.value : null;
                return fields.page(
                  fields.head({
                    title,
                    label: quote === null ? own.submit : own.submitFor(totalOf(words, quote)),
                    more:
                      visit.may("billing.change") &&
                      form.sends(
                        Button(h, { label: own.asQuote, look: "side", isOff: form.submission._tag === "Pending" }),
                        {
                          ...whole,
                          isQuote: true,
                        },
                      ),
                    back: StaffRoute.Orders.href(),
                  }),
                  h.div.class("form-beside").children(
                    h.div.class("stack stack-l").children(
                      forWhom({ assortment, ticket }),
                      Array.isReadonlyArrayNonEmpty(products) &&
                        fields.added(
                          chosen,
                          {
                            label: titles.Products,
                            isDemanded: isEmpty,
                            entry: (item) => ProductFields(h, scene, fields, item, assortment, registration(item)),
                          },
                          AddProduct(scene, fields, whole, assortment, isEmpty, {
                            product: (product) => chosen.set([...chosen.value, usual(product)]),
                            bundle: (bundle) => holding(withBundle(whole, bundle, products)),
                          }),
                        ),
                      fields.entries(domains, {
                        label: titles.Domains,
                        isDemanded: isEmpty,
                        add: own.addDomain,
                        blank: nextDomain(whole, extensions),
                        entry: (domain) => SoldDomainFields(h, scene, fields, domain, bundles),
                      }),
                      registrant.value !== null &&
                        Part(
                          h,
                          { title: sales.domain.registrant },
                          RegistrantFields(h, words, fields, { ...registrant, value: registrant.value }),
                        ),
                      Part(
                        h,
                        { title: texts.catalog.promotions.discount },
                        ...ReductionFields(scene, fields, fields.cell("reduction"), {
                          domains: whole.domains,
                          products: pipe(
                            Array.dedupeWith(whole.products, (one, other) => one.productId === other.productId),
                            Array.map(({ productId }) => ({ productId, name: nameIn(productId) })),
                          ),
                        }),
                      ),
                    ),
                    h.div.class("stack stack-l").children(
                      OrderSum(h, words, texts, {
                        isUnnamed: (place) => Option.exists(Array.get(cart?.products ?? [], place), isUnnamed),
                        note:
                          whole.invoicing._tag === "None" || customer.language === words.language
                            ? null
                            : own.written(endonymOf(customer.language)),
                        open: openIn(read),
                        quoted: cart === null ? null : priced,
                      }),
                      h.section.class("stack").children(
                        InvoicingField(fields, words, texts, fields.cell("invoicing"), {
                          methods: payMethods,
                          ways: ["Sent", "Silent", "None"],
                        }),
                        WayField(fields, words, fields.cell("gateway")),
                        isOpen &&
                          fields.optionalDay(
                            { ...due, value: due.value ?? quote?.dueOn ?? null },
                            { label: messages.document.dueOn },
                          ),
                      ),
                      h.section
                        .class("stack")
                        .attr("aria-label", titles.Order)
                        .children(
                          fields.checkbox(fields.cell("isAccepted"), { label: own.accepted }),
                          fields.checkbox(fields.cell("isConfirmed"), { label: own.confirmed }),
                          visit.site.withdrawals &&
                            fields.checkbox(fields.cell("beginsAtOnce"), {
                              label: sales.order.withdrawal.asked,
                              hint: sales.order.withdrawal.askedHint,
                            }),
                          fields.area(fields.cell("notes"), { label: messages.document.ordered.notes }),
                          fields.text(fields.cell("remark"), { label: own.remark }),
                          visit.site.affiliates !== null &&
                            CustomerField(
                              h,
                              h.reads,
                              form,
                              {
                                ...affiliate,
                                value: affiliate.value ?? "",
                                set: (whom) => affiliate.set(whom === "" ? null : whom),
                              },
                              { label: titles.Affiliate },
                            ),
                        ),
                    ),
                  ),
                );
              },
            });
          },
        });
      };

      return Page(h, {
        props: { title: titles.NewOrder },
        view: (page) => {
          const title = page.title(h.h1);
          return id === undefined
            ? h.section.class("stack stack-l").children(title, forWhom(null))
            : ChosenCustomer(h, {
                props: { chosen: id },
                view: ({ card }) =>
                  Loaded(
                    h,
                    words,
                    AsyncResult.all({
                      customer: card,
                      assortment: h.queries.assortment,
                      ticket: ticketId === undefined ? noTicket : h.queries.ticket,
                    }),
                    ({ assortment, customer, ticket }) => ordering(customer, assortment, ticket, title),
                  ),
              });
        },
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
      QuoteSale.layer,
      Sell.layer,
    ]),
  );
