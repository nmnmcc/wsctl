/**
 * Leaving a payment provider: whom it concerns, and what is paid through which other one from then on. What was paid
 * through it stays as it is, and can still be paid back.
 */
import { and, asc, count, eq, inArray, notExists, type SQL } from "drizzle-orm";
import { alias, type PgTable } from "drizzle-orm/pg-core";
import { Array, Effect, Record, Struct } from "effect";

import type { GatewayName } from "#domain/Modules";
import type { GatewayReplacement, GatewayUse } from "#domain/Payments";
import { OpenCustomerStatus, OpenDomainStatus, OpenServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import { customers, domains, invoices, payMethods, services } from "./database/schema/index.ts";
import { mailCustomer } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import { audit, lockAccounts } from "./Operation.ts";
import * as Payments from "./Payments.ts";

/** What is still to be paid through a provider, and whoever likes to pay through it. */
const through = (gateway: GatewayName) => ({
  customers: and(eq(customers.gateway, gateway), inArray(customers.status, [...OpenCustomerStatus.literals])),
  services: and(eq(services.gateway, gateway), inArray(services.status, [...OpenServiceStatus.literals])),
  domains: and(eq(domains.gateway, gateway), inArray(domains.status, [...OpenDomainStatus.literals])),
  invoices: and(eq(invoices.gateway, gateway), inArray(invoices.status, ["draft", "unpaid"])),
});

/** The other providers that keep payment methods and charge them by themselves. */
const othersThatKeep = (gateway: GatewayName) =>
  Effect.map(
    Payments.renewers,
    Array.filter((name) => name !== gateway),
  );

const other = alias(payMethods, "other");

/** Finds inside an operation what it has changed itself, or outside one what is there. */
type Reader = Pick<Database["Service"]["read"], "select">;

/** What customers have left at a provider, in their order, unless they have left something at one of the others. */
const keptOnlyAt = (reader: Reader, gateway: GatewayName, others: ReadonlyArray<GatewayName>) =>
  reader
    .select({ customerId: payMethods.customerId, id: payMethods.id })
    .from(payMethods)
    .innerJoin(customers, eq(customers.id, payMethods.customerId))
    .where(
      and(
        eq(payMethods.gateway, gateway),
        inArray(customers.status, [...OpenCustomerStatus.literals]),
        notExists(
          reader
            .select({ id: other.id })
            .from(other)
            .where(and(eq(other.customerId, payMethods.customerId), inArray(other.gateway, [...others]))),
        ),
      ),
    )
    .orderBy(asc(payMethods.customerId), asc(payMethods.position), asc(payMethods.id));

/** What is paid through a provider, and who has left a payment method there. */
export const use = Effect.fn("GatewayReplacement.use")(function* (gateway: GatewayName) {
  const { read } = yield* Database;
  const where = through(gateway);
  const numberOf = (table: PgTable, condition: SQL | undefined) =>
    Effect.map(read.select({ of: count() }).from(table).where(condition), ([found]) => found?.of ?? 0);
  const people = (others: ReadonlyArray<GatewayName>) =>
    Effect.map(
      keptOnlyAt(read, gateway, others),
      (kept) => Array.dedupe(Array.map(kept, Struct.get("customerId"))).length,
    );
  const others = yield* othersThatKeep(gateway);
  return {
    services: yield* numberOf(services, where.services),
    domains: yield* numberOf(domains, where.domains),
    invoices: yield* numberOf(invoices, where.invoices),
    customers: yield* numberOf(customers, where.customers),
    keeping: yield* people([]),
    alone: Array.isReadonlyArrayNonEmpty(others) ? yield* people(others) : null,
  } satisfies GatewayUse;
});

/**
 * Switches a provider off, and has what is still to be paid through it paid through another one, or as each customer
 * likes. Whoever has left a payment method nowhere else is asked for another one if that is wanted.
 */
export const replace = Effect.fn("GatewayReplacement.replace")(function* (
  gateway: GatewayName,
  { asks, by }: GatewayReplacement,
) {
  const offered = yield* Payments.available;
  if (by !== null && (by === gateway || !Array.contains(offered, by))) return yield* Ledger.refuse("gateway_disabled");
  const others = yield* othersThatKeep(gateway);
  if (asks && Array.isReadonlyArrayEmpty(others)) return yield* Ledger.refuse("gateway_disabled");
  return yield* Modules.switchOff(
    "gateway",
    gateway,
    Effect.gen(function* () {
      const writer = yield* Writer;
      const where = through(gateway);
      const concerned = [
        ...(yield* writer.select({ id: customers.id }).from(customers).where(where.customers)),
        ...(yield* writer.select({ id: services.customerId }).from(services).where(where.services)),
        ...(yield* writer.select({ id: domains.customerId }).from(domains).where(where.domains)),
        ...(yield* writer.select({ id: invoices.customerId }).from(invoices).where(where.invoices)),
      ];
      const locked = yield* lockAccounts(Array.dedupe(Array.map(concerned, Struct.get("id"))));
      yield* writer.update(customers).set({ gateway: by }).where(where.customers);
      // What was chosen of a customer's payment methods was one that is kept there.
      yield* writer.update(services).set({ gateway: by, payMethodId: null }).where(where.services);
      yield* writer.update(domains).set({ gateway: by }).where(where.domains);
      yield* writer.update(invoices).set({ gateway: by, payMethodId: null }).where(where.invoices);
      yield* Effect.forEach(
        locked,
        ({ id }) => audit({ _tag: "GatewayReplaced", former: gateway, gateway: by ?? "" }, id),
        { discard: true },
      );
      if (!asks) return;
      const asked = Array.groupBy(yield* keptOnlyAt(writer, gateway, others), Struct.get("customerId"));
      yield* Effect.forEach(
        Record.values(asked),
        (kept) =>
          mailCustomer(kept[0].customerId, {
            _tag: "PayMethodWanted",
            payMethods: Array.map(kept, Struct.get("id")),
          }),
        { discard: true },
      );
    }),
  );
});
