/** Trials of the setup of a product, and what the log tells of the times that it was set up for customers. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Ref, Struct } from "effect";
import { TestClock } from "effect/testing";

import { HostName } from "#domain/Text";
import { refused } from "#server/modules/ModuleError";
import { inquiry, operation } from "#server/Operation";
import * as Templates from "#server/Templates";
import * as Trials from "#server/Trials";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

/** What the panel says to whatever it is asked. */
const troubledBy = (detail: string) =>
  World.Outside.use(({ trouble }) => Effect.flatMap(Effect.flip(refused(detail)), (error) => Ref.set(trouble, error)));
const untroubled = World.Outside.use(({ trouble }) => Ref.set(trouble, undefined));

const domain = HostName.make("trial.example");
const addPlan = World.addProduct({ prices: { monthly: 1000 } });

layer(World.layer, { buildPerTest: true })("A product that is tried", (test) => {
  test.effect("has an account for an hour, whose steps are told", () =>
    Effect.gen(function* () {
      const plan = yield* addPlan;
      const id = yield* Trials.run(plan, { domain, serverId: null });
      const trial = yield* inquiry(Trials.view(plan, id));
      World.isWith(trial, { domain, result: "passed", goneAt: null });
      assert.strictEqual(trial.server.name, "One");
      assert.strictEqual(trial.steps[0]?.step, "create");
      assert.isTrue(Array.every(trial.steps, ({ trouble }) => trouble === null));

      yield* TestClock.adjust("61 minutes");
      yield* Trials.orderEnds;
      yield* World.work;
      const ended = yield* inquiry(Trials.view(plan, id));
      assert.isNotNull(ended.goneAt);
      assert.strictEqual(ended.steps.at(-1)?.step, "terminate");
    }),
  );

  test.effect("sends whoever tries it what a customer would read", () =>
    Effect.gen(function* () {
      const ann = yield* Desk.addAdmin("Ann");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, values: { name: { en: "Large" } } });
      const trying = Trials.run(plan, { domain, serverId: null }).pipe(Desk.asAdmin(ann));
      const { username, steps } = yield* inquiry(Trials.view(plan, yield* trying));
      assert.strictEqual(steps.at(-1)?.step, "mail");
      const { letters } = yield* World.Outside;
      const [letter] = yield* Ref.get(letters);
      assert.include(letter?.text, username);
      assert.include(letter?.text, domain);
      assert.include(letter?.text, "Large");

      // Where customers get no such mail, there is nothing to read.
      yield* operation(Templates.change({ change: "off", messages: ["ServiceWelcome"] }));
      const second = yield* inquiry(Trials.view(plan, yield* trying));
      assert.notStrictEqual(second.steps.at(-1)?.step, "mail");
      assert.lengthOf(yield* Ref.get(letters), 1);
    }),
  );

  test.effect("says in the words of the server what was wrong, and leaves nothing there", () =>
    Effect.gen(function* () {
      const plan = yield* addPlan;
      yield* troubledBy("There is no such package.");
      const id = yield* Trials.run(plan, { domain, serverId: null });
      const [step] = (yield* inquiry(Trials.view(plan, id))).steps;
      World.isWith(step, { step: "create", trouble: "There is no such package." });
      yield* untroubled;
      yield* World.work;
      World.isWith(yield* inquiry(Trials.view(plan, id)), { result: "failed", endsAt: null });
    }),
  );

  test.effect("tells how it went to set it up for customers, the latest first", () =>
    Effect.gen(function* () {
      const plan = yield* addPlan;
      const other = yield* addPlan;
      const { id } = yield* World.addCustomer();
      const buy = (product: typeof plan) =>
        Effect.gen(function* () {
          const { invoice, order } = yield* World.order(id, { products: [World.cartProduct(product)] });
          yield* World.pay(invoice, `order-${order.number}`);
          yield* World.work;
        });
      yield* buy(plan);
      yield* buy(other);
      yield* troubledBy("The disk is full.");
      yield* buy(plan);
      yield* untroubled;
      yield* Trials.run(plan, { domain, serverId: null });
      const setups = yield* inquiry(Trials.setups(plan));
      assert.isTrue(setups[0]?.failed);
      assert.isFalse(setups.at(-1)?.failed);
      assert.lengthOf(Array.dedupe(Array.map(setups, Struct.get("serviceId"))), 2);
      assert.lengthOf(yield* inquiry(Trials.setups(other)), 1);
    }),
  );
});
