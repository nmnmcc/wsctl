/** What a domain costs for a year, with the first of the extensions on sale. */
import { Array, Option } from "effect";
import type { Html } from "effect/ui/html";

import { Figures } from "#components/Record";
import type { Wording } from "#components/Words";
import type { StoreExtensions } from "#domain/Store";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { priceWithTerm } from "#localization/Priced";

import { TaxNote } from "./PriceList.ts";
import { SearchForm } from "./SearchForm.ts";

/** So many stand beside each other. */
const most = 9;

export const ExtensionPrices = <M>(
  h: Html.H<M>,
  words: Wording,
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
                : ([extension, priceWithTerm(words, { amount: register, currency }, "annually")] as const),
          ),
        ),
      ),
      most,
    ),
  );

/** The search for a domain on a page about something else, with what the extensions cost. */
export const DomainsOnSale = <M>(h: Html.H<M>, words: Wording, texts: CustomerTexts, sold: StoreExtensions) =>
  h.div
    .class("wide stack")
    .children(
      h.h2.children(texts.titles.Domains),
      SearchForm(h, words, texts, {}),
      ExtensionPrices(h, words, sold),
      TaxNote(h, words, texts.store, sold.taxes),
    );
