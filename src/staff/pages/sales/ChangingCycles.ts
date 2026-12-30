/** Another billing cycle for several services: what each costs in it, what that comes to in a year, and what follows from it. */
import { Array, Option, pipe, Predicate, Record, Schema, Struct } from "effect";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { Rows } from "#components/Table";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { monthsOf, Recurring } from "#domain/Cycle";
import { CycleChange, CycleChoice, type CycleOffer } from "#domain/CycleChange";
import { ServiceId } from "#domain/Ids";
import type { Money } from "#domain/Money";
import { noNumber } from "#domain/Problem";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { serviceTitle } from "../../Links.ts";
import { Texts } from "../../Texts.ts";

const group = "holdings";
class ListCycleOffers extends UiHttpApi.QueryService<ListCycleOffers>()("staff/ListCycleOffers", {
  ...queries,
  group,
  endpoint: "cycleOffers",
}) {}
class ForeseeCycles extends UiHttpApi.QueryService<ForeseeCycles>()("staff/ForeseeCycles", {
  ...queries,
  group,
  endpoint: "foreseeCycles",
}) {}
class ChangeCycles extends UiHttpApi.CommandService<ChangeCycles>()("staff/ChangeCycles", {
  ...commands,
  group,
  endpoint: "changeCycles",
}) {}

const CyclesForm = Form.about("CyclesForm", CycleChoice.fields.services, {
  input: CycleChange,
  command: ChangeCycles,
  args: (payload) => ({ payload }),
});
type Written = typeof CycleChange.Encoded;

/** What the services cost in the cycle that is chosen. */
const Offers = Html.component({
  name: "CycleOffers",
  props: CycleChoice,
  model: Schema.Null,
  message: Schema.Never,
  queries: { offers: { query: ListCycleOffers, args: ({ props }) => ({ query: props }) } },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { offers } }) => offers });

/** What follows from it, as soon as that is known. */
const CycleEffects = Html.component({
  name: "CycleEffects",
  props: CycleChange,
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: { query: ForeseeCycles, args: ({ props }) => ({ payload: props }), debounce: "300 millis" },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      return h.div.attr("role", "status").children(Consequences(h, words, texts, h.queries.found));
    },
  })
  .pipe(Component.provide(ForeseeCycles.layer));

const isWhole = Schema.decodeUnknownOption(CycleChange);
const isPrice = Schema.is(Amount.Price);
const dayOf = Schema.decodeUnknownOption(CalendarDate);

/** What so much for each period comes to in twelve months. */
const yearly = (cycle: Recurring, { amount, currency }: Money): Money => ({
  amount: Amount.scale(amount, 12, monthsOf(cycle)),
  currency,
});

/** Amounts in several currencies are never one. */
const added = ({ format }: Pick<Wording, "format">, all: ReadonlyArray<Money>): string =>
  pipe(
    Array.groupBy(all, ({ currency }) => currency.code),
    Record.values,
    Array.map(([one, ...others]) =>
      format.money({
        amount: Amount.sumAll(Array.map([one, ...others], Struct.get("amount"))),
        currency: one.currency,
      }),
    ),
    format.list,
  );

const Did = UiSchema.TaggedEnum({ Did: {} });

