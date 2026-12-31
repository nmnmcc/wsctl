/** Another price for a product: what each cycle costs from a day on, for those who order it and for those who have it. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { LoadedPage } from "#components/Loaded";
import { Page } from "#components/Page";
import { Head, Part } from "#components/Record";
import { Empty } from "#components/Show";
import { Table } from "#components/Table";
import { told } from "#components/Toasts";
import { Words } from "#components/Words";
import { PriceChange, PriceChangeDraft, type PriceChangeShare, PriceReach } from "#domain/PriceChanges";
import type { ProductView } from "#domain/Products";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { GetProduct } from "./Parts.ts";
import {
  Ahead,
  answered,
  Before,
  beginningOf,
  changeOf,
  draftOf,
  Edited,
  editedOf,
  EffectFigures,
  formerOf,
  GetPriceChange,
  GetPriceChangeChoices,
  InFront,
  IntentFields,
  ItemTable,
  lookAt,
  paidFor,
  planned,
  planningHead,
  planningLayers,
  PlanningMessage as Message,
  questionOf,
  Reckoned,
  ToldBefore,
  UnmovedTable,
} from "./Repricing.ts";

const Input = Schema.Struct({
  ...PriceChangeDraft.fields,
  change: PriceChange.cases.Product,
  isDraft: Schema.Boolean,
});
const Values = Schema.toEncoded(Input);
type Values = typeof Values.Type;

const PriceForm = Form.about("ProductPriceForm", Edited, { input: Input, ...planned });

const { PriceChange: address, ProductPrice: here } = Router.navigable(StaffRoute);

/** What a product costs in the store, cycle by cycle. */
const listedOf = ({ payment }: ProductView) => (payment._tag === "Recurring" ? payment.prices : []);

