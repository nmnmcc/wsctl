/** The short form in front of a list that begins with a product or an add-on. Its own pages have everything else about it. */
import { Array, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { type Wording, Words } from "#components/Words";
import { zero } from "#domain/Amount";
import type { CatalogChoices } from "#domain/Catalog";
import { ProductId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { PackageServer } from "#domain/Packages";
import { PaidCycle } from "#domain/Prices";
import { noNumber } from "#domain/Problem";
import { ProductStart } from "#domain/Products";
import type { SupplierOffers } from "#domain/SiteCertificates";
import { ProductKind } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { AccountInputs, CertificateInputs, kindFor, usualWays, wayOf, waysToSetUp } from "./DeliveryInputs.ts";
import {
  GetCatalogChoices,
  ListCertificateOffers,
  ListProductGroups,
  ListProducts,
  newShelf,
  ProductChecks,
  ShelfFields,
  type Shelves,
} from "./Parts.ts";
import { ListPackageServers } from "./ServerPackages.ts";
import { TaxNote } from "./TaxNote.ts";

export class StartProduct extends UiHttpApi.CommandService<StartProduct>()("staff/StartProduct", {
  ...commands,
  group: "catalog",
  endpoint: "startProduct",
}) {}

export type StartValues = typeof ProductStart.Encoded;
export type StartPrice = StartValues["prices"][number];

export const StartForm = Form.make("StartForm", {
  input: ProductStart,
  command: StartProduct,
  args: (payload) => ({ payload }),
  needs: "catalog.change",
});

const Beginning = Schema.Struct({
  isAddon: Schema.Boolean,
  /** Whether it is for sale as soon as the form is sent. */
  status: ProductStart.fields.status,
  /** Where the page is without this form. */
  back: Schema.String,
});
type Beginning = typeof Beginning.Type;

/** An add-on, or a product in the first group if there is one, that nobody has said anything about yet. */
export const blankStart = (
  { groups }: Shelves,
  { isAddon, status }: Pick<Beginning, "isAddon" | "status">,
): StartValues => ({
  name: {},
  description: {},
  kind: isAddon ? "other" : "hosting",
  delivery: { _tag: "Staff" },
  place: isAddon ? { _tag: "Addon", parents: [] } : newShelf(groups),
  prices: [{ cycle: "monthly", price: noNumber, setupFee: zero }],
  status,
});

/** What sets it up, and as what if that is a panel. */
export const setupFields = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<StartValues>,
  fields: Fields.Fields<M, StartValues>,
  {
    panels,
    servers,
    suppliers = [],
  }: {
    readonly panels: CatalogChoices["panels"];
    readonly servers: ReadonlyArray<PackageServer>;
    readonly suppliers?: ReadonlyArray<SupplierOffers>;
  },
) => {
  const { value } = form.whole;
  const { delivery } = value;
  const ways: Readonly<Record<string, StartValues["delivery"]>> = usualWays(panels, suppliers);
  return [
    fields.select(
      {
        path: "delivery",
        value: wayOf(delivery),
        set: (way) => {
          const next = ways[way] ?? delivery;
          return { ...value, delivery: next, kind: kindFor(next, value.kind) };
        },
      },
      { label: texts.catalog.products.panel, options: waysToSetUp(words, texts, panels, suppliers) },
    ),
    ...(delivery._tag === "Account"
      ? AccountInputs(
          h,
          words,
          texts,
          fields,
          { path: "delivery", value: delivery, set: (next) => ({ ...value, delivery: next }) },
          { panels, servers, isBrief: true },
        )
      : []),
    ...(delivery._tag === "Certificate"
      ? CertificateInputs(
          texts,
          words,
          fields,
          { path: "delivery", value: delivery, set: (next) => ({ ...value, delivery: next }) },
          suppliers,
        )
      : []),
  ] as const;
};

const StartInputs = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  form: Fields.Parts<StartValues>,
  {
    back,
    currencies: [currency, ...others],
    panels: known,
    servers,
    shelves,
    suppliers,
  }: {
    readonly servers: ReadonlyArray<PackageServer>;
    readonly suppliers: ReadonlyArray<SupplierOffers>;
    readonly shelves: Shelves;
    readonly panels: CatalogChoices["panels"];
    /** The default one first. */
    readonly currencies: Array.NonEmptyReadonlyArray<Currency>;
    /** Where the page is without this form. */
    readonly back: string;
  },
) => {
  const fields = Fields.of(h, words, form);
  const { cell } = fields;
  const { catalog: common } = texts;
  const own = common.products;
  const { cycle, productKind } = words.messages.vocabulary;
  const { groups } = shelves;
  const { place, status } = form.whole.value;
  const {
    set,
    value: [first],
  } = cell("prices");
  /** One price is enough to begin with. */
  const price: Form.Cell<StartPrice, StartValues> = { path: "prices.0", value: first, set: (next) => set([next]) };

  return fields.form(
    fields.translated(cell("name"), { label: common.name }),
    place._tag === "Addon" &&
      ProductChecks(
        h,
        words,
        texts,
        fields,
        {
          path: "place.parents",
          value: place.parents,
          set: (parents) => ({ ...form.whole.value, place: { ...place, parents } }),
        },
        { groups, products: Array.filter(shelves.products, (one) => one.place !== null) },
        { label: common.forProducts },
      ),
    place._tag !== "Addon" &&
      fields.select(cell("kind"), {
        label: own.kind,
        options: Array.map(ProductKind.literals, (value) => ({ value, label: productKind[value] })),
      }),
    ...setupFields(h, words, texts, form, fields, { panels: known, servers, suppliers }),
    ...(place._tag === "Addon"
      ? []
      : ShelfFields(
          fields,
          { path: "place", value: place, set: (next) => ({ ...form.whole.value, place: next }) },
          groups,
          words,
          texts,
        )),
    TaxNote(h, { props: {} }),
    h.div.class("columns").children(
      fields.amount(Form.at(price, "price"), currency, {
        label: common.prices.price,
        hint: Array.isReadonlyArrayNonEmpty(others) ? own.priceHint : undefined,
      }),
      fields.select(Form.at(price, "cycle"), {
        label: own.payType,
        options: Array.map(PaidCycle.literals, (value) => ({ value, label: cycle[value] })),
      }),
    ),
    fields.finish(status === "draft" ? own.start : own.list, back),
  );
};

