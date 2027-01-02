/** Another plan, another term or other options for a running service: when it gets them, and what the difference comes to. */
import { Array, Equal, Option, pipe, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiHttpApi, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import * as Action from "#components/Action";
import { Offered } from "#components/Changes";
import { ChoiceField, choicesOf, Settings, settingsOf } from "#components/Choices";
import { renewalsOf } from "#components/domain/AttachedDomains";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { RadioRows } from "#components/RadioRows";
import { Part } from "#components/Record";
import { Day, Facts } from "#components/Show";
import { traitColumns } from "#components/Traits";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { addDays, CalendarDate } from "#domain/CalendarDate";
import { ProductId, ServiceId } from "#domain/Ids";
import { usualDays } from "#domain/Invoices";
import { QuotedChange } from "#domain/Quotes";
import { InvoiceName } from "#domain/Reference";
import { StaffServiceView } from "#domain/Services";
import { DecidedChange, type StaffChangeQuote, type StaffPlans, StaffServiceChange } from "#domain/Upgrades";
import type { ChangeStart } from "#domain/Vocabulary";
import type { StaffTexts } from "#localization/catalogs/en/staff/index";
import { counted } from "#localization/Counted";
import { priceWithTerm } from "#localization/Priced";

import { commands, queries } from "../../Client.ts";
import { Consequences } from "../../Consequences.ts";
import { StaffRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { WaitsFor } from "../billing/UnpaidInvoices.ts";
import { Calculation } from "./Calculation.ts";
import { Extra } from "./OrderInput.ts";
import { AddonField } from "./SoldFields.ts";

class ListPlans extends UiHttpApi.QueryService<ListPlans>()("staff/ListPlans", {
  ...queries,
  group: "staffServices",
  endpoint: "plans",
}) {}
class QuoteChange extends UiHttpApi.QueryService<QuoteChange>()("staff/QuoteChange", {
  ...queries,
  group: "staffServices",
  endpoint: "quoteChange",
}) {}
class ChangeService extends UiHttpApi.CommandService<ChangeService>()("staff/ChangeService", {
  ...commands,
  group: "staffServices",
  endpoint: "change",
}) {}

/** What it brings with it, such as the invoice of a change that waits and is withdrawn for it. */
class ForeseeChange extends UiHttpApi.QueryService<ForeseeChange>()("staff/ForeseeChange", {
  ...queries,
  group: "staffServices",
  endpoint: "foreseeChange",
}) {}

class OfferChange extends UiHttpApi.CommandService<OfferChange>()("staff/OfferChange", {
  ...commands,
  group: "staffQuotes",
  endpoint: "offerChange",
}) {}

/** Writes a quote for the change, which the customer accepts before it is billed. */
const QuoteButton = Action.make("QuoteChangeButton", QuotedChange, {
  command: OfferChange,
  needs: "billing.change",
  args: (payload) => ({ payload }),
  backTo: (_, id) => StaffRoute.Quote.href({ params: { id } }),
}).pipe(Component.provide(OfferChange.layer));

const wanted = Struct.omit(DecidedChange.fields, ["addons", "choices", "dueOn"]);
const Input = Schema.Struct({
  ...wanted,
  dueOn: CalendarDate,
  settings: Settings,
  /** How many of each add-on it gets, without those that it does not get. */
  extras: Schema.Record(ProductId, Extra.fields.quantity),
});
type Written = typeof Input.Encoded;

const asked = ({ extras, settings, ...change }: typeof Input.Type): DecidedChange => ({
  ...change,
  choices: choicesOf(settings),
  addons: Array.map(Record.toEntries(extras), ([productId, quantity]) => ({ productId, quantity })),
});

const PlanForm = Form.about("PlanForm", ServiceId, {
  input: Input,
  command: ChangeService,
  args: (input, id) => ({ params: { id }, payload: asked(input) }),
  isFleeting: true,
});

/** What a change costs as it is chosen at the moment, and what it would cost if it were paid for at once. */
const Quoted = Html.component({
  name: "Quoted",
  props: Schema.Struct({
    id: ServiceId,
    /** Nothing as long as there is no change, or none that is possible. */
    change: Schema.NullOr(StaffServiceChange),
    isPayable: Schema.Boolean,
  }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    quote: {
      query: QuoteChange,
      args: ({ props: { change, id } }) => (change === null ? undefined : { params: { id }, payload: change }),
      debounce: "300 millis",
    },
    paid: {
      query: QuoteChange,
      args: ({ props: { change, id, isPayable } }) =>
        change === null || !isPayable ? undefined : { params: { id }, payload: { ...change, starts: "paid" as const } },
      debounce: "300 millis",
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { paid, quote } }) => ({ paid, quote }) });

/** What else comes of it, as soon as that is known. Why it is refused stands beside its price. */
const ChangeEffects = Html.component({
  name: "ChangeEffects",
  props: Schema.Struct({ id: ServiceId, change: DecidedChange }),
  model: Schema.Null,
  message: Schema.Never,
  reads: { words: Words, texts: Texts },
  queries: {
    found: {
      query: ForeseeChange,
      args: ({ props: { change, id } }) => ({ params: { id }, payload: change }),
      debounce: "300 millis",
    },
  },
})
  .make({
    init: () => null,
    update: ($) => $.model,
    view: (h) => {
      const { texts, words } = h.reads;
      const { found } = h.queries;
      return h.div
        .attr("role", "status")
        .children(AsyncResult.isSuccess(found) && Consequences(h, words, texts, found));
    },
  })
  .pipe(Component.provide(ForeseeChange.layer));

type Offer = StaffPlans["plans"][number];

type Added = StaffChangeQuote["addons"][number];

/** What an add-on costs until the service is due, with what it costs once. */
const addedRows = (words: Wording, { first, product, quantity, setup, shares }: Added) => {
  const name = counted(words, words.translate(product.name), quantity);
  const whole = (amount: Added["first"]) => ({ price: amount, days: 1, of: 1, amount });
  return [
    ...(Array.isReadonlyArrayNonEmpty(shares)
      ? Array.map(shares, (share) => ({ name, share }))
      : [{ name, share: whole(first) }]),
    ...(setup.amount === 0 ? [] : [{ name: words.messages.invoice.setupFee(name), share: whole(setup) }]),
  ];
};

/** What the change comes to. What is not paid for has only a day and a price from then on. */
const Difference = <M>(
  h: Html.H<M>,
  words: Wording,
  texts: StaffTexts,
  {
    plan,
    quote,
    startsOn,
  }: {
    /** What the service has now. */
    readonly plan: string;
    /** The day of the renewal with which it comes, or today if it holds at once. Nothing if it is paid for. */
    readonly startsOn: CalendarDate | null;
    readonly quote: StaffChangeQuote;
  },
) => {
  const { format, messages, translate } = words;
  const { addons, change, invoice } = quote;
  const added = Array.flatMap(addons, (addon) => addedRows(words, addon));
  const changed =
    change === null
      ? []
      : [
          ...Array.map(change.shares.charge, (share) => ({ name: translate(change.product.name), share })),
          ...Array.map(change.shares.credit, (share) => ({ name: plan, share, isBack: true })),
        ];
  // What goes back of it is credit whether or not anybody pays for the add-ons.
  const isApart = change !== null && change.due.amount <= 0;
  const difference =
    startsOn === null
      ? [
          isApart && Calculation(h, words, texts, changed, change),
          invoice !== null && Calculation(h, words, texts, isApart ? added : [...changed, ...added], invoice),
        ]
      : [
          Facts(h, [
            ...(change === null
              ? []
              : ([
                  [messages.common.change.after, format.money(change.recurring)],
                  [messages.common.change.cycle, messages.vocabulary.cycle[change.cycle]],
                ] as const)),
            ...Array.map(
              addons,
              ({ cycle, product, quantity, recurring }) =>
                [counted(words, translate(product.name), quantity), priceWithTerm(words, recurring, cycle)] as const,
            ),
            [texts.sales.change.starts, Day(h, words, startsOn)],
          ]),
        ];
  return h.div
    .class("stack")
    .children(
      ...difference,
      change !== null &&
        Array.isReadonlyArrayNonEmpty(change.domains) &&
        Facts(h, renewalsOf(words, { domains: change.domains, product: change.product.name })),
    );
};

const Events = UiSchema.TaggedEnum({ Done: { invoice: Schema.NullOr(InvoiceName) } });

export const ChangingPlan = Html.component({
  name: "ChangingPlan",
  props: Schema.Struct({ service: StaffServiceView }),
  model: Schema.Null,
  message: Events,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: { plans: { query: ListPlans, args: ({ props: { service } }) => ({ params: { id: service.id } }) } },
})
  .make({
    init: () => null,
    update: ($, message) => $.emit(message),
    view: (h) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { common, document, vocabulary } = messages;
      const { change: own } = texts.sales;
      const { service } = h.props;
      const { cycle, id, product: present, productId, quantity } = service;

      const changing = (offers: Array.NonEmptyReadonlyArray<Offer>, { areTaxesAdded, renewal, traits }: StaffPlans) => {
        const difference = areTaxesAdded ? own.taxed : own.difference;
        /** A plan in the term, or in another one if it is not sold in that. */
        const offerOf = (chosen: Pick<Written, "cycle" | "productId">) => {
          const same = Array.filter(offers, ({ product }) => product.id === chosen.productId);
          return pipe(
            Array.findFirst(same, (offer) => offer.cycle === chosen.cycle),
            Option.orElse(() => Array.head(same)),
            Option.getOrElse(() => offers[0]),
          );
        };
        const isOwn = (offer: Offer) => offer.product.id === productId && offer.cycle === cycle;
        const now = offerOf({ cycle, productId: productId ?? offers[0].product.id });
        const initial: Written = {
          productId: now.product.id,
          cycle: now.cycle,
          quantity,
          settings: settingsOf(now.options, now.choices),
          extras: {},
          starts: "paid",
          dueOn: addDays(words.today, usualDays),
        };
        /** Another plan, with as much of what was chosen as it has too. */
        const taking = (written: Written, { addons, choices, cycle: term, options, product }: Offer): Written => ({
          ...written,
          productId: product.id,
          cycle: term,
          settings: Record.map(settingsOf(options, choices), (setting, option) => written.settings[option] ?? setting),
          extras: Record.filter(written.extras, (_, addon) => Array.some(addons, ({ id: known }) => known === addon)),
        });

        return PlanForm(h, {
          props: { subject: id, initial, success: null },
          onEmit: { Sent: ({ result }) => Events.Done({ invoice: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { set, value: written } = form.whole;
            const offer = offerOf(written);
            const terms = Array.filter(offers, ({ product }) => product.id === offer.product.id);
            const plans = Array.map(
              Array.dedupeWith(offers, (one, other) => one.product.id === other.product.id),
              ({ product }) => ({
                value: product.id,
                label: words.translate(product.name),
                offer: offerOf({ cycle: written.cycle, productId: product.id }),
              }),
            );
            const isPayable = isOwn(offer) || offer.due !== null;
            const extras = fields.cell("extras");
            const isAlone = Record.isEmptyReadonlyRecord(extras.value);
            // The renewal bills no add-ons that there are not yet.
            const times: Array.NonEmptyReadonlyArray<ChangeStart> = Array.append(
              [...(isPayable ? ["paid" as const] : []), ...(renewal !== null && isAlone ? ["renewal" as const] : [])],
              "now",
            );
            const starts = fields.cell("starts");
            const start = Array.contains(times, starts.value) ? starts.value : times[0];
            const change = pipe(
              Schema.decodeOption(Input)({ ...written, starts: start }),
              Option.filter(() => !Equal.equals({ ...written, ...Struct.pick(initial, ["dueOn", "starts"]) }, initial)),
              Option.map(asked),
              Option.getOrNull,
            );
            const settings = fields.cell("settings");
            const nothing = { amount: Amount.zero, currency: offer.recurring.currency };
            const options = [
              ...(terms.length > 1
                ? [
                    fields.select(
                      {
                        path: "cycle",
                        value: offer.cycle,
                        set: (term) => set(taking(written, offerOf({ cycle: term, productId: offer.product.id }))),
                      },
                      {
                        label: common.change.cycle,
                        options: Array.map(terms, (each) => ({
                          value: each.cycle,
                          label: vocabulary.cycle[each.cycle],
                        })),
                      },
                    ),
                  ]
                : []),
              ...(offer.quantities === "scaling"
                ? [fields.integer(fields.cell("quantity"), { label: document.quantity })]
                : []),
              ...Array.map(offer.options, (option) =>
                h.div.key(option.id).children(ChoiceField(words, fields, settings, offer.choices, option)),
              ),
              ...Array.map(offer.addons, ({ cycle: term, id: addon, name, price, quantities }) =>
                h.div.key(addon).children(
                  AddonField(
                    fields,
                    {
                      path: `${extras.path}.${addon}`,
                      value: extras.value[addon] ?? 0,
                      set: (count) =>
                        extras.set(
                          count === 0 ? Record.remove(extras.value, addon) : Record.set(extras.value, addon, count),
                        ),
                    },
                    {
                      label: common.change.priced(words.translate(name), priceWithTerm(words, price, term)),
                      quantities,
                    },
                  ),
                ),
              ),
            ];

            return Quoted(h, {
              // Until when it is to be paid makes no difference to what it costs.
              props: { id, change: change && Struct.omit(change, ["dueOn"]), isPayable },
              view: ({ paid, quote }) => {
                const due = pipe(
                  AsyncResult.value(paid),
                  Option.flatMapNullishOr(({ change: alone, invoice }) => (invoice ?? alone)?.due),
                  Option.getOrNull,
                );
                const isBilled = start === "paid" && due !== null && due.amount > 0;
                const costs = (amount: typeof nothing | null) =>
                  change === null || amount === null ? {} : { end: format.money(amount) };
                return fields.sections(
                  Array.isReadonlyArrayNonEmpty(plans) &&
                    plans.length > 1 &&
                    Part(
                      h,
                      { title: common.change.plan },
                      fields.drawn(fields.cell("productId"), (within, tell) =>
                        RadioRows(within, words, {
                          label: common.change.plan,
                          name: h.id("plan"),
                          rows: plans,
                          value: offer.product.id,
                          onPick: (plan) =>
                            tell(set(taking(written, offerOf({ cycle: written.cycle, productId: plan })))),
                          columns: [
                            ...traitColumns(words, traits, ({ offer: one }: (typeof plans)[number]) => one.traits),
                            {
                              name: difference,
                              cell: ({ offer: { due: costing } }) => (costing === null ? "–" : format.money(costing)),
                              isNumber: true,
                            },
                            {
                              name: areTaxesAdded ? own.untaxed : texts.sales.price,
                              cell: ({ offer: one }) =>
                                one.cycle === offer.cycle
                                  ? format.money(one.recurring)
                                  : `${format.money(one.recurring)} · ${vocabulary.cycle[one.cycle]}`,
                              isNumber: true,
                            },
                          ],
                        }),
                      ),
                    ),
                  h.div.class("parts").children(
                    h.div.class("stack stack-l").children(
                      Array.isReadonlyArrayNonEmpty(options) &&
                        Part(
                          h,
                          { title: common.change.options },
                          h.div.class("columns columns-s").children(...options),
                        ),
                      h.div.class("card").children(
                        fields.radios(
                          { ...starts, value: start },
                          {
                            label: own.starts,
                            ends: difference,
                            options: Array.map(times, (time) => ({
                              value: time,
                              label:
                                time === "paid"
                                  ? own.paid
                                  : time === "now" || renewal === null
                                    ? own.now
                                    : own.renewal(format.day(renewal)),
                              ...costs(time === "paid" ? due : nothing),
                            })),
                          },
                        ),
                      ),
                    ),
                    h.div.class("stack stack-l").children(
                      Part(
                        h,
                        { title: difference },
                        change === null
                          ? h.p.class("faint").children(messages.rule.upgrade_changes_nothing)
                          : h.div.attr("aria-live", "polite").children(
                              Offered(h, words, quote, (priced) =>
                                Difference(h, words, texts, {
                                  plan: words.translate(present),
                                  quote: priced,
                                  startsOn: start === "paid" ? null : start === "now" ? words.today : renewal,
                                }),
                              ),
                            ),
                      ),
                      isBilled &&
                        h.div.class("card").children(fields.day(fields.cell("dueOn"), { label: document.dueOn })),
                      change !== null && ChangeEffects(h, { props: { id, change } }),
                      change !== null &&
                        h.div.class("row").children(
                          fields.submit(
                            start === "renewal"
                              ? own.changeLater
                              : isBilled
                                ? own.bill(format.money(due))
                                : own.changeNow,
                          ),
                          isBilled &&
                            isAlone &&
                            QuoteButton(h, {
                              props: {
                                subject: { serviceId: id, ...Struct.omit(change, ["addons", "dueOn", "starts"]) },
                                label: own.quote,
                              },
                            }),
                        ),
                    ),
                  ),
                );
              },
            });
          },
        });
      };

      return h.div.class("stack stack-l").children(
        Offered(h, words, h.queries.plans, (found) =>
          Array.isReadonlyArrayNonEmpty(found.plans)
            ? changing(found.plans, found)
            : h.p.class("faint").children(common.change.none),
        ),
        WaitsFor(h, visit, service.id, h.queries.plans),
      );
    },
  })
  .pipe(Component.provide([ListPlans.layer, QuoteChange.layer, ChangeService.layer]));
