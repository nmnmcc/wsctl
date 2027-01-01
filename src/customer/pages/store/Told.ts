/** What a customer reads of a product, by itself and in a bundle. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { foreign, Prose } from "#components/Prose";
import { Figures } from "#components/Record";
import type { Wording } from "#components/Words";
import type { StoreProduct } from "#domain/Store";

import type { StoreTexts } from "./Shelf.ts";

/** What the operator has written about a product. */
export const Described = <M>(h: Html.H<M>, words: Wording, { description }: StoreProduct) =>
  description.text === ""
    ? null
    : h.div.class("narrow").attr("lang", foreign(words, description)).children(Prose(h, description.text));

/** What there is to know of a product before one configures it. */
export const Told = <M>(h: Html.H<M>, words: Wording, texts: StoreTexts, product: StoreProduct) => {
  const { description, includedDomain, periods, termDays, traits } = product;
  const { format, messages } = words;
  if (
    description.text === "" &&
    includedDomain === null &&
    periods === null &&
    termDays === null &&
    Array.isReadonlyArrayEmpty(traits)
  ) {
    return null;
  }
  return h.div
    .class("stack")
    .children(
      Described(h, words, product),
      Figures(h, [
        ...Array.map(
          traits,
          ({ name, value }) =>
            [
              name.text,
              value === null ? texts.included : h.span.attr("lang", foreign(words, value)).children(value.text),
            ] as const,
        ),
        [texts.year.count, periods === null ? null : format.number(periods)],
        [texts.lasts, termDays === null ? null : format.days(termDays)],
        [
          texts.domain.title,
          includedDomain === null
            ? null
            : h.div(
                messages.invoice.includedWith(product.name.text),
                h.div
                  .class("small faint")
                  .children(
                    Array.join(
                      [
                        format.list(Array.map(includedDomain.extensions, format.host)),
                        ...Array.map(includedDomain.cycles, (cycle) => messages.vocabulary.cycle[cycle]),
                        messages.vocabulary.inclusionTerm[includedDomain.lasts],
                      ],
                      " · ",
                    ),
                  ),
              ),
        ],
      ]),
    );
};
