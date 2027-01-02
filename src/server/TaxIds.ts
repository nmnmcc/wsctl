/**
 * The tax numbers of customers, about which the authorities are asked. They
 * decide who buys without taxes, so every answer is kept as evidence. As long
 * as there is none, taxes are charged.
 */
import { eq } from "drizzle-orm";
import { Array, Cache, Context, DateTime, Duration, Effect, Exit, Layer, Option, Result } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { CustomerId } from "#domain/Ids";
import type { AuthorityName } from "#domain/Modules";
import { oneMore, pageOf } from "#domain/Page";
import type { Settings } from "#domain/Settings";
import * as TaxId from "#domain/TaxId";
import type { Taxed, TaxStanding } from "#domain/TaxRules";

import { Actor, columns } from "./Actor.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after } from "./database/Search.ts";
import { inTime } from "./InTime.ts";
import { askAuthority, mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import * as Modules from "./Modules.ts";
import { type Finding, notFound } from "./modules/Authority.ts";
import { isRefusal } from "./modules/ModuleError.ts";
import {
  Account,
  asked,
  auditAccount,
  first,
  inquiry,
  known,
  Office,
  office,
  operation,
  withAccount,
} from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";
import * as Rewriting from "./Rewriting.ts";
import * as Taxes from "./Taxes.ts";
import { isKnowable, lastAnswer, missing, ofNumber } from "./TaxIdStates.ts";

const { customers, taxIdChecks } = tables;

type Owner = Pick<typeof customers.$inferSelect, "id" | "taxId"> & Pick<TaxId.Confirmable, "address">;

const numberOf = ({ address, taxId }: Omit<Owner, "id">) => TaxId.read(taxId, address?.country ?? null);

/** What an authority said of a number, and when. */
interface Answer extends Finding {
  readonly authority: AuthorityName;
  readonly checkedAt: DateTime.Utc;
}

/** What is known where an authority did not answer. */
const silence = { ...notFound, isValid: null };

/** For so long an answer counts as the state of things. */
const freshFor = Duration.days(30);

const dayOf = (at: DateTime.Utc, { timeZone }: Pick<Settings, "timeZone">) =>
  CalendarDate.ofInstant(DateTime.setZone(at, timeZone));

/** Whether it is still the number of somebody, who may have entered another one while an authority was asked. */
const hasNumber = (owner: Omit<Owner, "id">, number: string) =>
  Option.exists(numberOf(owner), ({ text }) => text === number);

/** The day on which the authority is asked again after an answer, unless the account has another number or is closed. */
export const nextCheck = Effect.fn("TaxIds.nextCheck")(function* ({
  checkedAt,
  isValid,
  number,
}: Pick<TaxId.TaxIdCheck, "checkedAt" | "isValid" | "number">) {
  const { customer } = yield* Account;
  const { settings, today } = yield* Office;
  if (customer.status !== "active" || !hasNumber(customer, number)) return null;
  const day = dayOf(DateTime.addDuration(checkedAt, freshFor), settings);
  // An authority that did not answer then is asked every day.
  return isValid === null || day < today ? CalendarDate.addDays(today, 1) : day;
});

/** Which taxes the account pays now, what is known of its number, and when that is checked again. */
export const standing = Effect.gen(function* () {
  const { customer } = yield* Account;
  const { read } = yield* Database;
  const { taxes: policy } = yield* Taxes.ofAccount(customer);
  const { place } = policy;
  const service =
    place === null || place.isExempt ? null : Option.getOrNull(yield* Modules.taxServiceFor(place.address.country));
  const number = numberOf(customer);
  if (Option.isNone(number)) return { policy, service, last: null, nextOn: null } satisfies TaxStanding;
  const { text } = number.value;
  const last = (yield* lastAnswer(customer.id, text)) ?? null;
  const latest =
    last ?? (yield* read.query.taxIdChecks.findFirst({ where: { customerId: customer.id, number: text } }));
  return {
    policy,
    service,
    last,
    nextOn: latest === undefined ? null : yield* nextCheck(latest),
  } satisfies TaxStanding;
}).pipe(Effect.withSpan("TaxIds.standing"));

/** The answers about the numbers that the account has had, the latest first. */
export const list = Effect.fn("TaxIds.list")(function* ({ before, limit }: typeof TaxId.TaxIdCheckFilter.Type) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.taxIdChecks.findMany({
    columns: { customerId: false },
    where: { id: after(before), customerId: customer.id },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
  return pageOf<TaxId.TaxIdCheck>(found, { limit });
});

/** Keeps an answer, and tells the customer if the number is not valid any more or never was, and that costs them taxes. */
const record = Effect.fnUntraced(function* (number: string, answer: Answer) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  if (!hasNumber(customer, number)) return;
  const before = yield* lastAnswer(customer.id, number);
  const { id } = yield* known(
    first(
      writer
        .insert(taxIdChecks)
        .values({ ...answer, customerId: customer.id, number })
        .returning({ id: taxIdChecks.id }),
    ),
  );
  const wasConfirmed = customer.confirmedTaxId === number;
  if (wasConfirmed !== answer.isValid) {
    const confirmedTaxId = answer.isValid ? number : null;
    yield* writer.update(customers).set({ confirmedTaxId }).where(eq(customers.id, customer.id));
  }
  if (answer.isValid && !wasConfirmed) yield* auditAccount({ _tag: "TaxIdConfirmed", taxId: number });
  if (!answer.isValid && (wasConfirmed || before === undefined || before.isValid)) {
    yield* auditAccount({ _tag: "TaxIdUnknown", taxId: number });
    const unconfirmed = { ...(yield* Taxes.taxedOf(customer)), confirmedTaxId: null };
    if ((yield* missing(unconfirmed)) !== null) yield* mailCustomer(customer.id, { _tag: "TaxIdUnknown", checkId: id });
  }
});

/** Keeps an answer about the number of an account, and settles the invoices that were waiting for one. */
const settle = Effect.fnUntraced(function* (id: CustomerId, { text }: TaxId.VatNumber, answer: Answer) {
  yield* withAccount(id)(record(text, answer));
  yield* withAccount(id)(Rewriting.relieve());
});

/** Asks about a number, on behalf of an account if there is one. There is no answer if there is nobody to ask. */
const answerTo = Effect.fnUntraced(function* (number: TaxId.VatNumber, customerId: CustomerId | null) {
  const name = yield* Modules.authorityFor(number.prefix);
  if (Option.isNone(name)) return Option.none<Answer>();
  const authority = yield* Modules.ifInUse("authority", name.value);
  if (Option.isNone(authority)) return Option.none<Answer>();
  const { now, settings } = yield* office;
  const own = TaxId.read(settings.companyTaxId, settings.companyAddress?.country ?? null);
  const ownAuthority = Option.isSome(own) ? yield* Modules.authorityFor(own.value.prefix) : Option.none();
  const asker = Option.isSome(ownAuthority) && ownAuthority.value === name.value ? Option.getOrNull(own) : null;
  const finding = yield* authority.value
    .check(number, asker)
    .pipe(Modules.logged(name.value, "check", number.text, { customerId, matters: [] }));
  return Option.some<Answer>({ ...finding, authority: name.value, checkedAt: now });
});

/** Keeps that an authority did not answer about the number of the account, which it says once for each day. */
const recordSilence = Effect.fnUntraced(function* ({ prefix, text: number }: TaxId.VatNumber) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const { now, settings, today } = yield* Office;
  const { customer } = yield* Account;
  const authority = yield* Modules.authorityFor(prefix);
  if (!hasNumber(customer, number) || Option.isNone(authority)) return;
  const before = yield* read.query.taxIdChecks.findFirst({
    columns: { checkedAt: true },
    where: { customerId: customer.id, number, isValid: { isNull: true } },
    orderBy: { id: "desc" },
  });
  if (before !== undefined && dayOf(before.checkedAt, settings) === today) return;
  yield* writer.insert(taxIdChecks).values({
    ...silence,
    customerId: customer.id,
    number,
    authority: authority.value,
    checkedAt: now,
  });
});

