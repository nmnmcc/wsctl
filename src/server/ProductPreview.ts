/** A product as it will stand in the store once all that waits is published. */
import { Array, Effect, Option, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { Cycle } from "#domain/Cycle";
import type { ProductId } from "#domain/Ids";
import { inUse } from "#domain/OwnWords";
import { pricesOf, type ProductView } from "#domain/Products";
import type { Look } from "#domain/Store";
import type { CurrencyCode } from "#domain/Text";

import { Database } from "./database/Database.ts";
import { asked, Office } from "./Operation.ts";
import * as PriceSpans from "./PriceSpans.ts";
import * as ProductDrafts from "./ProductDrafts.ts";
import * as Products from "./Products.ts";
import * as Store from "./Store.ts";

export const view = Effect.fn("ProductPreview.view")(function* (id: ProductId, look: Look) {
  const { settings, today } = yield* Office;
  const now = yield* Products.view(id);
  const product = { ...now, ...(yield* ProductDrafts.view(id)).parts };
  // An add-on has no place of its own.
  const place = yield* asked(Effect.succeed(product.place ?? undefined));
  const { payType, periods } = Products.paymentColumns(product.payment);
  const { read } = yield* Database;
  const entry = {
    ...Struct.pick(product, [
      "id",
      "name",
      "tagline",
      "label",
      "description",
      "quantities",
      "stock",
      "taxable",
      "taxClassId",
      "termDays",
    ]),
    picture:
      product.pictureId === null
        ? null
        : ((yield* read.query.pictures.findFirst({
            columns: { id: true, name: true, width: true, height: true, since: true },
            where: { id: product.pictureId },
          })) ?? null),
    slug: place.slug,
    payType,
    periods,
  };
  /** A price that is another one from now on has the days until now before it. */
  const beforeIn = Effect.fnUntraced(function* (currency: CurrencyCode) {
    const held = yield* PriceSpans.beforeOf([product], currency);
    const isShown = product.reducedUntil !== null && !CalendarDate.isBefore(product.reducedUntil, today);
    const least = yield* PriceSpans.beforeNow(id, currency);
    const priceOf = ({ payment }: Pick<ProductView, "payment">, cycle: Cycle) =>
      Option.getOrUndefined(
        Array.findFirst(pricesOf(payment), (one) => one.currency === currency && one.cycle === cycle),
      )?.price;
    return ((_, cycle) => {
      const price = priceOf(product, cycle);
      if (price === priceOf(now, cycle)) return held(id, cycle);
      const before = least(cycle);
      return isShown && price !== undefined && before !== null && price < before ? before : null;
    }) satisfies PriceSpans.Before;
  });
  const section = yield* Store.sectionWith(
    place.groupId,
    (wanted) => ({
      ...entry,
      prices: Array.filter(pricesOf(product.payment), (price) => price.currency === wanted),
    }),
    beforeIn,
    look,
  );
  return { ...section, words: inUse(settings.ownWords[look.language]) };
});
