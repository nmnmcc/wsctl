/** What staff sell to a customer: what there is to choose from, what it costs, and the order for it. */
import { Array, Effect, HashMap, Option, pipe, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as Cycle from "#domain/Cycle";
import { isIn } from "#domain/Discount";
import { reasonOf } from "#domain/Errors";
import type { CustomerId, DomainId, InvoiceId, OrderId, PayMethodId, ProductId, TicketId } from "#domain/Ids";
import { KeptMethod } from "#domain/Payments";
import { PromotionCode, type PromotionSubject } from "#domain/Promotions";
import type {
  Assortment,
  DomainRenewal,
  Invoicing,
  Reduction,
  RenewalChoices,
  Sale,
  SaleQuote,
  SaleReading,
  SellableProduct,
  Sold,
  SoldCart,
} from "#domain/Selling";
import { needsName } from "#domain/TemporaryAddress";
import { SoldProductStatus } from "#domain/Vocabulary";

import * as Acceptance from "./Acceptance.ts";
import * as Affiliates from "./Affiliates.ts";
import * as BundleOffers from "./BundleOffers.ts";
import * as BundlePrices from "./BundlePrices.ts";
import * as CartQuotes from "./CartQuotes.ts";
import { Database, Writer } from "./database/Database.ts";
import { ticketOrders } from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import * as Invoices from "./Invoices.ts";
import { mailCustomer } from "./Jobs.ts";
import { balanceOf, refuse } from "./Ledger.ts";
import { refusalOf } from "./modules/ModuleError.ts";
import * as Notes from "./Notes.ts";
import { Account, asked, auditAccount, Office, operation, withAccount } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import * as Payments from "./Payments.ts";
import * as Pricing from "./Pricing.ts";
import * as Promotions from "./Promotions.ts";
import { invoiceName } from "./Reference.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import { permitted } from "./Staff.ts";
import * as Store from "./Store.ts";
import { colleague, referenceOf, sighted } from "./Support.ts";
import * as TaxIdStates from "./TaxIdStates.ts";
import * as TimeToPay from "./TimeToPay.ts";
import * as Upgrades from "./Upgrades.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";
import { wordingFor } from "./Wording.ts";

/** The customer as somebody to whom staff sell, and the currency of the account. */
const sellingTo = Effect.gen(function* () {
  const { currency, customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  return { buyer: { ...buyer, seesHidden: true }, currency: Struct.pick(currency, ["code", "decimals"]) };
});

/** The payment methods of a customer that whoever asks can charge. */
const chargeable = Effect.gen(function* () {
  const { customer } = yield* Account;
  const may = yield* permitted;
  return may("billing.change")
    ? Array.map(
        Array.filter(yield* Payments.methodsOf(customer), Struct.get("isUsable")),
        Struct.pick(Struct.keys(KeptMethod.fields)),
      )
    : [];
});

/** What is left to pay of the invoices of a customer. */
const owedBy = Effect.fnUntraced(function* (customerId: CustomerId) {
  const { read } = yield* Database;
  const unpaid = yield* read.query.invoices.findMany({
    columns: { credit: true, paid: true, payable: true },
    where: { customerId, status: "unpaid" },
  });
  return Amount.sumAll(Array.map(unpaid, balanceOf));
});

/** Everything that staff can sell to the customer. */
export const assortment = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { buyer, currency } = yield* sellingTo;
  const may = yield* permitted;
  const products = yield* read.query.products.findMany({
    columns: {
      id: true,
      name: true,
      kind: true,
      status: true,
      payType: true,
      quantities: true,
      requireDomain: true,
      temporaryUnder: true,
      taxable: true,
      taxClassId: true,
    },
    where: { status: { in: [...SoldProductStatus.literals] }, groupId: { isNotNull: true } },
    with: {
      group: { columns: { name: true } },
      prices: { where: { currency: currency.code } },
    },
    orderBy: { position: "asc", id: "asc" },
  });
  const places = HashMap.fromIterable(
    Array.map(
      yield* read.query.tlds.findMany({ columns: { tld: true, registrar: true, questions: true } }),
      (place) => [place.tld, place] as const,
    ),
  );
  const money = (amount: Pricing.PricedService["firstAmount"]) => ({ amount, currency });
  const viewer = { ...buyer, prices: undefined, taxedIn: null, followsAddress: false };
  return {
    currency,
    taxes: buyer.taxes,
    products: Array.map(products, ({ group, prices, status, ...product }): SellableProduct => ({
      ...Struct.pick(product, ["id", "name", "payType", "quantities"]),
      needsName: needsName(product),
      isHidden: status === "unlisted",
      group: group?.name ?? null,
      offers: pipe(
        product.payType === "recurring" ? Cycle.Recurring.literals : [product.payType],
        Array.map((wanted) => Pricing.offerIn({ payType: product.payType, prices }, wanted)),
        Array.getSomes,
        Array.map(({ cycle, fees }) => {
          const { price, setup } = Pricing.charged(fees, buyer, product);
          return { cycle, price: money(price), setup: money(setup) };
        }),
      ),
    })),
    extensions: yield* Effect.forEach(yield* Store.extensionsFor(viewer), (offered) => {
      const place = HashMap.get(places, offered.extension);
      const questions = Option.isNone(place) ? Effect.succeed([]) : RegistryFields.askedAt(place.value);
      return Effect.map(questions, (fields) => ({ ...offered, fields }));
    }),
    bundles: Array.flatMap((yield* BundleOffers.find(undefined, viewer)).bundles, ({ id, name, offer, parts }) => {
      const contents = Array.map(parts, Struct.get("content"));
      const isSold = Array.every(
        contents,
        (content) => content._tag === "Domain" || Array.some(products, (product) => product.id === content.productId),
      );
      return offer !== null && isSold ? [{ id, name, parts: contents, price: money(offer.price) }] : [];
    }),
    contact: {
      ...Struct.pick(customer, ["name", "company", "email", "address"]),
      phone: customer.phone ?? "",
    },
    payMethods: yield* chargeable,
    ...(may("billing") ? { owed: money(yield* owedBy(customer.id)) } : {}),
  } satisfies Assortment;
}).pipe(Effect.withSpan("Selling.assortment"));

