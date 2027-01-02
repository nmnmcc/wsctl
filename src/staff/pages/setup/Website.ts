/** What the own websites of the operator can show of the store, and which websites may. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { ListPlaces } from "#components/Address";
import { SelectField } from "#components/Control";
import { Copyable } from "#components/Copyable";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Front } from "#components/Front";
import { Lines } from "#components/Lines";
import { Loaded } from "#components/Loaded";
import { Opening } from "#components/Opening";
import { Page } from "#components/Page";
import { currencies } from "#components/Profile";
import { Part } from "#components/Record";
import { Recent, Status } from "#components/Show";
import { Table } from "#components/Table";
import { Words } from "#components/Words";
import { CustomerRoute } from "#customer/routes";
import { Recurring } from "#domain/Cycle";
import type { PlaceList } from "#domain/Places";
import { addressIn } from "#domain/Site";
import { CurrencyCode, Slug } from "#domain/Text";
import { resolve } from "#domain/Translated";
import { isSold } from "#domain/Vocabulary";
import { codeOf, needsScript, ProductPart, scriptOf, type Widget, WidgetKind, widgetPreviewOf } from "#domain/Widgets";

import { queries } from "../../Client.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetSettingsDraft } from "./Parts.ts";
import { DraftSafeguards, filled, SafeguardsForm, SaveSafeguards, saying } from "./SectionForm.ts";
import { SectionHead } from "./SectionHead.ts";

class ListProducts extends UiHttpApi.QueryService<ListProducts>()("staff/WebsiteProducts", {
  ...queries,
  group: "catalog",
  endpoint: "products",
}) {}
class ListWebsites extends UiHttpApi.QueryService<ListWebsites>()("staff/ListWebsites", {
  ...queries,
  group: "setup",
  endpoint: "websites",
}) {}

const { Website: address } = Router.navigable(StaffRoute);

const Chosen = Schema.Struct({
  product: Schema.NullOr(Slug),
  part: ProductPart,
  /** Of nothing chosen the widget takes the shortest period and the usual currency. */
  cycle: Schema.NullOr(Recurring),
  currency: Schema.NullOr(CurrencyCode),
});
const Message = UiSchema.TaggedEnum({ Chose: { chosen: Chosen }, Saved: {} });

