/** Customers whose invoices are taken from their bank accounts, before and after the file for the bank is made. */
import { Effect } from "effect";

import { open, signIn } from "#demo/Browser";
import * as Debits from "#demo/Debits";
import { staffEmail } from "#demo/Sample";

import { Installation } from "./installation.ts";
import { invoiced } from "./owing.ts";
import { newcomer } from "./walk.ts";

/** A customer with an invoice over 49 euros, whom the operator offers such debits. */
export const asking = Effect.fnUntraced(function* (name: string) {
  const { url } = yield* Installation;
  const office = yield* open(url);
  yield* signIn(office, "staff", staffEmail);
  yield* Debits.offer(office);
  const email = yield* newcomer(name);
  const { staff } = office;
  const { entries } = yield* staff.customers.list({ query: { search: email } });
  const { id } = yield* Effect.fromNullishOr(entries[0]);
  const [invoice] = yield* invoiced(staff, id, [4900]);
  const { id: invoiceId } = yield* Effect.fromNullishOr(invoice);
  return { email, invoiceId, staff };
});

/** The same once they have given a mandate, so that the debit waits for a file. */
export const awaited = Effect.fnUntraced(function* (name: string) {
  const { url } = yield* Installation;
  const { email, invoiceId, staff } = yield* asking(name);
  const home = yield* open(url);
  yield* signIn(home, "customer", email);
  yield* Debits.pay(home.customer, invoiceId, { name, language: "en" });
  return { invoiceId, staff };
});

export const debited = Effect.gen(function* () {
  const { staff } = yield* awaited("Marta");
  const [waiting] = yield* staff.debits.waiting();
  const { day, gateway } = yield* Effect.fromNullishOr(waiting);
  yield* staff.debits.make({ payload: { gateway, day } });
});