export const ProductPrice = Html.component({
  name: "ProductPrice",
  props: Schema.Struct({ route: StaffRoute.subset(["ProductPrice"]) }),
  model: InFront,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    product: { query: GetProduct, args: ({ props: { route } }) => ({ params: route.params }) },
    choices: { query: GetPriceChangeChoices, args: () => ({}) },
    former: { query: GetPriceChange, args: ({ props: { route } }) => formerOf(route.search) },
  },
})
  .make({
    init: () => null,
    update: {
      Checked: (_, { preview, values }) => lookAt(values, preview),
      Kept: ($, { id }) => {
        const next = $.send(ToastProvider, told($.reads.words.messages.common.saved));
        const { params } = $.props.route;
        return id === null ? next : next.run(here.replace({ params, search: { edit: id } }).pipe(Command.asNoop));
      },
      Asked: (_, { share }) => ({ _tag: "Share", share }),
      Closed: () => null,
      Planned: ($, { id }) => $.set(null).run(address.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h, front) => {
      const { texts, visit, words } = h.reads;
      const { sales, titles } = texts;
      const { priceChange: own } = sales;
      const { format, messages, translate } = words;
      const { search } = h.props.route;

      return LoadedPage(
        h,
        words,
        AsyncResult.all({
          choices: h.queries.choices,
          former: formerOf(search) === undefined ? AsyncResult.success(null) : h.queries.former,
          product: h.queries.product,
        }),
        ({ choices, former, product }) => {
          const { currencies, noticeDays } = choices;
          const edited = editedOf(search.edit, former);
          const before = former?.change._tag === "Product" ? former.change : null;
          const title = own.ofProduct(translate(product.name));
          const rows = Array.flatMap(listedOf(product), ({ currency: code, cycle, price: now }, index) =>
            Array.map(
              Array.filter(currencies, (one) => one.code === code),
              (currency) => ({ index, currency, cycle, now: { amount: now, currency } }),
            ),
          );
          const filling = (prices: Array.NonEmptyReadonlyArray<Values["change"]["prices"][number]>) =>
            PriceForm(h, {
              props: {
                subject: edited,
                initial: {
                  change: { _tag: "Product", productId: product.id, prices, reach: before?.reach ?? "everybody" },
                  ...beginningOf(words, noticeDays, former, true),
                },
                success: null,
              },
              onEmit: { Sent: ({ result, values }) => answered(result, values) },
              view: (form) => {
                const fields = Fields.of(h, words, form);
                const { value: whole } = form.whole;
                const change = fields.cell("change");
                const list = Form.at(change, "prices");
                const draft = draftOf(whole);
                const question = draft && questionOf(draft, edited);
                const rest = IntentFields(
                  fields,
                  {
                    day: fields.cell("day"),
                    notice: fields.cell("notice"),
                    sparesPromoted: fields.cell("sparesPromoted"),
                    sparesUnlisted: fields.cell("sparesUnlisted"),
                  },
                  h,
                  words,
                  texts,
                  choices,
                );
                const wanted = (index: number) => list.value[index]?.price ?? 0;
                const cellOf = (index: number, price: number) => ({
                  path: `${list.path}.${index}.price`,
                  value: price,
                  set: (next: number) =>
                    list.set(Array.map(list.value, (one, place) => (place === index ? { ...one, price: next } : one))),
                });
                return Reckoned(h, {
                  props: { question },
                  view: (preview) => {
                    const effect = Option.getOrNull(AsyncResult.value(preview));
                    const paid = (row: (typeof rows)[number]) =>
                      effect === null
                        ? null
                        : paidFor(effect.prices, { currency: row.currency.code, cycle: row.cycle });
                    return fields.page(
                      fields.head(planningHead(h, words, texts, form, h.h1(title), edited)),
                      ToldBefore(h, words, texts, search.edit === undefined ? null : former),
                      Part(
                        h,
                        { title: texts.catalog.products.tabs.ProductPrices },
                        Table(h, words, {
                          rows,
                          key: ({ index }) => `${index}`,
                          empty: { add: null },
                          sums:
                            effect === null
                              ? []
                              : [
                                  {
                                    label: messages.document.total,
                                    value: changeOf(words, effect.monthly),
                                    isTotal: true,
                                  },
                                ],
                          columns: [
                            {
                              name: own.cycle,
                              cell: ({ currency, cycle }) => own.paid(messages.vocabulary.cycle[cycle], currency.code),
                            },
                            { name: own.now, isNumber: true, cell: ({ now }) => format.money(now) },
                            {
                              name: own.next,
                              cell: ({ currency, cycle, index }) =>
                                h.div.class("cell-field").children(
                                  fields.amount(cellOf(index, wanted(index)), currency, {
                                    label: own.paid(messages.vocabulary.cycle[cycle], currency.code),
                                  }),
                                ),
                            },
                            {
                              name: own.share,
                              isNumber: true,
                              cell: ({ index, now }) =>
                                Number.isNaN(wanted(index)) ? null : format.shareChange(now.amount, wanted(index)),
                            },
                            {
                              name: titles.Services,
                              isNumber: true,
                              cell: (row) => format.number(paid(row)?.count ?? 0),
                            },
                            {
                              name: own.difference,
                              isNumber: true,
                              cell: (row) => {
                                const sum = paid(row);
                                return sum === null ? null : changeOf(words, sum.monthly);
                              },
                            },
                          ],
                        }),
                      ),
                      h.div.class("form-beside").children(
                        h.div.class("stack stack-l").children(
                          Part(
                            h,
                            { title: own.change },
                            h.div.class("columns columns-s").children(
                              rest.day,
                              fields.select(Form.at(change, "reach"), {
                                label: own.of,
                                options: Array.map(PriceReach.literals, (value) => ({
                                  value,
                                  label: own.reach[value],
                                })),
                              }),
                            ),
                            rest.sparesUnlisted,
                            rest.sparesPromoted,
                          ),
                          Part(h, { title: own.notice }, rest.notice),
                        ),
                        effect === null || draft === null || question === null
                          ? h.p.class("faint").children(sales.sell.incomplete)
                          : h.div.class("stack stack-l").children(
                              EffectFigures(h, words, texts, effect, false),
                              Part(
                                h,
                                {
                                  title: titles.Services,
                                  more:
                                    effect.count > effect.items.length &&
                                    Button(h, {
                                      label: messages.common.all,
                                      look: "text",
                                      onPress: Message.Asked({ share: { question, of: { _tag: "All" } } }),
                                    }),
                                },
                                ItemTable(h, words, texts, visit, effect.items),
                              ),
                              UnmovedTable(h, words, texts, effect, false, (of: PriceChangeShare["of"]) =>
                                Message.Asked({ share: { question, of } }),
                              ),
                              Ahead(h, words, texts, effect, draft),
                            ),
                      ),
                    );
                  },
                });
              },
            });

          const listed = Array.map(rows, ({ currency, cycle, now }) => ({
            currency: currency.code,
            cycle,
            // What a change leaves as it is does not stand in it.
            price: Option.match(
              Array.findFirst(
                before === null ? [] : [...before.prices],
                (one) => one.currency === currency.code && one.cycle === cycle,
              ),
              { onNone: () => now.amount, onSome: Struct.get("price") },
            ),
          }));
          return Page(h, {
            props: { title },
            view: () =>
              h.div.class("stack").children(
                Array.isReadonlyArrayNonEmpty(listed)
                  ? filling(listed)
                  : h.section
                      .class("stack stack-l")
                      .children(Head(h, { title: h.h1(title) }), Empty(h, { text: own.nothing })),
                ...Before(h, front, edited, {
                  closed: Message.Closed(),
                  planned: (id) => Message.Planned({ id }),
                }),
              ),
          });
        },
      );
    },
  })
  .pipe(Component.provide([GetProduct.layer, ...planningLayers]));