const Message = UiSchema.TaggedEnum({ Started: { id: ProductId } });

export const NewProduct = Html.component({
  name: "NewProduct",
  props: Beginning,
  model: Schema.Null,
  message: Message,
  events: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    groups: { query: ListProductGroups, args: () => ({}) },
    products: { query: ListProducts, args: () => ({}) },
    others: { query: GetCatalogChoices, args: () => ({}) },
    servers: { query: ListPackageServers, args: () => ({}) },
    suppliers: { query: ListCertificateOffers, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { currencies } = visit.site;
      const { catalog } = texts;
      const { back, status } = h.props;
      const { groups, others, products, servers, suppliers } = h.queries;
      return h.div.children(
        Array.isReadonlyArrayNonEmpty(currencies) &&
          Loaded(
            h,
            words,
            AsyncResult.all({ shelves: AsyncResult.all({ groups, products }), others, servers }),
            ({ others: { panels, served }, servers: all, shelves }) =>
              StartForm(h, {
                props: {
                  subject: null,
                  initial: blankStart(shelves, h.props),
                  success: status === "draft" ? catalog.products.started : catalog.status.listed,
                },
                onEmit: { Sent: ({ result }) => Message.Started({ id: result }) },
                view: (form) =>
                  StartInputs(h, words, texts, form, {
                    shelves,
                    panels: Array.filter(panels, ({ enabled, name }) => enabled && Array.contains(served, name)),
                    servers: all,
                    suppliers: AsyncResult.getOrElse(suppliers, () => []),
                    currencies,
                    back,
                  }),
              }),
          ),
      );
    },
  })
  .pipe(
    Component.provide([
      ListProductGroups.layer,
      ListProducts.layer,
      GetCatalogChoices.layer,
      ListPackageServers.layer,
      ListCertificateOffers.layer,
      StartProduct.layer,
    ]),
  );
