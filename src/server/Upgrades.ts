/**
 * Changes of plan, cycle, quantity and options of running services, and what
 * add-ons they can get.
 *
 * A change is priced for the time that is paid for: the new plan costs what
 * is left of that time at its price, less what is left of it at the old one.
 * So nothing changes while a renewal is unpaid, and raising a renewal
 * withdraws a change that nobody has paid for. One that staff have come with
 * the renewal is billed by that instead.
 */
import { and, eq, getColumns, isNull } from "drizzle-orm";
import { Array, Effect, Equal, HashSet, Option, pipe, Predicate, Record, Result, Struct } from "effect";

import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Choices } from "#domain/Choice";
import * as Cycle from "#domain/Cycle";
import type { Decided } from "#domain/Decisions";
import { agree, type Agreed, charged, due, offCharged } from "#domain/Discount";
import { isRefused, NotFound, type Reason, reasonOf } from "#domain/Errors";
import type { OptionValueId, OrderId, ProductId, ServiceId, UpgradeId } from "#domain/Ids";
import { usualDays } from "#domain/Invoices";
import type { Currency, Money } from "#domain/Money";
import { rangeFrom } from "#domain/Options";
import type { PromotionCode } from "#domain/Promotions";
import * as Proration from "#domain/Proration";
import type { PlanInOrder } from "#domain/Purchases";
import type { Choosable } from "#domain/Selling";
import * as Tax from "#domain/Tax";
import type {
  CycleShare,
  AddonOffer,
  ChangeQuote,
  DecidedChange,
  OwnPlans,
  OwnServiceChange,
  PlanOffer,
  ServiceChange,
  ServiceOption,
  ChangeAddon,
  StaffPlans,
  StaffServiceChange,
  WantedChange,
} from "#domain/Upgrades";
import { type ChangeStart, type ExchangeBy, isLiveService, isSold } from "#domain/Vocabulary";
import { during, named } from "#localization/Counted";
import { changeName } from "#localization/Ordered";

import { Actor, columns } from "./Actor.ts";
import * as Blocks from "./Blocks.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Decisions from "./Decisions.ts";
import * as Domains from "./Domains.ts";
import * as IncludedDomains from "./IncludedDomains.ts";
import * as Invoices from "./Invoices.ts";
import { alignPlan, changePlan, mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import { Account, accountMoney, accountWording, auditAccount, first, inPart, known, Office } from "./Operation.ts";
import * as Ordering from "./Ordering.ts";
import * as PanelPackages from "./PanelPackages.ts";
import * as PlannedChanges from "./PlannedChanges.ts";
import { isBilled, isPlanned, plannedOn } from "./PlannedChanges.ts";
import * as Pricing from "./Pricing.ts";
import * as Promotions from "./Promotions.ts";
import { namedNow } from "./Purchases.ts";
import { ofProduct } from "./Reference.ts";
import * as Services from "./Services.ts";
import * as Stock from "./Stock.ts";
import * as Taxes from "./Taxes.ts";
import * as TimeToPay from "./TimeToPay.ts";
import * as Traits from "./Traits.ts";
import * as UnusedTime from "./UnusedTime.ts";
import * as UsagePrices from "./UsagePrices.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

/**
 * The number of the next renewal of a service: its lines so far, of which the
 * first one paid for its beginning. Days until another due day are no renewal.
 */
export const nextRenewal = Effect.fn("Upgrades.nextRenewal")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const lines = yield* read.query.invoiceItems.findMany({
    columns: { id: true },
    where: { serviceId: id, kind: "service", moves: false, standing: { ne: "withdrawn" } },
  });
  return Math.max(1, lines.length);
});

/** Nothing goes back of what was paid. */
const keepsAll: ReadonlyArray<UnusedTime.Part> = [];

export interface Situation {
  /** Who wants to change it. Staff can make some changes that customers cannot. */
  readonly by: ExchangeBy;
  readonly service: Services.Service;
  readonly product: Pricing.Product;
  /** The service that it is an add-on for. */
  readonly parent: Services.Service | undefined;
  readonly buyer: Pricing.Buyer;
  /** Who decides in place of the list what it costs. */
  readonly deciders: Pricing.Deciders;
  readonly renewal: number;
}

/** The product of a service. What is none of the products is as staff have written it, and changes only with them. */
const productOf = Effect.fnUntraced(function* ({ productId }: Services.Service) {
  const { customer } = yield* Account;
  return Predicate.isNull(productId)
    ? yield* Ledger.refuse("upgrade_not_offered")
    : yield* known(Pricing.findProduct(productId, customer.currency));
});

/** The change that a service gets with its next renewal. */
const plannedOf = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  return yield* read.query.upgrades.findFirst({ where: { serviceId: id, ...isPlanned } });
});
type Upgrade = NonNullable<Effect.Success<ReturnType<typeof plannedOf>>>;

const situationOf = Effect.fnUntraced(function* (service: Services.Service, by: ExchangeBy) {
  const { customer } = yield* Account;
  yield* Services.requireChangeable(service);
  const planned = yield* plannedOf(service.id);
  if (planned !== undefined && isBilled(planned, service)) return yield* Ledger.refuse("change_billed");
  const buyer = yield* Pricing.buyerOf(customer);
  return {
    by,
    service,
    product: yield* productOf(service),
    parent: Predicate.isNull(service.parentId) ? undefined : yield* Services.serviceFrom(service.parentId),
    buyer,
    deciders: yield* Pricing.decidersFor(buyer),
    renewal: yield* nextRenewal(service.id),
  } satisfies Situation;
});

/** What the catalogue asks for each period of a service as it is, if that were billed in the cycle. */
export const listedIn = Effect.fn("Upgrades.listedIn")(function* (service: Services.Service, cycle: Cycle.Recurring) {
  const { customer } = yield* Account;
  const product = yield* productOf(service);
  const { choices, quantity } = service;
  const buyer = yield* Pricing.buyerOf(customer);
  const listed = yield* Pricing.list(product, buyer, { cycle, choices, quantity, has: choices });
  const renewal = yield* Pricing.renewalOf(service.promotionId, product, listed, yield* nextRenewal(service.id), buyer);
  return agree(renewal.price);
});

/** The choices that another product has too. */
const choicesIn = (product: Pricing.Product, choices: Choices): Choices => {
  const values = pipe(
    product.optionGroups,
    Array.flatMap(Struct.get("options")),
    Array.flatMap(Struct.get("values")),
    Array.map(Struct.get("id")),
    HashSet.fromIterable,
  );
  return Array.filter(choices, ({ value }) => HashSet.has(values, value));
};

/** What one costs once the promotion of its service is over, as long as there is one. */
const regularIn = ({ promotionId }: Services.Service, regularPrice: Services.Service["regularPrice"]) =>
  promotionId === null ? null : regularPrice;

/** How an amount comes about that is for no days. */
const whole = (amount: Amount.Amount): ReadonlyArray<Proration.Share> =>
  amount === 0 ? [] : [{ price: amount, days: 1, of: 1, amount }];

/** How many more of a product a service has after a change. */
const moreOf = (
  service: Pick<Services.Service, "productId" | "quantity">,
  to: { readonly productId: ProductId; readonly quantity: number },
) => Math.max(0, to.quantity - (to.productId === service.productId ? service.quantity : 0));

