/** What costs nothing is ordered on its own page: who it is for, what there is to choose, and until when it lasts. */
import { Array, Effect, Option, pipe, Schema, Struct } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Command, Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { changing } from "#components/Everything";
import { Failure } from "#components/Failure";
import * as Fields from "#components/Fields";
import * as Form from "#components/Form";
import { Loaded } from "#components/Loaded";
import { SharedClient } from "#components/SharedClient";
import { Facts } from "#components/Show";
import { Outcome, Submit, Wrong } from "#components/Submission";
import { Course } from "#components/Timeline";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { FirstAccount } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import { FirstOrder, Placed, Placement } from "#domain/Orders";
import type { CustomerVisit } from "#domain/Site";
import { type Offer, StoreProduct } from "#domain/Store";

import { Agreement, termsRead } from "../../Agreement.ts";
import { Basket, broughtBy } from "../../Basket.ts";
import { CustomerClient } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import {
  beginningOf,
  CompanyFields,
  ConsentField,
  demands,
  OpeningInput,
  openingOf,
  PersonFields,
  PlaceFields,
} from "../entrance/Opening.ts";
import { WithdrawalPart } from "../withdrawals/Told.ts";
import { cartWith, Configuration, pricedOf, Subject } from "./Configuration.ts";
import { ChoiceParts } from "./ConfigurationFields.ts";
import { linesOf } from "./Lines.ts";
import { arriving, Onward } from "./Onward.ts";
import { ItemPart } from "./OrderFields.ts";
import { beginningOrder, OrderInput, placementOf } from "./Ordering.ts";
import { OrderPart } from "./OrderPart.ts";
import { OrderSum } from "./OrderSum.ts";
import { Price } from "./Price.ts";
import { asOpened, Opened, PriceBasket, productIn } from "./Priced.ts";
import { ListExtensions, lookOf, QuoteCart } from "./Queries.ts";
import { refusalOf, wholePrice } from "./Quoted.ts";

const isNothing = ({ price, setupFee }: Offer): boolean => price === 0 && setupFee === 0;

/** Whether nothing that can be chosen for a product costs anything, now or later. A domain that is registered does. */
const isFree = ({ addons, offers, options, sources, usage }: StoreProduct): boolean =>
  Array.isReadonlyArrayEmpty(usage) &&
  Array.every(sources, (source) => source === "own" || source === "temporary") &&
  Array.every(offers, isNothing) &&
  Array.every(addons, (addon) => Array.every(addon.offers, isNothing)) &&
  Array.every(options, ({ values }) => Array.every(values, (value) => Array.every(value.offers, isNothing)));

/** Whether somebody orders a product where it is configured. Others need an account first, or somebody who decides for them. */
export const isOrderedAtOnce = ({ person, session, site }: CustomerVisit, product: StoreProduct): boolean =>
  isFree(product) &&
  (session === null
    ? person === null && site.registration !== "closed" && !site.verifyEmail
    : mayAccess(session, "orders"));

/** Places the order, with an account for whoever has none. */
class PlaceFree extends Command.Service<PlaceFree>()("customer/PlaceFree", {
  ...changing,
  args: { order: FirstOrder.fields.order, account: Schema.NullOr(FirstOrder.fields.account) },
  success: Schema.toType(Placed),
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.gen(function* () {
      const { entrance } = yield* SharedClient;
      const { orders } = yield* CustomerClient;
      return ({ account, order }) =>
        (account === null ? orders.place({ payload: order }) : entrance.order({ payload: { account, order } })).pipe(
          HttpApiClientError.wrap,
        );
    }),
  );
}

const FreeOrderForm = Form.about(
  "FreeOrderForm",
  Schema.Struct({
    ...Struct.pick(Subject.fields, ["productId", "waitId", "look"]),
    ...Struct.pick(Placement.fields, ["acceptedTerms", "link", "referrer"]),
  }),
  {
    input: Schema.Struct({
      configuration: Configuration,
      order: OrderInput,
      /** Nothing for whoever has an account. */
      newcomer: Schema.NullOr(
        Schema.Struct({ account: OpeningInput, ...Struct.pick(FirstAccount.to.fields, ["email"]) }),
      ),
    }),
    command: PlaceFree,
    args: ({ configuration, newcomer, order }, { look, productId, waitId, ...brought }) => ({
      order: placementOf(order, {
        ids: [productId],
        cart: cartWith(configuration, { productId, waitId, look }),
        ...brought,
        registrant: null,
        total: Amount.zero,
        ways: [],
      }),
      account: newcomer === null ? null : { ...openingOf(newcomer.account), email: newcomer.email },
    }),
  },
);

