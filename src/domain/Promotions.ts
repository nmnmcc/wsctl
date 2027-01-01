/** Discounts for a code, as staff edit them. */
import { Array, Predicate, Schema, SchemaTransformation, String, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import { Amount, sum, times, zero } from "./Amount.ts";
import { CalendarDate, isBefore } from "./CalendarDate.ts";
import { Cycle, Recurring } from "./Cycle.ts";
import { Discount, DiscountKind } from "./Discount.ts";
import { Rule } from "./Errors.ts";
import { CustomerGroupId, CustomerId, ProductId, PromotionId } from "./Ids.ts";
import { Currency, Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { expects, fitting } from "./Problem.ts";
import { CountryCode, CurrencyCode, Extension, Notes, OptionalLine } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { normalized } from "./Unicode.ts";
import { usually } from "./Usual.ts";
import { DomainKind } from "./Vocabulary.ts";

/** A code as customers type it, in capitals of any width. */
export const PromotionCode = Schema.String.pipe(
  Schema.decode(
    SchemaTransformation.transform<string, string>({
      decode: (text) => String.toUpperCase(String.trim(normalized("NFKC")(text))),
      encode: (text) => text,
    }),
  ),
)
  .check(Schema.isMaxLength(100), Schema.isPattern(/^[\p{L}\p{M}\p{N}_-]+$/u, expects("promotion_code")))
  .pipe(Schema.brand("PromotionCode"));
export type PromotionCode = typeof PromotionCode.Type;

/** The rule for the days between which something is offered. */
export const isInOrder = fitting<{ readonly startsOn: CalendarDate | null; readonly endsOn: CalendarDate | null }>(
  "endsOn",
  "end_after_start",
  ({ startsOn, endsOn }) => Predicate.isNull(startsOn) || Predicate.isNull(endsOn) || !isBefore(endsOn, startsOn),
);

const Count = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1_000_000_000 }));

/** The domains that a promotion is for. In each list, none means all. */
export const DomainsInPromotion = Schema.Struct({
  extensions: Schema.UniqueArray(Extension).check(Schema.isMaxLength(500)),
  /** Whether they are registered or brought from another registrar. */
  kinds: Schema.UniqueArray(DomainKind),
  years: Schema.UniqueArray(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }))),
});
export type DomainsInPromotion = typeof DomainsInPromotion.Type;

export const PromotionInput = Schema.Struct({
  code: PromotionCode,
  discount: Discount,
  /** Whether renewals are discounted too, and how many if not all of them. */
  recurring: Schema.Boolean,
  renewals: Schema.NullOr(Count),
  /** The cycles and products it is for; none means all. */
  cycles: Schema.UniqueArray(Cycle),
  products: Schema.UniqueArray(ProductId),
  /**
   * With it, the promotion is for domains and for no products. It lowers what the order costs, and neither renewals nor
   * names for which the registry asks more.
   */
  domains: Schema.NullOr(DomainsInPromotion).pipe(usually(null)),
  startsOn: Schema.NullOr(CalendarDate),
  endsOn: Schema.NullOr(CalendarDate),
  maxUses: Schema.NullOr(Count),
  oncePerCustomer: Schema.Boolean,
  newCustomersOnly: Schema.Boolean,
  /** Whether only those can use it who have an active service. */
  presentCustomersOnly: Schema.Boolean.pipe(usually(false)),
  /** The groups whose customers can use it; none means all. */
  groups: Schema.UniqueArray(CustomerGroupId).pipe(usually([])),
  notes: Notes,
}).check(isInOrder);
export type PromotionInput = typeof PromotionInput.Type;

/** Many codes at once that nobody can guess, each for one order. */
export const PromotionBatch = Schema.Struct({
  /** What all of them begin with, and by which they are found together. A hyphen follows it. */
  prefix: PromotionCode.check(Schema.isMaxLength(40)),
  count: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })),
  /** What each of them gives, and to whom. */
  promotion: Schema.Struct(Struct.omit(PromotionInput.fields, ["code", "maxUses"])).check(isInOrder),
});
export type PromotionBatch = typeof PromotionBatch.Type;

