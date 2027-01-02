/** What a service can be changed to: another plan, another term, more of it or other options, and what the difference costs. */
import { Array, Equal, Option, pipe, Record, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, Router, UiHttpApi, UiSchema, type View } from "effect/ui";
import { Html } from "effect/ui/html";
import { ToastProvider } from "effect/ui/kit";

import { LinkButton } from "#components/Button";
import { Offered } from "#components/Changes";
import { ChoiceField, choicesOf, Settings, settingsOf } from "#components/Choices";
import { renewalsOf } from "#components/domain/AttachedDomains";
import { type Effect, Effects } from "#components/Effects";
import type { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { OfferedUse } from "#components/Metering";
import { Page } from "#components/Page";
import { RadioRows } from "#components/RadioRows";
import { Head } from "#components/Record";
import { saying } from "#components/Saying";
import { Notice } from "#components/Show";
import { Outcome, type Submission, Submit } from "#components/Submission";
import { told } from "#components/Toasts";
import { traitColumns } from "#components/Traits";
import { type Wording, Words } from "#components/Words";
import * as Amount from "#domain/Amount";
import { PayMethodId, ServiceId } from "#domain/Ids";
import { PromotionCode } from "#domain/Promotions";
import { OwnServiceView } from "#domain/Services";
import {
  ChangeInvoice,
  type ChangeQuote,
  type CycleShare,
  type OwnPlans,
  type PlanOffer,
  type ServiceOption,
  WantedChange,
} from "#domain/Upgrades";
import type { CustomerTexts } from "#localization/catalogs/en/customer/index";
import { priceWithTerm } from "#localization/Priced";

import { queries } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { payLink } from "../billing/PayLink.ts";
import { Payment } from "../billing/PayNow.ts";
import { ListPayMethods, methodOf, otherWay, usableIn, WayField } from "../billing/Way.ts";
import { priceName } from "../products/Cells.ts";
import { TakenCode } from "../store/CodeParts.ts";
import { Additions, Entry, Total } from "../store/Quoted.ts";
import { WithdrawalPart } from "../withdrawals/Told.ts";
import { Addons } from "./Addons.ts";
import { visit as going } from "./Address.ts";
import { AwaitedChange } from "./AwaitedChange.ts";
import { ChangeCode } from "./ChangeCode.ts";
import { ChangeNow } from "./ChangeNow.ts";
import { Tabs, titleOf } from "./Frame.ts";
import { rightsOf } from "./Rights.ts";

class ListPlans extends UiHttpApi.QueryService<ListPlans>()("customer/ListPlans", {
  ...queries,
  group: "services",
  endpoint: "plans",
}) {}
class QuoteChange extends UiHttpApi.QueryService<QuoteChange>()("customer/QuoteChange", {
  ...queries,
  group: "services",
  endpoint: "quoteChange",
}) {}

const wanted = Struct.pick(WantedChange.fields, ["productId", "cycle", "quantity"]);
const Input = Schema.Struct({
  ...wanted,
  /** Whether it is to be made before the time is over in which a private customer can withdraw. */
  beginsAtOnce: Schema.Boolean,
  promotion: Schema.NullOr(PromotionCode),
  settings: Settings,
  /** Nothing if it is paid in another way. */
  method: Schema.NullOr(PayMethodId),
});
type Written = typeof Input.Encoded;

/** What a change costs as they have read it, as soon as that is known, and the code that counts for it. */
const Read = Schema.Struct({ total: Schema.NullOr(Amount.Amount), counted: Schema.NullOr(PromotionCode) });
const Reading = saying(Read);

const PlanForm = Form.about("PlanForm", Schema.Struct({ id: ServiceId, ...Read.fields }), {
  input: Input,
  command: ChangeNow,
  args: ({ method, settings, ...change }, { counted, id, total }) => ({
    id,
    change: {
      ...Struct.omit(change, ["promotion"]),
      choices: choicesOf(settings),
      ...(counted === null ? {} : { promotion: counted }),
      ...(total === null ? {} : { total }),
    },
    method,
  }),
  isFleeting: true,
});

/** What a change costs as it is chosen at the moment. */
const Quoted = Html.component({
  name: "Quoted",
  props: Schema.Struct({
    id: ServiceId,
    /** Nothing as long as there is no change, or none that is possible. */
    change: Schema.NullOr(WantedChange),
  }),
  model: Schema.Null,
  message: Schema.Never,
  queries: {
    quote: {
      query: QuoteChange,
      args: ({ props: { change, id } }) => (change === null ? undefined : { params: { id }, payload: change }),
      debounce: "300 millis",
    },
  },
}).make({ init: () => null, update: ($) => $.model, parts: ({ queries: { quote } }) => quote });

/** More values than this are a list to look through, in which there is no room for what each costs. */
const fewValues = 8;

const OptionFields = <M, Whole extends object>(
  words: Wording,
  fields: Fields.Fields<M, Whole>,
  settings: Form.Cell<Settings, Whole>,
  { choices, cycle }: PlanOffer,
  option: ServiceOption,
) =>
  option.kind === "select" && option.values.length <= fewValues
    ? fields.radios(Form.at(Form.at(settings, option.id), "value"), {
        label: words.translate(option.name),
        options: Array.map(option.values, ({ id, name, price }) => ({
          value: id,
          label: words.translate(name),
          end: priceWithTerm(words, price, cycle),
        })),
      })
    : ChoiceField(words, fields, settings, choices, option);

/** The money that a change moves, and what the service costs afterwards. */
const Difference = <
  M,
  Way extends View.Children<M>[number],
  Code extends View.Children<M>[number],
  Asking extends View.Children<M>[number],
>(
  h: Html.H<M>,
  words: Wording,
  texts: CustomerTexts,
  {
    asking,
    code,
    quoted,
    submission,
    way,
  }: {
    readonly quoted: AsyncResult.AsyncResult<ChangeQuote, Failure>;
    readonly submission: Submission;
    /** Where it is chosen by what it is paid. */
    readonly way: Way;
    /** The code of a promotion, or where it is given. Nothing if there is nothing to take it off. */
    readonly code: (quote: ChangeQuote) => Code;
    /** What a private customer is told and asked who can withdraw from it. */
    readonly asking: (told: ChangeQuote["withdrawal"]) => Asking;
  },
) => {
  const { format, messages } = words;
  const { plan: own } = texts.services;
  return Offered(h, words, quoted, (quote) => {
    const { charge, credit, cycle, due, period, promotion, recurring, shares } = quote;
    const { currency } = due;
    const taken = { ...due, amount: Amount.negate(due.amount) };
    const isPaid = due.amount > 0;
    /** What is paid once has no days. */
    const formula = ({ days, of, price }: CycleShare) =>
      of === 1 ? [] : [own.days(format.money(price), format.number(days), format.number(of))];
    const effects: ReadonlyArray<Effect> = [
      ...(isPaid
        ? [{ icon: "invoice" as const, name: own.invoice, end: format.money(due) }]
        : due.amount < 0
          ? [{ icon: "refund" as const, name: own.credit, end: format.money(taken) }]
          : []),
      ...(recurring.amount > 0
        ? [
            {
              icon: "renew" as const,
              name: period === null ? own.price : own.from(format.day(period.end), messages.vocabulary.cycle[cycle]),
              end: format.money(recurring),
            },
          ]
        : []),
      ...Array.map(renewalsOf(words, { domains: quote.domains, product: quote.product.name }), ([name, end]) => ({
        icon: "domain" as const,
        name,
        end,
      })),
    ];
    return h.div
      .class("stack")
      .children(
        h.section
          .class("card stack")
          .children(
            h.h2(own.difference),
            h.ul
              .class("brief")
              .children(
                Entry(
                  h,
                  "charge",
                  period === null ? messages.common.change.plan : own.newPlan(format.period(period)),
                  format.money(charge),
                  Array.flatMap(shares.charge, formula),
                ),
                credit.amount > 0 &&
                  Entry(
                    h,
                    "credit",
                    own.unused,
                    format.money({ ...credit, amount: Amount.negate(credit.amount) }),
                    Array.flatMap(shares.credit, formula),
                  ),
                promotion !== null &&
                  promotion.refusal === null &&
                  Entry(
                    h,
                    "promotion",
                    promotion.code,
                    format.money({ ...promotion.off, amount: Amount.negate(promotion.off.amount) }),
                  ),
              ),
            Additions(h, words, { ...quote, subtotal: quote.subtotal.amount, total: due.amount, currency }),
            Total(h, words, { ...quote, subtotal: quote.subtotal.amount, total: due.amount, currency }, quoted),
            code(quote),
            isPaid && way,
          ),
        Effects(h, words, effects),
        Array.isReadonlyArrayNonEmpty(quote.usage) && OfferedUse(h, words, currency, quote.usage),
        asking(quote.withdrawal),
        Outcome(h, words, submission),
        Submit(h, isPaid ? own.applyAndPay(format.money(due)) : own.apply, submission),
      );
  });
};

const Message = UiSchema.TaggedEnum({
  Read: { said: Read },
  Changed: { invoice: Schema.NullOr(ChangeInvoice), payment: Payment },
});

const { Invoice, Order } = Router.navigable(CustomerRoute);

export const Plan = Html.component({
  name: "Plan",
  props: Schema.Struct({ service: OwnServiceView }),
  model: Read,
  message: Message,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    plans: {
      query: ListPlans,
      args: ({ props: { service } }) => (service.awaitedChange === null ? { params: { id: service.id } } : undefined),
    },
    methods: {
      query: ListPayMethods,
      args: ({ props: { service }, reads: { visit } }) => (rightsOf(visit, service).may("billing") ? {} : undefined),
    },
  },
})
  .make({
    init: () => ({ total: null, counted: null }),
    update: {
      Read: ($, { said }) => ({ ...$.model, ...said }),
      Changed: ($, { invoice, payment }) => {
        const { service } = $.props;
        const { texts, visit } = $.reads;
        if (payment === "paid" || invoice === null) {
          return $.run(going(service).pipe(Command.asNoop)).send(ToastProvider, told(texts.services.plan.changed));
        }
        const { may } = rightsOf(visit, service);
        const search = payment === "none" ? {} : { payment };
        // Whoever has chosen no way to pay does so next. The order says what comes of a payment, and whoever may see
        // neither sees that the change waits.
        return $.run(
          (payment === "none" && may("billing")
            ? Invoice.push({ params: { id: invoice.id }, search: { form: "pay" } })
            : may("orders")
              ? Order.push({ params: { id: invoice.order }, search })
              : may("billing")
                ? Invoice.push({ params: { id: invoice.id }, search })
                : going(service)
          ).pipe(Command.asNoop),
        );
      },
    },
    view: (h, read) => {
      const { texts, visit, words } = h.reads;
      const { format, messages } = words;
      const { change: common } = messages.common;
      const { parts, plan: own } = texts.services;
      const { service } = h.props;
      const { addons, awaitedChange, cycle, id, outlook, owed, parentId, productId, quantity } = service;
      const payable = owed === null ? null : payLink(owed);
      const rights = rightsOf(visit, service);
      const usable = usableIn(h.queries.methods);
      const money = (offer: PlanOffer) => priceWithTerm(words, offer.recurring, offer.cycle);

      type Compared = OwnPlans["plans"][number];
      const changing = (offers: Array.NonEmptyReadonlyArray<Compared>, traits: OwnPlans["traits"]) => {
        const offerOf = ({ cycle: term, productId: plan }: Pick<Written, "cycle" | "productId">) => {
          const same = Array.filter(offers, ({ product }) => product.id === plan);
          return pipe(
            Array.findFirst(same, (offer) => offer.cycle === term),
            Option.orElse(() => Array.head(same)),
            Option.getOrElse(() => offers[0]),
          );
        };
        const now = offerOf({ cycle, productId: productId ?? offers[0].product.id });
        const initial: Written = {
          productId: now.product.id,
          cycle: now.cycle,
          quantity,
          settings: settingsOf(now.options, now.choices),
          method: methodOf(usable, null, outlook?.method?.id ?? null)?.id ?? null,
          promotion: null,
          beginsAtOnce: false,
        };
        /** Another plan, with as much of what was chosen as it has too. */
        const taking = (written: Written, { choices, cycle: term, options, product }: PlanOffer): Written => ({
          ...written,
          productId: product.id,
          cycle: term,
          settings: Record.map(settingsOf(options, choices), (setting, option) => written.settings[option] ?? setting),
        });

        return PlanForm(h, {
          props: { success: null, subject: { id, ...read }, initial },
          onEmit: { Sent: ({ result }) => Message.Changed(result) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { set, value: written } = form.whole;
            const offer = offerOf(written);
            const terms = Array.filter(offers, ({ product }) => product.id === offer.product.id);
            const plans = Array.map(
              Array.dedupeWith(offers, (one, other) => one.product.id === other.product.id),
              ({ product }) => {
                const inTerm = offerOf({ cycle: written.cycle, productId: product.id });
                return {
                  value: product.id,
                  label: words.translate(product.name),
                  offer: inTerm,
                  hindrance: inTerm.isTooSmall ? messages.rule.plan_too_small : undefined,
                };
              },
            );
            const settings = fields.cell("settings");
            const method = fields.cell("method");
            const code = fields.cell("promotion");
            const isSame = Equal.equals(
              { ...written, method: null, promotion: null, beginsAtOnce: false },
              { ...initial, method: null },
            );
            const change = pipe(
              Schema.decodeOption(Input)(written),
              Option.filter(() => !isSame),
              Option.map(({ settings: chosen, ...wish }) => ({
                productId: wish.productId,
                cycle: wish.cycle,
                quantity: wish.quantity,
                choices: choicesOf(chosen),
                ...(wish.promotion === null ? {} : { promotion: wish.promotion }),
              })),
              Option.getOrNull,
            );
            return fields.beside(
              h.div.class("form").children(
                Array.isReadonlyArrayNonEmpty(plans) &&
                  plans.length > 1 &&
                  h.section.class("stack").children(
                    h.h2(common.plan),
                    fields.drawn(fields.cell("productId"), (within, tell) =>
                      RadioRows(within, words, {
                        label: common.plan,
                        name: h.id("plan"),
                        rows: plans,
                        value: offer.product.id,
                        onPick: (plan) =>
                          tell(set(taking(written, offerOf({ cycle: written.cycle, productId: plan })))),
                        columns: [
                          ...traitColumns(words, traits, (row: (typeof plans)[number]) => row.offer.traits),
                          { name: priceName(texts, visit), cell: (row) => money(row.offer), isNumber: true },
                        ],
                      }),
                    ),
                  ),
                offer.quantities === "scaling" &&
                  fields.integer(fields.cell("quantity"), { label: messages.document.quantity }),
                ...Array.map(offer.options, (option) =>
                  h.div.key(option.id).children(OptionFields(words, fields, settings, offer, option)),
                ),
                terms.length > 1 &&
                  fields.radios(
                    { ...fields.cell("cycle"), value: offer.cycle },
                    {
                      label: texts.store.billed,
                      options: Array.map(terms, (each) => ({
                        value: each.cycle,
                        label: messages.vocabulary.cycle[each.cycle],
                        end: money(each),
                      })),
                    },
                  ),
              ),
              isSame
                ? h.section
                    .class("card stack")
                    .children(h.h2(own.difference), h.p.class("faint").children(own.unchanged))
                : Quoted(h, {
                    props: { id, change },
                    view: (quoted) =>
                      h.div.attr("aria-live", "polite").children(
                        Reading(h, {
                          props: {
                            said: pipe(
                              AsyncResult.value(quoted),
                              Option.map(({ due, promotion }) => ({
                                total: due.amount,
                                counted: promotion?.refusal === null ? promotion.code : null,
                              })),
                              Option.getOrElse(() => ({ total: null, counted: null })),
                            ),
                          },
                          onEmit: { Said: Message.Read },
                          view: () =>
                            Difference(h, words, texts, {
                              quoted,
                              submission: form.submission,
                              asking: (notice) =>
                                WithdrawalPart(h, words, texts, notice, (box) =>
                                  fields.checkbox(fields.cell("beginsAtOnce"), box),
                                ),
                              code: ({ due, promotion }) =>
                                (due.amount > 0 || code.value !== null) &&
                                fields.drawn(code, (within, tell) =>
                                  code.value === null
                                    ? ChangeCode(within, {
                                        props: Struct.pick(texts.store.cart, ["apply", "code"]),
                                        onEmit: { Chosen: ({ code: chosen }) => tell(code.set(chosen)) },
                                      })
                                    : TakenCode(within, words, texts, {
                                        code: code.value,
                                        counts: promotion,
                                        onRemove: tell(code.set(null)),
                                      }),
                                ),
                              way:
                                Array.isReadonlyArrayNonEmpty(usable) &&
                                fields.drawn(method, (within, tell) =>
                                  WayField(within, words, texts, {
                                    usable,
                                    method: methodOf(usable, written.method ?? otherWay, null),
                                    onPick: (picked) => tell(method.set(picked === otherWay ? null : picked)),
                                  }),
                                ),
                            }),
                        }),
                      ),
                  }),
            );
          },
        });
      };

      return Page(h, {
        props: {
          title: parts.plan,
          headTitle: messages.common.about(parts.plan, titleOf(words, service)),
          isPrivate: true,
        },
        view: (page) =>
          h.article.class("stack stack-l").children(
            Head(h, { title: page.title(h.h1) }),
            service.isWebsite && Tabs(h, words, texts, rights, service, "plan"),
            service.isTemporaryDomain &&
              service.domain !== null &&
              Notice(
                h,
                "info",
                h.p(own.addressStays(format.host(service.domain))),
                rights.addsDomains &&
                  LinkButton(h, {
                    label: texts.titles.NewSiteDomain,
                    href: CustomerRoute.NewSiteDomain.href({ params: { domain: service.domain } }),
                  }),
              ),
            // Another change would take the place of one that waits, so that is paid or taken back first.
            awaitedChange !== null && AwaitedChange(h, words, texts, rights, awaitedChange, true),
            awaitedChange === null &&
              Offered(
                h,
                words,
                // Whoever pays by hand does not wait for the methods that others keep.
                h.queries.plans,
                ({ plans: offers, traits }) => {
                  const isFixed =
                    offers.length === 1 &&
                    Array.every(
                      offers,
                      ({ options, quantities }) => Array.isReadonlyArrayEmpty(options) && quantities !== "scaling",
                    );
                  return Array.isReadonlyArrayNonEmpty(offers) && !isFixed
                    ? changing(offers, traits)
                    : h.p.class("faint").children(common.none);
                },
              ),
            owed !== null &&
              payable !== null &&
              AsyncResult.isFailure(h.queries.plans) &&
              rights.may("billing") &&
              h.div.children(
                LinkButton(h, {
                  label: texts.billing.invoice.payAmount(format.money(owed.balance)),
                  href: payable,
                  look: "main",
                }),
              ),
            parentId === null && Addons(h, { props: { id, addons, canAdd: rights.adds } }),
          ),
      });
    },
  })
  .pipe(Component.provide([ListPlans.layer, QuoteChange.layer, ListPayMethods.layer, ChangeNow.layer]));
