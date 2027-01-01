/** What is in the cart, or is about to be: what it comes to, and the ways on with it. */
import { Array, Option } from "effect";
import { AsyncResult } from "effect/reactivity";
import type { View } from "effect/ui";
import type { Html } from "effect/ui/html";

import { Button } from "#components/Button";
import type { Failure } from "#components/Failure";
import { Wrong } from "#components/Submission";
import type { Wording } from "#components/Words";
import * as Amount from "#domain/Amount";
import type { Currency } from "#domain/Money";

import { type Contents, countOf } from "../../Basket.ts";
import type { Line, Removal } from "./Lines.ts";
import { Due, OrderSum } from "./OrderSum.ts";
import { type Priced, problemOf } from "./Priced.ts";
import type { StoreTexts } from "./Shelf.ts";
import { TaxPlace } from "./TaxPlace.ts";

export const OrderCard = <M, C extends View.Children<M>>(
  h: Html.H<M>,
  words: Wording,
  store: StoreTexts,
  {
    contents,
    currency,
    isAwaited = false,
    linesOf,
    onRemove = null,
    priced,
    waysOn,
  }: {
    readonly currency: Currency;
    readonly contents: Contents;
    /** Whether more may follow, so that nobody has asked yet what it costs. */
    readonly isAwaited?: boolean;
    readonly linesOf: (priced: Priced | null) => ReadonlyArray<Line>;
    readonly onRemove?: ((removal: Removal) => M) | null;
    readonly priced: AsyncResult.AsyncResult<Priced, Failure>;
    /** What leads on, which is off as long as something in it cannot be ordered. */
    readonly waysOn: (isOff: boolean) => C;
  },
) => {
  const { bill, cart } = store;
  if (countOf(contents) === 0) {
    return h.section
      .class("order-sum")
      .attr("aria-label", bill.title)
      .children(
        h.h2(bill.title),
        Due(h, words, store, { currency, credit: Amount.zero, isEstimate: false, total: Amount.zero }, isAwaited),
        Button(h, { label: cart.checkOut, look: "main", isOff: true }),
      );
  }
  const known = isAwaited ? null : Option.getOrNull(AsyncResult.value(priced));
  const wrong = problemOf(words, contents, priced);
  const isOff =
    isAwaited ||
    wrong !== null ||
    (known !== null &&
      Array.some([...known.quote.products, ...known.quote.domains], ({ refusal }) => refusal !== null));
  return OrderSum(
    h,
    words,
    store,
    {
      quote: known?.quote ?? null,
      lines: linesOf(known),
      place: TaxPlace(h, { props: {} }),
      onRemove,
      isWaiting: isAwaited || priced.waiting,
    },
    wrong !== null && Wrong(h, wrong),
    h.div.class("order-ways").children(...waysOn(isOff)),
  );
};
