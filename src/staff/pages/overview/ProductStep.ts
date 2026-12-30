/** The step with the first product: only what it takes to sell it. Everything else about it is on its own pages. */
import { Array, Option, Schema } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { IconButton } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Rows } from "#components/Table";
import { Words } from "#components/Words";
import { zero } from "#domain/Amount";
import { isRecurring, Recurring } from "#domain/Cycle";
import { PaidCycle } from "#domain/Prices";
import { noNumber } from "#domain/Problem";
import { ProductStart } from "#domain/Products";
import { ProductKind } from "#domain/Vocabulary";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  blankStart,
  setupFields,
  StartForm,
  type StartPrice,
  StartProduct,
  type StartValues,
} from "../catalog/NewProduct.ts";
import { GetCatalogChoices, ListProductGroups, ListProducts, ShelfFields } from "../catalog/Parts.ts";
import { ListPackageServers } from "../catalog/ServerPackages.ts";
import { TaxNote } from "../catalog/TaxNote.ts";

const Did = UiSchema.TaggedEnum({ Did: {} });

export const ProductStep = Html.component({
  name: "ProductStep",
  model: Schema.Null,
  message: Did,
  events: Did,
  reads: { words: Words, texts: Texts, visit: Visit },
  slots: ["title", "steps"],
  queries: {
    groups: { query: ListProductGroups, args: () => ({}) },
    products: { query: ListProducts, args: () => ({}) },
    choices: { query: GetCatalogChoices, args: () => ({}) },
    servers: { query: ListPackageServers, args: () => ({}) },
  },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { catalog, health } = texts;
      const { prices: priceTexts, products: own } = catalog;
      const { cycle: cycles, productKind } = words.messages.vocabulary;
      const { product: step } = health.first;
      const { common } = words.messages;
      const {
        currencies: [currency],
      } = visit.site;
      const { choices, groups, products, servers } = h.queries;
      return Loaded(
        h,
        words,
        AsyncResult.all({ groups, products, choices, servers }),
        ({ choices: { panels, served }, servers: all, ...shelves }) =>
          StartForm(h, {
            props: {
              subject: null,
              initial: blankStart(shelves, { isAddon: false, status: "listed" }),
              success: catalog.status.listed,
            },
            onEmit: { Sent: () => Did.Did() },
            view: (form) => {
              const fields = Fields.of(h, words, form, "pairs");
              const { cell } = fields;
              const { value } = form.whole;
              const { place } = value;
              const known = cell("prices");
              const prices: Form.Cell<ReadonlyArray<StartPrice>, StartValues> = {
                ...known,
                // The last one stays.
                set: (next) => (Array.isReadonlyArrayNonEmpty(next) ? known.set(next) : value),
              };
              const entries = Array.map(Form.entriesOf(prices), (price, index) => ({ price, index }));
              const isOnly = entries.length === 1;
              const next = Array.findFirst(
                Recurring.literals,
                (cycle) => !Array.some(prices.value, (price) => price.cycle === cycle),
              );
              return fields.page(
                fields.head({
                  title: h.slots.title,
                  label: value.status === "draft" ? own.start : own.list,
                  back: StaffRoute.FirstSteps.href(),
                }),
                h.div.class("stepwise").children(
                  h.slots.steps,
                  h.div.class("form-pairs stack stack-l").children(
                    fields.group(
                      "product",
                      { label: step.about },
                      fields.translated(cell("name"), { label: catalog.name }),
                      fields.select(cell("kind"), {
                        label: own.kind,
                        options: Array.map(ProductKind.literals, (kind) => ({ value: kind, label: productKind[kind] })),
                      }),
                      ...(place._tag === "Addon"
                        ? []
                        : ShelfFields(
                            fields,
                            { path: "place", value: place, set: (shelf) => ({ ...value, place: shelf }) },
                            shelves.groups,
                            words,
                            texts,
                          )),
                      fields.select(cell("status"), {
                        label: texts.setup.state,
                        options: Array.map(ProductStart.fields.status.literals, (status) => ({
                          value: status,
                          label: catalog.status[status],
                        })),
                      }),
                      fields.translated(cell("description"), { label: catalog.description, rows: 3 }),
                    ),
                    currency !== undefined &&
                      Array.isReadonlyArrayNonEmpty(entries) &&
                      h.section.class("stack").children(
                        h.div.class("row-apart").children(
                          h.h2(priceTexts.label),
                          // What is paid once has no other price.
                          Option.isSome(next) && Array.every(prices.value, ({ cycle }) => isRecurring(cycle))
                            ? fields.changes(
                                step.addCycle,
                                Form.added(prices, { cycle: next.value, price: noNumber, setupFee: zero }),
                                "add",
                              )
                            : null,
                        ),
                        Rows(h, words, {
                          rows: entries,
                          key: ({ index }) => `${index}`,
                          columns: [
                            {
                              name: step.cycle,
                              cell: ({ price }) =>
                                h.div.class("cell-field").children(
                                  fields.select(Form.at(price, "cycle"), {
                                    label: step.cycle,
                                    options: Array.map(
                                      // What is paid once cannot be paid in cycles as well.
                                      isOnly ? PaidCycle.literals : Recurring.literals,
                                      (cycle) => ({ value: cycle, label: cycles[cycle] }),
                                    ),
                                  }),
                                ),
                            },
                            {
                              name: priceTexts.setupFee,
                              cell: ({ price }) =>
                                h.div
                                  .class("cell-field")
                                  .children(
                                    fields.amount(Form.at(price, "setupFee"), currency, { label: priceTexts.setupFee }),
                                  ),
                            },
                            {
                              name: priceTexts.price,
                              isBeside: false,
                              cell: ({ price }) =>
                                h.div
                                  .class("cell-field")
                                  .children(
                                    fields.amount(Form.at(price, "price"), currency, { label: priceTexts.price }),
                                  ),
                            },
                            ...(isOnly
                              ? []
                              : [
                                  {
                                    name: null,
                                    cell: ({ index, price }: (typeof entries)[number]) =>
                                      form.changes(
                                        IconButton(h, {
                                          icon: "delete",
                                          label: common.about(common.remove, cycles[price.value.cycle]),
                                        }),
                                        Form.removed(prices, index),
                                      ),
                                  },
                                ]),
                          ],
                        }),
                        TaxNote(h, { props: {} }),
                      ),
                    fields.group(
                      "setup",
                      { label: step.setup },
                      ...setupFields(h, words, texts, form, fields, {
                        panels: Array.filter(panels, ({ enabled, name }) => enabled && Array.contains(served, name)),
                        servers: all,
                      }),
                    ),
                  ),
                ),
              );
            },
          }),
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