const unlowered: { readonly promotion: Pricing.Promotion | null; readonly off: Amount.Amount } = {
  promotion: null,
  off: Amount.zero,
};

/** What is left to pay for a change with a promotion. Somebody who has a code for nothing is told so. */
const lowered = Effect.fnUntraced(function* (
  code: PromotionCode,
  {
    cycle,
    owed,
    product,
  }: { readonly owed: Amount.Amount; readonly product: Pricing.Product; readonly cycle: Cycle.Cycle },
  buyer: Pricing.Buyer,
) {
  const promotion = yield* Pricing.usablePromotion(code, buyer, (yield* Office).today);
  if (promotion.subject._tag !== "Changes") return yield* Ledger.refuse("promotion_for_orders");
  if (!Pricing.namesChange(promotion, product, cycle)) return yield* Ledger.refuse("promotion_other_change");
  yield* Pricing.requireContents(promotion, buyer, { products: [product.id], sum: owed });
  const off = offCharged(promotion.discount, owed, buyer.terms, product, buyer.currency);
  return off === 0
    ? yield* Ledger.refuse("promotion_nothing_due")
    : { promotion, off, due: Amount.subtract(owed, off) };
});

/**
 * What a change costs now and from then on. A negative `due` is what goes back
 * of what was paid, which is a part of the lines in `back`. What comes with
 * the renewal or for nothing leaves the time as it is that is paid for.
 */
const price = Effect.fn("Upgrades.price")(function* (
  { service, product: old, parent, buyer, deciders, renewal }: Situation,
  product: Pricing.Product,
  { promotion: code, ...wanted }: Omit<WantedChange, "productId">,
  starts: ChangeStart,
) {
  const { settings, today } = yield* Office;
  const isSame = product.id === old.id;
  // There is no price left that could change.
  if (service.status === "completed") return yield* Ledger.refuse("upgrade_not_offered");
  if (!isSame && !isSold(product.status)) return yield* Ledger.refuse("product_not_available");
  const more = moreOf(service, { productId: product.id, quantity: wanted.quantity });
  if (Predicate.isNotNull(product.stock) && product.stock < more) return yield* Ledger.refuse("products_in_stock");
  if (wanted.quantity > 1 && product.quantities !== "scaling") return yield* Ledger.refuse("quantity_not_offered");
  const inList = yield* Pricing.list(product, buyer, { ...wanted, has: service.choices });
  const { cycle, choices, quantity } = inList;
  const isUnchanged =
    isSame &&
    cycle === service.cycle &&
    quantity === service.quantity &&
    Equal.equals(HashSet.fromIterable(choices), HashSet.fromIterable(service.choices));
  if (isUnchanged) return yield* Ledger.refuse("upgrade_changes_nothing");
  if ((cycle === "onetime") !== (service.cycle === "onetime")) return yield* Ledger.refuse("upgrade_not_offered");
  // An add-on is paid together with its service, so it can only follow that one.
  if (parent !== undefined && cycle !== service.cycle && cycle !== parent.cycle) {
    return yield* Ledger.refuse("upgrade_not_offered");
  }

  const listed = yield* Pricing.decide(inList, product, deciders, buyer, {
    together: quantity,
    addonOf: parent?.productId ?? null,
    service: service.id,
  });
  const { price: full } = yield* Pricing.renewalOf(service.promotionId, product, listed, renewal, buyer);
  const recurring = charged(full, buyer.terms, product);
  const before = due(service.recurringAmount, buyer.terms, old);
  const ofPlan: ReadonlyArray<Decided> = Array.fromNullishOr(listed.decided);
  const quote = {
    product,
    cycle,
    quantity,
    choices,
    labels: listed.labels,
    decided: ofPlan,
    recurringAmount: agree(Cycle.isRecurring(cycle) ? full : Amount.zero),
    regularPrice: listed.decided === null ? null : regularIn(service, listed.each.price),
    back: keepsAll,
    ...unlowered,
  };
  if (starts !== "paid") {
    if (starts === "renewal" && Predicate.isNull(service.nextInvoice))
      return yield* Ledger.refuse("upgrade_not_offered");
    return {
      ...quote,
      anchorDay: service.anchorDay,
      period: undefined,
      shares: { credit: [], charge: [] },
      credit: Amount.zero,
      charge: Amount.zero,
      due: Amount.zero,
    };
  }

  const remaining = (amount: Amount.Amount): ReadonlyArray<Proration.Share> =>
    Cycle.isRecurring(service.cycle) && Predicate.isNotNull(service.nextDue)
      ? Proration.shares(amount, service.cycle, service.nextDue, service.anchorDay, today)
      : [];
  const begun = parent === undefined ? Pricing.begin(product, buyer, cycle, today) : Pricing.join(parent, cycle, today);
  const settle = Effect.fnUntraced(function* () {
    if (cycle !== service.cycle) {
      const { amount, period, shares = whole(amount) } = begun.first(recurring);
      return { shares: { credit: remaining(before), charge: shares }, period };
    }
    if (cycle === "onetime") {
      const { fees } = yield* Pricing.list(old, buyer, { ...service, has: service.choices });
      const { price: paid } = Pricing.charged(fees, buyer, old);
      return { shares: { credit: whole(paid), charge: whole(recurring) }, period: undefined };
    }
    return {
      shares: { credit: remaining(before), charge: remaining(recurring) },
      period:
        Predicate.isNotNull(service.nextDue) && service.nextDue > today
          ? { start: today, end: service.nextDue }
          : undefined,
    };
  });
  const { period, shares: byDays } = yield* settle();
  const [credit, usual] = [Proration.sum(byDays.credit), Proration.sum(byDays.charge)];
  const changing = yield* deciders.change({
    service: service.id,
    from: { product: old.id, ...Struct.pick(service, ["cycle", "quantity", "choices"]) },
    to: { product: product.id, cycle, quantity, choices },
    charge: usual,
    credit,
  });
  const charge = Option.match(changing, { onNone: () => usual, onSome: ({ answer }) => answer.charge });
  // What was decided does not come about by days.
  const shares = Option.isNone(changing) ? byDays : { ...byDays, charge: whole(charge) };
  const decided: ReadonlyArray<Decided> = [
    ...ofPlan,
    ...Array.map(Array.fromOption(changing), ({ answer: { reason }, by }) => ({
      by,
      reason,
      decision: { _tag: "Change", usual, decided: charge } as const,
    })),
  ];
  const priced = {
    ...quote,
    decided,
    anchorDay: cycle === service.cycle ? service.anchorDay : begun.anchorDay,
    period,
    shares,
    credit,
    charge,
  };
  const owed = Amount.subtract(charge, credit);
  if (code !== undefined) {
    const matter = { owed: Amount.max(Amount.zero, owed), product, cycle };
    return { ...priced, ...(yield* lowered(code, matter, buyer).pipe(inPart("promotion"))) };
  }
  if (owed >= 0) return { ...priced, due: owed };
  if (!settings.creditDowngrades) {
    return cycle === service.cycle ? { ...priced, due: Amount.zero } : yield* Ledger.refuse("upgrade_paid_ahead");
  }
  // A promotion may have made what was really paid less than its price.
  const lines = yield* Services.unusedLines(service.id, today);
  const refundable = Amount.subtract(UnusedTime.sumOf(lines), charge);
  const returned = Amount.max(Amount.zero, Amount.min(Amount.negate(owed), refundable));
  return { ...priced, due: Amount.negate(returned), back: UnusedTime.lowered(lines, returned) };
});
type Priced = Effect.Success<ReturnType<typeof price>>;

