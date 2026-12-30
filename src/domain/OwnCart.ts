/** What somebody wants to order, as it is kept until they do. */
import { Array, Schema, Struct } from "effect";

import { DomainLanguageFits, KeptDomain, KeptProduct, mostOthers } from "./Cart.ts";
import { mostListed } from "./DomainList.ts";
import { Language } from "./Language.ts";
import { PromotionCode } from "./Promotions.ts";
import { Line, Slug } from "./Text.ts";

/** Where a product is in the store, which leads back to it. */
export const Shelf = Schema.Struct({ group: Slug, product: Slug });

/**
 * A configured product, or an add-on for a service, which has no shelf. Its
 * name says what it was if it is sold no more. What may hold a password is
 * asked when it is ordered, so that nothing keeps one until then.
 */
export const NewItem = Schema.Struct({
  product: KeptProduct,
  shelf: Schema.NullOr(Shelf),
  name: Schema.Struct({ text: Line, language: Language }),
});
export type NewItem = typeof NewItem.Type;

/** The same in the cart, where its ID tells it from another that was configured alike. */
export const Item = Schema.Struct({ id: Schema.String.check(Schema.isMaxLength(36)), ...NewItem.fields });
export type Item = typeof Item.Type;

/** What is in the cart of a person. The code that lets a domain go from another registrar stays in their browser. */
export const OwnCart = Schema.Struct({
  items: Schema.Array(Item).check(Schema.isMaxLength(mostOthers)),
  domains: Schema.Array(Schema.Struct(Struct.omit(KeptDomain.fields, ["authCode"])).check(DomainLanguageFits)).check(
    Schema.isMaxLength(mostListed),
  ),
  promotion: Schema.NullOr(PromotionCode),
});
export type OwnCart = typeof OwnCart.Type;

export const nothing: OwnCart = { items: [], domains: [], promotion: null };

/** So many days after the last change a cart is forgotten. */
export const keptDays = 90;

/** Whether there is nothing in it that could be ordered. */
export const isEmpty = ({ domains, items }: Pick<OwnCart, "domains" | "items">): boolean =>
  Array.isReadonlyArrayEmpty(items) && Array.isReadonlyArrayEmpty(domains);
