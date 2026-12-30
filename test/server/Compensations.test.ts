/** Credit for those whom an issue has hit, each once and by what their services cost. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Struct } from "effect";

import type { CompensationInput } from "#domain/Compensations";
import type { CustomerId, NetworkIssueId, ServerId } from "#domain/Ids";
import type { IssueUpdateInput } from "#domain/NetworkIssues";
import { Rate, Share } from "#domain/Rate";
import * as Compensations from "#server/Compensations";
import { Database } from "#server/database/Database";
import * as Network from "#server/Network";
import { inquiry, known, operation } from "#server/Operation";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const onlyServer = Effect.flatMap(Database, ({ read }) => known(read.query.servers.findFirst()));

const update: IssueUpdateInput = {
  status: "investigating",
  body: { en: "We look for the cause." },
  endsAt: null,
  nextAt: null,
  isMailed: false,
};

const addIssue = (serverId: ServerId | null, first: IssueUpdateInput | null = update) =>
  Effect.gen(function* () {
    const title = { en: "Websites are down" };
    const startsAt = yield* DateTime.now;
    return yield* operation(
      Network.addIssue({
        title,
        kind: "outage",
        serverId,
        parts: ["web"],
        priority: "high",
        startsAt,
        assigneeId: null,
        update: first,
      }),
    );
  });

const tenth = Share.make(10_000);
const input: CompensationInput = { share: tenth, note: "Outage of the websites", isMailed: true };
const give = (id: NetworkIssueId) => operation(Compensations.give(id, input));

layer(World.layer, { buildPerTest: true })("Credit after an issue", (test) => {
  test.effect("is a share of what each pays for a month there, and is given once", () =>
    Effect.gen(function* () {
      const { id: serverId } = yield* onlyServer;
      const monthly = yield* World.addProduct({ prices: { monthly: 1000 } });
      const yearly = yield* World.addProduct({ prices: { annually: 10_000 } });
      const elsewhere = yield* World.addProduct({
        prices: { monthly: 5000 },
        values: { module: null, needsNothing: true },
      });
      const group = yield* World.addGroup("Friends", { discount: Rate.make(50_000) });
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob", { groupId: group.id });
      const eve = yield* World.addCustomer("Eve");
      yield* World.running(ada.id, monthly);
      yield* World.running(ada.id, yearly, {}, "annually");
      yield* World.running(bob.id, monthly);
      // It is on no server.
      yield* World.running(eve.id, elsewhere);
      const before = yield* Effect.forEach([ada, bob, eve], ({ id }) => World.creditOf(id));

      const id = yield* addIssue(serverId);
      const { count, customers, totals } = yield* inquiry(Compensations.outlook(id, tenth));
      // A tenth of 10.00 and of 100.00 in a year, and of half of 10.00 for whoever pays half.
      assert.deepStrictEqual(
        Array.map(customers, ({ amount, name, services }) => [name, services, amount.amount]),
        [
          ["Ada", 2, 183],
          ["Bob", 1, 50],
        ],
      );
      assert.strictEqual(count, 2);
      assert.deepStrictEqual(Array.map(totals, Struct.get("amount")), [233]);

      const root = yield* Desk.addAdmin("Root");
      yield* give(id).pipe(Desk.asAdmin(root));
      const seen = (admin = root) =>
        Effect.map(inquiry(Network.issueRecord(id)).pipe(Desk.asAdmin(admin)), Struct.get("compensation"));
      World.isWith((yield* seen()) ?? {}, { customers: 2, given: 0, author: "Root", share: tenth });
      yield* World.work;
      World.isWith((yield* seen()) ?? {}, { customers: 2, given: 2 });
      const after = yield* Effect.forEach([ada, bob, eve], ({ id: customer }) => World.creditOf(customer));
      assert.deepStrictEqual(
        Array.zipWith(after, before, (now, then) => now - then),
        [183, 50, 0],
      );
      // The job may come again, and staff may press twice.
      yield* Compensations.pay({ issueId: id, customerId: ada.id });
      // Each reads what is theirs, and nobody else that there was anything.
      const readBy = (customerId: CustomerId, seesMoney = true) =>
        Effect.map(
          inquiry(Network.issue(id, { language: "en", customer: { id: customerId, seesServices: true, seesMoney } })),
          ({ compensation }) => compensation?.amount.amount ?? null,
        );
      assert.deepStrictEqual(
        yield* Effect.all([readBy(ada.id), readBy(ada.id, false), readBy(bob.id), readBy(eve.id)]),
        [183, null, 50, null],
      );
      assert.strictEqual(yield* World.creditOf(ada.id), after[0]);
      assert.strictEqual(yield* Desk.answerOf(give(id)), "issue_compensated");
      // What customers pay is not for everybody who writes about the network.
      assert.isNull(yield* seen(yield* Desk.addColleague("Writer", ["content"])));
    }),
  );

  test.effect("is not given where nobody was hit, or nobody knows of the issue", () =>
    Effect.gen(function* () {
      const { id: serverId } = yield* onlyServer;
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id: customer } = yield* World.addCustomer();
      yield* World.running(customer, product);
      assert.strictEqual(yield* Desk.answerOf(give(yield* addIssue(null))), "issue_hits_nobody");
      const draft = yield* addIssue(serverId, null);
      assert.strictEqual(yield* Desk.answerOf(give(draft)), "issue_hits_nobody");
      yield* operation(Network.tell(draft, update));
      yield* give(draft);
    }),
  );
});