/** What a change comes to with the taxes: an invoice for it, or the credit notes over what was paid. */
const settled = Effect.fnUntraced(function* (
  situation: Situation,
  { back, due: asked, product }: Priced,
  /** Whether somebody decides about it, or only chooses what to look at. */
  billing: typeof Pricing.expected | typeof Pricing.invoiced,
) {
  if (Array.isReadonlyArrayEmpty(back)) {
    return yield* billing(situation.buyer, [{ amount: asked, ...Struct.pick(product, ["taxable", "taxClassId"]) }]);
  }
  const { taxes } = situation.buyer;
  const { translate } = yield* accountWording;
  const returned = yield* UnusedTime.worthOf(back);
  return {
    due: yield* accountMoney(Amount.negate(returned.total)),
    subtotal: yield* accountMoney(Amount.negate(returned.subtotal)),
    taxes: Array.map(Tax.charges(returned, translate), (tax) => ({
      ...tax,
      base: Amount.negate(tax.base),
      amount: Amount.negate(tax.amount),
    })),
    taxInclusive: taxes.inclusive,
  };
});

export const inMoney = Effect.fnUntraced(function* ({ amount, price: full, ...days }: Proration.Share) {
  return { ...days, price: yield* accountMoney(full), amount: yield* accountMoney(amount) } satisfies CycleShare;
});

/** What somebody reads that something costs from now on. Customers read what they pay in the end, with the taxes. */
const costing = ({ buyer: { taxes }, by }: Situation, before: Money, { taxable, taxClassId }: Tax.Taxable): Money =>
  by === "customer" ? Tax.expected(taxes, [{ amount: before.amount, taxable, taxClassId }], before.currency) : before;

/** What a private customer is told who can withdraw from a change. One that costs nothing now has nothing to go back. */
export const noticeOf = Effect.fn("Upgrades.noticeOf")(function* ({
  due: asked,
  product,
}: Pick<Priced, "due"> & { readonly product: Pick<Priced["product"], "name" | "withdrawable"> }) {
  if (asked <= 0) return null;
  const { customer } = yield* Account;
  const { settings, today } = yield* Office;
  const { translate } = yield* accountWording;
  const isExempt = product.withdrawable === "never";
  return WithdrawalRights.noticeOf(
    WithdrawalRights.ruleOf(settings, customer),
    { canWait: false, isExempt, isFree: false },
    { domains: [], exempt: isExempt ? [translate(product.name)] : [], today },
  );
});

/** A code that does not count for a change, and why. */
interface RefusedCode {
  readonly code: PromotionCode;
  readonly refusal: Reason;
}

/** What is told of a change before it is ordered. */
export const shown = Effect.fnUntraced(function* (situation: Situation, priced: Priced, refused?: RefusedCode) {
  const { terms } = situation.buyer;
  const recurring = due(priced.recurringAmount, terms, priced.product);
  const { currency } = yield* Account;
  const taxedAs = yield* Taxes.ofDomains;
  const { includedDomain } = priced.product;
  const changed = yield* IncludedDomains.changedBy(situation.service, { includedDomain, cycle: priced.cycle });
  return {
    ...Struct.pick(priced, ["cycle", "quantity", "choices", "labels"]),
    product: Struct.pick(priced.product, ["id", "name"]),
    recurring: costing(situation, yield* accountMoney(recurring), priced.product),
    credit: yield* accountMoney(priced.credit),
    charge: yield* accountMoney(priced.charge),
    promotion:
      refused === undefined
        ? priced.promotion === null
          ? null
          : { code: priced.promotion.code, off: yield* accountMoney(priced.off), refusal: null }
        : { ...refused, off: yield* accountMoney(Amount.zero) },
    shares: {
      credit: yield* Effect.forEach(priced.shares.credit, inMoney),
      charge: yield* Effect.forEach(priced.shares.charge, inMoney),
    },
    ...(yield* settled(situation, priced, Pricing.invoiced)),
    period: priced.period ?? null,
    usage: yield* UsagePrices.offersFor(priced.product, situation.buyer),
    domains: IncludedDomains.changesIn(changed, (agreed, domain) =>
      costing(
        situation,
        { amount: due(agreed, terms, taxedAs(domain)), currency: Struct.pick(currency, ["code", "decimals"]) },
        taxedAs(domain),
      ),
    ),
    withdrawal: yield* noticeOf(priced),
  } satisfies ChangeQuote;
});

/** The products that a service can be changed to by whoever wants that. */
const exchangesOf = ({ by, product }: Situation): ReadonlyArray<ProductId> =>
  Array.flatMap(product.exchanges, (exchange) =>
    by === "staff" || exchange.by === "customer" ? [exchange.upgradeId] : [],
  );

const targetOf = Effect.fnUntraced(function* (situation: Situation, id: ProductId) {
  const { buyer, product } = situation;
  if (id === product.id) return product;
  return Array.contains(exchangesOf(situation), id)
    ? yield* known(Pricing.findProduct(id, buyer.currency))
    : yield* Ledger.refuse("upgrade_not_offered");
});

/** What an option of the product adds is not in its package. */
const sellsSpace = ({ optionGroups }: Pricing.Product): boolean =>
  Array.some(optionGroups, ({ options }) => Array.some(options, ({ moduleKey }) => moduleKey === "disk"));

/** Tells of some products which of them have less space than the service uses, as far as its panel has told both. */
const tooSmallAmong = Effect.fnUntraced(function* (
  { product: old, service: { id, serverId } }: Situation,
  products: ReadonlyArray<Pricing.Product>,
) {
  const { read } = yield* Database;
  const last = yield* read.query.usageDays.findFirst({
    columns: { amount: true },
    where: { serviceId: id, metric: "disk" },
    orderBy: { day: "desc" },
  });
  if (last === undefined || Predicate.isNull(serverId)) return () => false;
  const others = Array.filter(products, (product) => product.id !== old.id && !sellsSpace(product));
  const space = yield* PanelPackages.spaceAt(serverId, others);
  return (product: ProductId) => Option.exists(Record.get(space, product), (most) => most < last.amount);
});

/** The product that a customer or staff want. A customer gets none in which what they have has no room. */
const wantedOf = Effect.fnUntraced(function* (situation: Situation, id: ProductId) {
  const target = yield* targetOf(situation, id);
  if (situation.by === "staff") return target;
  const isTooSmall = yield* tooSmallAmong(situation, [target]);
  return isTooSmall(target.id) ? yield* Ledger.refuse("plan_too_small") : target;
});

/** What staff change of a service itself. */
type ChangeAlone = Omit<StaffServiceChange, "addons">;

