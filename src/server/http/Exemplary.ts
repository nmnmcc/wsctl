/**
 * A customer who does not exist, for pictures of the pages. What the API would tell them are the examples that its
 * reference has. So a picture shows nothing of anybody, and whatever a page asks there changes nothing.
 */
import { Array, Context, DateTime, Effect, Function, Option, pipe, Predicate, Record, Schema, String } from "effect";
import { HttpRouter, HttpServerResponse } from "effect/http";
import { HttpApi } from "effect/http-api";

import { type Contents, empty } from "#customer/Basket";
import type { CustomerSession, UserSession } from "#domain/Access";
import { Activity } from "#domain/Activity";
import * as Amount from "#domain/Amount";
import { needOfCustomer } from "#domain/api/Access";
import { Api } from "#domain/api/Api";
import { CalendarDate, fromMidnight } from "#domain/CalendarDate";
import { HistoryEntry } from "#domain/History";
import { CustomerId, UserId } from "#domain/Ids";
import { OwnInvoiceView } from "#domain/Invoices";
import type { Language } from "#domain/Language";
import { Page } from "#domain/Page";
import type { Storefront } from "#domain/Store";
import { Email } from "#domain/Text";
import { ContactPermission } from "#domain/Vocabulary";

import type { Sample } from "../SampleInvoices.ts";
import { nounOf } from "./Contract.ts";
import { exampleOf, singular } from "./Examples.ts";

/**
 * What they were billed, while a page is a picture of what they see. What only customers can ask is answered with examples
 * then, and all else as it is. Nothing while a page is no picture.
 */
export const Billed = Context.Reference<Sample | null>("wsctl/server/http/Exemplary/Billed", {
  defaultValue: () => null,
});

const Invoice = Schema.toCodecJson(OwnInvoiceView);
const Entries = Page(HistoryEntry);
const History = Schema.toCodecJson(Entries);

/**
 * An invoice that is to be paid. The example in the reference has one of everything, also of what never comes together,
 * such as a payment that is under way and another way to pay.
 */
const invoice = exampleOf(OwnInvoiceView, "invoice").pipe(
  Option.flatMap(Schema.decodeOption(Invoice)),
  Option.map((one) => ({
    ...one,
    paidOn: null,
    fields: [],
    corrections: [],
    replacedBy: null,
    replaces: [],
    payments: [],
    together: null,
    awaited: null,
    taxIdCheck: null,
    links: [],
    failures: [],
    charge: null,
    fromCredit: [],
    supplyPlace: "",
    credit: Amount.zero,
    paid: Amount.zero,
  })),
);

/** The same with what was sold on it and the taxes of the operator, as those of the example are of no country. */
const billed = ({ currency, number, price, product, subtotal, taxes, taxInclusive, total }: Sample) =>
  invoice.pipe(
    Option.map((one) => ({
      ...one,
      number,
      lines: Array.map(Array.take(one.lines, 1), (line) => ({
        ...line,
        description: product,
        amount: price,
        taxRate: null,
        code: "",
        period: null,
        parts: [],
        fields: [],
      })),
      subtotal,
      taxes,
      taxInclusive,
      total: { amount: total, currency },
      balance: { amount: total, currency },
    })),
    Option.flatMap(Schema.encodeOption(Invoice)),
  );

/** What has happened to it: it was made. */
const made = ({ currency, number, total }: Sample) =>
  Option.all({ invoice, page: Option.flatMap(exampleOf(Entries, "account"), Schema.decodeOption(History)) }).pipe(
    Option.map(({ invoice: { id: invoiceId }, page }) => ({
      ...page,
      entries: Array.map(Array.take(page.entries, 1), (entry) => ({
        ...entry,
        activity: Activity.cases.InvoiceCreated.make({
          invoiceId,
          invoice: number,
          total: { amount: total, currency },
        }),
      })),
    })),
    Option.flatMap(Schema.encodeOption(History)),
  );

/** What to take in place of the example of a call, by the names of its group and of itself. */
const instead: Readonly<Record<string, (sample: Sample) => Option.Option<Schema.Json>>> = {
  "billing.invoice": billed,
  "account.history": made,
};

