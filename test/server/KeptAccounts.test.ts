/**
 * What becomes of the account of a website that has ended: for how long it is kept, stopped, who can have it back, and
 * for whom it stays.
 */
import { assert, layer } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Array, Effect, Exit, HashMap, Option, Ref, Schema, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { ServiceId } from "#domain/Ids";
import { NewService, ServiceEdit } from "#domain/Services";
import { HostName } from "#domain/Text";
import { OpenServiceStatus } from "#domain/Vocabulary";
import * as Comparison from "#server/Comparison";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Endings from "#server/Endings";
import * as Entering from "#server/Entering";
import * as Erasure from "#server/Erasure";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as OwnServices from "#server/OwnServices";
import * as PanelPackages from "#server/PanelPackages";
import * as Provisioning from "#server/Provisioning";
import * as Servers from "#server/Servers";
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

/** Has staff end a service on a day and say for how long what is in it stays. */
const decide = ({ customerId, id }: Provisioning.Subject, keptFor: number, endsOn: string) =>
  Effect.andThen(
    World.onAccount(
      customerId,
      Endings.decide(id, {
        endsOn: CalendarDate.make(endsOn),
        cause: "wish",
        reason: "",
        isRefunded: false,
        isMailed: true,
        keptFor,
        stopDomain: false,
      }),
    ),
    World.work,
  );

/** What the panel has of a service: nothing, or whether it is stopped. */
const atPanel = Effect.fnUntraced(function* (id: ServiceId) {
  const { username } = yield* World.serviceNow(id);
  const accounts = yield* World.Outside.use(({ accounts: all }) => Ref.get(all));
  return Option.getOrNull(Option.map(HashMap.get(accounts, username), ({ isSuspended }) => isSuspended));
});

/** Changes the record of a service as staff do in its form, where everything else stays as it is. */
const edit = Effect.fnUntraced(function* ({ customerId, id }: Provisioning.Subject, values: Partial<ServiceEdit>) {
  const { first, ...view } = yield* inquiry(Services.staffView(id));
  const now = Struct.pick(view, Struct.keys(Struct.omit(ServiceEdit.fields, ["password", "billing", "firstAmount"])));
  yield* World.onAccount(customerId, Services.edit(id, { ...now, firstAmount: first.amount, ...values }));
});

/** Another service like one, which staff enter for an account that is at the panel already. */
const entered = Effect.fnUntraced(function* ({ customerId, id: like }: Provisioning.Subject, username: string) {
  const { domain, productId, serverId } = yield* World.serviceNow(like);
  assert(productId !== null && domain !== null);
  const account: World.PanelAccount = {
    domain,
    package: "starter",
    quantity: 1,
    options: {},
    password: "",
    isSuspended: false,
    links: [],
  };
  yield* World.Outside.use(({ accounts }) => Ref.update(accounts, HashMap.set(username, account)));
  const values = yield* Schema.decodeEffect(NewService)({
    item: { _tag: "Product", productId },
    quantity: 1,
    serverId,
    status: "active",
    domain,
    username,
    ip: "",
    billing: {
      _tag: "Recurring",
      cycle: "monthly",
      amount: 1000,
      nextDue: "2025-06-15",
      guaranteedUntil: null,
      completesOn: null,
    },
    firstAmount: 0,
    endsOn: null,
    overdueExempt: false,
    spareUntil: null,
    subscription: "",
    gateway: null,
    notes: "",
    parentId: null,
    choices: [],
    registeredOn: "2025-01-15",
    isInvoiced: false,
  });
  return { customerId, id: yield* World.onAccount(customerId, Entering.enterService(values)) };
});