/** Prices a change for its customer without making it. A code that does not count leaves the price as it is. */
export const quote = Effect.fn("Upgrades.quote")(function* (
  id: ServiceId,
  { promotion: code, ...change }: WantedChange,
) {
  yield* Promotions.limitCodes(code ?? null);
  const situation = yield* situationOf(yield* Services.serviceOf(id), "customer");
  const target = yield* wantedOf(situation, change.productId);
  const usual = yield* price(situation, target, change, "paid");
  if (code === undefined) return yield* shown(situation, usual);
  const promoted = yield* price(situation, target, { ...change, promotion: code }, "paid").pipe(
    Pricing.judged("promotion"),
  );
  const answer = yield* Result.match(promoted, {
    onSuccess: (priced) => shown(situation, priced),
    onFailure: (refused) => shown(situation, usual, { code, refusal: reasonOf(refused) }),
  });
  yield* Promotions.noteRefusal(answer.promotion);
  return answer;
});

/** The same for staff. */
export const staffQuote = Effect.fn("Upgrades.staffQuote")(function* (
  id: ServiceId,
  { starts, ...change }: ChangeAlone,
) {
  const situation = yield* situationOf(yield* Services.serviceOf(id), "staff");
  const target = yield* wantedOf(situation, change.productId);
  return yield* shown(situation, yield* price(situation, target, change, starts));
});

/**
 * What staff want of a service together with add-ons: what the change costs, which is nothing if the service stays as it
 * is, and the service as the add-ons find it.
 */
export const withAddons = Effect.fn("Upgrades.withAddons")(function* (
  id: ServiceId,
  { starts, ...change }: ChangeAlone,
) {
  const service = yield* Services.serviceOf(id);
  const situation = yield* situationOf(service, "staff");
  // What comes later is billed by the renewal, which knows of no add-ons that there are not yet.
  if (starts === "renewal") return yield* Ledger.refuse("upgrade_not_offered");
  const product = yield* wantedOf(situation, change.productId);
  const priced = yield* price(situation, product, change, starts).pipe(
    Effect.catchTag("Refused", (refused) =>
      refused.rule === "upgrade_changes_nothing" ? Effect.succeed(null) : Effect.fail(refused),
    ),
  );
  if (priced === null) return { situation, priced, parent: { product, service } };
  const nextDue = starts === "paid" && priced.cycle !== service.cycle ? (priced.period?.end ?? null) : service.nextDue;
  return {
    situation,
    priced,
    parent: {
      product,
      service: {
        ...service,
        ...Struct.pick(priced, ["cycle", "quantity", "choices", "recurringAmount", "anchorDay"]),
        productId: product.id,
        nextDue,
      },
    },
  };
});

/** The options that a product has for somebody in a cycle. */
export const optionsIn = (
  product: Pricing.Product,
  cycle: Cycle.Cycle,
  buyer: Pricing.Buyer,
  currency: Currency,
  choices: Choices = [],
): ReadonlyArray<ServiceOption> => {
  const held = (id: OptionValueId) => Array.findFirst(choices, ({ value }) => value === id);
  return pipe(
    Array.flatMap(product.optionGroups, Struct.get("options")),
    Array.map(({ hidden, values, ...option }) => {
      const offered = Array.map(
        Array.filter(values, (value) => buyer.seesHidden || Option.isSome(held(value.id)) || !(hidden || value.hidden)),
        ({ name, prices, ...value }) => {
          const fees = Option.getOrElse(Pricing.feesIn(prices, cycle), () => Pricing.free);
          const { price: amount } = Pricing.charged(fees, buyer, product);
          return { id: value.id, name, price: { amount, currency: Struct.pick(currency, ["code", "decimals"]) } };
        },
      );
      return Array.isReadonlyArrayNonEmpty(offered)
        ? Option.some<ServiceOption>({
            ...Struct.pick(option, ["id", "name", "kind", "unit"]),
            ...rangeFrom(
              option,
              Option.match(held(offered[0].id), { onNone: () => 0, onSome: Struct.get("quantity") }),
            ),
            values: offered,
          })
        : Option.none();
    }),
    Array.getSomes,
  );
};

/** What can be chosen for a product in one of its cycles, with what each costs a buyer. */
export const choosableIn = (
  product: Pricing.Product,
  cycle: Cycle.Cycle,
  buyer: Pricing.Buyer,
  currency: Currency,
): Choosable => ({
  options: optionsIn(product, cycle, buyer, currency),
  addons: Array.map(product.addons, (addon) => ({
    ...Struct.pick(addon, ["id", "name", "quantities"]),
    price: pipe(
      Pricing.offerIn(addon, cycle),
      Option.map(({ fees }) => ({ amount: Pricing.charged(fees, buyer, addon).price, currency })),
      Option.getOrNull,
    ),
  })),
});

/** The plans that a service has or can have, in each cycle that they may have, its own plan first. */
const reachable = Effect.fnUntraced(function* (situation: Situation) {
  const { product, service } = situation;
  const products = yield* Effect.forEach([product.id, ...exchangesOf(situation)], (target) =>
    targetOf(situation, target),
  );
  return Array.flatMap(products, (target) =>
    Array.map(target.payType === "recurring" ? Cycle.Recurring.literals : [target.payType], (cycle) => ({
      target,
      cycle,
      quantity: service.quantity,
      choices: choicesIn(target, service.choices),
    })),
  );
});

/** A plan in a cycle, with what it costs once it is there. Nothing if it cannot be had like this. */
const offered = Effect.fnUntraced(
  function* (
    situation: Situation,
    { target, ...wanted }: Effect.Success<ReturnType<typeof reachable>>[number],
    starts: ChangeStart,
  ) {
    const { currency } = yield* Account;
    const { buyer, product, service } = situation;
    const shownIn = Struct.pick(currency, ["code", "decimals"]);
    const isNow = target.id === product.id && wanted.cycle === service.cycle;
    const change = isNow ? null : yield* price(situation, target, wanted, starts);
    return Option.some({
      change,
      offer: {
        product: Struct.pick(target, ["id", "name"]),
        cycle: wanted.cycle,
        quantities: target.quantities,
        recurring: costing(
          situation,
          { amount: due((change ?? service).recurringAmount, buyer.terms, target), currency: shownIn },
          target,
        ),
        choices: wanted.choices,
        options: Array.map(
          optionsIn(target, wanted.cycle, buyer, shownIn, service.choices),
          ({ values, ...option }): ServiceOption => ({
            ...option,
            values: Array.map(values, ({ price: each, ...value }) => ({
              ...value,
              price: costing(situation, each, target),
            })),
          }),
        ),
      } satisfies PlanOffer,
    });
  },
  // What a plugin does not say just now is no reason to say that there is no such plan.
  Effect.catchIf(
    (error) => isRefused(error) && error.rule !== "decision_failed",
    () => Effect.succeedNone,
  ),
);

/** By what some plans are compared, and how much each has of that. */
const comparing = Effect.fnUntraced(function* (offers: ReadonlyArray<PlanOffer>) {
  const traits = yield* Traits.ofProducts(Array.map(offers, ({ product }) => product.id));
  return {
    traits: Array.map(traits, Struct.pick(["id", "name"])),
    traitsOf: ({ product }: PlanOffer) =>
      Record.fromEntries(
        Array.flatMap(traits, ({ had, id }) =>
          Option.match(Record.get(had, product.id), { onNone: () => [], onSome: (value) => [[id, value] as const] }),
        ),
      ),
  };
});

