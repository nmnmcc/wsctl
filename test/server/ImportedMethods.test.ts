/** That customers who come from another system can be charged as they were there. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Ref, Schema, Struct } from "effect";

import { Email } from "#domain/Text";
import { Database } from "#server/database/Database";
import * as Failures from "#server/Failures";
import type { Holder, KeptNames } from "#server/modules/Gateway";
import { refused } from "#server/modules/ModuleError";
import { known, operation } from "#server/Operation";
import * as PaymentTokens from "#server/security/PaymentTokens";

import { outcomes, problems, type Records, run, takingDebits } from "../support/imports.ts";
import * as World from "../support/world.ts";

const customer = {
  id: "7",
  email: Email.make("grace@navy.example"),
  name: "Grace Hopper",
  currency: "EUR",
  address1: "1 Harbour Road",
  city: "New York",
  country: "US",
};

const ken = { ...customer, id: "8", email: Email.make("ken@bell.example"), name: "Ken" };

const mandate = {
  id: "1",
  customer: "7",
  gateway: "sepadebit",
  reference: "OLD-7",
  holder: "Grace Hopper",
  number: "FR76 3000 6000 0112 3456 7890 189",
  signedOn: "2022-05-01",
  lastUsedOn: "2024-12-02",
};

const card = { id: "1", customer: "7", gateway: "stripe", token: "cus_1|pm_1" };

/** Stripe as it knows cards by their last name, and what it was asked. Of those that are gone it knows nothing. */
const asking = Effect.map(Ref.make(Array.empty<readonly [string, string]>()), (asked) => {
  const adopt = (holder: Holder, names: KeptNames) =>
    Effect.gen(function* () {
      const all = Redacted.value(names);
      yield* Ref.update(asked, Array.append([holder.email, Array.join(all, " ")] as const));
      const name = Array.lastNonEmpty(all);
      return name === "gone"
        ? yield* refused("There is no such card.", "closed")
        : { token: Redacted.make(name), label: `Card ${name}`, expires: null };
    });
  return { asked, having: World.stripeWith({ adopt }) };
});

/** How the payment methods of a customer are called, in the order in which they are charged. */
const labels = (email: Email) =>
  Database.use(({ read }) =>
    Effect.gen(function* () {
      const { id } = yield* known(read.query.customers.findFirst({ where: { email } }));
      const found = yield* read.query.payMethods.findMany({
        where: { customerId: id },
        orderBy: { position: "asc", id: "asc" },
      });
      return Array.map(found, Struct.get("label"));
    }),
  );

const records: Records = {
  customers: [customer, ken],
  methods: [card, { ...card, id: "2", token: "cus_1, pm_2" }, { ...card, id: "3", customer: "8", token: "cus_2 gone" }],
  mandates: [mandate],
};

