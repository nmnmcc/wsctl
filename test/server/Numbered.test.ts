import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Filing from "#server/Filing";
import * as Numbered from "#server/Numbered";
import { asked, first, inquiry, operation } from "#server/Operation";
import * as Staff from "#server/Staff";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

layer(World.layer, { buildPerTest: true })("What has a number", (test) => {
  test.effect("is found by it, and with none that fits one hears which the newest has", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const { id: newer } = yield* World.addCustomer("Grace Hopper");
      const { read } = yield* Database;
      const [oldest, latest] = yield* Effect.forEach([id, newer], (one) =>
        asked(first(read.select().from(tables.customers).where(eq(tables.customers.id, one)))),
      );
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const find = (number: string) => inquiry(Numbered.find("Customer", number)).pipe(ada);
      assert.deepStrictEqual(yield* find(`${oldest?.number}`), { id, latest: `${latest?.number}` });
      assert.deepStrictEqual(yield* find("7"), { id: null, latest: `${latest?.number}` });
      assert.deepStrictEqual(yield* find("' or true"), { id: null, latest: `${latest?.number}` });
      assert.deepStrictEqual(yield* inquiry(Numbered.find("Order", "7")).pipe(ada), { id: null, latest: null });
    }),
  );

  test.effect("keeps the number of a ticket that has become a part of another one", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const desk = yield* Desk.addDepartment("Support");
      const into = yield* Desk.open(id, desk);
      const former = yield* Desk.open(id, desk);
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada", [desk]));
      yield* operation(Filing.merge({ into: into.id, tickets: [into.id, former.id] })).pipe(ada);
      assert.deepStrictEqual(yield* inquiry(Numbered.find("Ticket", former.number)).pipe(ada), {
        id: into.id,
        latest: into.number,
      });
    }),
  );

  test.effect("is not there for whoever may not see it, and neither is the number of the newest", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const desk = yield* Desk.addDepartment("Support");
      const hidden = yield* Desk.addDepartment("Accounting");
      const { number } = yield* Desk.open(id, hidden);
      // The first one may do everything.
      yield* Desk.addAdmin("Ada");
      const roleId = yield* operation(Staff.addRole({ name: "Support", permissions: ["support"], leavesOut: [] }));
      const grace = Desk.asAdmin(yield* Desk.addAdmin("Grace", [desk], { roleId }));
      const nothing = { id: null, latest: null };
      assert.deepStrictEqual(yield* inquiry(Numbered.find("Ticket", number)).pipe(grace), nothing);
      assert.deepStrictEqual(yield* inquiry(Numbered.find("Customer", "1001")).pipe(grace), nothing);
    }),
  );
});