/** What a service has and can have instead, with the options of each. */
export const plans = Effect.fn("Upgrades.plans")(function* (id: ServiceId) {
  const situation = yield* situationOf(yield* Services.serviceOf(id), "customer");
  const all = yield* reachable(situation);
  const found = yield* Effect.forEach(all, (one) => offered(situation, one, "paid"));
  const offers = Array.map(Array.getSomes(found), Struct.get("offer"));
  const { traits, traitsOf } = yield* comparing(offers);
  const isTooSmall = yield* tooSmallAmong(situation, Array.map(all, Struct.get("target")));
  return {
    traits,
    plans: Array.map(offers, (offer) => ({
      ...offer,
      traits: traitsOf(offer),
      isTooSmall: isTooSmall(offer.product.id),
    })),
  } satisfies OwnPlans;
});

/** The add-ons that a service can get together with a change to a plan. */
const addonsWith = Effect.fnUntraced(function* (
  { buyer, service }: Situation,
  product: Pricing.Product,
  cycle: Cycle.Cycle,
) {
  const addons = Array.flatMap(yield* Pricing.addonsFor(service, product, buyer), (addon) =>
    Option.match(Pricing.offerIn(addon, cycle), {
      onNone: () => [],
      onSome: (offer) => [{ addon, cycle: offer.cycle, fees: Pricing.charged(offer.fees, buyer, addon) }],
    }),
  );
  return yield* Effect.forEach(
    addons,
    Effect.fnUntraced(function* ({ addon, cycle: billed, fees }) {
      return {
        ...Struct.pick(addon, ["id", "name", "quantities"]),
        cycle: billed,
        price: yield* accountMoney(fees.price),
      } satisfies ChangeAddon;
    }),
  );
});

/** The same for staff, who can also have it come with the renewal, and compare the plans as in the store. */
export const staffPlans = Effect.fn("Upgrades.staffPlans")(function* (id: ServiceId) {
  const situation = yield* situationOf(yield* Services.serviceOf(id), "staff");
  const found = Array.getSomes(
    yield* Effect.forEach(
      yield* reachable(situation),
      Effect.fnUntraced(function* (one) {
        const atOnce = yield* offered(situation, one, "paid");
        return Option.isSome(atOnce)
          ? Option.some({ ...atOnce.value, target: one.target, isAtOnce: true })
          : Option.map(yield* offered(situation, one, "renewal"), (later) => ({
              ...later,
              target: one.target,
              isAtOnce: false,
            }));
      }),
    ),
  );
  const { traits, traitsOf } = yield* comparing(Array.map(found, Struct.get("offer")));
  return {
    renewal: situation.service.nextInvoice,
    areTaxesAdded: !situation.buyer.taxes.inclusive && !Tax.isFree(situation.buyer.taxes),
    traits,
    plans: yield* Effect.forEach(
      found,
      Effect.fnUntraced(function* ({ change, isAtOnce, offer, target }) {
        const costs = isAtOnce && change !== null;
        return {
          ...offer,
          due: costs ? (yield* settled(situation, change, Pricing.expected)).due : null,
          traits: traitsOf(offer),
          addons: yield* addonsWith(situation, target, offer.cycle),
        };
      }),
    ),
  } satisfies StaffPlans;
});

/** Whether staff can sell an add-on for a service as it is now. What cannot be changed gets none either. */
export const takesAddons = Effect.fn("Upgrades.takesAddons")(
  function* (service: Services.Service) {
    if (Predicate.isNotNull(service.parentId) || Predicate.isNull(service.productId)) return false;
    const situation = yield* situationOf(service, "staff");
    return Array.isReadonlyArrayNonEmpty(yield* addonsWith(situation, situation.product, service.cycle));
  },
  Effect.catchIf(isRefused, () => Effect.succeed(false)),
);

/**
 * Withdraws the changes of a service that wait for payment. One that was made stays, and is owed for. Why that is so is on the
 * credit note: somebody wanted it, or nobody has paid in the time for which the change had its price.
 */
export const withdraw = Effect.fn("Upgrades.withdraw")(function* (
  id: ServiceId,
  reason: "changeWithdrawn" | "neverPaid",
) {
  const lines = Array.filter(
    yield* Services.openLines(id),
    (line) => line.kind === "upgrade" && !Services.isMade(line),
  );
  const { customer } = yield* Account;
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(lines, messages.invoice[reason]);
  // Whoever has withdrawn it knows that it does not come.
  if (reason === "neverPaid") {
    const dropped = Array.dedupe(Array.flatMap(lines, ({ upgradeId }) => Array.fromNullishOr(upgradeId)));
    yield* Effect.forEach(
      dropped,
      (upgradeId) => mailCustomer(customer.id, { _tag: "ChangeDropped", serviceId: id, upgradeId }),
      { discard: true },
    );
  }
  return Array.isReadonlyArrayNonEmpty(lines);
});

/** Has a service stay as it is, whether what was to come waits for its payment or for the renewal. */
export const giveUp = Effect.fn("Upgrades.giveUp")(function* (id: ServiceId) {
  const service = yield* Services.serviceOf(id);
  const planned = yield* plannedOf(id);
  if (planned !== undefined && isBilled(planned, service)) return yield* Ledger.refuse("change_billed");
  const wasPlanned = yield* PlannedChanges.giveUp(id);
  const wasOrdered = yield* withdraw(id, "changeWithdrawn");
  return wasPlanned || wasOrdered
    ? yield* auditAccount({ _tag: "ChangeWithdrawn", ...(yield* Services.reference(service)) })
    : yield* new NotFound();
});

/**
 * When a service is paid for in full and when it ends after a change. With
 * another product or cycle the number of periods is counted anew, from the one
 * that runs then. The days that another product lasts begin with the change.
 */
const limits = Effect.fnUntraced(function* (
  service: Services.Service,
  { anchorDay, cycle, productId }: Pick<Upgrade, "anchorDay" | "cycle" | "productId">,
  begun: {
    readonly on: CalendarDate.CalendarDate;
    /** The first day after the first period that counts. */
    readonly paidUntil: CalendarDate.CalendarDate | null;
  },
) {
  const isSame = productId === service.productId;
  if (isSame && cycle === service.cycle) return {};
  const old = yield* Services.productOf(service);
  const { periods, termDays } = (yield* Services.productOf({ productId })) ?? { periods: null, termDays: null };
  const completesOn =
    Cycle.isRecurring(cycle) && Predicate.isNotNull(begun.paidUntil) && Predicate.isNotNull(periods)
      ? Cycle.after(cycle, begun.paidUntil, periods - 1, anchorDay)
      : null;
  if (isSame) return { completesOn };
  // A day that staff have chosen stays.
  const isFree = Predicate.isNotNullish(old?.termDays) || Predicate.isNull(service.endsOn);
  return { completesOn, ...(isFree ? yield* Services.lasting(begun.on, termDays) : {}) };
});

