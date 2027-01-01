/** A product as the store will show it once all that waits is published, in the words of the store itself. */
import { Effect, MutableHashMap, Option, Record, Schema } from "effect";
import { Component, UiHttpApi } from "effect/ui";
import { Html } from "effect/ui/html";

import { Alive } from "#components/Alive";
import { broughtCatalog } from "#components/Catalog";
import { Loaded } from "#components/Loaded";
import { Prose } from "#components/Prose";
import { wordingOf, Words } from "#components/Words";
import { Compared } from "#customer/pages/store/Shelf";
import { type Catalog, load, reworded } from "#customer/Texts";
import { ProductId } from "#domain/Ids";
import { isOwn, Language } from "#domain/Language";
import { addressIn } from "#domain/Site";
import { ProductPreview, StorePicture } from "#domain/Store";
import { CurrencyCode } from "#domain/Text";
import { TranslatedNotes } from "#domain/Translated";

import { queries } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";

class GetProductPreview extends UiHttpApi.QueryService<GetProductPreview>()("staff/GetProductPreview", {
  ...queries,
  group: "catalog",
  endpoint: "productPreview",
}) {}

/** What is written in the form beside it, saved or not. */
const Typed = Schema.Struct({
  name: TranslatedNotes,
  tagline: TranslatedNotes,
  label: TranslatedNotes,
  description: TranslatedNotes,
  picture: Schema.NullOr(Schema.toType(StorePicture)),
});

/** The product in the store of a language, with what the pages for customers say in it. */
const storeIn = (language: Language, catalog: Catalog) =>
  Html.component({
    name: "StoreCard",
    props: Schema.Struct({ typed: Typed, preview: Schema.toType(ProductPreview) }),
    model: Schema.Null,
    message: Schema.Never,
    reads: { words: Words, texts: Texts, visit: Visit },
  }).make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const {
        preview,
        typed: { description, label, name, picture, tagline },
      } = h.props;
      const reading = { ...visit.reading, language };
      const said = reworded({ reading, words: preview.words }, catalog);
      const wording = wordingOf({ site: visit.site, reading, openedAt: words.openedAt, messages: said.shared });
      const { currency, extras, group } = preview;
      const [product] = group.products;
      if (product === undefined) return h.p.class("faint").children(texts.catalog.products.notInCurrency);
      const found = (text: typeof name) => wording.find(text) ?? { text: "", language };
      const told = found(description).text;
      return h.div
        .class("stack")
        .attrs({ inert: "", lang: language })
        .children(
          Compared(h, wording, said.texts.store, {
            currency,
            cycle: undefined,
            extras,
            group: {
              ...group,
              products: [
                {
                  ...product,
                  name: found(name),
                  tagline: wording.find(tagline) ?? null,
                  label: wording.find(label) ?? null,
                  picture,
                },
              ],
            },
          }),
          told !== "" && Prose(h, told),
        );
    },
  });

const loading = (language: Language, read: () => Promise<Catalog>) =>
  Component.lazy(`StoreCard ${language}`, () => read().then((catalog) => storeIn(language, catalog)));

/** A browser loads what the store says in a language once it is looked at. */
const stores = Record.map(load, (read, language) => loading(language, read));

/** Those of the languages that plugins bring, by where their texts are. */
const broughtStores = MutableHashMap.empty<string, ReturnType<typeof loading>>();

const broughtStore = (language: Language, address: string, isWhole: boolean) =>
  Option.getOrElse(MutableHashMap.get(broughtStores, address), () => {
    const store = loading(language, () => Effect.runPromise(broughtCatalog(load, address, isWhole)));
    MutableHashMap.set(broughtStores, address, store);
    return store;
  });

export const StorePreview = Html.component({
  name: "StorePreview",
  props: Schema.Struct({
    typed: Typed,
    id: ProductId,
    language: Language,
    /** That of the country of the operator if there is none. */
    currency: Schema.NullOr(CurrencyCode),
  }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, visit: Visit },
  queries: {
    preview: {
      query: GetProductPreview,
      args: ({ props: { currency, id, language } }) => ({
        params: { id },
        query: { language, ...(currency === null ? {} : { currency }) },
      }),
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { language, typed } = h.props;
      const { visit, words } = h.reads;
      return Loaded(h, words, h.queries.preview, (preview) => {
        const shown = { key: language, props: { preview, typed } };
        const { catalog } = preview;
        if (isOwn(language) || catalog === null) return stores[isOwn(language) ? language : "en"](h, shown);
        // Only a browser can load them from where they are.
        return Alive(h, {
          props: {},
          view: (isAlive) =>
            isAlive && broughtStore(language, addressIn(visit.site, catalog.path), catalog.isWhole)(h, shown),
        });
      });
    },
  })
  .pipe(Component.provide(GetProductPreview.layer));