export const FreeOrder = Html.component({
  name: "FreeOrder",
  props: Schema.Struct({
    product: StoreProduct,
    ...Struct.pick(Subject.fields, ["waitId"]),
    /** What is chosen at first. */
    configuration: Schema.toEncoded(Configuration),
    /** The page on which all of it stands. */
    here: Schema.String,
    /** Where the reader is taken to be, which counts for the form as it is at first. */
    place: Opened,
  }),
  model: Schema.Struct({ opened: Opened }),
  message: UiSchema.TaggedEnum({ Ordered: { placed: Placed } }),
  reads: { words: Words, texts: Texts, visit: Visit, basket: Basket },
  queries: {
    /** What the form is made of, which depends on nothing that is chosen there. */
    priced: {
      query: PriceBasket,
      args: ({ model: { opened }, props: { configuration, product, waitId }, reads: { visit } }) => {
        const look = lookOf(asOpened(visit, opened).reading);
        return pipe(
          pricedOf(configuration, { productId: product.id, waitId, look }),
          Option.map((cart) => ({ ids: [product.id], cart, look, stranger: null })),
          Option.getOrUndefined,
        );
      },
    },
  },
})
  .make({
    init: ({ props: { place } }) => ({ opened: place }),
    update: {
      Ordered: ($, { placed }) => $.run(...arriving($.reads.visit, placed, Onward.cases.Order.make({ payment: null }))),
    },
    view: (h) => {
      const { basket, texts, visit, words } = h.reads;
      const { configuration, here, product, waitId } = h.props;
      const { store } = texts;
      const { checkout: own } = store;
      const { format, messages, today } = words;
      const { id, name, term } = product;
      const { session, site } = visit;
      const look = lookOf(visit.reading);
      return Loaded(h, words, h.queries.priced, (priced) =>
        FreeOrderForm(h, {
          props: {
            success: null,
            subject: { productId: id, waitId, look, ...broughtBy(basket.contents), ...termsRead(visit.frame) },
            initial: {
              configuration,
              order: beginningOrder(priced, [], { frame: visit.frame }),
              newcomer: session === null ? { account: beginningOf(visit, ""), email: "" } : null,
            },
          },
          onEmit: { Sent: ({ result }) => ({ _tag: "Ordered" as const, placed: result }) },
          view: (form) => {
            const fields = Fields.of(h, words, form);
            const { submission } = form;
            const chosen = fields.cell("configuration");
            const order = fields.cell("order");
            const newcomer = fields.cell("newcomer");
            const { value: whoever } = newcomer;
            const asked = Option.getOrNull(
              Option.map(productIn(priced, id), (one) =>
                ItemPart(h, words, fields, order, { id, name, address: null }, one),
              ),
            );
            const whose = () => {
              if (session !== null) {
                return OrderPart(
                  h,
                  {
                    title: own.details,
                    link: mayAccess(session, "profile")
                      ? {
                          label: messages.common.edit,
                          heard: messages.common.about(messages.common.edit, own.details),
                          href: CustomerRoute.Account.href(),
                        }
                      : null,
                  },
                  Facts(h, [
                    [messages.common.account, session.name],
                    [messages.entrance.signIn.email, session.email],
                  ]),
                );
              }
              if (whoever === null) return null;
              const cell = { ...newcomer, value: whoever };
              const account = Form.at(cell, "account");
              return OrderPart(
                h,
                {
                  title: own.details,
                  link: { label: messages.common.signIn, href: CustomerRoute.SignIn.href({ search: { next: here } }) },
                },
                h.div.class("halves").children(
                  fields.text(Form.at(cell, "email"), {
                    label: messages.entrance.signIn.email,
                    type: "email",
                    autocomplete: "email",
                  }),
                  PersonFields(
                    h,
                    words,
                    texts,
                    visit,
                    fields,
                    account,
                    PlaceFields(h, words, texts, visit, fields, account, true),
                  ),
                  (demands(site, "company") || demands(site, "taxId")) &&
                    CompanyFields(h, texts, visit, fields, account),
                ),
                ConsentField(texts, words, visit, fields, account),
              );
            };
            return fields.beside(
              h.div.class("stack stack-l").children(
                whose(),
                ...ChoiceParts(h, { words, texts: store, look, product, domains: [] }, form, chosen),
                asked,
                term !== null &&
                  OrderPart(
                    h,
                    { title: store.lasts },
                    Course(h, [
                      { when: "now", name: store.term.begin, at: today, time: format.day(today) },
                      ...(term.remindedOn === null
                        ? []
                        : [
                            {
                              when: "next" as const,
                              name: store.term.reminder,
                              at: term.remindedOn,
                              time: format.day(term.remindedOn),
                            },
                          ]),
                      { when: "next", name: store.term.end, at: term.endsOn, time: format.day(term.endsOn) },
                    ]),
                  ),
              ),
              Price(h, {
                props: { cart: Option.getOrNull(pricedOf(chosen.value, { productId: id, waitId, look })), look },
                view: (quoted) => {
                  const quote = wholePrice(quoted) ?? (AsyncResult.isFailure(quoted) ? null : priced.quote);
                  const refusal = Option.getOrNull(refusalOf(words, quoted));
                  return OrderSum(
                    h,
                    words,
                    store,
                    {
                      quote,
                      lines: quote === null ? [] : linesOf(words, quote),
                      isWaiting: quoted.waiting,
                    },
                    submission._tag === "Failed"
                      ? Outcome(h, words, submission)
                      : refusal !== null && Wrong(h, refusal),
                    WithdrawalPart(h, words, texts, quote?.withdrawal ?? null, (box) =>
                      fields.checkbox(Form.at(order, "beginsAtOnce"), box),
                    ),
                    Agreement(texts, fields, Form.at(order, "isAgreed"), Struct.pick(visit.frame, ["terms"])),
                    Submit(h, own.orderFree, submission, "main", refusal !== null || quoted.waiting),
                  );
                },
              }),
            );
          },
        }),
      );
    },
  })
  .pipe(Component.provide([PriceBasket.layer, QuoteCart.layer, ListExtensions.layer, PlaceFree.layer]));