const isDay = Schema.is(CalendarDate);
const isMoment = Schema.is(Schema.String.check(Schema.isPattern(/^\d{4}-\d\d-\d\dT/)));

/** What has been, by the name of its field, such as `issuedOn`. All else that has a day lies ahead. */
const hasBeen = (name: string): boolean => /ed(?:On|At)$|^at$|^last.*At$/.test(name);

/** After so many days comes what lies ahead. */
const soon = 14;

/** An example as if it were from now, or in a year everything in the picture would be late. */
const asOf = (now: DateTime.Utc) => {
  const moved = (told: unknown, name: string): unknown => {
    const then = hasBeen(name) ? now : DateTime.add(now, { days: soon });
    if (isDay(told)) return fromMidnight(then);
    if (isMoment(told)) return DateTime.formatIso(then);
    if (Array.isArray(told)) return Array.map(told, (each: unknown) => moved(each, name));
    return Predicate.isReadonlyObject(told) ? Record.map(told, moved) : told;
  };
  return (example: Schema.Json) => moved(example, "");
};

const routes = Array.empty<HttpRouter.Route>();
HttpApi.reflect(Api, {
  onGroup: Function.constVoid,
  onEndpoint: ({ endpoint, group, mergedAnnotations, successes }) => {
    if (Option.isNone(needOfCustomer(endpoint.method, mergedAnnotations))) return;
    const other = instead[`${group.identifier}.${endpoint.identifier}`];
    const example = (sample: Sample | null) =>
      other === undefined || sample === null
        ? Option.flatMap(Array.head(Array.fromIterable(successes.values())), ([schema]) =>
            exampleOf(schema, singular(nounOf(group.identifier))),
          )
        : other(sample);
    routes.push(
      HttpRouter.route(
        endpoint.method,
        `/${String.slice(1)(endpoint.path)}`,
        Effect.zipWith(DateTime.now, Billed, (now, sample) =>
          Option.match(example(sample), {
            onNone: () => HttpServerResponse.empty(),
            onSome: (told) => HttpServerResponse.jsonUnsafe(asOf(now)(told)),
          }),
        ),
      ),
    );
  },
});

const id = "0193b2c4-5d6e-7f80-91a2-b3c4d5e6f708";
const name = "Kim Lee";
const email = Email.make("kim@example.com");

/** Who they are, in the account that they have alone. */
export const viewer = (language: Language, { currency: { code } }: Storefront) => {
  const person: UserSession = {
    id: UserId.make(id),
    name,
    email,
    language,
    isVerified: true,
    accounts: 1,
    needsSecondStep: false,
    secondStepsEndAt: null,
  };
  const session: CustomerSession = {
    id: CustomerId.make(id),
    name,
    company: "",
    email,
    as: { _tag: "Owner", id: person.id, name },
    errand: null,
    program: null,
    permissions: ContactPermission.literals,
    website: null,
    currency: code,
    language,
    mailLanguage: language,
    region: null,
    timeZone: null,
    gateway: null,
    hasProjects: false,
    hasPayMethods: true,
    isAffiliate: false,
  };
  return { person, session };
};

/** What they are about to order: the first thing in the store that costs something. */
export const basket = ({ groups }: Storefront): Contents => ({
  ...empty,
  items: pipe(
    Array.flatMap(groups, ({ products, slug }) => Array.map(products, (product) => ({ product, group: slug }))),
    Array.filter(({ product: { isSoldOut, offers } }) => !isSoldOut && offers[0].price > 0),
    Array.take(1),
    Array.map(({ group, product: { id: productId, name: called, offers, slug } }) => ({
      id,
      product: {
        productId,
        parentId: null,
        quantity: 1,
        cycle: offers[0].cycle,
        domain: null,
        choices: [],
        addons: [],
      },
      shelf: { group, product: slug },
      name: called,
    })),
  ),
});

/** Answers what only customers can ask, and nothing else. */
export const answers = HttpRouter.toHttpEffect(HttpRouter.addAll(routes));
