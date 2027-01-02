/**
 * What a customer would order, as long as somebody still decides about it. It costs what it cost on the first day, whatever
 * becomes of the catalogue and of the terms of the customer meanwhile.
 */
import { Array, Effect, Option, pipe, Predicate, Record, Redacted, Schema, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import * as Cycle from "#domain/Cycle";
import { Adjustment, Decided } from "#domain/Decisions";
import { type Agreed, due } from "#domain/Discount";
import type { ProductId } from "#domain/Ids";
import { OrderToQuote } from "#domain/Orders";
import { PromotionCode } from "#domain/Promotions";
import type { OwnQuoteAcceptance, QuotedOrder } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { answersIn } from "#domain/RegistryFields";
import { SoldAddon, type SoldCart, SoldDomain, SoldProduct } from "#domain/Selling";
import type { Taxable } from "#domain/Tax";
import { extensionOf } from "#domain/Text";
import { usually } from "#domain/Usual";
import { DomainExtra } from "#domain/Vocabulary";
import { counted } from "#localization/Counted";
import { priceWithTerm } from "#localization/Priced";
import { firstOf } from "#localization/Purchases";

import * as BundlePrices from "./BundlePrices.ts";
import type * as CartPricing from "./CartPricing.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database } from "./database/Database.ts";
import type * as tables from "./database/schema/index.ts";
import type * as Invoices from "./Invoices.ts";
import { mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import { Account, inPart, Office } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import { linesOf } from "./Places.ts";
import * as Pricing from "./Pricing.ts";
import * as Registration from "./Registration.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Renewals from "./Renewals.ts";
import type { Sealed } from "./security/Sealed.ts";
import { Vault } from "./security/Vault.ts";
import * as TimeToPay from "./TimeToPay.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";
import type { Wording } from "./Wording.ts";

/** What a plugin has decided about a price, which stays what it was. */
const decided = Schema.NullOr(Decided);

const HeldOrder = Schema.Struct({
  products: Schema.Array(
    Schema.Struct({
      ...SoldProduct.fields,
      decided,
      addons: Schema.Array(Schema.Struct({ ...SoldAddon.fields, decided })),
    }),
  ),
  domains: Schema.Array(
    Schema.Struct({
      ...SoldDomain.fields,
      decided,
      extraFees: Schema.Array(Schema.Struct({ extra: DomainExtra, price: Amount.Price })),
    }),
  ),
  adjustments: Schema.Array(Adjustment),
  promotion: Schema.NullOr(PromotionCode),
  /** What the bundles in it take off. */
  held: Schema.Array(BundlePrices.HeldBundle),
  /** What the group of the customer took off everything. */
  discount: Rate.Rate,
  /** The day whose prices these are. */
  since: CalendarDate.CalendarDate,
  /** Whether something in it costs a fee for the setup, of which nothing goes back to whoever withdraws. */
  keepsSetup: Schema.Boolean,
  /** Whether staff have put it together, who also sell what the store hides, and need not accept it once more. */
  isByStaff: Schema.Boolean.pipe(usually(false)),
  ...Struct.pick(OrderToQuote.fields, ["link", "notes", "referrer", "registrant"]),
});
export type HeldOrder = typeof HeldOrder.Type;

const Text = Schema.fromJsonString(Schema.toCodecJson(HeldOrder));

export const seal = Effect.fnUntraced(function* (order: HeldOrder) {
  const text = yield* Effect.orDie(Schema.encodeEffect(Text)(order));
  return yield* Vault.use((vault) => vault.seal("order", Redacted.make(text)));
});

export const open = Effect.fnUntraced(function* (sealed: Sealed<"order">) {
  const text = yield* Vault.use((vault) => vault.open("order", sealed));
  return yield* Effect.orDie(Schema.decodeEffect(Text)(Redacted.value(text)));
});

/**
 * Whether something costs another amount on another day: what is paid until a fixed day costs less the later it begins, and
 * a registry asks what it likes for some names.
 */
const changesByDay = (
  { domains, products }: Pick<CartPricing.PricedCart, "domains" | "products">,
  { billingDay }: Pricing.Buyer,
): boolean =>
  Array.some(domains, ({ premium }) => Predicate.isNotNull(premium)) ||
  Array.some(
    products,
    ({ addons, parentId, product, ...service }) =>
      Predicate.isNotNull(parentId ?? billingDay ?? product.billingDay) &&
      Array.some([service, ...addons], ({ cycle, fees }) => Cycle.isRecurring(cycle) && fees.price > 0),
  );

/** What one costs today, and who has decided that. What is free has no price of its own. */
const agreedOf = ({ decided: by, each, product }: Pricing.PricedService) => ({
  fees: product.payType === "free" ? null : each,
  decided: by,
});

type Line = Omit<typeof tables.quoteItems.$inferInsert, "id" | "quoteId">;

/** The lines of the quote for some services that are alike, or for a domain with its extras. */
const writing = ({ currency }: Account["Service"], buyer: Pricing.Buyer) => {
  const { taxes, terms, wording } = buyer;
  const { format, messages, translate } = wording;
  const { invoice, vocabulary } = messages;

  /** Where taxes are rounded for each line, all that is alike has lines of its own, as it has on the invoice. */
  const times = (
    count: number,
    {
      details,
      ...line
    }: Pick<Line, "description" | "taxClassId" | "taxable" | "unitPrice"> & { readonly details: ReadonlyArray<string> },
  ): ReadonlyArray<Line> => {
    const written = { ...line, details: Array.join(details, "\n"), discount: Rate.zero };
    return taxes.perLine ? Array.replicate({ ...written, quantity: 1 }, count) : [{ ...written, quantity: count }];
  };
  const then = (recurring: Agreed, taxed: Taxable, term: Cycle.Cycle | number) =>
    invoice.priceThen(priceWithTerm(wording, { amount: due(recurring, terms, taxed), currency }, term));

  const ofService = (service: Pricing.PricedService, count: number) => {
    const { cycle, domain, labels, lines, product, quantity, recurringAmount } = service;
    const name = translate(product.name);
    const details = [
      ...(Predicate.isNull(domain) ? [] : [format.host(domain)]),
      ...labels,
      Cycle.isRecurring(cycle) && product.periods !== 1
        ? then(recurringAmount, product, cycle)
        : vocabulary.cycle[cycle],
    ];
    return Array.flatMap(lines, ({ amount: unitPrice, description, kind, taxable, taxClassId }) =>
      times(count, {
        ...(kind === "service"
          ? { description: counted(wording, name, quantity), details }
          : { description, details: [] }),
        unitPrice,
        taxable,
        taxClassId,
      }),
    );
  };

  const ofDomain = ({ decided: by, extras, inclusion, item, line, recurringAmount }: Pricing.PricedDomain) => {
    const host = format.host(item.name);
    const taxed = Struct.pick(line, ["taxable", "taxClassId"]);
    return [
      ...times(1, {
        description: { register: invoice.registration, transfer: invoice.transfer }[item.kind](
          host,
          format.count(item.years),
        ),
        details: [
          ...(inclusion === null
            ? []
            : [invoice.includedWith(translate(inclusion.product.name)), vocabulary.inclusionTerm[inclusion.lasts]]),
          ...(by === null ? [] : [translate(by.reason)]),
          ...(inclusion?.lasts === "always" ? [] : [then(recurringAmount, taxed, item.years)]),
        ],
        unitPrice: line.amount,
        ...taxed,
      }),
      ...Array.flatMap(extras, ({ extra, line: { amount: unitPrice } }) =>
        times(1, { description: vocabulary.domainExtra[extra], details: [host], unitPrice, ...taxed }),
      ),
    ];
  };

  /** What was added to the order or taken off it, for each thing in it. */
  const ofShares = (shares: ReadonlyArray<CartPricing.Share>) =>
    pipe(
      shares,
      Array.groupBy(
        ({ amount, description, taxable, taxClassId }) => `${amount} ${taxable} ${taxClassId ?? ""} ${description}`,
      ),
      Record.values,
      Array.flatMap((alike) => {
        const [{ amount: unitPrice, description, taxable, taxClassId }] = alike;
        return times(alike.length, { description, details: [], unitPrice, taxable, taxClassId });
      }),
    );

  return { ofDomain, ofService, ofShares };
};

/** How many of the things in an order its name says. */
const mentioned = 3;

/** Holds what a customer would order at what it costs today, and says what a quote says of it. */
export const hold = Effect.fn("HeldOrders.hold")(function* ({
  cart,
  isByStaff = false,
  total,
  ...said
}: Pick<OrderToQuote, "link" | "notes" | "referrer" | "registrant" | "total"> &
  Partial<Pick<HeldOrder, "isByStaff">> & {
    readonly cart: OrderToQuote["cart"] | (Omit<SoldCart, "reduction"> & Pick<HeldOrder, "promotion">);
  }) {
  const account = yield* Account;
  const { today } = yield* Office;
  const buyer = { ...(yield* Pricing.buyerOf(account.customer)), seesHidden: isByStaff };
  yield* Pricing.admitBuyer(buyer, cart);
  const { adjustments, domains, held, products, shares, totals } = yield* Renewals.cart(
    { ...cart, renewals: [], renewedServices: [], renewedNames: [] },
    buyer,
  );
  yield* Ledger.asTold(total, totals.total);
  if (changesByDay({ domains, products }, buyer)) return yield* Ledger.refuse("price_not_held");
  const lines = writing(account, buyer);
  const order: HeldOrder = {
    ...said,
    isByStaff,
    products: Array.zipWith(cart.products, products, ({ addons, ...item }, service) => ({
      ...item,
      ...agreedOf(service),
      addons: Array.map(addons, (addon) => ({
        ...addon,
        ...Option.match(
          Array.findFirst(service.addons, ({ product }) => product.id === addon.productId),
          { onNone: () => ({ fees: null, decided: null }), onSome: agreedOf },
        ),
      })),
    })),
    adjustments,
    domains: Array.zipWith(cart.domains, domains, (item, { decided: by, extras, fees }) => ({
      ...item,
      fees,
      decided: by,
      extraFees: Array.map(extras, Struct.pick(["extra", "price"])),
    })),
    promotion: cart.promotion,
    held,
    discount: buyer.terms.discount,
    since: today,
    keepsSetup: WithdrawalRights.keepsSetup(
      Array.map(
        Array.flatMap(products, (item) => [item, ...item.addons]),
        WithdrawalRights.sold,
      ),
    ),
  };
  const { format, translate } = buyer.wording;
  const names = [
    ...Array.map(products, ({ product, quantity, services }) =>
      counted(buyer.wording, translate(product.name), quantity * services),
    ),
    ...Array.map(domains, ({ item }) => format.host(item.name)),
  ];
  return {
    order,
    /** What it is called in short. */
    name: firstOf(buyer.wording, Array.take(names, mentioned), names.length),
    registers: Array.map(
      Array.filter(cart.domains, ({ kind }) => kind === "register"),
      Struct.get("name"),
    ),
    lines: [
      ...Array.flatMap(products, ({ addons, services, ...service }) => [
        ...lines.ofService(service, services),
        ...Array.flatMap(Record.values(Array.groupBy(addons, ({ product }) => product.id)), (alike) =>
          lines.ofService(alike[0], alike.length * services),
        ),
      ]),
      ...Array.flatMap(domains, lines.ofDomain),
      ...lines.ofShares(Array.flatten(shares)),
    ],
  };
});

/** What is asked of whoever orders these products, of each in its place. */
const fieldsOf = (products: HeldOrder["products"]) =>
  Effect.forEach(products, ({ productId }) => CustomFields.askedFields({ _tag: "Product", productId }, "first"));

/** What is ordered beside what the lines of the quote say, for whoever decides about it. */
export const tell = Effect.fn("HeldOrders.tell")(function* ({
  domains,
  notes,
  products,
  referrer,
  registrant,
}: HeldOrder) {
  const { read } = yield* Database;
  const named = yield* read.query.products.findMany({
    columns: { id: true, name: true },
    where: { id: { in: Array.map(products, Struct.get("productId")) } },
  });
  const fields = yield* fieldsOf(products);
  const sold = yield* Registration.soldAmong(Array.getSomes(Array.map(domains, ({ name }) => extensionOf(name))));
  return {
    products: Array.zipWith(products, fields, ({ answers, domain, productId, sshKey = null }, asked) => ({
      name: Option.match(
        Array.findFirst(named, ({ id }) => id === productId),
        { onNone: () => ({}), onSome: Struct.get("name") },
      ),
      domain,
      sshKey,
      answers: answersIn(asked, answers),
    })),
    domains: yield* Effect.forEach(
      domains,
      Effect.fnUntraced(function* ({ answers, ...domain }) {
        const place = Array.findFirst(sold, ({ tld }) => Option.contains(extensionOf(domain.name), tld));
        const asked = Option.isNone(place) ? [] : yield* RegistryFields.askedAt(place.value);
        return {
          ...Struct.pick(domain, ["kind", "language", "name", "nameservers"]),
          hasTransferCode: domain.kind === "transfer" ? Predicate.isNotNull(domain.authCode) : null,
          answers: answersIn(asked, answers),
        };
      }),
    ),
    notes,
    referrer,
    registrant,
    postal: Predicate.isNull(registrant) ? [] : linesOf(registrant.address),
  } satisfies QuotedOrder;
});

/** Whoever reads an offer, who may have no account yet. */
export interface Offered {
  readonly buyer: Parameters<typeof WithdrawalRights.ruleOf>[1];
  readonly wording: Pick<Wording, "format" | "translate">;
}

/** What a private customer is told who can withdraw from what was held, once it is ordered. */
export const noticeOf = Effect.fn("HeldOrders.noticeOf")(function* (
  {
    domains,
    keepsSetup,
    products,
  }: Pick<HeldOrder, "keepsSetup"> & {
    readonly products: ReadonlyArray<{
      readonly productId: ProductId;
      readonly addons: ReadonlyArray<{ readonly productId: ProductId }>;
    }>;
    readonly domains: HeldOrder["domains"];
  },
  { buyer, wording: { format, translate } }: Offered,
) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const exempt = WithdrawalRights.exemptIn(settings, {
    products: yield* read.query.products.findMany({
      columns: { name: true, withdrawable: true },
      where: {
        id: {
          in: Array.flatMap(products, ({ addons, productId }) => [
            productId,
            ...Array.map(addons, Struct.get("productId")),
          ]),
        },
      },
      orderBy: { id: "asc" },
    }),
    domains: Array.map(domains, Struct.get("name")),
  });
  return WithdrawalRights.noticeOf(
    WithdrawalRights.ruleOf(settings, buyer),
    { canWait: true, isExempt: exempt.isAll, isFree: false },
    {
      domains,
      exempt: [...Array.map(exempt.products, ({ name }) => translate(name)), ...Array.map(exempt.domains, format.host)],
      keepsSetup,
      today,
    },
  );
});

/** Whoever accepts a quote could not read a password in it, so nothing is held that has one or needs one. */
const refusePasswords = Effect.fnUntraced(function* (products: HeldOrder["products"]) {
  const fields = yield* fieldsOf(products);
  const index = Array.findFirstIndex(Array.zip(products, fields), ([{ answers = {} }, asked]) =>
    Array.some(
      asked,
      ({ key, required, shape }) => shape._tag === "Password" && (required !== "never" || Record.has(answers, key)),
    ),
  );
  if (Option.isSome(index)) {
    return yield* Ledger.refuse("password_not_held").pipe(inPart(`products.${index.value}`));
  }
  return undefined;
});

/**
 * Confirms an order that comes of a quote to whoever can withdraw from it. The mail about the quote says nothing of that
 * right, which its customer keeps with this one.
 */
export const confirmRight = ({
  customerId,
  id,
  withdrawal,
}: Pick<typeof tables.orders.$inferSelect, "customerId" | "id" | "withdrawal">) =>
  withdrawal === null ? Effect.void : mailCustomer(customerId, { _tag: "OrderConfirmation", orderId: id });

/** Places an order that was held, whose invoice the customer pays as they like. Whether they may order now is asked before. */
export const place = Effect.fn("HeldOrders.place")(function* (
  { discount, isByStaff, ...order }: HeldOrder,
  {
    beginsAtOnce,
    ...bill
  }: Pick<Invoices.Bill, "announce" | "notes" | "purchaseOrder"> & Pick<OwnQuoteAcceptance, "beginsAtOnce">,
) {
  const { customer } = yield* Account;
  yield* refusePasswords(order.products);
  if (Predicate.isNotNull(order.promotion)) yield* Pricing.lockPromotion(order.promotion);
  const buyer = yield* Pricing.buyerOf(customer);
  const priced = yield* Renewals.cart(
    {
      ...Struct.pick(order, ["adjustments", "domains", "held", "products", "promotion", "since"]),
      renewals: [],
      renewedServices: [],
      renewedNames: [],
    },
    { ...buyer, seesHidden: isByStaff, terms: { ...buyer.terms, discount } },
  );
  // A registry may want more for a name by now, and a product may be billed until a fixed day.
  if (changesByDay(priced, buyer)) return yield* Ledger.refuse("price_changed");
  const entered = yield* Orders.enter(priced, {
    ...Struct.pick(order, ["link", "notes", "referrer", "registrant"]),
    ...(beginsAtOnce === undefined ? {} : { beginsAtOnce }),
    gateway: null,
    isConfirmed: false,
    bill: { ...bill, due: yield* TimeToPay.forOrder(null) },
  });
  yield* confirmRight(entered.order);
  return entered;
});
