/**
 * What a quote that staff have written sells of the catalogue. Once it is accepted, an order comes of that: its services
 * are set up like those of any other order, cost at first what the quote says, and renew at the price before its discount.
 */
import { Array, Effect, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { isRecurring } from "#domain/Cycle";
import * as Discount from "#domain/Discount";
import { amountOf, type OwnQuoteAcceptance, type QuoteInput, type QuoteLine } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import type * as Tax from "#domain/Tax";
import type { Totals } from "#domain/Tax";
import { during, named } from "#localization/Counted";

import type * as tables from "./database/schema/index.ts";
import * as HeldOrders from "./HeldOrders.ts";
import { refuse } from "./Ledger.ts";
import { Account, inPart, ofAccount } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import * as Pricing from "./Pricing.ts";
import * as Renewals from "./Renewals.ts";
import * as Shoppers from "./Shoppers.ts";

type Item = typeof tables.quoteItems.$inferSelect;

/** How a quote says what a line sells. Nothing is left of that once its product is deleted. */
export const productIn = ({ cycle, domain, productId }: Pick<Item, "cycle" | "domain" | "productId">) =>
  Predicate.isNull(productId) || Predicate.isNull(cycle) ? null : { productId, cycle, domain };

/** What a line keeps of that. */
export const keptOf = (product: QuoteLine["product"]) => product ?? { productId: null, cycle: null, domain: null };

/** What is read with the lines of a quote, to know what each comes to. */
export const ofItem = { product: { columns: { quantities: true, taxable: true, taxClassId: true } } } as const;

/** Staff sell as many services as they like, also of what the store sells one by one. */
const isScaling = ({ quantities }: Pick<Pricing.Product, "quantities">) => quantities === "scaling";

type Priced = Pick<Item, "discount" | "quantity" | "taxClassId" | "taxable" | "unitPrice">;

/** An amount for each of some services, which are together what all of them cost. */
const each = (amount: Amount.Amount, services: number) => Amount.allocate(amount, Array.replicate(1, services));

/**
 * What a line comes to, for each service that it sells. They have lines of their own on the invoice, and taxes may be
 * rounded for each of these.
 */
export const billedAs = ({
  product,
  taxable,
  taxClassId,
  ...line
}: Priced & { readonly product: Pick<Pricing.Product, "quantities"> | null }) =>
  Array.map(each(amountOf(line), product === null || isScaling(product) ? 1 : line.quantity), (amount) => ({
    amount,
    taxable,
    taxClassId,
  }));

/** What each further period costs of all that a line sells, with what a buyer pays less by now. The discount is for the first. */
export const renewalOf = (
  {
    cycle,
    product,
    quantity,
    unitPrice,
  }: Pick<Item, "cycle" | "quantity" | "unitPrice"> & { readonly product: Tax.Taxable | null },
  terms: Discount.Terms,
) =>
  product === null || cycle === null || !isRecurring(cycle)
    ? null
    : Discount.due(Discount.agree(Amount.times(unitPrice, quantity)), terms, product);

/** What a line sells, each service with what the quote says of it. */
const price = Effect.fnUntraced(function* (
  line: Pick<Item, "description"> & Priced & { readonly product: NonNullable<QuoteLine["product"]> },
  buyer: Pricing.Buyer,
) {
  const { description, product: wanted, quantity: many, unitPrice } = line;
  const { wording } = buyer;
  const product = yield* Pricing.findProduct(wanted.productId, buyer.currency);
  if (product === undefined) return yield* refuse("product_not_available");
  const { quantity, services } = yield* Pricing.split({ quantities: isScaling(product) ? "scaling" : "several" }, many);
  const one = {
    ...wanted,
    parentId: null,
    quantity,
    choices: [],
    addons: [],
    fees: { price: unitPrice, setup: Amount.zero },
  };
  const { products } = yield* Renewals.cart(
    {
      products: Array.replicate(one, services),
      domains: [],
      renewals: [],
      renewedServices: [],
      renewedNames: [],
      promotion: null,
      adjustments: [],
    },
    // Staff have thought of what the buyer pays less already when they wrote the price.
    { ...buyer, seesHidden: true, terms: { discount: Rate.zero, relief: null } },
  );
  const full = Amount.times(unitPrice, quantity);
  // What is billed until a fixed day costs something else on each day.
  if (Array.some(products, ({ firstAmount }) => firstAmount !== full)) return yield* refuse("price_not_held");
  return Array.zipWith(products, each(amountOf(line), services), (service, amount) => ({
    ...service,
    firstAmount: amount,
    firstDiscount: Amount.subtract(full, amount),
    lines: Array.map(service.lines, (content) => ({
      ...content,
      description: during(wording, named(wording, description, { domain: wanted.domain, quantity }), content.period),
      amount,
      ...Struct.pick(line, ["taxable", "taxClassId"]),
      parts: [],
    })),
  }));
});

/** Refuses a quote with a line that sells what nobody could order as it says. */
export const requireSold = Effect.fn("QuotedProducts.requireSold")(function* ({ lines, recipient }: QuoteInput) {
  const verify = (buyer: Pricing.Buyer) =>
    Effect.forEach(
      lines,
      ({ product, ...line }, index) =>
        Predicate.isNullish(product) ? Effect.void : price({ ...line, product }, buyer).pipe(inPart(`lines.${index}`)),
      { discard: true },
    );
  if (recipient._tag === "Customer") {
    return yield* ofAccount(recipient.id)(
      Effect.flatMap(Account, ({ customer }) => Effect.flatMap(Pricing.buyerOf(customer), verify)),
    );
  }
  const { address, language, taxId } = recipient.prospect;
  const stranger = { ...Shoppers.unknown, address, taxId };
  const { buyer } = yield* Shoppers.shopperOf({ customerId: null, language, currency: recipient.currency, stranger });
  return yield* verify(buyer);
});

/** What private customers are told of their right to withdraw from what the lines sell. */
export const noticeOf = (
  items: ReadonlyArray<Pick<Item, "cycle" | "domain" | "productId">>,
  offered: HeldOrders.Offered,
) => {
  const products = Array.flatMap(items, (item) => Array.fromNullishOr(productIn(item)));
  return Array.isReadonlyArrayEmpty(products)
    ? Effect.succeed(null)
    : HeldOrders.noticeOf(
        {
          domains: [],
          products: Array.map(products, ({ productId }) => ({ productId, addons: [] })),
          // All that a line costs is one price.
          keepsSetup: false,
        },
        offered,
      );
};

/**
 * Orders what the lines of an accepted quote sell, and answers with the lines of the invoice for each that sells something.
 * Nothing is ordered if none does.
 */
export const order = Effect.fn("QuotedProducts.order")(function* (
  items: ReadonlyArray<Item>,
  totals: Totals,
  wishes: Pick<OwnQuoteAcceptance, "beginsAtOnce">,
) {
  const { customer } = yield* Account;
  const buyer = yield* Pricing.buyerOf(customer);
  const sold = Array.flatMap(items, (item) =>
    Array.map(Array.fromNullishOr(productIn(item)), (product) => ({ ...item, product })),
  );
  if (!Array.isReadonlyArrayNonEmpty(sold)) return null;
  const priced = yield* Effect.forEach(sold, (line) =>
    Effect.map(price(line, buyer), (services) => ({ id: line.id, services })),
  );
  const booked = yield* Orders.book(
    {
      products: Array.flatMap(priced, Struct.get("services")),
      domains: [],
      promotion: undefined,
      held: [],
      adjustments: [],
      shares: [],
      renewals: [],
      renewalsForOthers: [],
      renewedServices: [],
      totals: { ...totals, isEstimate: false },
    },
    { ...wishes, asking: "staff", isPaid: false, gateway: null, notes: "", registrant: null },
  );
  yield* HeldOrders.confirmRight(booked.order);
  const itemOf = Array.flatMap(priced, ({ id, services }) => Array.map(services, () => id));
  const billed = Array.zipWith(itemOf, booked.services, (id, { lines }) => ({ id, lines }));
  return {
    order: booked.order,
    linesFor: (id: Item["id"]) => Array.flatMap(billed, (one) => (one.id === id ? one.lines : [])),
  };
});