/** Asks about the number of a customer. Answers whether there was someone to ask. */
const ask = Effect.fn("TaxIds.ask")(function* ({ id, ...owner }: Owner) {
  const number = numberOf(owner);
  if (Option.isNone(number)) return false;
  const answer = yield* answerTo(number.value, id).pipe(
    // That it does not let the operator in says nothing of a number.
    Effect.tapErrorTag("ModuleError", (error) =>
      isRefusal(error) ? Effect.void : operation(withAccount(id)(recordSilence(number.value))),
    ),
  );
  if (Option.isNone(answer)) return false;
  yield* operation(settle(id, number.value, answer.value));
  return true;
});

const ownerOf = (id: CustomerId) =>
  Database.use(({ read }) =>
    read.query.customers.findFirst({ where: { id }, columns: { id: true, address: true, taxId: true } }),
  ).pipe(asked, inquiry);

/** Asks about a number that a customer has entered, unless they have changed it since. */
export const check = Effect.fnUntraced(function* (id: CustomerId, number: string) {
  const owner = yield* ownerOf(id);
  if (hasNumber(owner, number)) yield* ask(owner);
});

/** Asks again because staff want to know it now. */
export const checkNow = Effect.fn("TaxIds.checkNow")(function* (id: CustomerId) {
  const isAnswered = yield* ask(yield* ownerOf(id));
  yield* Effect.when(Ledger.refuse("module_unavailable"), Effect.succeed(!isAnswered));
});

