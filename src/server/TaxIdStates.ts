/**
 * What is known about the tax numbers of those who buy. One that an authority
 * has confirmed can decide that they owe the taxes themselves. As long as it
 * has not, taxes are charged.
 */
import { Effect, Option } from "effect";

import type { CustomerId } from "#domain/Ids";
import type { CartQuote } from "#domain/Store";
import * as TaxId from "#domain/TaxId";
import type { Taxed } from "#domain/TaxRules";

import { Database } from "./database/Database.ts";
import * as Modules from "./Modules.ts";
import { type Finding, notFound } from "./modules/Authority.ts";
import { Account } from "./Operation.ts";
import { readAddress } from "./Places.ts";
import * as Taxes from "./Taxes.ts";

type Answer = Pick<TaxId.TaxIdCheck, "isValid">;

/** What an authority said last of a number, however often it has not answered since. */
export const lastAnswer = Effect.fn("TaxIdStates.lastAnswer")(function* (customerId: CustomerId, number: string) {
  const { read } = yield* Database;
  const last = yield* read.query.taxIdChecks.findFirst({
    where: { customerId, number, isValid: { isNotNull: true } },
    orderBy: { id: "desc" },
  });
  return last === undefined || last.isValid === null ? undefined : { ...last, isValid: last.isValid };
});

/** Whether there is an authority that is asked about a number. */
export const isKnowable = Effect.fn("TaxIdStates.isKnowable")(function* ({ prefix }: TaxId.VatNumber) {
  const authority = yield* Modules.authorityFor(prefix);
  return Option.isSome(authority) && (yield* Modules.isInUse("authority", authority.value));
});

const stateAfter = (last: Answer | null | undefined): TaxId.TaxIdState =>
  last === null || last === undefined || last.isValid ? "awaited" : "unknown";

/** What is known about the number of the account. Nothing if it is none that anyone is asked about. */
export const ofAccount = Effect.gen(function* () {
  const { customer } = yield* Account;
  const number = TaxId.read(customer.taxId, customer.address?.country ?? null);
  if (Option.isNone(number)) return null;
  if (Option.isSome(TaxId.confirmed(customer))) return "confirmed" as const;
  if (!(yield* isKnowable(number.value))) return null;
  return stateAfter(yield* lastAnswer(customer.id, number.value.text));
}).pipe(Effect.withSpan("TaxIdStates.ofAccount"));

/** The number that keeps someone from owing the taxes themselves only because it is not confirmed. */
export const missing = Effect.fn("TaxIdStates.missing")(function* (who: Taxed) {
  const { awaits } = yield* Taxes.now;
  const number = TaxId.read(who.taxId, who.address?.country ?? null);
  if (!awaits(who) || Option.isNone(number)) return null;
  return (yield* isKnowable(number.value)) ? number.value : null;
});

/**
 * The same for the customer, whom it concerns only as far as it decides about their taxes. Where it does not, they are
 * told of it once it is confirmed.
 */
export const ofOwner = Effect.gen(function* () {
  const { customer } = yield* Account;
  const state = yield* ofAccount;
  if (state === null || state === "confirmed") return state;
  return (yield* missing(yield* Taxes.taxedOf(customer))) === null ? null : state;
}).pipe(Effect.withSpan("TaxIdStates.ofOwner"));

/** What is known of the number of a buyer, if it decides about their taxes. */
const decisive = Effect.fnUntraced(function* <E, R>(
  who: Taxed,
  answerTo: (number: string) => Effect.Effect<Answer | null | undefined, E, R>,
) {
  const { policyFor } = yield* Taxes.now;
  if (policyFor(who).reverseCharge) return "confirmed" as const;
  const number = yield* missing(who);
  return number === null ? null : stateAfter(yield* answerTo(number.text));
});

type Told = CartQuote["taxId"];

/** The same for whoever pays for the account, whose name and address are known already. */
export const ofPayer = Effect.gen(function* () {
  const { customer } = yield* Account;
  const state = yield* decisive(yield* Taxes.taxedOf(customer), (number) => lastAnswer(customer.id, number));
  return state === null ? null : ({ state, name: "", address: null } satisfies Told);
}).pipe(Effect.withSpan("TaxIdStates.ofPayer"));

/** Whose number it is, as far as the authority has told that. */
const holderOf = ({ country }: TaxId.VatNumber, finding: Finding | null) => {
  const { address, name } = finding ?? notFound;
  return { name, address: Option.getOrNull(readAddress(country, address)) };
};

/** What an authority has just said of a number that is nobody's here yet. */
export const ofNumber = (number: TaxId.VatNumber, finding: Finding | null): typeof TaxId.RegisteredTaxId.Type => ({
  number: number.text,
  state: finding?.isValid === true ? "confirmed" : stateAfter(finding),
  ...holderOf(number, finding),
});

/**
 * The same for somebody without an account, of whose number an authority may have said something just now. It tells whose
 * number it is, so that they need not write that.
 */
export const ofStranger = Effect.fn("TaxIdStates.ofStranger")(function* (who: Taxed, finding: Finding | null) {
  const state = yield* decisive(who, () => Effect.succeed(finding));
  const number = TaxId.read(who.taxId, who.address?.country ?? null);
  return state === null || Option.isNone(number)
    ? null
    : ({ state, ...holderOf(number.value, finding) } satisfies Told);
});
