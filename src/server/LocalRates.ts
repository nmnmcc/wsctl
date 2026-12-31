/**
 * The rates of exact addresses, which a service for sales taxes knows. It is asked before something is billed to an
 * address, once a month at most. What it has said last counts until it answers, and before that the rate of the tax rule, so
 * that nobody waits for it long.
 */
import { eq } from "drizzle-orm";
import { Array, Cache, Context, Effect, Exit, Layer, Number, Option, Predicate, Struct } from "effect";

import { addressIn } from "#domain/Address";
import type { CustomerId } from "#domain/Ids";
import { isOpen, type LocalRates, type Question, textOf } from "#domain/LocalRates";
import type { Taxed } from "#domain/TaxRules";

import { Actor, columns } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { customers } from "./database/schema/index.ts";
import { inTime } from "./InTime.ts";
import { askLocalRates } from "./Jobs.ts";
import * as Limits from "./Limits.ts";
import * as Modules from "./Modules.ts";
import { isRefusal, undocumented } from "./modules/ModuleError.ts";
import { Account, asked, inquiry, Office, office, operation, withAccount } from "./Operation.ts";
import * as TaxClasses from "./TaxClasses.ts";
import * as Taxes from "./Taxes.ts";
import type { Vouch } from "./TaxIds.ts";

/** What has to be asked about somebody whose taxes follow their exact address, if there is a service to ask. */
const questionOf = Effect.fnUntraced(function* (who: Taxed) {
  const { settings, today } = yield* Office;
  const { isAsked } = yield* Taxes.now;
  const to = addressIn(who.address);
  if (to === null || settings.companyAddress === null || !isAsked(who)) return null;
  const service = yield* Modules.taxServiceFor(to.country);
  if (Option.isNone(service)) return null;
  const question: Question = { service: service.value, to, on: today, codes: yield* TaxClasses.serviceCodes };
  return isOpen(who.localRates, question) ? question : null;
});

/** What a service says of an address, of which each code is asked once. */
const answerTo = Effect.fnUntraced(function* ({ codes, on, service, to }: Question, customerId: CustomerId | null) {
  const { settings } = yield* office;
  const from = settings.companyAddress ?? to;
  const different = Array.dedupe(Array.map(codes, Struct.get("code")));
  const { rates } = yield* Modules.chosen("taxService", service);
  const told = yield* rates({ from, to, on }, different).pipe(
    Effect.filterOrElse(
      (found) => found.length === different.length,
      () => undocumented,
    ),
    Modules.logged(service, "rates", to.postcode, { customerId, matters: [] }),
  );
  const byCode = Array.zip(different, told);
  const localRates: LocalRates = {
    service,
    place: textOf(to),
    askedOn: on,
    rates: Array.flatMap(codes, ({ code, taxClassId }) =>
      Array.flatMap(byCode, ([one, rate]) => (one === code ? [{ taxClassId, code, rate }] : [])),
    ),
  };
  return localRates;
});

/**
 * What services have said of addresses, for as long as it takes to order. So what a cart costs is what the order bills, also
 * if there was no account yet, and whoever goes on ordering does not wait each time for a service that does not answer.
 */
export class Told extends Context.Service<
  Told,
  Cache.Cache<Question, LocalRates, Effect.Error<ReturnType<typeof answerTo>>>
>()("wsctl/server/LocalRates/Told") {
  static readonly layer = Layer.effect(
    this,
    Cache.makeWith((question: Question) => answerTo(question, null), {
      capacity: 1000,
      timeToLive: (exit) => (Exit.isSuccess(exit) ? "1 hour" : "1 minute"),
    }),
  );
}

/** Each question may cost the operator something. */
const questions: Limits.Limit = { limit: 10, window: "1 hour" };

/** What a service says while somebody waits for it, unless they have asked for too much. */
const heard = Effect.fnUntraced(function* (question: Question, who: string) {
  const told = yield* Told;
  const isAsked = (yield* Cache.has(told, question)) || (yield* Limits.isWithin(["localRates", who], questions));
  return isAsked ? yield* inTime("A service for sales taxes")(Cache.get(told, question)) : Option.none<LocalRates>();
});

/** The rates of the address of somebody who has no account yet, beside what else was found out of them. */
export const ofStranger = Effect.fn("LocalRates.ofStranger")(function* (vouch: Vouch) {
  const question = yield* inquiry(questionOf(vouch.stranger));
  if (question === null) return vouch;
  const { ip } = columns(yield* Actor);
  const localRates = Option.getOrNull(yield* heard(question, Limits.visitorOf(ip)));
  return { ...vouch, stranger: { ...vouch.stranger, localRates } };
});

const keep = Effect.fnUntraced(function* (localRates: LocalRates) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  yield* writer.update(customers).set({ localRates }).where(eq(customers.id, customer.id));
});

/** What has to be asked about an account as it is stored now, which is about whoever pays for it. */
const openFor = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  const customer = yield* asked(read.query.customers.findFirst({ where: { id } }));
  return yield* questionOf(yield* Taxes.taxedOf(customer));
});

/** Asks at once about the address of an account to which something is about to be billed. */
export const ahead = Effect.fn("LocalRates.ahead")(function* (id: CustomerId) {
  const question = yield* inquiry(openFor(id));
  if (question === null) return;
  const told = yield* heard(question, id);
  if (Option.isSome(told)) yield* operation(withAccount(id)(keep(told.value)));
});

/** Has the service asked about an address that was just entered, unless it has said just before what the rates are there. */
export const order = Effect.fn("LocalRates.order")(function* (id: CustomerId) {
  const question = yield* openFor(id);
  if (question === null) return;
  const told = yield* Cache.getSuccess(yield* Told, question);
  if (Option.isSome(told)) yield* withAccount(id)(keep(told.value));
  else if (yield* Limits.isWithin(["localRates", id], questions)) yield* askLocalRates(id);
});

/** Asks about the address of an account, unless that was done since. */
export const check = Effect.fn("LocalRates.check")(function* (id: CustomerId) {
  const question = yield* inquiry(openFor(id));
  if (question === null) return;
  const localRates = yield* answerTo(question, id);
  yield* operation(withAccount(id)(keep(localRates)));
});

/** Those of some customers about whose addresses a service has to be asked before anything is billed to them. */
export const open = Effect.fn("LocalRates.open")(function* (ids: ReadonlyArray<CustomerId>) {
  const { asks } = yield* Taxes.now;
  return asks ? yield* Effect.filter(ids, (id) => Effect.map(openFor(id), Predicate.isNotNull)) : [];
});

/**
 * Asks about several customers, one after the other, and answers for how many the rates are there. An address that the
 * service does not understand keeps nobody else waiting. If it does not answer, it is asked for nobody else.
 */
export const checkAll = Effect.fn("LocalRates.checkAll")(function* (ids: ReadonlyArray<CustomerId>) {
  const told = yield* Effect.forEach(ids, (id) =>
    check(id).pipe(
      Effect.as(1),
      Effect.catchTag("ModuleError", (error) => (isRefusal(error) ? Effect.succeed(0) : Effect.fail(error))),
    ),
  );
  return Number.sumAll(told);
});

/** The place of whoever pays for an account, by which staff know what a service was asked. */
export const placeOf = Effect.fn("LocalRates.placeOf")(function* (id: CustomerId) {
  const { read } = yield* Database;
  const { address } = yield* Taxes.taxedOf(yield* asked(read.query.customers.findFirst({ where: { id } })));
  return address === null || !("postcode" in address) ? "" : `${address.postcode} ${address.locality}`;
});