/** The same for one that comes with the renewal on a day, whose first period is the one that begins then. */
const limitsFrom = (service: Services.Service, change: Upgrade, on: CalendarDate.CalendarDate) =>
  limits(service, change, {
    on,
    paidUntil: Option.getOrNull(Cycle.next(change.cycle, on, change.anchorDay)),
  });

/** A service as its renewals bill it. */
export type Renewed<S = Services.Service> = S & {
  /** The day from which on it is something else than now. */
  readonly changesOn: CalendarDate.CalendarDate | null;
};

/**
 * Services as they are from their next renewal on. One that gets another plan or term with that is billed for it,
 * although it has the old one until the day comes.
 */
export const asRenewed = Effect.fn("Upgrades.asRenewed")(function* <S extends Services.Service>(
  services: ReadonlyArray<S>,
) {
  const { read } = yield* Database;
  const changes = Array.isReadonlyArrayEmpty(services)
    ? []
    : yield* read.query.upgrades.findMany({
        where: { serviceId: { in: Array.map(services, Struct.get("id")) }, ...isPlanned },
        with: { product: { columns: { ...ofProduct.columns, taxable: true, taxClassId: true } } },
      });
  return yield* Effect.forEach(
    services,
    Effect.fnUntraced(function* (service) {
      const change = Array.findFirst(changes, ({ serviceId }) => serviceId === service.id);
      if (Option.isNone(change) || Predicate.isNull(change.value.startsOn)) {
        return { ...service, changesOn: null } satisfies Renewed<S>;
      }
      const { product, startsOn, ...upgrade } = change.value;
      return {
        ...service,
        ...Struct.pick(upgrade, [
          "productId",
          "cycle",
          "quantity",
          "choices",
          "recurringAmount",
          "regularPrice",
          "anchorDay",
        ]),
        ...(yield* limitsFrom(service, { ...upgrade, startsOn }, startsOn)),
        product,
        // What was planned for its price is about the plan that it has now.
        planned: null,
        changesOn: startsOn,
      } satisfies Renewed<S>;
    }),
  );
});

/** Keeps what a service costs from now on. No promotion lowers it any more. */
export const agreeOn = Effect.fn("Upgrades.agreeOn")(function* (
  { changesOn, id }: Pick<Renewed, "changesOn" | "id">,
  recurringAmount: Agreed,
) {
  if (Predicate.isNull(changesOn))
    return yield* Services.update(id, { promotionId: null, regularPrice: null, recurringAmount });
  const writer = yield* Writer;
  return yield* writer.update(tables.upgrades).set({ recurringAmount }).where(plannedOn(id));
});

/** Makes a service another product or bills it for another time, and the domains go along that come with that or do not. */
const become = Effect.fnUntraced(function* (
  service: Services.Service,
  values: Services.Values & Pick<Services.Service, "cycle" | "productId">,
) {
  const { read } = yield* Database;
  const { cycle, productId } = values;
  const product =
    productId === null
      ? undefined
      : yield* read.query.products.findFirst({ where: { id: productId }, columns: { includedDomain: true } });
  const changed = yield* IncludedDomains.changedBy(service, {
    cycle,
    includedDomain: product?.includedDomain ?? null,
  });
  const [gained, lost] = Array.partition(changed, ({ domain, isIncluded }) =>
    isIncluded ? Result.succeed(domain) : Result.fail(domain),
  );
  // The log calls the service what it is at that moment.
  yield* Domains.include(lost, null);
  yield* Services.update(service.id, values);
  yield* Domains.include(gained, service.id);
});

/** Makes a change, once. Answers whether it was made only now. */
const apply = Effect.fnUntraced(function* (id: UpgradeId, end: CalendarDate.CalendarDate | null) {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { upgrades } = tables;
  const upgrade = yield* first(
    writer
      .update(upgrades)
      .set({
        appliedOn: today,
        formerDue: tables.services.nextDue,
        formerAnchorDay: tables.services.anchorDay,
      })
      .from(tables.services)
      .where(and(eq(upgrades.id, id), isNull(upgrades.appliedOn), eq(tables.services.id, upgrades.serviceId)))
      .returning(getColumns(upgrades)),
  );
  if (upgrade === undefined) return false;
  const { serviceId, productId, cycle, quantity, choices, recurringAmount, anchorDay, starts, startsOn } = upgrade;
  const service = yield* Services.serviceFrom(serviceId);
  // Only what is paid at once begins a period of its own.
  const isAnew = starts === "paid" && cycle !== service.cycle;
  yield* Stock.takeLast([{ productId, quantity: moreOf(service, upgrade) }]);
  const nextDue = isAnew ? end : service.nextDue;
  const ends = Predicate.isNull(startsOn)
    ? yield* limits(service, upgrade, { on: today, paidUntil: nextDue })
    : yield* limitsFrom(service, upgrade, startsOn);
  yield* become(service, {
    productId,
    cycle,
    quantity,
    choices,
    recurringAmount,
    regularPrice: regularIn(service, upgrade.regularPrice),
    anchorDay,
    ...(isAnew ? { nextDue, nextInvoice: nextDue } : {}),
    ...ends,
    // What is paid for already may be all that the new plan asks for.
    ...(service.status === "active"
      ? { status: Services.runningStatus({ completesOn: service.completesOn, nextDue, ...ends }) }
      : {}),
  });
  yield* changePlan(serviceId, id);
  yield* mailCustomer(service.customerId, { _tag: "ServiceChanged", serviceId });
  yield* auditAccount({ _tag: "UpgradeApplied", ...(yield* Services.reference(service)) });
  return true;
});

/** Whether a service is still what a change has made of it. After another one, that is the first to be taken back. */
export const isAsMade = (service: Services.Service, change: Upgrade): boolean =>
  change.appliedOn !== null &&
  isLiveService(service.status) &&
  service.productId === change.productId &&
  service.cycle === change.cycle &&
  service.quantity === change.quantity &&
  Equal.equals(HashSet.fromIterable(service.choices), HashSet.fromIterable(change.choices));

/**
 * Has a service be again what it was before a change that was made, as its customer has withdrawn from that. What it was
 * paid for then counts again. If that time is over meanwhile, it is billed from today on.
 */
export const takeBack = Effect.fn("Upgrades.takeBack")(function* (service: Services.Service, change: Upgrade) {
  const { today } = yield* Office;
  const { formerAnchorDay, formerDue, previousAmount, previousChoices, previousCycle, previousQuantity } = change;
  const former = {
    productId: change.previousProductId,
    cycle: previousCycle,
    quantity: previousQuantity,
    choices: previousChoices,
    recurringAmount: previousAmount,
    regularPrice: regularIn(service, change.previousRegularPrice),
  };
  // Only another cycle has begun a time of its own.
  const isAnew = change.cycle !== previousCycle && formerDue !== null;
  const nextDue = isAnew ? CalendarDate.max(formerDue, today) : service.nextDue;
  const anchorDay = isAnew ? (formerAnchorDay ?? service.anchorDay) : service.anchorDay;
  yield* Stock.giveBack([{ productId: change.productId, quantity: moreOf({ ...service, ...former }, change) }]);
  yield* become(service, {
    ...former,
    anchorDay,
    ...(isAnew ? { nextDue, nextInvoice: nextDue } : {}),
    ...(yield* limits(service, { ...former, anchorDay }, { on: today, paidUntil: nextDue })),
  });
  yield* alignPlan(service.id);
  yield* auditAccount({ _tag: "ChangeWithdrawn", ...(yield* Services.reference(service)) });
});

