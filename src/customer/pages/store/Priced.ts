/** What the basket costs for whoever looks at it, whether or not they have an account. */
import { Array, Effect, Match, Option, Record, Result, Schema, String, Struct } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { AsyncResult } from "effect/reactivity";
import { Query } from "effect/ui";

import { known } from "#components/Everything";
import { explain, Failure } from "#components/Failure";
import { at, withTexts } from "#components/Form";
import * as Unsent from "#components/Unsent";
import type { Wording } from "#components/Words";
import { KeptCart } from "#domain/Cart";
import { type CustomerVisit, Reading } from "#domain/Site";
import { CartQuote, Look, Stranger } from "#domain/Store";

import type { Contents } from "../../Basket.ts";
import { CustomerQuestions } from "../../Client.ts";
import { CustomerRoute } from "../../routes.ts";
import { unsentAt } from "../../Visit.ts";
import { beginningOf, demanding, type OpeningWritten, writtenIn } from "../entrance/Opening.ts";
import { lookOf } from "./Queries.ts";
import { cartOf } from "./Quoted.ts";

const readStranger = Schema.decodeOption(Stranger);

/** What of somebody new decides about the taxes, as soon as it says where they are. */
export const strangerOf = ({ address: { area, country }, taxId }: OpeningWritten): Stranger | null =>
  Option.getOrNull(readStranger({ country, area, taxId }));

/**
 * What the browser has kept of the form of an order. An address goes with its country: once somebody new has chosen another
 * one since, in the store or by a link, that is where they are.
 */
export const orderKept = (
  visit: CustomerVisit,
  unsent: Unsent.Known,
  /** The page of the form, which is usually the checkout. */
  address = CustomerRoute.Checkout.href(),
): Unsent.Kept | null => {
  const kept = Unsent.keptOf(unsent, unsentAt(visit, address));
  const { country } = visit.reading;
  return kept === null ||
    kept.texts === null ||
    country === null ||
    (kept.texts["account.address.country"] ?? country) === country
    ? kept
    : { ...kept, texts: Record.filter(kept.texts, (_, path) => !String.startsWith("account.address.")(path)) };
};

/**
 * Where somebody was taken to be when a form for an order came, and with what they paid there. What the form is made of is
 * asked for with that: they say in it where they are, and no answer to that may take the form away.
 */
export const Opened = Schema.Struct(Struct.pick(Reading.fields, ["country", "currency"]));
export const openedIn = ({ reading }: CustomerVisit): typeof Opened.Type =>
  Struct.pick(reading, ["country", "currency"]);

/** The visit as it was then, once there is a form. Whoever has an account is where that is. */
export const asOpened = (visit: CustomerVisit, opened: typeof Opened.Type | null): CustomerVisit =>
  opened !== null && visit.session === null ? { ...visit, reading: { ...visit.reading, ...opened } } : visit;

/**
 * What of somebody new decides about the taxes, before a form says it: the country that they have given last, wherever that
 * was, and what the form of the checkout has besides. So the cart costs the same wherever it is shown.
 */
export const strangerKnown = (visit: CustomerVisit, unsent: Unsent.Known = null): Stranger | null =>
  visit.session === null
    ? strangerOf(
        withTexts(
          (whole) => writtenIn(at(whole, "account")),
          { account: beginningOf(visit, "") },
          orderKept(visit, unsent)?.texts ?? {},
        ).account,
      )
    : null;

/**
 * What is asked of an account that is made with the order. A registry wants to know how to reach whoever a domain is for,
 * and the invoice of a company has its address.
 */
export const asking = (
  visit: CustomerVisit,
  { domains }: { readonly domains: ReadonlyArray<unknown> },
  { isCompany, registrant }: { readonly registrant: unknown; readonly isCompany: boolean } = {
    registrant: null,
    isCompany: false,
  },
): CustomerVisit =>
  Array.isReadonlyArrayNonEmpty(domains) && registrant === null
    ? demanding(visit, ["address", "phone"])
    : isCompany
      ? demanding(visit, ["address"])
      : visit;

/**
 * What the form of an account begins with, with what an authority tells of the number that somebody has written into it.
 * What they have written themselves stays, as the form keeps that.
 */
export const beginningWith = (
  visit: CustomerVisit,
  name: string,
  { country, isCompany }: { readonly country: string | null; readonly isCompany: boolean },
  found: CartQuote["taxId"],
): OpeningWritten => {
  const begun = beginningOf(visit, name);
  const { address } = begun;
  return {
    ...begun,
    company: isCompany ? (found?.name ?? "") : begun.company,
    address:
      found !== null && found.address?.country === country && address.lines !== undefined
        ? { ...found.address, country: address.country }
        : address,
  };
};

const Asked = { ids: Schema.Array(Schema.String), cart: KeptCart };

/** A price with what it was asked for, so that nothing shows the price of what was in the basket a moment ago. */
export const Priced = Schema.Struct({ ...Asked, quote: CartQuote });
export type Priced = typeof Priced.Type;

export class PriceBasket extends Query.Service<PriceBasket>()("customer/PriceBasket", {
  ...known,
  args: { ...Asked, look: Look, stranger: Schema.NullOr(Stranger) },
  success: Priced,
  error: Failure,
}) {
  static readonly layer = this.toLayer(
    Effect.map(
      CustomerQuestions,
      ({ store }) =>
        ({ cart, ids, look, stranger }) =>
          store.quote({ query: look, payload: stranger === null ? cart : { ...cart, stranger } }).pipe(
            Effect.map((quote) => ({ cart, ids, quote })),
            HttpApiClientError.wrap,
          ),
    ),
  );
}

/** What to ask for a basket. For whoever has no account yet, that is also who they are. Nothing if it cannot be ordered as it is. */
export const inquiryOf = (visit: CustomerVisit, contents: Contents, stranger: Stranger | null) =>
  Result.match(cartOf(contents), {
    onFailure: () => undefined,
    onSuccess: (cart) => ({
      ids: Array.map(contents.items, Struct.get("id")),
      cart,
      look: lookOf(visit.reading),
      stranger,
    }),
  });

/** What is wrong with all of it, if something is. What is wrong with one thing in it is said there. */
export const problemOf = (
  words: Wording,
  contents: Contents,
  priced: AsyncResult.AsyncResult<Priced, Failure>,
): string | null =>
  Result.match(cartOf(contents), {
    onFailure: Match.valueTags(words.messages.common.problem(words.format)),
    onSuccess: () => Option.getOrNull(Option.map(AsyncResult.error(priced), (failure) => explain(failure, words))),
  });

export type QuotedProduct = CartQuote["products"][number];
export type QuotedDomain = CartQuote["domains"][number];

/** What the price says of something in the basket, once it was asked for that. */
export const productIn = ({ ids, quote }: Priced, id: string): Option.Option<QuotedProduct> =>
  Option.flatMap(
    Array.findFirstIndex(ids, (one) => one === id),
    (index) => Array.get(quote.products, index),
  );
export const domainIn = ({ quote }: Priced, name: string): Option.Option<QuotedDomain> =>
  Array.findFirst(quote.domains, (domain) => domain.name === name);
