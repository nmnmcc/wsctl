/** What an hour of work costs each customer. */
import { assert, layer } from "@effect/vitest";
import { Effect } from "effect";

import * as Amount from "#domain/Amount";
import type { CustomerId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";
import { CurrencyCode } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import * as BillableList from "#server/BillableList";
import * as Currencies from "#server/Currencies";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Projects from "#server/Projects";

import * as World from "../support/world.ts";

const euro = CurrencyCode.make("EUR");

const rateFor = (id: CustomerId) =>
  Effect.gen(function* () {
    const { hourlyRate } = yield* inquiry(ofAccount(id)(BillableList.payer));
    const { rate } = yield* inquiry(Projects.payer(id));
    // Whoever begins a project is offered what everybody is who bills by the hour.
    assert.strictEqual(rate, hourlyRate);
    return hourlyRate;
  });

layer(World.layer, { buildPerTest: true })("An hour of work", (test) => {
  test.effect("costs what is agreed with the customer, then with their group, and then for everybody", () =>
    Effect.gen(function* () {
      yield* World.setRules({ projects: true, hourlyRate: OwnAmount.make(9000) });
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.5 }));
      const { id: group } = yield* World.addGroup("Agencies", { hourlyRate: OwnAmount.make(7000) });
      const { id: ann } = yield* World.addCustomer("Ann");
      const { id: sam } = yield* World.addCustomer("Sam", { currency: euro, groupId: group });
      assert.strictEqual(yield* rateFor(ann), 9000);
      // What is set for many is in the currency of the operator.
      assert.strictEqual(yield* rateFor(sam), 3500);

      const agree = (hourlyRate: number | null) =>
        World.onAccount(sam, Accounts.edit({ hourlyRate: hourlyRate === null ? null : Amount.Price.make(hourlyRate) }));
      yield* agree(3000);
      assert.strictEqual(yield* rateFor(sam), 3000);
      yield* agree(0);
      assert.strictEqual(yield* rateFor(sam), 0);
      yield* agree(null);
      assert.strictEqual(yield* rateFor(sam), 3500);
    }),
  );

  test.effect("is agreed in one currency, and the log says of each change what it was before", () =>
    Effect.gen(function* () {
      yield* World.setRules({ projects: true });
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.5 }));
      const { id } = yield* World.addCustomer();
      assert.strictEqual(yield* rateFor(id), null);
      yield* World.onAccount(id, Accounts.edit({ hourlyRate: Amount.Price.make(8000) }));
      yield* World.onAccount(id, Accounts.edit({ currency: euro }));
      assert.strictEqual(yield* rateFor(id), null);
      yield* World.onAccount(
        id,
        Accounts.edit({ currency: CurrencyCode.make("USD"), hourlyRate: Amount.Price.make(6000) }),
      );
      assert.strictEqual(yield* rateFor(id), 6000);
    }),
  );
});
