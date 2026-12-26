/** What becomes of a website once it has ended: for how long its account is kept, stopped, and who can have it back. */
import { assert, layer } from "@effect/vitest";
import { sql } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Ref } from "effect";

import type { ServiceId } from "#domain/Ids";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Endings from "#server/Endings";
import * as Erasure from "#server/Erasure";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as PanelPackages from "#server/PanelPackages";
import * as Provisioning from "#server/Provisioning";
import * as Services from "#server/Services";

import { answerOf } from "../support/desk.ts";
import * as World from "../support/world.ts";

const kept = Effect.gen(function* () {
  yield* World.setRules({ keepEndedFor: 30 });
  const { id: customerId } = yield* World.addCustomer();
  const { id } = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
  return { customerId, id };
});

/** Has its customer cancel a service at once. */
const cancel = ({ customerId, id }: Provisioning.Subject) =>
  Effect.andThen(
    World.onAccount(customerId, Endings.request(id, { kind: "immediate", reason: "", stopDomain: false })),
    World.work,
  );

/** What the panel has of a service: nothing, or whether it is stopped. */
const atPanel = Effect.fnUntraced(function* (id: ServiceId) {
  const { username } = yield* World.serviceNow(id);
  const accounts = yield* World.Outside.use(({ accounts: all }) => Ref.get(all));
  return Option.getOrNull(Option.map(HashMap.get(accounts, username), ({ isSuspended }) => isSuspended));
});

const daily = Effect.gen(function* () {
  assert.strictEqual(yield* World.dailyWork, 0);
  yield* World.work;
});
const onDay = (day: string) => Effect.andThen(World.setDay(day), daily);

const mails = World.Outside.use(({ mails: all }) =>
  Effect.map(
    Ref.get(all),
    Array.map(({ _tag }) => _tag),
  ),
);

layer(World.layer, { buildPerTest: true })("A website that has ended", (test) => {
  test.effect("is over for its customer at once, and deleted only days later", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      const { customerId, id } = service;
      const session = World.contactOf(customerId, ["services"]);
      const seen = inquiry(ofAccount(customerId)(OwnServices.view(session, id)));
      World.isWith(yield* seen, { keptFor: 30, deletedOn: null });
      yield* cancel(service);
      World.isWith(yield* seen, { keptUntil: "2025-02-14", deletedOn: "2025-02-14", outlook: null });
      const now = yield* World.serviceNow(service.id);
      World.isWith(now, { status: "cancelled", terminatedOn: "2025-01-15", keptUntil: "2025-02-14" });
      assert.isTrue(yield* atPanel(service.id));
      const told = yield* mails;
      assert.include(told, "ServiceEnded");

      yield* onDay("2025-02-06");
      assert.notInclude(yield* mails, "ServiceDeletedSoon");
      yield* onDay("2025-02-07");
      yield* onDay("2025-02-08");
      assert.lengthOf(
        Array.filter(yield* mails, (tag) => tag === "ServiceDeletedSoon"),
        1,
      );
      yield* onDay("2025-02-13");
      assert.isTrue(yield* atPanel(service.id));
      yield* onDay("2025-02-14");
      assert.isNull(yield* atPanel(service.id));
      World.isWith(yield* World.serviceNow(service.id), { status: "cancelled", keptUntil: null });
      // Nobody is billed for that time.
      const invoices = yield* Database.use(({ read }) =>
        read.query.invoices.findMany({ where: { customerId: service.customerId } }),
      );
      assert.lengthOf(invoices, 1);
    }),
  );

  test.effect("goes on if staff want that, or is deleted at once", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      yield* cancel(service);
      const { actions } = yield* inquiry(Services.staffView(service.id));
      assert.sameMembers([...actions], ["terminate", "unsuspend"]);
      yield* Provisioning.unsuspend(service, "any");
      World.isWith(yield* World.serviceNow(service.id), { status: "active", terminatedOn: null, keptUntil: null });
      assert.isFalse(yield* atPanel(service.id));

      yield* cancel(service);
      yield* Provisioning.terminate(service, "asked");
      assert.isNull(yield* atPanel(service.id));
      World.isWith(yield* World.serviceNow(service.id), { status: "cancelled", keptUntil: null });
      assert.strictEqual(yield* answerOf(Provisioning.unsuspend(service, "any")), "service_not_in_state");
    }),
  );

  test.effect("still takes its place at its server", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      const { serverId } = yield* World.serviceNow(service.id);
      const taken = Effect.gen(function* () {
        const { read } = yield* Database;
        return yield* PanelPackages.accountsAt(read, sql`${yield* Effect.fromNullishOr(serverId)}`);
      });
      assert.strictEqual(yield* taken, 1);
      yield* cancel(service);
      assert.strictEqual(yield* taken, 1);
      yield* Provisioning.terminate(service, "asked");
      assert.strictEqual(yield* taken, 0);
    }),
  );

  test.effect("is deleted with its last day where nothing is kept, and so is what is no website", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      yield* World.setRules({ keepEndedFor: null });
      yield* cancel(service);
      World.isWith(yield* World.serviceNow(service.id), { status: "cancelled", keptUntil: null });
      assert.isNull(yield* atPanel(service.id));

      yield* World.setRules({ keepEndedFor: 30 });
      const { id } = yield* World.runningMachine;
      // A machine costs the operator as much while it stands still.
      yield* operation(Writer.use((writer) => writer.update(tables.products).set({ kind: "server" })));
      const { customerId } = yield* World.serviceNow(id);
      yield* cancel({ customerId, id });
      World.isWith(yield* World.serviceNow(id), { status: "cancelled", keptUntil: null });
    }),
  );

  test.effect("is not forgotten with the account of its customer as long as it is kept", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      yield* cancel(service);
      const erase = World.onAccount(service.customerId, Erasure.erase(false));
      assert.strictEqual(yield* answerOf(erase), "account_has_data");
      yield* Provisioning.terminate(service, "asked");
      assert.strictEqual(yield* answerOf(erase), "done");
    }),
  );
});