/**
 * Whether a promotion can be used, and if not, why: its days have not begun or are over, it was used often enough, or
 * staff have stopped it.
 */
export const PromotionStanding = Schema.Literals(["running", "planned", "over", "used_up", "stopped"]);
export type PromotionStanding = typeof PromotionStanding.Type;

const standing = {
  standing: PromotionStanding,
  /** The orders that stand and have used it. */
  uses: Schema.Int,
};

export const PromotionView = Schema.Struct({ ...PromotionInput.fields, id: PromotionId, ...standing });
export type PromotionView = typeof PromotionView.Type;

/** A line in the list of promotions. */
export const PromotionEntry = Schema.Struct({
  ...Struct.pick(PromotionInput.fields, [
    "code",
    "discount",
    "domains",
    "endsOn",
    "maxUses",
    "recurring",
    "renewals",
    "startsOn",
  ]),
  id: PromotionId,
  ...standing,
  /** The names of the products that it is for; none means all. */
  products: Schema.Array(TranslatedLine),
});
export type PromotionEntry = typeof PromotionEntry.Type;

/** The parts of the list: what can be used, what cannot be used yet, and what cannot be used any more. */
export const PromotionState = Schema.Literals(["planned", "running", "ended"]);
export type PromotionState = typeof PromotionState.Type;

/** Which promotions are looked for, in every part of the list. */
export const PromotionCountsFilter = Schema.Struct({
  /** Part of a code, or of the notes of the staff. */
  search: Schema.optionalKey(OptionalLine),
  /** Only those that are for this product. One for all products is for each of them. */
  product: Schema.optionalKey(orAllBut(ProductId)),
  /** Only those that take off something in this way. */
  kind: Schema.optionalKey(orAllBut(DiscountKind)),
});
export type PromotionCountsFilter = typeof PromotionCountsFilter.Type;

export const PromotionFilter = Schema.Struct({
  ...PromotionCountsFilter.fields,
  state: Schema.optionalKey(PromotionState),
  ...inParts(PromotionId),
});
export type PromotionFilter = typeof PromotionFilter.Type;

/** How many promotions match in each part of the list. */
export const PromotionCounts = Schema.Struct({
  all: Schema.Int,
  running: Schema.Int,
  planned: Schema.Int,
  ended: Schema.Int,
});
export type PromotionCounts = typeof PromotionCounts.Type;

/** What came of orders, in the default currency by the rates of now, and before the taxes that are added to prices. */
const brought = {
  /** What services and domains cost at first in those orders that are paid. */
  income: Money,
  /** What the promotion took off in all orders that stand. */
  off: Money,
};

/** What came of a promotion that is in a list. */
export const PromotionIncome = Schema.Struct({ id: PromotionId, ...brought });
export type PromotionIncome = typeof PromotionIncome.Type;

/** Why a code does not count for what somebody wants to order. */
export const PromotionRefusal = Rule.pick([
  "promotion_not_valid",
  "promotion_not_begun",
  "promotion_over",
  "promotion_once",
  "promotion_new_customers",
  "promotion_present_customers",
  "promotion_other_customers",
  "promotion_other_domains",
  "promotion_other_cycle",
  "promotion_other_products",
  "promotion_in_bundle",
]);
export type PromotionRefusal = typeof PromotionRefusal.Type;

/** What came of a promotion: when it was used, for what, and what that brought in. */
export const PromotionUse = Schema.Struct({
  ...brought,
  /** How many services are still renewed at a lower price. */
  renewing: Schema.Int,
  /** The orders of each day, or of each month if there are many days, without gaps. */
  span: Schema.Struct({
    step: Schema.Literals(["day", "month"]),
    parts: Schema.Array(Schema.Struct({ from: CalendarDate, orders: Schema.Int })),
  }),
  /** What was ordered with it, what sold most first. */
  sold: Schema.Array(
    Schema.Struct({
      /** The product, or nothing for a domain. */
      product: Schema.NullOr(TranslatedLine),
      extension: Schema.NullOr(Extension),
      cycle: Schema.NullOr(Cycle),
      years: Schema.NullOr(Schema.Int),
      orders: Schema.Int,
      ...brought,
    }),
  ),
  /**
   * How often its code did not count, for each reason, the most frequent first. A visitor counts once in a day for each of
   * them, and nobody knows who it was.
   */
  refusals: Schema.Array(Schema.Struct({ rule: PromotionRefusal, times: Schema.Int })),
});
export type PromotionUse = typeof PromotionUse.Type;

