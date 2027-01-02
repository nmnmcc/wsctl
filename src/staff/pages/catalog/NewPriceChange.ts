/** New prices for what customers have already, many at once. What that would do stands beside the form. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { Button } from "#components/Button";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Page } from "#components/Page";
import { currencyChoices } from "#components/Profile";
import { Part } from "#components/Record";
import { told } from "#components/Toasts";
import { type Wording, Words } from "#components/Words";
import { Amount } from "#domain/Amount";
import { type Ending, endingWith } from "#domain/Costs";
import { Recurring } from "#domain/Cycle";
import type { Currency } from "#domain/Money";
import {
  PriceChange,
  type PriceChangeChoices,
  PriceChangeDraft,
  type PriceChangeShare,
  type PriceChangeView,
  PricedServiceStatus,
} from "#domain/PriceChanges";
import { noNumber } from "#domain/Problem";
import { OpenDomainStatus } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";

import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import {
  Ahead,
  answered,
  Before,
  beginningOf,
  draftOf,
  Edited,
  editedOf,
  EffectFigures,
  formerOf,
  GetPriceChange,
  GetPriceChangeChoices,
  InFront,
  IntentFields,
  lookAt,
  planned,
  planningHead,
  planningLayers,
  PlanningMessage as Message,
  questionOf,
  Reckoned,
  StepTable,
  ToldBefore,
  UnmovedTable,
} from "./Repricing.ts";

/** The form is about what customers have. What the store asks for a product is changed at the product. */
const Input = Schema.Struct({
  ...PriceChangeDraft.fields,
  change: PriceChange.cases.Held,
  isDraft: Schema.Boolean,
});
const Values = Schema.toEncoded(Input);
type Values = typeof Values.Type;
type Change = Values["change"];

const ChangeForm = Form.about("PriceChangeForm", Edited, { input: Input, ...planned });

const blank: Readonly<Record<Change["of"]["_tag"], Change["of"]>> = {
  Services: { _tag: "Services", products: [], cycles: [], statuses: [] },
  Domains: { _tag: "Domains", extensions: [], years: [], statuses: [] },
};
const blankPrice: Readonly<Record<Change["price"]["_tag"], Change["price"]>> = {
  RaisedByShare: { _tag: "RaisedByShare", rate: noNumber, ending: null },
  Raised: { _tag: "Raised", amount: noNumber, ending: null },
  LoweredByShare: { _tag: "LoweredByShare", rate: noNumber, ending: null },
  Lowered: { _tag: "Lowered", amount: noNumber, ending: null },
  Exactly: { _tag: "Exactly", amount: noNumber },
  Listed: { _tag: "Listed" },
};

/** What the change is for. */
const ScopeFields = <M>(
  fields: Fields.Fields<M, Values>,
  change: Form.Cell<Change, Values>,
  { format, messages: { vocabulary }, translate }: Wording,
  { sales, titles }: StaffTexts,
  { extensions, products }: PriceChangeChoices,
) => {
  const { priceChange: own } = sales;
  const about = Form.at(change, "of");
  const of = about.value;
  const state = { label: sales.state, hint: own.all };
  const kind = fields.select(
    { path: `${about.path}._tag`, value: of._tag, set: (tag) => about.set(blank[tag]) },
    {
      label: own.of,
      options: [
        { value: "Services", label: titles.Services },
        { value: "Domains", label: titles.Domains },
      ],
    },
  );
  return of._tag === "Services"
    ? [
        kind,
        fields.checks(Form.at({ ...about, value: of }, "products"), {
          label: own.products,
          hint: own.all,
          options: Array.map(products, ({ id, name }) => ({ value: id, label: translate(name) })),
        }),
        fields.checks(Form.at({ ...about, value: of }, "cycles"), {
          label: own.cycles,
          hint: own.all,
          options: Array.map(Recurring.literals, (value) => ({ value, label: vocabulary.cycle[value] })),
        }),
        fields.checks(Form.at({ ...about, value: of }, "statuses"), {
          ...state,
          options: Array.map(PricedServiceStatus.literals, (value) => ({
            value,
            label: vocabulary.serviceStatus[value],
          })),
        }),
      ]
    : [
        kind,
        fields.checks(Form.at({ ...about, value: of }, "extensions"), {
          label: own.extensions,
          hint: own.all,
          options: Array.map(extensions, (value) => ({ value, label: format.host(value) })),
        }),
        fields.integers(Form.at({ ...about, value: of }, "years"), { label: own.years, hint: own.all }),
        fields.checks(Form.at({ ...about, value: of }, "statuses"), {
          ...state,
          options: Array.map(OpenDomainStatus.literals, (value) => ({ value, label: vocabulary.domainStatus[value] })),
        }),
      ];
};

