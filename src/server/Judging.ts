/** What staff want to know of an order before they accept it: who ordered it, how it was paid, and what the internet says of its names. */
import { and, desc, eq, gt } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Predicate, Struct } from "effect";

import * as Amount from "#domain/Amount";
import type { OrderId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { NameInOrder, OrderChecks } from "#domain/Orders";

import { beyond } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Hosted from "./Hosted.ts";
import * as Ledger from "./Ledger.ts";
import { asked, inquiry, known } from "./Operation.ts";
import * as OrderFindings from "./OrderFindings.ts";
import * as Payments from "./Payments.ts";
import { disputeAmong, ofDispute, ofInvoice } from "./Reference.ts";
import * as Registration from "./Registration.ts";
import { permitted } from "./Staff.ts";

/** What has to be known of an order to judge it. */
interface Judged extends OrderFindings.Ordered {
  readonly customer: OrderFindings.Ordered["customer"] & { readonly money: Currency };
}

/** So much is shown of what is alike. More of it says nothing more. */
const most = 10;

/** What the customer owes besides the order, beginning with what is due first. */
const owedBy = Effect.fnUntraced(function* ({ customer, invoice }: Judged) {
  const { read } = yield* Database;
  const found = yield* read.query.invoices.findMany({
    ...ofInvoice,
    columns: { ...ofInvoice.columns, credit: true, paid: true, payable: true },
    where: { customerId: customer.id, status: "unpaid", ...(invoice === null ? {} : { id: { ne: invoice.id } }) },
    orderBy: { dueOn: "asc", id: "asc" },
    limit: most,
  });
  return Array.map(found, ({ credit, paid, payable, ...own }) => ({
    invoice: own,
    balance: { amount: Ledger.balanceOf({ credit, paid, payable }), currency: customer.money },
  }));
});

/** What a service has said of an order, if one was asked. */
const assessmentOf = Effect.fnUntraced(function* (orderId: OrderId) {
  const { read } = yield* Database;
  const found = yield* read.query.orderAssessments.findFirst({ where: { orderId } });
  if (found === undefined) return null;
  const { answeredAt, finding, module: by, state } = found;
  return { by, state, answer: finding === null || answeredAt === null ? null : { ...finding, answeredAt } };
});

/** What there is to know of an order and its customer. Each may be a reason to look closer, and none is one to refuse it. */
export const checksOf = Effect.fn("Judging.checksOf")(function* (order: Judged) {
  return {
    ...(yield* OrderFindings.of(order)),
    assessment: yield* assessmentOf(order.id),
    ...((yield* permitted)("billing") ? { owed: yield* owedBy(order) } : {}),
  } satisfies OrderChecks;
});

/** What was paid for an order, and how much of that can go back to where it came from. */
export const paymentOf = Effect.fn("Judging.paymentOf")(function* ({ customer, invoice }: Judged) {
  if (invoice?.status !== "paid") return null;
  const { read } = yield* Database;
  const { paidOn, ...held } = yield* known(
    read.query.invoices.findFirst({
      where: { id: invoice.id },
      columns: { credit: true, paid: true, paidOn: true },
    }),
  );
  const amount = Ledger.heldBy(held);
  if (amount <= 0 || paidOn === null) return null;
  const { allocations, transactions } = tables;
  const disputes = yield* read.query.disputes.findMany({
    ...ofDispute,
    where: { ...ofDispute.where, payment: { allocations: { invoiceId: invoice.id } } },
  });
  const [last] = yield* read
    .select({ gateway: transactions.gateway, method: transactions.method })
    .from(allocations)
    .innerJoin(transactions, eq(transactions.id, allocations.transactionId))
    .where(and(eq(allocations.invoiceId, invoice.id), gt(allocations.amount, Amount.zero)))
    .orderBy(desc(transactions.id))
    .limit(1);
  // A provider whose settings are wrong pays nothing back, and the order is worth a look all the same.
  const parts = yield* Payments.returnable(invoice, amount).pipe(
    Effect.catchTag("ModuleError", () => Effect.succeed([])),
  );
  return {
    amount: { amount, currency: customer.money },
    paidOn,
    paidBy: last ?? null,
    returnable: { amount: Amount.sumAll(Array.map(parts, Struct.get("amount"))), currency: customer.money },
    dispute: disputeAmong(disputes, customer.money),
  };
});

/** Asks a few at a time, as name servers and registries limit how often they are asked. */
const politely = { concurrency: 8 };

/** What registries and name servers say now of the names in an order. */
export const namesIn = Effect.fn("Judging.namesIn")(function* (id: OrderId) {
  const { read } = yield* Database;
  const { domains, services } = yield* inquiry(
    asked(
      read.query.orders.findFirst({
        where: { id },
        columns: { id: true },
        with: { services: { columns: { domain: true } }, domains: { columns: { name: true, status: true } } },
      }),
    ),
  );
  yield* beyond;
  const servers = yield* Effect.orDie(read.query.servers.findMany({ columns: { hostname: true, ip: true } }));
  const here = yield* Effect.forEach(
    servers,
    ({ hostname, ip }) =>
      ip === ""
        ? Effect.map(
            Hosted.addressesOf(hostname),
            Option.getOrElse(() => []),
          )
        : Effect.succeed([ip]),
    politely,
  );
  const wanted = Array.map(
    Array.filter(domains, ({ status }) => status === "pending"),
    Struct.get("name"),
  );
  const states = HashMap.fromIterable(
    Array.map(yield* Registration.stateOf(wanted), ({ name, status }) => [name, status] as const),
  );
  const names = Array.dedupe([
    ...Array.map(domains, Struct.get("name")),
    ...Array.filter(Array.map(services, Struct.get("domain")), Predicate.isNotNull),
  ]);
  return yield* Effect.forEach(
    names,
    (name) =>
      Effect.map(Hosted.addressesOf(name), (found): NameInOrder => ({
        name,
        registry: Option.getOrNull(HashMap.get(states, name)),
        leading: Hosted.leadingOf(found, Array.flatten(here)),
      })),
    politely,
  );
});
