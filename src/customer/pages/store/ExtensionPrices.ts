/** What a domain costs for a year, with the first of the extensions on sale. */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import { Figures } from "#components/Record";
import type { Wording } from "#components/Words";
import type { StoreExtensions } from "#domain/Store";

import type { StoreTexts } from "./Shelf.ts";

/** So many stand beside each other. */
const most = 9;

export const ExtensionPrices = <M>(
  h: Html.H<M>,
  { format }: Wording,
  { price }: StoreTexts,
  { currency, extensions }: Pick<StoreExtensions, "currency" | "extensions">,
) =>
  Figures(
    h,
    Array.take(
      Array.flatMap(extensions, ({ extension, prices }) =>
        Option.toArray(
          Option.flatMapNullishOr(
            Array.findFirst(prices, ({ years }) => years === 1),
            ({ register }) =>
              register === null
                ? null
                : ([extension, price.annually(format.money({ amount: register, currency }))] as const),
          ),
        ),
      ),
      most,
    ),
  );