/** What prices are most often made to end with, in hundredths of their currency. */
const endings: ReadonlyArray<Ending | null> = [null, 90, 0];

const EndingField = <M>(
  fields: Fields.Fields<M, Values>,
  { format, messages: { common } }: Wording,
  own: StaffTexts["sales"]["priceChange"],
  { path, set, value }: Form.Cell<Ending | null, Values>,
  currency: Currency,
) => {
  // A program may have asked for another one.
  const all = Array.dedupe([...endings, value]);
  return fields.placeOf(
    { path, value: all.indexOf(value), set: (index) => set(all[index] ?? null) },
    {
      label: own.rounding,
      options: Array.map(all, (ending) =>
        ending === null
          ? common.none
          : own.like(
              format.money({
                amount: endingWith(Amount.make(9 * 10 ** currency.decimals), ending, currency.decimals),
                currency,
              }),
            ),
      ),
    },
  );
};

/** What becomes of each price. */
const PriceFields = <M>(
  h: Html.H<M>,
  fields: Fields.Fields<M, Values>,
  change: Form.Cell<Change, Values>,
  words: Wording,
  { sales }: StaffTexts,
  offered: PriceChangeChoices["currencies"],
) => {
  const { priceChange: own } = sales;
  const to = Form.at(change, "price");
  const price = to.value;
  const currency = Option.getOrNull(Array.findFirst(offered, ({ code }) => code === change.value.currency));
  return [
    h.div
      .class("columns")
      .children(
        fields.select(Form.at(change, "currency"), { label: own.currency, options: currencyChoices(words, offered) }),
        currency !== null &&
          fields.optionalAmount(Form.at(change, "present"), currency, { label: own.present, hint: own.presentHint }),
      ),
    h.div.class("columns").children(
      fields.select(
        { path: `${to.path}._tag`, value: price._tag, set: (tag) => to.set(blankPrice[tag]) },
        {
          label: own.price,
          options: Array.map(Struct.keys(blankPrice), (value) => ({ value, label: own.kinds[value] })),
        },
      ),
      "rate" in price && fields.rate(Form.at({ ...to, value: price }, "rate"), { label: own.rate }),
      "amount" in price &&
        currency !== null &&
        fields.amount(Form.at({ ...to, value: price }, "amount"), currency, { label: own.amount }),
      "ending" in price &&
        currency !== null &&
        currency.decimals > 0 &&
        EndingField(fields, words, own, Form.at({ ...to, value: price }, "ending"), currency),
    ),
  ];
};

const { NewPriceChange: here, PriceChange: address } = Router.navigable(StaffRoute);

