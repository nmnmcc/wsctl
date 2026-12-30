/** What stands several times in an order or an invoice, and is told once. */
import { Array, Equal, Number, Predicate } from "effect";

import type { TranslatedLine } from "#domain/Translated";

/** So many of a product, be they one service or several. */
interface Several {
  readonly _tag: "Service";
  readonly product: typeof TranslatedLine.Type;
  readonly quantity: number;
}

const isSeveral = Predicate.isTagged("Service");

/** Everything once, in the order in which it comes first, and of each product how many there are in all. */
export const together = <Other extends { readonly _tag: string }>(
  all: ReadonlyArray<Exclude<Other, { readonly _tag: "Service" }> | Several>,
): ReadonlyArray<Exclude<Other, { readonly _tag: "Service" }> | Several> => {
  const products = Array.filter(all, (one) => isSeveral(one));
  return Array.dedupeWith(
    Array.map(all, (one) =>
      isSeveral(one)
        ? {
            ...one,
            quantity: Number.sumAll(
              Array.flatMap(products, ({ product, quantity }) =>
                Equal.equals(product, one.product) ? [quantity] : [],
              ),
            ),
          }
        : one,
    ),
    Equal.equals,
  );
};
