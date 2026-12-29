/**
 * Money at the bank that nobody has matched yet, and whose it probably is, so that nobody is asked twice for what they have
 * paid. It is a guess, and only staff read it: whoever matches the money says whose it is.
 */
import { Array, Effect, HashMap, HashSet, Option, pipe, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { BankEntryId, CustomerId } from "#domain/Ids";
import type { Money } from "#domain/Money";

import * as Recognising from "./bank/Recognising.ts";
import { Database } from "./database/Database.ts";

/**
 * Money that is neither a payment in the books, nor what a payment provider sent, nor from no customer. A payment that was
 * taken out of the books is none.
 */
export const isOpen = {
  isIgnored: false,
  settlementId: { isNull: true as const },
  OR: [{ transactionId: { isNull: true as const } }, { payment: { isStruck: true } }],
};

/** So much of the latest is looked through. Where more waits, nobody matches anything. */
const most = 500;

interface Found {
  readonly entries: ReadonlyArray<BankEntryId>;
  /** What came in the currency of the customer. */
  readonly sum: Money;
}

/**
 * What probably came from each of some customers: somebody has said so of the same payer before, or else the text has the
 * number of an invoice that they have not paid, or it is their name.
 */
export const from = Effect.fn("Unmatched.from")(function* (ids: ReadonlyArray<CustomerId>) {
  const { read } = yield* Database;
  const entries = yield* read.query.bankEntries.findMany({
    where: isOpen,
    columns: { id: true, amount: true, party: true, partyAccount: true, text: true },
    with: { account: { columns: { currency: true } } },
    orderBy: { id: "desc" },
    limit: most,
  });
  if (Array.isReadonlyArrayEmpty(entries)) return HashMap.empty<CustomerId, Found>();
  const payers = yield* read.query.bankPayers.findMany({
    where: { party: { in: Array.dedupe(Array.map(entries, Recognising.markOf)) } },
  });
  const known = HashMap.fromIterable(Array.map(payers, ({ customerId, party }) => [party, customerId] as const));
  const customers = yield* read.query.customers.findMany({
    where: { id: { in: [...ids] } },
    columns: { id: true, name: true, company: true },
    with: {
      money: { columns: { code: true, decimals: true } },
      invoices: { where: { status: "unpaid" }, columns: { number: true } },
    },
  });
  const written = Array.map(entries, (entry) => ({
    ...entry,
    payer: HashMap.get(known, Recognising.markOf(entry)),
    names: HashSet.fromIterable(Recognising.waysToWrite(entry.party)),
    letters: Recognising.squeezed(entry.text),
  }));
  return HashMap.fromIterable(
    Array.flatMap(customers, ({ company, id, invoices, money, name }) => {
      const names = Array.flatMap([name, company], Recognising.waysToWrite);
      const numbers = Array.flatMap(invoices, ({ number }) =>
        number === null ? [] : [{ number, letters: Recognising.squeezed(number) }],
      );
      const theirs = Array.filter(
        written,
        (entry) =>
          entry.account.currency === money.code &&
          Option.match(entry.payer, {
            onSome: (payer) => payer === id,
            onNone: () =>
              Array.some(names, (one) => HashSet.has(entry.names, one)) ||
              Array.some(
                numbers,
                // To look for the letters alone is quick, and leaves next to nothing over for which it is not.
                ({ letters, number }) =>
                  String.includes(letters)(entry.letters) && Recognising.names(entry.text, number),
              ),
          }),
      );
      return Array.isReadonlyArrayEmpty(theirs)
        ? []
        : [
            [
              id,
              {
                entries: Array.map(theirs, Struct.get("id")),
                sum: { amount: Amount.sumAll(Array.map(theirs, Struct.get("amount"))), currency: money },
              },
            ] as const,
          ];
    }),
  );
});

/** What probably came from one customer. */
export const sumFrom = (id: CustomerId) =>
  Effect.map(from([id]), (found) => pipe(HashMap.get(found, id), Option.map(Struct.get("sum")), Option.getOrNull));