/**
 * The customers with open accounts for whom there is no answer of an authority, or only an old one. One with an invoice
 * that was on hold when the answer came is asked about again, which settles it.
 */
export const waiting = Effect.fnUntraced(function* (name: AuthorityName) {
  const { read } = yield* Database;
  const prefixes = Option.match(Option.fromNullishOr((yield* Registry).authority.get(name)), {
    onNone: () => [],
    onSome: ({ nature }) => nature.prefixes,
  });
  const oldest = DateTime.subtractDuration(yield* DateTime.now, freshFor);
  const found = yield* read.query.customers.findMany({
    columns: { id: true, address: true, taxId: true },
    where: { status: "active", taxId: { ne: "" } },
    with: {
      taxIdChecks: {
        columns: { number: true, checkedAt: true },
        where: { isValid: { isNotNull: true } },
        orderBy: { id: "desc" },
        limit: 1,
      },
      invoices: {
        columns: { id: true },
        where: { awaitsTaxId: true, status: { in: ["unpaid", "paid"] }, hold: { isNull: true } },
        limit: 1,
      },
    },
  });
  return Array.filter(found, ({ invoices, taxIdChecks: [last], ...owner }) =>
    Option.exists(
      numberOf(owner),
      ({ prefix, text }) =>
        Array.contains(prefixes, prefix) &&
        (last === undefined ||
          last.number !== text ||
          DateTime.isLessThan(last.checkedAt, oldest) ||
          Array.isReadonlyArrayNonEmpty(invoices)),
    ),
  );
});

/**
 * Asks an authority about every number that it has not answered for lately,
 * one after the other, as it lets nobody ask much at once. If it does not
 * answer for some of them, the whole is tried again for those.
 */
export const checkAll = Effect.fn("TaxIds.checkAll")(function* (name: AuthorityName) {
  const answers = yield* Effect.forEach(yield* inquiry(waiting(name)), (owner) =>
    Effect.result(ask(owner)).pipe(
      // Whoever is not let in does not have to ask for the others.
      Effect.tap((answer) =>
        Result.isFailure(answer) && answer.failure._tag === "ModuleError" && isRefusal(answer.failure)
          ? Effect.fail(answer.failure)
          : Effect.void,
      ),
    ),
  );
  yield* Effect.fromResult(Result.all(answers));
});

/** Each question goes to an authority that answers only so many. */
const questions: Limits.Limit = { limit: 10, window: "1 hour" };

type Asked = Effect.Error<ReturnType<typeof answerTo>>;