const end = (service: Provisioning.Subject) => answerOf(Provisioning.terminate(service, "asked"));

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

  test.effect("stays for as long as staff say of this one, whatever the rules say", () =>
    Effect.gen(function* () {
      const gone = yield* kept;
      yield* decide(gone, 0, "2025-01-15");
      World.isWith(yield* World.serviceNow(gone.id), { status: "cancelled", keptUntil: null });
      assert.isNull(yield* atPanel(gone.id));

      const [short, long] = [yield* kept, yield* kept];
      yield* World.setRules({ keepEndedFor: null });
      World.isWith(yield* inquiry(Services.staffView(long.id)), { keptFor: 0 });
      yield* decide(long, 14, "2025-01-20");
      World.isWith(yield* inquiry(Services.staffView(long.id)), { keptFor: 14 });
      const session = World.contactOf(long.customerId, ["services"]);
      World.isWith(yield* inquiry(ofAccount(long.customerId)(OwnServices.view(session, long.id))), {
        deletedOn: "2025-02-03",
      });
      yield* onDay("2025-01-20");
      World.isWith(yield* World.serviceNow(long.id), { status: "cancelled", keptUntil: "2025-02-03" });
      yield* decide(short, 5, "2025-01-20");
      World.isWith(yield* World.serviceNow(short.id), { status: "cancelled", keptUntil: "2025-01-25" });

      yield* onDay("2025-01-25");
      assert.isNull(yield* atPanel(short.id));
      assert.notInclude(yield* mails, "ServiceDeletedSoon");
      yield* onDay("2025-01-27");
      assert.include(yield* mails, "ServiceDeletedSoon");
      yield* onDay("2025-02-03");
      assert.isNull(yield* atPanel(long.id));
    }),
  );

  test.effect("is not deleted once staff have written down that it has not ended", () =>
    Effect.gen(function* () {
      yield* World.setRules({ keepEndedFor: 30 });
      const { id: customerId } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* Effect.forEach(OpenServiceStatus.literals, (status) =>
        Effect.gen(function* () {
          const { id } = yield* World.running(customerId, product);
          yield* cancel({ customerId, id });
          assert.isNotNull((yield* World.serviceNow(id)).keptUntil);
          yield* edit({ customerId, id }, { status });
          World.isWith(yield* World.serviceNow(id), { keptUntil: null, terminatedOn: null });
        }),
      );
      const services = yield* Database.use(({ read }) => read.query.services.findMany({ columns: { id: true } }));
      yield* onDay("2025-02-14");
      yield* onDay("2025-02-15");
      assert.lengthOf(services, OpenServiceStatus.literals.length);
      const left = yield* Effect.forEach(services, ({ id }) => atPanel(id));
      assert.notInclude(left, null);
    }),
  );

  test.effect("cannot be kept and go on at the same time", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      yield* cancel(service);
      const goesOn = operation(
        Writer.use((writer) =>
          writer.update(tables.services).set({ status: "active" }).where(eq(tables.services.id, service.id)),
        ),
      );
      assert.isTrue(Exit.isFailure(yield* Effect.exit(goesOn)));
    }),
  );

  test.effect("is found at its panel until then, so that neither its record nor its server is deleted", () =>
    Effect.gen(function* () {
      const first = yield* kept;
      const service = yield* entered(first, "brought");
      yield* Provisioning.terminate(first, "asked");
      const { serverId } = yield* World.serviceNow(service.id);
      assert(serverId !== null);
      yield* cancel(service);
      // No invoice names it that would have the record stay.
      const forget = World.onAccount(service.customerId, Services.remove(service.id));
      assert.strictEqual(yield* answerOf(forget), "account_has_data");
      assert.strictEqual(yield* answerOf(operation(Servers.remove(serverId))), "in_use");
      World.isWith(yield* World.serviceNow(service.id), { serverId });
      World.isWith(yield* inquiry(Servers.view(serverId)), { accounts: 1 });
      World.isWith(yield* Comparison.view(serverId), { stray: [], lost: [], different: [] });

      yield* onDay("2025-02-14");
      assert.isNull(yield* atPanel(service.id));
      yield* operation(Servers.remove(serverId));
      assert.strictEqual(yield* answerOf(forget), "done");
    }),
  );

  test.effect("leaves its account to another service that staff have entered for it", () =>
    Effect.gen(function* () {
      const service = yield* kept;
      yield* cancel(service);
      const { username } = yield* World.serviceNow(service.id);
      const { id } = yield* entered(service, username);
      yield* onDay("2025-02-14");
      assert.isNotNull(yield* atPanel(id));
      World.isWith(yield* World.serviceNow(service.id), { status: "cancelled", keptUntil: null });
      World.isWith(yield* World.serviceNow(id), { status: "active" });
      // Nobody else gets into what is kept of them.
      yield* cancel({ customerId: service.customerId, id });
      const other = yield* World.addCustomer("Grace Hopper");
      const elsewhere = entered({ customerId: other.id, id }, username);
      assert.strictEqual(yield* answerOf(elsewhere), "services_account_taken");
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

layer(World.layer, { buildPerTest: true })("An account that several services stand for", (test) => {
  test.effect("stays until the last of them has ended", () =>
    Effect.gen(function* () {
      const first = yield* kept;
      const { domain, username } = yield* World.serviceNow(first.id);
      const second = yield* entered(first, username);
      const session = World.contactOf(first.customerId, ["services"]);
      const seen = inquiry(ofAccount(first.customerId)(OwnServices.view(session, first.id)));
      const { sharedWith } = yield* inquiry(Services.staffView(first.id));
      assert(sharedWith !== null);
      World.isWith(sharedWith, { id: second.id, domain });
      World.isWith(yield* seen, { isShared: true });

      const before = Array.length(yield* mails);
      yield* cancel(first);
      // Neither stopped nor kept for some days, as somebody else needs it.
      assert.isFalse(yield* atPanel(first.id));
      World.isWith(yield* World.serviceNow(first.id), { status: "cancelled", keptUntil: null });
      World.isWith(yield* World.serviceNow(second.id), { status: "active" });
      World.isWith(yield* seen, { deletedOn: null });
      assert.include(Array.drop(yield* mails, before), "ServiceEnded");
      yield* onDay("2025-02-15");
      assert.isFalse(yield* atPanel(first.id));

      World.isWith(yield* inquiry(Services.staffView(second.id)), { sharedWith: null });
      yield* Provisioning.terminate(second, "asked");
      assert.isNull(yield* atPanel(second.id));
    }),
  );

  test.effect("does not stay for want of anybody if they end at the same time", () =>
    Effect.gen(function* () {
      const first = yield* kept;
      const second = yield* entered(first, (yield* World.serviceNow(first.id)).username);
      const answers = yield* Effect.all([end(first), end(second)], { concurrency: "unbounded" });
      assert.include(answers, "done");
      // One of them may have to wait for the other, as what the worker does would be tried again.
      if (answers[0] !== "done") assert.strictEqual(yield* end(first), "done");
      if (answers[1] !== "done") assert.strictEqual(yield* end(second), "done");
      assert.isNull(yield* atPanel(first.id));
    }),
  );

  test.effect("is one for each website where a customer is one user", () =>
    Effect.gen(function* () {
      const first = yield* kept;
      yield* World.atPanelOfOneUser(first.id);
      const { domain, username } = yield* World.serviceNow(first.id);
      const second = yield* entered(first, username);
      const shared = Effect.map(inquiry(Services.staffView(first.id)), ({ sharedWith }) => sharedWith?.id ?? null);
      assert.strictEqual(yield* shared, second.id);
      yield* edit(second, { domain: HostName.make(`other-${domain ?? ""}`) });
      assert.isNull(yield* shared);
    }),
  );
});