export const ChangingCycles = Html.component({
  name: "ChangingCycles",
  props: Schema.Struct({
    services: Schema.NonEmptyArray(ServiceId),
    /** How many of those that are chosen are paid for once, or not at all. */
    once: Schema.Int,
  }),
  model: Schema.Null,
  message: Did,
  events: Did,
  reads: { words: Words, texts: Texts },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, words } = h.reads;
      const { format, messages } = words;
      const { cycle: cycles } = messages.vocabulary;
      const { cycles: own } = texts.customers.holdings;
      const { once, services } = h.props;
      const initial: Written = {
        cycle: "annually",
        startsOn: null,
        services: Array.map(services, (id) => ({ id, price: null })),
        isTold: true,
      };
      return CyclesForm(h, {
        props: { subject: services, initial, success: null },
        onEmit: { Sent: () => Did.Did() },
        view: (form) => {
          const fields = Fields.of(h, words, form);
          const { cell } = fields;
          const { cycle, startsOn } = form.whole.value;
          const known = cell("services");
          const prices = Form.entriesOf<Written["services"][number], Written>({
            ...known,
            set: (next) => (Array.isReadonlyArrayNonEmpty(next) ? known.set(next) : form.whole.value),
          });

          const priced = (offers: Array.NonEmptyReadonlyArray<CycleOffer>) => {
            const areSeveral = Array.dedupe(Array.map(offers, ({ customer }) => customer.id)).length > 1;
            const rows = Array.flatMap(offers, (offer) =>
              Array.map(
                Array.filter(prices, ({ value }) => value.id === offer.service.id),
                (entry) => {
                  const price = Form.at(entry, "price");
                  // As long as nobody says something else it is what the catalogue asks for.
                  return { offer, price: { ...price, value: price.value ?? offer.listed ?? noNumber } };
                },
              ),
            );
            const next = Array.map(rows, ({ offer: { currency }, price }) =>
              isPrice(price.value) ? Option.some(yearly(cycle, { amount: price.value, currency })) : Option.none(),
            );
            return (
              Array.isReadonlyArrayNonEmpty(rows) &&
              Rows(h, words, {
                rows,
                key: ({ offer }) => offer.service.id,
                columns: [
                  {
                    name: texts.titles.Service,
                    room: 10,
                    cell: ({ offer: { customer, service } }) =>
                      h.div(
                        serviceTitle(words, texts, service),
                        areSeveral && h.div.class("faint small").children(customer.name),
                      ),
                  },
                  {
                    name: own.now,
                    room: 8,
                    cell: ({ offer: { cycle: now, price } }) =>
                      h.div(format.money(price), h.div.class("faint small").children(cycles[now])),
                  },
                  {
                    name: own.next,
                    isBeside: false,
                    room: 9,
                    cell: ({ offer: { begins, currency, listed }, price }) =>
                      h.div.class("cell-field").children(
                        fields.amount(price, currency, {
                          label: own.next,
                          hint: Predicate.isNull(listed)
                            ? own.unlisted
                            : Option.getOrUndefined(
                                Option.map(
                                  Option.orElse(dayOf(startsOn), () => Option.fromNullishOr(begins)),
                                  (first) => messages.common.returning.from(cycles[cycle], format.day(first)),
                                ),
                              ),
                        }),
                      ),
                  },
                ],
                sums: [
                  {
                    label: own.nowYear,
                    value: added(
                      words,
                      Array.map(offers, ({ cycle: now, price }) => yearly(now, price)),
                    ),
                    isTotal: false,
                  },
                  {
                    label: own.nextYear,
                    value: Option.match(Option.all(next), { onNone: () => "–", onSome: (all) => added(words, all) }),
                    isTotal: true,
                  },
                ],
              })
            );
          };

          return fields.form(
            h.div.class("columns columns-s").children(
              fields.select(cell("cycle"), {
                label: texts.sales.service.cycle,
                options: Array.map(Recurring.literals, (each) => ({ value: each, label: cycles[each] })),
              }),
              fields.optionalDay(cell("startsOn"), { label: own.starts, hint: own.startsHint }),
            ),
            once > 0 && h.p.class("faint").children(own.once(format.count(once))),
            Offers(h, {
              props: { services, cycle },
              view: (offers) =>
                Loaded(h, words, offers, (all) =>
                  h.div.children(
                    Array.isReadonlyArrayNonEmpty(all) && priced(all),
                    h.p.class("faint small").children(texts.sales.agreedHint),
                  ),
                ),
            }),
            fields.checkbox(cell("isTold"), { label: texts.customers.credit.notify }),
            Option.match(isWhole(form.whole.value), {
              onNone: () => null,
              onSome: (change) => CycleEffects(h, { props: change }),
            }),
            fields.submit(messages.common.save),
          );
        },
      });
    },
  })
  .pipe(Component.provide([ListCycleOffers.layer, ChangeCycles.layer]));