/**
 * What authorities have said of the whole numbers of people who had no account yet, for as long as it takes to order. So
 * what a cart costs them is what the order bills, and the answer becomes evidence as soon as there is an account.
 */
export class Vouched extends Context.Service<Vouched, Cache.Cache<string, Option.Option<Answer>, Asked>>()(
  "wsctl/server/TaxIds/Vouched",
) {
  static readonly layer = Layer.effect(
    this,
    Cache.makeWith(
      (text: string) =>
        Option.match(TaxId.read(text, null), {
          onNone: () => Effect.succeed(Option.none<Answer>()),
          onSome: (number) => answerTo(number, null),
        }),
      {
        capacity: 1000,
        timeToLive: (exit) =>
          Exit.isSuccess(exit) && Option.exists(exit.value, ({ isValid }) => isValid) ? "1 hour" : "1 minute",
      },
    ),
  );
}

/** Somebody who has no account yet, with what an authority has just said of their number. */
export interface Vouch {
  readonly stranger: Taxed;
  readonly finding: Finding | null;
}

/** What an authority says of a number, if it does within the time that somebody waits for it. */
const heard = Effect.fnUntraced(function* ({ text }: TaxId.VatNumber) {
  const answer = yield* inTime("A tax authority")(Cache.get(yield* Vouched, text));
  return Option.getOrNull(Option.flatten(answer));
});

/** Asks at once about a number that staff write down for a new customer. Nothing if there is nobody to ask. */
export const find = Effect.fn("TaxIds.find")(function* (taxId: string) {
  yield* beyond;
  const number = TaxId.read(taxId, null);
  if (Option.isNone(number) || !(yield* inquiry(isKnowable(number.value)))) return null;
  return ofNumber(number.value, yield* heard(number.value));
});

/**
 * Asks at once about the number of somebody who has no account yet, if it decides about their taxes. As long as nobody
 * confirms it, they pay them.
 */
export const vouch = Effect.fn("TaxIds.vouch")(function* ({ address, taxId }: Pick<Taxed, "address" | "taxId">) {
  const stranger: Taxed = { address, taxId, confirmedTaxId: null, taxExempt: false };
  const unanswered: Vouch = { stranger, finding: null };
  const number = yield* inquiry(missing(stranger));
  if (number === null) return unanswered;
  const vouched = yield* Vouched;
  const { ip } = columns(yield* Actor);
  const isAsked =
    (yield* Cache.has(vouched, number.text)) || (yield* Limits.isWithin(["taxId", Limits.visitorOf(ip)], questions));
  if (!isAsked) return unanswered;
  const finding = yield* heard(number);
  if (finding === null) return unanswered;
  return { stranger: { ...stranger, confirmedTaxId: finding.isValid ? number.text : null }, finding } satisfies Vouch;
});

/**
 * Has the authority asked about a number that was entered, unless it is confirmed. The daily work asks for what is left
 * out. What was found just before is kept instead, which is the answer.
 */
const consider = Effect.fnUntraced(function* (owner: Owner & TaxId.Confirmable) {
  const number = numberOf(owner);
  if (Option.isNone(number) || Option.isSome(TaxId.confirmed(owner))) return false;
  const { text } = number.value;
  const vouched = Option.flatten(yield* Cache.getSuccess(yield* Vouched, text));
  if (Option.isSome(vouched)) {
    yield* withAccount(owner.id)(record(text, vouched.value));
    return true;
  }
  const isAsked = (yield* isKnowable(number.value)) && (yield* Limits.isWithin(["taxId", owner.id], questions));
  if (isAsked) yield* askAuthority(owner.id, text);
  return false;
});

/** Sees to the number of an account that has just begun, which has no invoices yet. */
export const begin = Effect.fn("TaxIds.begin")(consider);

/** Sees to a number that was entered for an account, and to the invoices that were waiting for an answer. */
export const order = Effect.fn("TaxIds.order")(function* (owner: Owner & TaxId.Confirmable) {
  if (yield* consider(owner)) yield* withAccount(owner.id)(Rewriting.relieve());
});