/** Whether a promotion is stopped before its last day. */
export const PromotionStop = Schema.Struct({ isStopped: Schema.Boolean });
export type PromotionStop = typeof PromotionStop.Type;

/** So much can be in a cart that is only tried. */
const tried = Schema.isMaxLength(10);

/** An order that somebody might place, and a promotion that nobody can use yet. */
export const PromotionTrial = Schema.Struct({
  /** What it takes off, and who can use it when. How often it was used already does not count. */
  promotion: Schema.Struct(
    Struct.pick(PromotionInput.fields, [
      "cycles",
      "discount",
      "domains",
      "endsOn",
      "groups",
      "newCustomersOnly",
      "presentCustomersOnly",
      "products",
      "recurring",
      "renewals",
      "startsOn",
    ]),
  ),
  /** Who orders: one of the customers, or somebody new. */
  buyer: Schema.TaggedUnion({
    Customer: { customerId: CustomerId },
    /** Without a country, they pay the taxes that people in the country of the operator do. */
    Newcomer: { country: Schema.NullOr(CountryCode), currency: CurrencyCode },
  }),
  /** The day on which they order. */
  on: CalendarDate,
  products: Schema.Array(Schema.Struct({ productId: ProductId, cycle: Cycle, addons: Schema.Array(ProductId) })).check(
    tried,
  ),
  domains: Schema.Array(Schema.Struct({ extension: Extension, kind: DomainKind, years: Schema.Int })).check(tried),
});
export type PromotionTrial = typeof PromotionTrial.Type;

const Lowered = { listed: Amount, off: Amount, price: Amount };

export const PromotionTrialResult = Schema.Struct({
  currency: Currency,
  /** Why it takes nothing off, if so. */
  rule: Schema.NullOr(Rule),
  /** What is paid first for each thing in the cart, an add-on after its product. */
  items: Schema.Array(
    Schema.Struct({
      what: Schema.TaggedUnion({
        Product: { name: TranslatedLine, cycle: Cycle },
        Domain: { extension: Extension, kind: DomainKind, years: Schema.Int },
      }),
      ...Lowered,
      /** How much of the list price is a setup fee. */
      setup: Amount,
    }),
  ),
  /** The taxes on all of that, and whether the prices include them. */
  taxes: Schema.Array(Schema.Struct({ name: Schema.String, amount: Amount })),
  taxInclusive: Schema.Boolean,
  total: Amount,
  /** Whether a service computes the taxes, so that they and the total are only what the tax rule expects. */
  isEstimate: Schema.Boolean,
  /** What the renewals of all services with the same cycle cost, the first ones first. Domains are not among them. */
  renewals: Schema.Array(
    Schema.Struct({
      cycle: Recurring,
      /** How many of them cost that, or nothing if all others do. */
      times: Schema.NullOr(Schema.Int),
      /** When the first of them is due, and the last one. */
      from: CalendarDate,
      until: Schema.NullOr(CalendarDate),
      ...Lowered,
    }),
  ),
});
export type PromotionTrialResult = typeof PromotionTrialResult.Type;

/** The most that a promotion takes off one such order and all its renewals. Nothing, if that has no end. */
export const mostOff = ({ items, renewals }: PromotionTrialResult): Amount | null =>
  Array.some(renewals, ({ off, times: count }) => count === null && off > 0)
    ? null
    : Array.reduce(
        renewals,
        Array.reduce(items, zero, (total, { off }) => sum(total, off)),
        (total, { off, times: count }) => (count === null ? total : sum(total, times(off, count))),
      );