export const NewPriceChange = Html.component({
  name: "NewPriceChange",
  props: Schema.Struct({ route: StaffRoute.subset(["NewPriceChange"]) }),
  model: InFront,
  message: Message,
  reads: { words: Words, texts: Texts },
  queries: {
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
        return id === null ? next : next.run(here.replace({ search: { edit: id } }).pipe(Command.asNoop));
      },
      Asked: (_, { share }) => ({ _tag: "Share", share }),
      Closed: () => null,
      Planned: ($, { id }) => $.set(null).run(address.push({ params: { id } }).pipe(Command.asNoop)),
    },
    view: (h, front) => {
      const { texts, words } = h.reads;
      const { priceChange: own } = texts.sales;
      const { titles } = texts;
      const { search } = h.props.route;
      const title = search.edit === undefined ? titles.NewPriceChange : own.editing;

      return Page(h, {
        props: { title },
        view: (page) => {
          const filling = (choices: PriceChangeChoices, former: PriceChangeView | null) => {
            const { currencies: offered, noticeDays } = choices;
            const edited = editedOf(search.edit, former);
            const initial: Values = {
              change:
                former?.change._tag === "Held"
                  ? former.change
                  : {
                      _tag: "Held",
                      of:
                        search.extensions === undefined
                          ? blank.Services
                          : { _tag: "Domains", extensions: search.extensions, years: [], statuses: [] },
                      currency: offered[0]?.code ?? "",
                      present: null,
                      price: search.extensions === undefined ? blankPrice.RaisedByShare : blankPrice.Listed,
                    },
              ...beginningOf(words, noticeDays, former, false),
            };
            return h.div.class("stack").children(
              ChangeForm(h, {
                props: { subject: edited, initial, success: null },
                onEmit: { Sent: ({ result, values }) => answered(result, values) },
                view: (form) => {
                  const fields = Fields.of(h, words, form);
                  const { value: whole } = form.whole;
                  const change = fields.cell("change");
                  const isOfDomains = whole.change.of._tag === "Domains";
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
                  return fields.page(
                    fields.head(planningHead(h, words, texts, form, page.title(h.h1), edited)),
                    ToldBefore(h, words, texts, search.edit === undefined ? null : former),
                    h.div.class("form-beside").children(
                      h.div.class("stack stack-l").children(
                        Part(h, { title: own.scope }, ...ScopeFields(fields, change, words, texts, choices)),
                        Part(
                          h,
                          { title: own.change },
                          ...PriceFields(h, fields, change, words, texts, offered),
                          rest.day,
                          // What is as in the store already stays as it is.
                          whole.change.price._tag !== "Listed" && rest.sparesUnlisted,
                          rest.sparesPromoted,
                        ),
                        Part(h, { title: own.notice }, rest.notice),
                      ),
                      Reckoned(h, {
                        props: { question },
                        view: (preview) => {
                          const effect = Option.getOrNull(AsyncResult.value(preview));
                          if (effect === null || draft === null || question === null)
                            return h.p.class("faint").children(texts.sales.sell.incomplete);
                          const asking = (of: PriceChangeShare["of"]) => Message.Asked({ share: { question, of } });
                          return h.div.class("stack stack-l").children(
                            EffectFigures(h, words, texts, effect, isOfDomains),
                            Part(
                              h,
                              {
                                title: own.affected,
                                more:
                                  effect.count > 0 &&
                                  Button(h, {
                                    label: words.messages.common.all,
                                    look: "text",
                                    onPress: asking({ _tag: "All" }),
                                  }),
                              },
                              StepTable(h, words, texts, effect, isOfDomains, asking),
                            ),
                            UnmovedTable(h, words, texts, effect, isOfDomains, asking),
                            Ahead(h, words, texts, effect, draft),
                          );
                        },
                      }),
                    ),
                  );
                },
              }),
              ...Before(h, front, edited, {
                closed: Message.Closed(),
                planned: (id) => Message.Planned({ id }),
              }),
            );
          };

          return formerOf(search) === undefined
            ? Loaded(h, words, h.queries.choices, (choices) => filling(choices, null))
            : Loaded(
                h,
                words,
                AsyncResult.all({ choices: h.queries.choices, former: h.queries.former }),
                ({ choices, former }) => filling(choices, former),
              );
        },
      });
    },
  })
  .pipe(Component.provide(planningLayers));