/** What can be chosen with a product in a cycle. */
export const choosable = Effect.fn("Selling.choosable")(function* (id: ProductId, cycle: Cycle.Cycle) {
  const { buyer, currency } = yield* sellingTo;
  return Upgrades.choosableIn(yield* asked(Pricing.findProduct(id, currency.code)), cycle, buyer, currency);
});

/** What an own discount is for. */
const subjectOf = ({ domains }: Extract<Reduction, { _tag: "Own" }>): PromotionSubject =>
  Predicate.isNull(domains) ? { _tag: "Products" } : { _tag: "Domains", ...domains };

/** What is taken off, as the one who wants it would enter it. */
const reducing = Effect.fnUntraced(function* (reduction: Reduction | null, buyer: Pricing.Buyer) {
  if (Predicate.isNull(reduction)) return null;
  if (reduction._tag === "Code") return reduction.code;
  if (!isIn(reduction.discount, buyer.currency)) return yield* refuse("promotion_not_valid");
  return {
    ...Struct.pick(reduction, ["discount", "recurring", "renewals"]),
    ...Pricing.unconditional,
    subject: subjectOf(reduction),
    products: Array.map(reduction.products, (id) => ({ id })),
    id: null,
    code: PromotionCode.make("-"),
    cycles: [],
  } satisfies Pricing.Promotion;
});

