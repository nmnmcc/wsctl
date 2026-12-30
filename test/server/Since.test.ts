/** What a program is told that asks from time to time what has changed. */
import { assert, layer } from "@effect/vitest";
import { sql } from "drizzle-orm";
import { Array, DateTime, Effect, Struct } from "effect";

import { Amount } from "#domain/Amount";
import type { OfLate } from "#domain/Since";
import * as Accounts from "#server/Accounts";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DomainList from "#server/DomainList";
import * as Domains from "#server/Domains";
import * as InvoiceList from "#server/InvoiceList";
import * as Invoices from "#server/Invoices";
import { inquiry, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as ServiceList from "#server/ServiceList";
import * as Transactions from "#server/Transactions";

import * as World from "../support/world.ts";

/** Now, as the database has it, once everything before is some milliseconds ago. */
const moment = Database.use(({ read }) =>
  Effect.flatMap(
    read.select({ at: sql<string>`pg_sleep(0.005)::text || clock_timestamp()::text` }).from(sql`(select 1) as one`),
    ([row]) => Effect.fromOption(DateTime.make(row?.at ?? "")),
  ),
);

const idsOf = Array.map(Struct.get<{ readonly id: string }, "id">("id"));

/** The IDs of what each list has. */
const since = (asked: OfLate) =>
  inquiry(
    Effect.all({
      customers: Effect.map(Accounts.list(asked), ({ entries }) => idsOf(entries)),
      invoices: Effect.map(InvoiceList.list(asked), ({ entries }) => idsOf(entries)),
      transactions: Effect.map(Transactions.list(asked), ({ entries }) => idsOf(entries)),
      services: Effect.map(ServiceList.list(asked), ({ entries }) => idsOf(entries)),
      domains: Effect.map(DomainList.list(asked), ({ entries }) => idsOf(entries)),
    }),
  );

const nothing = { customers: [], invoices: [], transactions: [], services: [], domains: [] };

layer(World.layer, { buildPerTest: true })("What has changed since a moment", (test) => {
  test.effect("is what is new, and what the log says something of", () =>
    Effect.gen(function* () {
      const { customer: kim, domain } = yield* World.holding();
      const ada = yield* World.addCustomer("Ada");
      const service = yield* World.running(ada.id, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const all = yield* since({});

      const quiet = yield* moment;
      assert.deepStrictEqual(yield* since({ changedSince: quiet }), nothing);

      yield* Provisioning.work({ id: service.id, customerId: ada.id }, World.suspending("Port scans"));
      assert.deepStrictEqual(yield* since({ changedSince: quiet }), {
        ...nothing,
        customers: [ada.id],
        services: [service.id],
      });

      const later = yield* moment;
      const lines = [
        { kind: "manual", description: "Work", amount: Amount.make(500), taxable: false, taxClassId: null },
      ] as const;
      const invoice = yield* World.onAccount(kim.id, Invoices.raise({ lines, due: World.begin }));
      const written = yield* moment;
      yield* World.pay(invoice, "work");
      const { transactions, ...paid } = yield* since({ changedSince: written });
      assert.deepStrictEqual(paid, {
        ...Struct.omit(nothing, ["transactions"]),
        customers: [kim.id],
        invoices: [invoice.id],
      });
      assert.lengthOf(transactions, 1);
      assert.deepStrictEqual((yield* since({ changedSince: later })).invoices, [invoice.id]);

      const before = yield* moment;
      yield* World.onAccount(kim.id, Domains.setAutoRenew(domain.id, false));
      assert.deepStrictEqual(yield* since({ changedSince: before }), {
        ...nothing,
        customers: [kim.id],
        domains: [domain.id],
      });

      // Nobody knows any more what happened before the log begins.
      yield* operation(
        Writer.use((writer) => writer.delete(tables.activities).where(sql`${tables.activities.createdAt} < now()`)),
      );
      assert.sameMembers((yield* since({ changedSince: quiet })).services, all.services);
    }),
  );
});
