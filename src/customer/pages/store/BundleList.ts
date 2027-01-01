/** The bundles that a section offers, line by line. */
import { Array } from "effect";
import type { Html } from "effect/ui/html";

import { LinkButton } from "#components/Button";
import { foreign } from "#components/Prose";
import { Part } from "#components/Record";
import { Rows } from "#components/Table";
import type { Wording } from "#components/Words";
import type { Currency } from "#domain/Money";
import type { StoreBundleEntry } from "#domain/Store";

import { CustomerRoute } from "../../routes.ts";
import type { StoreTexts } from "./Shelf.ts";

const to = ({ slug }: StoreBundleEntry) => CustomerRoute.Bundle.href({ params: { bundle: slug } });

/** What a bundle costs at first, beside what its parts cost by themselves. */
export const BundlePrice = <M>(
  h: Html.H<M>,
  { format }: Wording,
  texts: StoreTexts,
  currency: Currency,
  { isFrom, price, usual }: Pick<StoreBundleEntry, "isFrom" | "price" | "usual">,
) => {
  const written = format.money({ amount: price, currency });
  return h.div.children(
    isFrom ? texts.from(written) : written,
    usual > price &&
      h.div.class("faint small").children(texts.bundles.apart(format.money({ amount: usual, currency }))),
  );
};

export const BundleList = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StoreTexts,
  { currency, rows }: { readonly currency: Currency; readonly rows: Array.NonEmptyReadonlyArray<StoreBundleEntry> },
) =>
  Part(
    h,
    { title: texts.bundles.title },
    Rows(h, words, {
      rows,
      key: ({ id }) => id,
      columns: [
        {
          name: texts.name,
          cell: (row) => h.a.attrs({ href: to(row), lang: foreign(words, row.name) }).children(row.name.text),
        },
        {
          name: texts.bundles.contents,
          cell: ({ contents }) =>
            words.format.list(Array.map(contents, (content) => content?.text ?? texts.domain.title)),
          room: 8,
        },
        { name: texts.domain.price, cell: (row) => BundlePrice(h, words, texts, currency, row), isNumber: true },
        {
          name: null,
          room: 8,
          isShort: true,
          cell: (row) =>
            LinkButton(h, { label: texts.order, href: to(row) }).attr("aria-label", texts.orderOne(row.name.text)),
        },
      ],
    }),
  );