export const Website = Html.component({
  name: "Website",
  props: Schema.Struct({ route: StaffRoute.subset(["Website"]) }),
  model: Chosen,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    products: { query: ListProducts, args: () => ({}) },
    websites: { query: ListWebsites, args: () => ({}) },
    places: { query: ListPlaces, args: () => ({}) },
    draft: { query: GetSettingsDraft, args: () => ({}) },
  },
})
  .make({
    init: () => ({ product: null, part: "price", cycle: null, currency: null }),
    update: {
      Chose: (_, { chosen }) => chosen,
      Saved: ($) => $.run(address.push({ search: {} }).pipe(Command.asNoop)),
    },
    view: (h, model) => {
      const { texts, visit, words } = h.reads;
      const { setup, titles } = texts;
      const own = setup.website;
      const { site } = visit;
      const { cycle: cycles } = words.messages.vocabulary;
      const { search } = h.props.route;
      const kind = search.widget ?? "product";
      const { draft: waiting, products: sold, websites } = h.queries;
      const { currency, cycle, part } = model;
      const choose = (next: Partial<typeof Chosen.Type>) => Message.Chose({ chosen: { ...model, ...next } });

      const places = {
        script: addressIn(site, "/embed.js"),
        search: addressIn(site, CustomerRoute.routes.DomainSearch.path),
        signIn: addressIn(site, CustomerRoute.routes.SignIn.path),
        signUp: addressIn(site, CustomerRoute.routes.Register.path),
      };
      const code = (title: string, text: string) =>
        h.section
          .class("card stack")
          .key(title)
          .children(
            h.div.class("row-apart").children(
              h.h2(title),
              Copyable(h, {
                key: text,
                props: { text, label: words.messages.common.copy, look: "side", about: title },
              }),
            ),
            h.pre.attr("translate", "no").children(text),
          );

      const labels: Readonly<Record<WidgetKind, string>> = {
        product: own.products,
        extensions: own.extensions,
        search: own.search,
        links: own.links,
      };
      const parts: Readonly<Record<ProductPart, string>> = {
        price: own.price,
        name: setup.name,
        description: own.description,
      };
      /** What visitors see who have chosen none: the currency of the company's country, if it is on offer. */
      const usual = (ofCountries: (typeof PlaceList.Type)["currencies"]) => {
        const home = ofCountries[site.companyCountry ?? ""];
        return home !== undefined && Array.some(site.currencies, (offered) => offered.code === home)
          ? own.homeCurrency(home)
          : own.usualCurrency(site.currencies[0]?.code ?? "");
      };
      const money = (ofCountries: (typeof PlaceList.Type)["currencies"]) =>
        SelectField<typeof Message.Type, CurrencyCode | "usual">(h, words, {
          id: h.id("currency"),
          name: "currency",
          label: own.currency,
          isRequired: true,
          value: currency ?? "usual",
          options: [{ value: "usual", label: usual(ofCountries) }, ...currencies(words, site.currencies)],
          onPick: (picked) => choose({ currency: picked === "usual" ? null : picked }),
        });

      return Page(h, {
        props: { title: titles.Website },
        view: (page) =>
          h.section.class("stack stack-l").children(
            SectionHead(h, words, texts, {
              title: page.title(h.h1),
              section: "website",
              changes: Option.match(AsyncResult.value(waiting), {
                onNone: () => [],
                onSome: (draft) => draft.changes,
              }),
            }),
            h.div.class("stack stack-l").children(
              Part(
                h,
                {
                  title: own.websites,
                  more: Opening(h, {
                    props: {
                      label: own.change,
                      href: StaffRoute.Website.href({ search: { ...search, edit: "websites" } }),
                      look: "side",
                    },
                  }),
                },
                Loaded(h, words, websites, (all) =>
                  Table(h, words, {
                    rows: all,
                    key: ({ url }) => url,
                    empty: { text: texts.frame.none.websites, add: null },
                    columns: [
                      { name: own.address, cell: ({ url }) => h.a.attr("href", url).children(url) },
                      { name: own.sells, cell: ({ sells }) => (sells ? words.messages.common.yes : "–") },
                      {
                        name: own.script,
                        isBeside: true,
                        cell: ({ isAllowed, lastAt }) =>
                          !isAllowed
                            ? Status(h, "warn", own.waiting)
                            : lastAt === null
                              ? Status(h, "quiet", own.unseen)
                              : Status(h, "good", own.installed),
                      },
                      { name: own.hits, isNumber: true, cell: ({ hits }) => words.format.number(hits) },
                      { name: own.lastAt, cell: ({ lastAt }) => (lastAt === null ? "–" : Recent(h, words, lastAt)) },
                    ],
                  }),
                ),
              ),
              Loaded(
                h,
                words,
                AsyncResult.all({ places: h.queries.places, products: sold }),
                ({ places: { currencies: ofCountries }, products }) => {
                  // Add-ons have no page in the store, and so nothing to show elsewhere.
                  const offered = Array.flatMap(products, ({ name, place, status }) =>
                    !isSold(status) || place === null
                      ? []
                      : [{ value: place.slug, label: resolve(name, [words.house]) }],
                  );
                  const product = model.product ?? offered[0]?.value;
                  const widget: Widget =
                    kind === "product"
                      ? {
                          widget: kind,
                          part,
                          ...(product === undefined ? {} : { product }),
                          ...(part === "price" && cycle !== null ? { cycle } : {}),
                          ...(part === "price" && currency !== null ? { currency } : {}),
                        }
                      : { widget: kind, ...(kind === "extensions" && currency !== null ? { currency } : {}) };
                  const written = codeOf(widget, own, places);
                  return h.div.class("beside preview-beside").children(
                    h.section.class("card stack").children(
                      h.h2(own.widgets),
                      Lines(
                        h,
                        own.widgets,
                        Array.map(WidgetKind.literals, (each) => ({
                          key: each,
                          name: labels[each],
                          href: StaffRoute.Website.href({ search: { widget: each } }),
                          isCurrent: each === kind,
                        })),
                      ),
                      kind === "product" &&
                        h.div.class("stack").children(
                          product !== undefined &&
                            SelectField(h, words, {
                              id: h.id("product"),
                              name: "product",
                              label: own.product,
                              isRequired: true,
                              value: product,
                              options: offered,
                              onPick: (picked) => choose({ product: picked }),
                            }),
                          SelectField(h, words, {
                            id: h.id("part"),
                            name: "part",
                            label: own.part,
                            isRequired: true,
                            value: part,
                            options: Array.map(ProductPart.literals, (value) => ({ value, label: parts[value] })),
                            onPick: (picked) => choose({ part: picked }),
                          }),
                          part === "price" &&
                            SelectField<typeof Message.Type, Recurring | "shortest">(h, words, {
                              id: h.id("cycle"),
                              name: "cycle",
                              label: own.cycle,
                              isRequired: true,
                              value: cycle ?? "shortest",
                              options: [
                                { value: "shortest", label: own.shortest },
                                ...Array.map(Recurring.literals, (value) => ({ value, label: cycles[value] })),
                              ],
                              onPick: (picked) => choose({ cycle: picked === "shortest" ? null : picked }),
                            }),
                          part === "price" && money(ofCountries),
                        ),
                      kind === "extensions" && money(ofCountries),
                    ),
                    h.div.class("stack stack-l").children(
                      h.section.class("card stack").children(
                        h.h2(setup.preview.title),
                        h.iframe
                          .key(widgetPreviewOf({ ...widget, language: words.house }))
                          .class("widget")
                          .attrs({
                            src: addressIn(site, widgetPreviewOf({ ...widget, language: words.house })),
                            title: `${setup.preview.title} · ${labels[kind]}`,
                          }),
                      ),
                      needsScript(widget) && code(own.script, scriptOf(places)),
                      written !== null && code(own.tag, written),
                    ),
                  );
                },
              ),
            ),
            Front(h, {
              props: { title: search.edit === "websites" ? own.websites : null, name: "edit" },
              slots: {
                form: Loaded(h, words, waiting, ({ now, rules }) =>
                  SafeguardsForm(h, {
                    props: {
                      subject: { section: "website" },
                      initial: filled({ ...now, ...rules }),
                      success: texts.setup.versions.waits,
                    },
                    onEmit: { Sent: () => Message.Saved() },
                    view: (form) => {
                      const fields = Fields.of(h, words, form);
                      return fields.form(
                        fields.entries(fields.cell("websites"), {
                          ...saying(texts)("websites"),
                          add: own.add,
                          blank: { url: "", sells: false },
                          entry: (website) =>
                            h.div.class("stack").children(
                              fields.text(Form.at(website, "url"), {
                                label: own.address,
                                type: "url",
                                hint: own.addressHint,
                              }),
                              fields.checkbox(Form.at(website, "sells"), { label: own.sellsHere }),
                            ),
                        }),
                        fields.finish(words.messages.common.save, StaffRoute.Website.href({ search: {} })),
                      );
                    },
                  }),
                ),
              },
            }),
          ),
      });
    },
  })
  .pipe(
    Component.provide([
      ListProducts.layer,
      ListWebsites.layer,
      GetSettingsDraft.layer,
      DraftSafeguards.layer,
      SaveSafeguards.layer,
    ]),
  );
