/** What an invoice or an order is about, in a few names. */
import { Array, Schema } from "effect";

import { Cycle } from "./Cycle.ts";
import { ProductId } from "./Ids.ts";
import { DomainName, ServiceName } from "./Reference.ts";
import { HostName } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";

/** What a service was when something was written down of it. Whatever becomes of it later, that is told like this. */
export const Named = Schema.Struct({
  /** Nothing if it was none of the products. */
  productId: Schema.NullOr(ProductId),
  product: TranslatedLine,
  quantity: Schema.Int,
  domain: Schema.NullOr(HostName),
});
export type Named = typeof Named.Type;

/** What a service is or becomes: so many of a product, paid for in a cycle. */
export const PlanInOrder = Schema.Struct({ product: TranslatedLine, quantity: Schema.Int, cycle: Cycle });
export type PlanInOrder = typeof PlanInOrder.Type;

/** A service, a domain, or something that has only the words on its line. */
export const Purchase = Schema.TaggedUnion({
  Service: { ...ServiceName.fields, quantity: Schema.Int },
  Domain: DomainName.fields,
  Words: { text: Schema.String },
});
export type Purchase = typeof Purchase.Type;

/** How many are named. */
const named = 3;

/** The first of them, and how many there are. */
export const Purchases = Schema.Struct({ first: Schema.Array(Purchase), count: Schema.Int });
export type Purchases = typeof Purchases.Type;

/** Tells apart what lines are about. */
export const keyOf = Purchase.match({
  Service: ({ id }): string => id,
  Domain: ({ id }) => id,
  Words: ({ text }) => text,
});

/** Several lines can be about the same thing, which is named once. */
export const purchasesOf = (all: ReadonlyArray<Purchase>): Purchases => {
  const different = Array.dedupeWith(all, (one, other) => keyOf(one) === keyOf(other));
  return { first: Array.take(different, named), count: different.length };
};
