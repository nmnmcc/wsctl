/** What customers have of the catalogue, in a few words. */
import { Array } from "effect";

import type { Wording } from "#components/Words";
import type { HeldProducts } from "#domain/Accounts";
import { counted } from "#localization/Counted";

/** So many products are named, and the others are on the page of the customer. */
const mostNamed = 3;

export const productsIn = (words: Wording, products: typeof HeldProducts.Type): ReadonlyArray<string> => [
  ...Array.map(Array.take(products, mostNamed), ({ count, name }) => counted(words, words.translate(name), count)),
  ...(products.length > mostNamed ? ["…"] : []),
];