/** What an order would cost, in the words of a reader who need not be the customer. */
export const quote = Effect.fn("Selling.quote")(function* (
  { reduction, ...cart }: SoldCart,
  { gateway, language, region }: SaleReading,
) {
  const { settings } = yield* Office;
  const { buyer: usual, currency } = yield* sellingTo;
  const buyer = {
    ...usual,
    wording: yield* wordingFor({ language, region: region ?? null, timeZone: null }, settings),
  };
  const promotion = yield* reducing(reduction, buyer);
  const wanted = { ...cart, renewals: [], renewedServices: [], renewedNames: [], promotion };
  const quoted = yield* Renewals.quoted(wanted, buyer);
  // Staff put an order together step by step, and are told the first thing that is in the way.
  const [refused] = [
    ...Array.getFailures(quoted.products),
    ...Array.getFailures(quoted.domains),
    ...Array.getFailures(Array.map(quoted.bundles, Struct.get("parts"))),
    ...Array.getFailures([quoted.promotion]),
  ];
  if (refused !== undefined) return yield* refused;
  const { customer } = yield* Account;
  const rule = WithdrawalRights.ruleOf(settings, customer);
  return {
    ...(yield* CartQuotes.quoteOf(wanted, quoted, buyer, currency, yield* TaxIdStates.ofPayer, true, rule)),
    dueOn: yield* TimeToPay.forOrder(gateway ?? null),
  } satisfies SaleQuote;
});

/** Records what was agreed for one order as a promotion that nobody can use again, and gives its code. */
export const codeOf = Effect.fnUntraced(function* (reduction: Reduction | null) {
  if (Predicate.isNull(reduction)) return null;
  if (reduction._tag === "Code") return reduction.code;
  const { today } = yield* Office;
  const code = yield* Promotions.secretCode;
  yield* Promotions.add({
    ...Struct.pick(reduction, ["discount", "products", "recurring", "renewals"]),
    ...Pricing.unconditional,
    subject: subjectOf(reduction),
    code,
    cycles: [],
    startsOn: today,
    endsOn: today,
    maxUses: 1,
    oncePerCustomer: false,
    newCustomersOnly: false,
    presentCustomersOnly: false,
    groups: [],
    notes: "",
  });
  return code;
});

/** Notes in which ticket the customer asked for an order. */
const askedFor = Effect.fnUntraced(function* (
  order: { readonly id: OrderId; readonly number: string },
  name: TicketId,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const ticketId = yield* sighted(yield* colleague, name);
  const ticket = yield* asked(
    writer.query.tickets.findFirst({
      where: { id: ticketId, customerId: customer.id },
      columns: { id: true, number: true },
    }),
  );
  yield* writer.insert(ticketOrders).values({ orderId: order.id, ticketId });
  yield* auditAccount({ _tag: "TicketOrdered", ...referenceOf(ticket), orderId: order.id, order: order.number });
});

/** Orders something for the customer, as staff have agreed it with them. */
const order = Effect.fn("Selling.sell")(function* ({
  affiliateId,
  cart,
  dueOn,
  invoicing,
  isAccepted,
  isConfirmed,
  remark,
  ticketId,
  ...sale
}: Sale) {
  const { customer } = yield* Account;
  const { today } = yield* Office;
  if (dueOn !== undefined && dueOn < today) return yield* refuse("due_too_early");
  const { buyer } = yield* sellingTo;
  const { domains, products, reduction } = cart;
  const promotion = yield* codeOf(reduction);
  if (Predicate.isNotNull(promotion)) yield* Pricing.lockPromotion(promotion);
  yield* BundlePrices.lock(cart);
  const priced = yield* Renewals.cart(
    { products, domains, renewals: [], renewedServices: [], renewedNames: [], promotion },
    buyer,
  );
  yield* Orders.areNamed(priced.products);
  const isPaid = invoicing._tag === "None";
  const affiliate = affiliateId === null ? undefined : yield* Affiliates.asAffiliate(affiliateId);
  if (invoicing._tag === "Charged") yield* asked(Payments.methodOf(customer.id, invoicing.payMethodId));
  const booked = yield* Orders.book(priced, { ...sale, isPaid, asking: "staff", affiliateId: affiliate?.id });
  const { id, number } = booked.order;
  if (affiliate !== undefined) {
    yield* auditAccount({ _tag: "OrderReferred", ...Orders.reference(booked.order), affiliate: affiliate.name });
  }
  if (ticketId !== undefined) yield* askedFor(booked.order, ticketId);
  if (remark !== "") yield* Notes.about({ _tag: "Order", id }, remark);

  // The invoice confirms its order.
  if (isConfirmed && isPaid) yield* mailCustomer(customer.id, { _tag: "OrderConfirmation", orderId: id });
  const invoice = isPaid
    ? null
    : yield* Invoices.raise({
        lines: booked.lines,
        due: dueOn ?? (yield* TimeToPay.forOrder(sale.gateway)),
        order: { id, isConfirmed },
        gateway: sale.gateway ?? undefined,
        announce: invoicing._tag === "Sent",
      });
  if (isPaid) {
    yield* Effect.forEach(booked.services, (service) => Services.paid(service.id), { discard: true });
    yield* Effect.forEach(booked.domains, Domains.paid, { discard: true });
    yield* Acceptance.paid(id);
  }
  if (isAccepted) yield* Acceptance.acceptOwn(id);
  return { id, number, invoice: invoice && invoiceName(invoice) };
});

