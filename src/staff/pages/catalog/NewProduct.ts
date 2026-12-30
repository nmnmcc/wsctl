/** The short form in front of a list that begins with a product or an add-on. Its own pages have everything else about it. */
import { Array, Option, Schema } from "effect";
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
import { ProductKind } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { commands } from "../../Client.ts";
import { brought, ModuleFields } from "../../ModuleFields.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { blankPlan, planSettings } from "./DeliveryInputs.ts";
import {
  GetCatalogChoices,
  ListProductGroups,
  ListProducts,
  newShelf,
  ProductChecks,
  ShelfFields,
  type Shelves,
} from "./Parts.ts";
import { choosingPackage, groupsOf, ListPackageServers, serversOf } from "./ServerPackages.ts";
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
  plan: null,
  serverGroup: "",
  place: isAddon ? { _tag: "Addon", parents: [] } : newShelf(groups),
  prices: [{ cycle: "monthly", price: noNumber, setupFee: zero }],
  status,
});

/** At which panel it is set up, on which servers there, and as what. A panel without plans asks for all that it has to know. */
export const planFields = <M>(
  h: Html.H<M>,
  words: Wording,
  { catalog: { products: own } }: StaffTexts,
  form: Fields.Parts<StartValues>,
  fields: Fields.Fields<M, StartValues>,
  { panels, servers }: { readonly panels: CatalogChoices["panels"]; readonly servers: ReadonlyArray<PackageServer> },
) => {
  const { value } = form.whole;
  const { plan, serverGroup } = value;
  const groups = plan === null ? [] : groupsOf(servers, plan.name);
  return [
    fields.optionalSelect(
      {
        path: "plan",
        value: plan?.name ?? null,
        set: (chosen) => ({
          ...value,
          plan: Option.getOrNull(
            Option.map(
              Array.findFirst(panels, ({ name }) => name === chosen),
              blankPlan,
            ),
          ),
          serverGroup: "",
        }),
      },
      {
        label: own.panel,
        none: own.noPanel,
        options: Array.map(panels, ({ label, name }) => ({ value: name, label: words.translate(label) })),
      },
    ),
    Array.isReadonlyArrayNonEmpty(groups) &&
      fields.optionalSelect(
        {
          path: "serverGroup",
          value: serverGroup === "" ? null : serverGroup,
          set: (group) => ({ ...value, serverGroup: group ?? "" }),
        },
        {
          label: own.serverGroup,
          none: own.anyServer,
          options: Array.map(groups, (group) => ({ value: group, label: group })),
        },
      ),
    plan !== null &&
      ModuleFields(h, fields, planSettings({ ...fields.cell("plan"), value: plan }), {
        inputs: Array.flatMap(panels, (panel) => {
          const { fields: all, name, plan: named } = panel;
          const asked = named === null ? all : Array.filter(all, (field) => field.name === named);
          return name === plan.name
            ? choosingPackage(brought(words, asked), panel, plan, serversOf(servers, { plan, serverGroup }))
            : [];
        }),
      }),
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
  }: {
    readonly servers: ReadonlyArray<PackageServer>;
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
    ...(place._tag === "Addon" ? [] : planFields(h, words, texts, form, fields, { panels: known, servers })),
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
      const { groups, others, products, servers } = h.queries;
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
      StartProduct.layer,
    ]),
  );