/** Makes a change that is paid for. If that was so before, its service may have been suspended for it since. */
export const paid = Effect.fn("Upgrades.paid")(function* (id: UpgradeId, lines: ReadonlyArray<Invoices.Item>) {
  const [line] = lines;
  if (!(yield* apply(id, line?.periodEnd ?? null))) yield* Services.relieve(lines);
});

/** Makes a change on the day of the renewal with which it comes. */
export const begin = Effect.fn("Upgrades.begin")(function* (id: UpgradeId) {
  yield* apply(id, null);
});

const planOf = (
  { name: product }: Pricing.Product,
  { cycle, quantity }: Pick<Services.Service, "cycle" | "quantity">,
): PlanInOrder => ({ product, cycle, quantity });

/** What a change leads to and what the service is until then, as both are written down. */
const exchangeOf = ({ product: old, service }: Situation, { product, ...wanted }: Priced) => ({
  ...Struct.pick(wanted, ["cycle", "quantity", "choices", "recurringAmount", "regularPrice"]),
  productId: product.id,
  previousProductId: old.id,
  previousCycle: service.cycle,
  previousQuantity: service.quantity,
  previousChoices: service.choices,
  previousAmount: service.recurringAmount,
  previousRegularPrice: service.regularPrice,
});

/** Writes down a change, which takes the place of any other that waits. */
const enter = Effect.fnUntraced(function* (situation: Situation, wanted: Priced, starts: ChangeStart) {
  const writer = yield* Writer;
  const { service } = situation;
  yield* withdraw(service.id, "changeWithdrawn");
  yield* PlannedChanges.giveUp(service.id);
  const { id } = yield* known(
    first(
      writer
        .insert(tables.upgrades)
        .values({
          ...exchangeOf(situation, wanted),
          about: namedNow({ ...service, product: situation.product }),
          serviceId: service.id,
          anchorDay: wanted.anchorDay,
          starts,
          startsOn: starts === "renewal" ? service.nextInvoice : null,
          askedBy: columns(yield* Actor).actor,
        })
        .returning({ id: tables.upgrades.id }),
    ),
  );
  return id;
});

/** Writes down who has decided about the price of a change that is ordered. */
export const recordDecided = (
  { service }: Pick<Situation, "service">,
  { decided }: Pick<Priced, "decided">,
  orderId: OrderId,
) => Decisions.record(Array.map(decided, (one) => ({ ...one, orderId, serviceId: service.id })));

/** Orders a change by itself. */
const place = (
  situation: Pick<Situation, "service">,
  wanted: Pick<Priced, "decided">,
  order: Parameters<typeof Ordering.enter>[0],
) => Effect.tap(Ordering.enter(order), ({ id }) => recordDecided(situation, wanted, id));

/** What a change is called on an invoice or a quote. */
const nameOf = (wording: Effect.Success<typeof accountWording>, { product: old, service }: Situation, wanted: Priced) =>
  named(wording, changeName(wording, { from: planOf(old, service), to: planOf(wanted.product, wanted) }), {
    domain: service.domain,
    quantity: 1,
  });

interface ChangeLine extends Tax.Line {
  readonly description: string;
}

/** What an invoice says of a change. */
const lineOf = Effect.fnUntraced(function* (
  { product: old }: Situation,
  { due: asked, off, period, product, promotion, shares }: Priced,
  upgradeId: UpgradeId,
  line: ChangeLine,
) {
  const wording = yield* accountWording;
  const { messages, translate } = wording;
  const described = during(wording, line.description, period);
  return {
    ...line,
    kind: "upgrade",
    upgradeId,
    description:
      promotion === null
        ? described
        : `${described}\n· ${messages.invoice.promotion(promotion.code, translate(product.name))}`,
    period,
    // What was agreed otherwise does not come about by days.
    parts:
      line.amount === asked && off === 0
        ? Proration.explained([
            ...Proration.named(translate(product.name), shares.charge),
            ...Array.map(Proration.named(messages.invoice.unused(translate(old.name)), shares.credit), (share) => ({
              ...share,
              amount: Amount.negate(share.amount),
            })),
          ])
        : [],
  } as const;
});

/** What an order says of the promotion that lowers what is paid for a change. */
const promotedBy = ({ off, promotion }: Priced, amount: Amount.Amount) => ({
  promotionId: promotion?.id ?? null,
  lowered: { amount, off },
});

/** The order for a change that is to be paid, and what its invoice says of it. */
const billed = Effect.fnUntraced(function* (
  situation: Situation,
  priced: Priced,
  upgradeId: UpgradeId,
  line: ChangeLine,
  beginsAtOnce: boolean | undefined,
) {
  const { due: total } = yield* Pricing.invoiced(situation.buyer, [line]);
  const withdrawal = yield* WithdrawalRights.grant({
    beginsAtOnce,
    isFree: false,
    canWait: false,
    isExempt: priced.product.withdrawable === "never",
  });
  const placed = yield* place(situation, priced, {
    upgradeId,
    total: total.amount,
    withdrawal,
    ...promotedBy(priced, line.amount),
  });
  // Whoever can withdraw keeps with a mail what they were told of that.
  if (withdrawal !== null) {
    yield* mailCustomer(situation.service.customerId, { _tag: "OrderConfirmation", orderId: placed.id });
  }
  return {
    line: yield* lineOf(situation, priced, upgradeId, line),
    orderId: placed.id,
    gateway: situation.service.gateway ?? undefined,
    payMethodId: situation.service.payMethodId ?? undefined,
  };
});

/** What is billed for a change at the prices of the catalogue. */
const ownLine = Effect.fnUntraced(function* (situation: Situation, wanted: Priced) {
  return {
    description: nameOf(yield* accountWording, situation, wanted),
    amount: wanted.due,
    ...Struct.pick(wanted.product, ["taxable", "taxClassId"]),
  } satisfies ChangeLine;
});

/** Makes a change for which nothing is due, and gives back what was paid for more than it needs. */
const makeAtOnce = Effect.fnUntraced(function* (situation: Situation, wanted: Priced, id: UpgradeId) {
  const { messages, translate } = yield* accountWording;
  yield* apply(id, wanted.period?.end ?? null);
  yield* UnusedTime.giveBack(wanted.back, {
    reason: messages.invoice.unused(translate(situation.product.name)),
    isMailed: true,
  });
});

/** Writes down a change for an order that has more in it. Gives the lines that bill it, or makes it if nothing is due. */
export const join = Effect.fn("Upgrades.join")(function* (situation: Situation, wanted: Priced, starts: ChangeStart) {
  const id = yield* enter(situation, wanted, starts);
  const written = { id, isExempt: wanted.product.withdrawable === "never" };
  if (wanted.due > 0) {
    return { ...written, lines: [yield* lineOf(situation, wanted, id, yield* ownLine(situation, wanted))] };
  }
  yield* makeAtOnce(situation, wanted, id);
  return { ...written, lines: [] };
});