layer(World.layer, { buildPerTest: true })("What customers have left to be charged with elsewhere", (it) => {
  it.effect("is asked of the payment provider once everything is there, and charged in the same order", () =>
    Effect.gen(function* () {
      yield* takingDebits;
      const { asked, having } = yield* asking;
      yield* having(
        Effect.gen(function* () {
          const report = yield* run(records);
          assert.deepStrictEqual(problems(report), []);
          assert.deepStrictEqual(yield* Ref.get(asked), []);
          assert.deepStrictEqual(yield* labels(customer.email), ["FR •••• 0189"]);
          yield* World.work;
          assert.deepStrictEqual(yield* Ref.get(asked), [
            [customer.email, "cus_1 pm_1"],
            [customer.email, "cus_1 pm_2"],
            [ken.email, "cus_2 gone"],
          ]);
          assert.deepStrictEqual(yield* labels(customer.email), ["Card pm_1", "Card pm_2", "FR •••• 0189"]);
          assert.deepStrictEqual(yield* labels(ken.email), []);
        }),
      );
      const [failure] = yield* World.failures;
      assert.deepInclude(failure, { task: "adopt" });
      assert.strictEqual(failure?.matter?._tag, "Customer");
    }),
  );

  it.effect("comes once, and can be asked for again if the provider did not know it", () =>
    Effect.gen(function* () {
      yield* takingDebits;
      const { asked, having } = yield* asking;
      yield* having(Effect.andThen(run(records), World.work));
      const again = yield* World.stripeWith({
        adopt: (_, names) =>
          Effect.succeed({
            token: Redacted.make(Array.join(Redacted.value(names), "|")),
            label: "Found",
            expires: null,
          }),
      })(
        Effect.gen(function* () {
          yield* operation(Failures.retryAll({}));
          yield* World.work;
          return yield* run(records);
        }),
      );
      assert.deepStrictEqual(yield* labels(ken.email), ["Found"]);
      assert.deepStrictEqual(
        Array.filter(again.entries, ({ outcome }) => outcome !== "known"),
        [],
      );
      assert.lengthOf(yield* Ref.get(asked), 3);
    }),
  );

  it.effect("is charged after what the account has here already", () =>
    Effect.gen(function* () {
      yield* takingDebits;
      const { having } = yield* asking;
      yield* having(
        Effect.gen(function* () {
          yield* run({ customers: [customer] });
          const { id } = yield* Database.use(({ read }) =>
            known(read.query.customers.findFirst({ where: { email: customer.email } })),
          );
          yield* World.addPayMethod(id);
          yield* run({ methods: [card], mandates: [mandate] });
          yield* World.work;
        }),
      );
      assert.deepStrictEqual(yield* labels(customer.email), ["4242", "Card pm_1", "FR •••• 0189"]);
    }),
  );

  it.effect("has the mandates that the bank knows, under which money is taken from then on", () =>
    Effect.gen(function* () {
      yield* takingDebits;
      yield* run({ customers: [customer], mandates: [mandate] });
      const { read } = yield* Database;
      const found = yield* known(read.query.mandates.findFirst());
      assert.deepInclude(found, { reference: "OLD-7", ending: "FR •••• 0189", ip: null, agreement: null });
      assert.strictEqual(found.creditor.identifier, "DE98ZZZ09999999999");
      assert.strictEqual(Redacted.value(yield* PaymentTokens.open(found.number)), "FR7630006000011234567890189");
      const method = yield* known(read.query.payMethods.findFirst());
      assert.strictEqual(Redacted.value(yield* PaymentTokens.open(method.token)), found.id);
    }),
  );

  it.effect("is refused where nobody could be charged with it, without telling its number", () =>
    Effect.gen(function* () {
      yield* takingDebits;
      yield* run({ customers: [customer], mandates: [mandate] });
      const wrong = { ...mandate, reference: "NEW" };
      const report = yield* World.stripeWith({})(
        run(
          {
            methods: [
              card,
              { ...card, id: "2", gateway: "nobody" },
              { ...card, id: "3", gateway: "gocardless" },
              { ...card, id: "4", gateway: "sepadebit" },
              { ...card, id: "5", customer: "9", token: "" },
            ],
            mandates: [
              { ...mandate, id: "2" },
              wrong,
              { ...wrong, id: "4", gateway: "stripe" },
              { ...wrong, id: "5", reference: "SWISS", number: "CH93 0076 2011 6238 5295 7" },
              { ...wrong, id: "6", reference: "Nº 6", number: "FR76 3000 6000 0112 3456 7890 188" },
            ],
          },
          { isTrial: true, isPartial: false },
        ),
      );
      assert.deepStrictEqual(problems(report), [
        ["methods:2 gateway", "NotKept"],
        ["methods:3 gateway", "Unassigned"],
        ["methods:4 gateway", "Rule"],
        ["methods:5 gateway", "NotKept"],
        ["methods:6 token", "Field"],
        ["mandates:2 reference", "Taken"],
        ["mandates:4 gateway", "NotKept"],
        ["mandates:4 reference", "Twice"],
        ["mandates:5 address1", "Field"],
        ["mandates:6 number", "Field"],
        ["mandates:6 reference", "Field"],
      ]);
      assert.notInclude(yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(report), "3000 6000");
      assert.deepInclude(outcomes(report), { "mandates 1": "changed" });
    }),
  );
});
