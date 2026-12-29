/** Staff have an unpaid invoice paid: with what the customer has left, or with a link for whoever pays it. */
import { Array, Effect } from "effect";

import { Collected, Collection } from "#domain/Collecting";
import type { Consequences } from "#domain/Consequences";
import type { InvoiceId } from "#domain/Ids";
import { usualDays } from "#domain/PaymentLinks";

import * as Billing from "./Billing.ts";
import { Account, operation } from "./Operation.ts";
import * as Payables from "./Payables.ts";
import * as PaymentLinks from "./PaymentLinks.ts";
import * as Payments from "./Payments.ts";
import * as Transactions from "./Transactions.ts";

const { Linked, Paid } = Collected.cases;

export const collect = Effect.fn("Collections.collect")(function* (id: InvoiceId, collection: Collection) {
  const inAccount = Billing.withOwnerOf(id);
  return yield* Collection.match(collection, {
    Kept: ({ amount, payMethodId }) =>
      Effect.map(Payments.collect(id, payMethodId, amount), (isBooked) => Paid.make({ isBooked })),
    Credit: ({ amount }) =>
      Effect.as(operation(inAccount(Billing.useCredit(id, amount))), Paid.make({ isBooked: true })),
    Link: ({ announce }) =>
      Effect.map(
        operation(
          inAccount(
            Effect.flatMap(Account, ({ customer }) =>
              PaymentLinks.request({
                invoices: [id],
                recipient: announce ? customer.email : null,
                days: usualDays,
                isEnclosed: true,
              }),
            ),
          ),
        ),
        (link) => Linked.make({ link }),
      ),
  });
});

/** What comes of it if the money comes. A link changes nothing before somebody pays with it. */
export const foresee = Effect.fn("Collections.foresee")(function* (id: InvoiceId, collection: Collection) {
  const customerId = yield* Payables.ownerOf(id);
  return yield* Collection.match(collection, {
    Kept: ({ amount, payMethodId }) =>
      Transactions.foreseen(customerId, [id], Payments.receive(id, payMethodId, amount)),
    Credit: ({ amount }) => Transactions.foreseen(customerId, [id], Billing.useCredit(id, amount)),
    Link: () => Effect.succeed(Array.empty<Consequences[number]>()),
  });
});
