/**
 * The taxes of documents for which a service for sales taxes is asked. Each invoice, and whatever shows somebody one before,
 * is a question of its own. The answer counts for it alone and is kept nowhere but on the invoice. Without an answer the
 * rates of the tax rules count, so that nobody waits long and nothing stays unbilled.
 */
import { sql } from "drizzle-orm";
import { Array, Effect, Option, Order, pipe, Record, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { CustomerId } from "#domain/Ids";
import * as Tax from "#domain/Tax";
import type { CurrencyCode } from "#domain/Text";

import { Database } from "./database/Database.ts";
import type { Priced } from "./modules/TaxService.ts";
import { answerTo, known, Office } from "./Operation.ts";
import * as TaxClasses from "./TaxClasses.ts";

/** What tells the tax classes apart for a service, and from them what is of none or never taxed. */
export const kindOf = ({ taxable, taxClassId }: Tax.Taxable): string => (taxable ? (taxClassId ?? "usual") : "untaxed");

/** By what the service knows what is of each kind. */
export const codes = Effect.map(TaxClasses.serviceCodes, (classes) => ({ taxable, taxClassId }: Tax.Taxable) => {
  if (!taxable) return null;
  return Option.match(
    Array.findFirst(classes, (one) => one.taxClassId === taxClassId),
    { onNone: () => "", onSome: Struct.get("code") },
  );
});

/** Who pays the taxes, and in which currency. Somebody who only looks is no customer. */
export interface Payer {
  readonly id: CustomerId | null;
  readonly currency: CurrencyCode;
  readonly taxes: Tax.Policy;
}

/** All that is sold together, by its kind. What nobody taxes belongs to it, as the returns say what was sold as well. */
const soldTogether = Effect.fnUntraced(function* (lines: ReadonlyArray<Tax.Line>) {
  const codeOf = yield* codes;
  return pipe(
    lines,
    Array.groupBy((line) => kindOf(line)),
    Record.toEntries,
    Array.map(([kind, same]): Priced & Tax.Taxable => ({
      kind,
      code: codeOf(same[0]),
      amount: Amount.sumAll(Array.map(same, Struct.get("amount"))),
      ...Struct.pick(same[0], ["taxable", "taxClassId"]),
    })),
    Array.filter(({ amount }) => amount > 0),
    Array.sortWith(Struct.get("kind"), Order.String),
  );
});

/**
 * By what a service can tell customers from others. Nobody knows yet whose account comes with the very document, which has
 * another ID each time that all of it is done anew.
 */
const knownAs = Effect.fnUntraced(function* (id: CustomerId | null) {
  if (id === null) return null;
  const { read } = yield* Database;
  const before = yield* read.query.customers.findFirst({
    where: { id, RAW: ({ createdAt }) => sql`${createdAt} < now()` },
    columns: { id: true },
  });
  return before?.id ?? null;
});

/**
 * The lines of a document with the taxes on them, as a service says them or as the rates of the rules have them, and who has
 * said them by what. Whoever writes an invoice, or shows somebody what one will come to, settles its lines first.
 */
export const settle = Effect.fn("Assessing.settle")(function* <A extends Tax.Line>(
  { currency, id, taxes: policy }: Payer,
  lines: ReadonlyArray<A>,
) {
  const unasked = { lines: Tax.settle(policy, lines, null), assessed: null };
  if (policy.place === null || Array.isReadonlyArrayEmpty(Tax.askedOf(policy, lines))) return unasked;
  const sold = yield* soldTogether(lines);
  if (!Array.isReadonlyArrayNonEmpty(sold)) return unasked;
  const { settings, today } = yield* Office;
  const { address: to } = policy.place;
  const { read } = yield* Database;
  const money = yield* known(
    read.query.currencies.findFirst({ where: { code: currency }, columns: { code: true, decimals: true } }),
  );
  const answer = yield* answerTo({
    from: settings.companyAddress ?? to,
    to,
    on: today,
    currency: money,
    customer: yield* knownAs(id),
    isIncluded: policy.inclusive,
    sold: Array.map(sold, Struct.pick(["kind", "code", "amount"])),
  });
  if (answer === null) return unasked;
  const said = pipe(
    Array.zipWith(sold, answer.taxes, (one, tax) => ({ ...one, tax })),
    Array.filter(Struct.get("taxable")),
  );
  return {
    lines: Tax.settle(policy, lines, said),
    assessed: { service: answer.service, reference: answer.reference },
  };
});

/** What a document comes to with the taxes that a service says. */
export const totals = Effect.fnUntraced(function* (payer: Payer, lines: ReadonlyArray<Tax.Line>) {
  const { id, taxes } = payer;
  return {
    ...Tax.compute(taxes, (yield* settle(payer, lines)).lines),
    /** Somebody without an account may not have said yet where they are, so that no service can be asked. */
    isEstimate: id === null && taxes.place === null && Tax.estimate(taxes, lines).isEstimate,
  };
});