/** Orders a change. If it is to be paid it is made when its invoice is, or at once if nothing is due. */
const ordered = Effect.fn("Upgrades.order")(function* (
  serviceId: ServiceId,
  { beginsAtOnce, starts, total: told, ...asked }: OwnServiceChange & Pick<StaffServiceChange, "starts">,
  by: ExchangeBy,
  /** Until when it is to be paid. Without it as long as any other order. */
  dueOn?: CalendarDate.CalendarDate,
) {
  const service = yield* Services.serviceOf(serviceId);
  yield* Blocks.admitOrder(service.customerId);
  if (asked.promotion !== undefined) yield* Pricing.lockPromotion(asked.promotion);
  const situation = yield* situationOf(service, by);
  const wanted = yield* price(situation, yield* wantedOf(situation, asked.productId), asked, starts);
  const id = yield* enter(situation, wanted, starts);
  // Nothing is paid for what comes with a renewal, or costs less, so that there is nothing to withdraw from.
  const free = {
    upgradeId: id,
    total: Amount.zero,
    isAccepted: true,
    withdrawal: null,
    ...promotedBy(wanted, Amount.zero),
  };
  if (starts === "renewal" && Predicate.isNotNull(service.nextInvoice)) {
    yield* place(situation, wanted, free);
    yield* auditAccount({
      _tag: "ChangePlanned",
      ...(yield* Services.reference(service)),
      startsOn: service.nextInvoice,
    });
    return undefined;
  }
  if (wanted.due <= 0) {
    yield* place(situation, wanted, free);
    yield* makeAtOnce(situation, wanted, id);
    return undefined;
  }
  const { line, orderId, ...invoice } = yield* billed(
    situation,
    wanted,
    id,
    yield* ownLine(situation, wanted),
    beginsAtOnce,
  );
  const raised = yield* Invoices.raise({
    ...invoice,
    orderId,
    lines: [line],
    due: dueOn ?? (yield* TimeToPay.forOrder(service.gateway)),
    announce: true,
    told,
  });
  return { ...raised, order: orderId };
});

/** What customers order is made when it is paid. */
export const order = (serviceId: ServiceId, asked: OwnServiceChange) =>
  ordered(serviceId, { ...asked, starts: "paid" }, "customer");

/** Until when a change is to be paid that staff make. */
export const dueOnOf = (chosen: CalendarDate.CalendarDate | undefined) =>
  Effect.map(Office, ({ today }) => chosen ?? CalendarDate.addDays(today, usualDays));

/** Staff say when it is made, and until when it is to be paid. Its customer has not asked for it, and needs time for that. */
export const decide = Effect.fn("Upgrades.decide")(function* (
  serviceId: ServiceId,
  { dueOn, ...asked }: Omit<DecidedChange, "addons">,
) {
  return yield* ordered(serviceId, asked, "staff", yield* dueOnOf(dueOn));
});

/** A change as a quote offers it, with what it costs today. Nobody has to accept what costs nothing. */
export const offer = Effect.fn("Upgrades.offer")(function* (serviceId: ServiceId, asked: ServiceChange) {
  const service = yield* Services.serviceOf(serviceId);
  const situation = yield* situationOf(service, "staff");
  const wanted = yield* price(situation, yield* targetOf(situation, asked.productId), asked, "paid");
  if (wanted.due <= 0) return yield* Ledger.refuse("quote_of_change");
  const { recurring } = yield* shown(situation, wanted);
  return {
    name: nameOf(yield* accountWording, situation, wanted),
    recurring,
    due: wanted.due,
    taxed: Struct.pick(wanted.product, ["taxable", "taxClassId"]),
    change: {
      ...exchangeOf(situation, wanted),
      serviceId: service.id,
      previousDue: service.nextDue,
      decided: wanted.decided,
    },
  };
});

type Quoted = typeof tables.quoteChanges.$inferSelect;

/** Whether a service is still what it was when a quote was written for it, and paid for as long. */
const isAsBefore = (service: Services.Service, wished: Quoted) =>
  service.productId === wished.previousProductId &&
  service.cycle === wished.previousCycle &&
  service.quantity === wished.previousQuantity &&
  service.recurringAmount === wished.previousAmount &&
  service.nextDue === wished.previousDue &&
  Equal.equals(HashSet.fromIterable(service.choices), HashSet.fromIterable(wished.previousChoices));

/** Orders the change that an accepted quote offers, at the price of the quote. Gives what the invoice needs. */
export const accepted = Effect.fn("Upgrades.accepted")(function* (
  wished: Quoted,
  line: Parameters<typeof billed>[3],
  beginsAtOnce: boolean | undefined,
) {
  const outdated = Ledger.refuse("quote_outdated");
  if (Predicate.isNull(wished.serviceId)) return yield* outdated;
  // It may be somebody else's by now.
  const service = yield* Effect.catchTag(Services.serviceOf(wished.serviceId), "NotFound", () => outdated);
  if (!isAsBefore(service, wished)) return yield* outdated;
  // What it costs was decided when the quote was written.
  const situation = { ...(yield* situationOf(service, "staff")), deciders: Pricing.nobody };
  const wanted = yield* price(situation, yield* targetOf(situation, wished.productId), wished, "paid");
  const agreed = { ...wanted, ...Struct.pick(wished, ["decided", "recurringAmount", "regularPrice"]) };
  return yield* billed(situation, agreed, yield* enter(situation, agreed, "paid"), line, beginsAtOnce);
});

/**
 * The add-ons that a service can get, with what one of each costs until the service is due. One that does not run, or that
 * is to end, can get none.
 */
export const addonOffers = Effect.fn("Upgrades.addonOffers")(
  function* (id: ServiceId) {
    const { today } = yield* Office;
    const situation = yield* situationOf(yield* Services.serviceOf(id), "customer");
    const { buyer, product, service } = situation;
    const addons = Array.flatMap(yield* Pricing.addonsFor(service, product, buyer), (addon) =>
      Option.match(Pricing.offerIn(addon, service.cycle), {
        onNone: () => [],
        onSome: ({ cycle, fees }) => [{ addon, cycle, fees: Pricing.charged(fees, buyer, addon) }],
      }),
    );
    return yield* Effect.forEach(addons, ({ addon, cycle, fees }) =>
      Effect.gen(function* () {
        const { amount, period } = Pricing.join(service, cycle, today).first(fees.price);
        const { due: atOnce } = yield* Pricing.expected(situation.buyer, [
          { amount: Amount.sum(amount, fees.setup), ...Struct.pick(addon, ["taxable", "taxClassId"]) },
        ]);
        return {
          ...Struct.pick(addon, ["id", "name", "description", "quantities", "stock"]),
          cycle,
          recurring: costing(
            situation,
            yield* accountMoney(Cycle.isRecurring(cycle) ? fees.price : Amount.zero),
            addon,
          ),
          due: atOnce,
          period: period ?? null,
        } satisfies AddonOffer;
      }),
    );
  },
  Effect.catchTag("Refused", () => Effect.succeed([])),
);
