/** What a bundle costs beside what its parts cost by themselves, also while somebody still puts it together. */
import { Array, Option, Schema, Struct } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Loaded } from "#components/Loaded";
import { Part } from "#components/Record";
import { Notice } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { BundleTrial } from "#domain/Bundles";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class TryBundle extends UiHttpApi.QueryService<TryBundle>()("staff/TryBundle", {
  ...queries,
  group: "staffBundles",
  endpoint: "try",
}) {}

export const TriedBundle = Html.component({
  name: "TriedBundle",
  props: Schema.Struct({
    terms: Schema.toType(BundleTrial),
    /** What each part is called. */
    names: Schema.Array(Schema.String),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    trial: {
      query: TryBundle,
      args: ({ props: { terms } }) => ({ payload: terms }),
      debounce: "400 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const own = texts.catalog.bundles;
      const { names } = h.props;
      const { currencies } = visit.site;
      return h.div.children(
        Loaded(h, words, h.queries.trial, (results) =>
          h.div.class("stack stack-l").children(
            ...Array.map(currencies, ({ code }) =>
              Part(
                h,
                { title: currencies.length > 1 ? words.messages.common.about(own.trial, code) : own.trial },
                Option.match(
                  Array.findFirst(results, ({ currency }) => currency.code === code),
                  {
                    onNone: () => Notice(h, "warn", own.missing),
                    onSome: ({ currency, isFrom, parts }) => {
                      const money = (amount: Amount.Amount) => words.format.money({ amount, currency });
                      const sumOf = (figure: "price" | "usual") =>
                        money(Amount.sumAll(Array.map(parts, Struct.get(figure))));
                      const least = (written: string) => (isFrom ? own.least(written) : written);
                      const rows = Array.map(parts, (part, index) => ({ ...part, index }));
                      return Table(h, words, {
                        rows,
                        empty: { add: null },
                        key: ({ index }) => `${index}`,
                        columns: [
                          { name: own.contents, cell: ({ index }) => names[index] ?? "" },
                          { name: own.apart, isNumber: true, cell: ({ usual }) => money(usual) },
                          { name: own.within, isNumber: true, cell: ({ price }) => h.strong(money(price)) },
                        ],
                        sums: [
                          { label: own.apart, value: least(sumOf("usual")), isTotal: false },
                          { label: own.within, value: least(sumOf("price")), isTotal: true },
                        ],
                      });
                    },
                  },
                ),
              ).key(code),
            ),
          ),
        ),
      );
    },
  })
  .pipe(Component.provide(TryBundle.layer));
