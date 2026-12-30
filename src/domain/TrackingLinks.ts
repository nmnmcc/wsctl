/** Links with a name that count who follows them, and what is ordered after that. */
import { Schema, Struct } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Cycle } from "./Cycle.ts";
import { PromotionId, TrackingLinkId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { inParts, Page } from "./Page.ts";
import { PromotionCode } from "./Promotions.ts";
import { Extension, Line, OptionalLine, PageAddress, Slug } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";

export const TrackingLinkInput = Schema.Struct({
  /** What staff call it. Customers never see that. */
  name: Line,
  /** What its address ends with. */
  slug: Slug,
  /** The page to which it leads: one here by its path, such as `/store`, or one anywhere on the web. */
  target: PageAddress,
  /** The promotion whose code whoever follows it has in the cart, as long as it can be used. */
  promotionId: Schema.NullOr(PromotionId),
  /** For how many days what somebody orders counts for it. The last link that somebody has followed counts. */
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 365 })),
});
export type TrackingLinkInput = typeof TrackingLinkInput.Type;

/** What came of a link. Nobody knows who the visitors were. */
const counted = {
  /** Whoever follows it counts once a day. */
  visitors: Schema.Int,
  /** How many of them have put something into their cart after that. */
  carts: Schema.Int,
  /** The orders that stand. */
  orders: Schema.Int,
};

export const TrackingLinkView = Schema.Struct({
  ...TrackingLinkInput.fields,
  id: TrackingLinkId,
  createdOn: CalendarDate,
  /** The code of its promotion. */
  code: Schema.NullOr(PromotionCode),
  ...counted,
});
export type TrackingLinkView = typeof TrackingLinkView.Type;

export const TrackingLinkFilter = Schema.Struct({
  /** Part of a name or of an address. */
  search: Schema.optionalKey(OptionalLine),
  /** Only those that bring the code of this promotion. */
  promotionId: Schema.optionalKey(PromotionId),
  ...inParts(TrackingLinkId),
});
export type TrackingLinkFilter = typeof TrackingLinkFilter.Type;

export const TrackingLinks = Page(TrackingLinkView);

/** What services and domains cost at first in some orders, in the default currency by the rates of now, before the taxes that are added. */
const brought = {
  /** All orders that stand. */
  ordered: Money,
  /** Those that are paid. */
  income: Money,
};

/** What came of a link that is in a list. */
export const TrackingLinkIncome = Schema.Struct({ id: TrackingLinkId, ...brought });
export type TrackingLinkIncome = typeof TrackingLinkIncome.Type;

/** What came of a link: when it was followed, what was ordered then, and what that brought in. */
export const TrackingLinkUse = Schema.Struct({
  ...brought,
  /** How many of its orders are paid, or never had to be. */
  paid: Schema.Int,
  /** Each day, or each month if there are many days, without gaps. */
  span: Schema.Struct({
    step: Schema.Literals(["day", "month"]),
    parts: Schema.Array(Schema.Struct({ from: CalendarDate, ...counted })),
  }),
  /** What was ordered, what sold most first. */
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
});
export type TrackingLinkUse = typeof TrackingLinkUse.Type;

/** Where whoever follows a link goes on, and what comes along. */
export const FollowedLink = Schema.Struct({
  ...Struct.pick(TrackingLinkInput.fields, ["days", "target"]),
  /** The code that belongs into the cart. */
  promotion: Schema.NullOr(PromotionCode),
});
export type FollowedLink = typeof FollowedLink.Type;