/** Charges what is left of the invoice. The order is placed by then, and is not taken back if that fails. */
const charge = (id: InvoiceId, methodId: PayMethodId) =>
  Payments.collect(id, methodId).pipe(
    Effect.as(null),
    Effect.catchTags({
      ModuleError: (error) => Effect.succeed(reasonOf(refusalOf(error))),
      Refused: (error) => Effect.succeed(reasonOf(error)),
    }),
  );

/** Has an order that is placed paid, if that is to be done at once. */
const settled = Effect.fnUntraced(function* (placed: Omit<Sold, "refusal">, invoicing: Invoicing) {
  const { invoice } = placed;
  // The credit of the customer may have paid all of it.
  const isCharged = invoicing._tag === "Charged" && invoice?.status === "unpaid";
  return {
    ...placed,
    refusal: isCharged ? yield* charge(invoice.id, invoicing.payMethodId) : null,
  } satisfies Sold;
});

/** Places the order, and has it paid if that is to be done at once. */
export const sell = Effect.fn("Selling.sell")(function* (id: CustomerId, sale: Sale) {
  return yield* settled(yield* operation(withAccount(id)(order(sale))), sale.invoicing);
});

/** For how many years a domain of the account can be renewed today, and what can be charged for it. */
export const renewalChoices = Effect.fn("Selling.renewalChoices")(function* (id: DomainId) {
  const { entries } = yield* Renewals.renewable({ domains: [id] });
  return {
    ...Option.match(Array.head(entries), {
      onNone: () => ({ from: null, offers: [], fee: null }),
      onSome: ({ fee, from, offers }) => ({ from, offers, fee: fee.amount === 0 ? null : fee }),
    }),
    payMethods: yield* chargeable,
  } satisfies RenewalChoices;
});

/** Orders the renewal of a domain of the account, in place of any that is billed already. */
export const orderRenewal = Effect.fn("Selling.orderRenewal")(function* (
  domainId: DomainId,
  { invoicing, years }: DomainRenewal,
) {
  const { customer } = yield* Account;
  if (invoicing._tag === "Charged") yield* asked(Payments.methodOf(customer.id, invoicing.payMethodId));
  const { buyer } = yield* sellingTo;
  const priced = yield* Renewals.cart(
    {
      products: [],
      domains: [],
      renewals: [{ domainId, years }],
      renewedServices: [],
      renewedNames: [],
      promotion: null,
    },
    buyer,
  );
  const { lines, order: placed } = yield* Orders.book(priced, {
    asking: "staff",
    gateway: null,
    isPaid: false,
    notes: "",
    registrant: null,
  });
  const invoice = yield* Invoices.raise({
    lines,
    due: yield* TimeToPay.forOrder(null),
    order: { id: placed.id, isConfirmed: false },
    // It takes the place of a bill that would have been charged.
    owed: Array.every(priced.renewals, ({ domain }) => domain.autoRenew),
    announce: invoicing._tag === "Sent",
  });
  return { id: placed.id, number: placed.number, invoice: invoiceName(invoice) };
});

/** The same, paid at once if that is wanted. */
export const renew = Effect.fn("Selling.renew")(function* (id: DomainId, renewal: DomainRenewal) {
  return yield* settled(yield* operation(Domains.withOwnerOf(id)(orderRenewal(id, renewal))), renewal.invoicing);
});
