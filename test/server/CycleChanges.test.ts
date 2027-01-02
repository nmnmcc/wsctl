import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, String, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import { Consequence } from "#domain/Consequences";
import type { CycleChange } from "#domain/CycleChange";
import type { ServiceId } from "#domain/Ids";
import { CurrencyCode } from "#domain/Text";
import * as CycleChanges from "#server/CycleChanges";
import { inquiry, operation } from "#server/Operation";

import * as World from "../support/world.ts";

const prices = { monthly: 1000, annually: 10_000 } as const;

const yearly = (services: ReadonlyArray<ServiceId>, values: Partial<CycleChange> = {}): CycleChange => {
  const [first, ...others] = Array.map(services, (id) => ({ id, price: null }));
  return {
    cycle: "annually",
    startsOn: null,
    services: Option.getOrThrow(Option.map(Option.fromNullishOr(first), (one) => [one, ...others] as const)),
    isTold: false,
    ...values,
  };
};
const change = (wanted: CycleChange) => operation(CycleChanges.change(wanted));

/** What happens to money and mails, in short. */
const told = Effect.fnUntraced(function* (wanted: CycleChange) {
  const found = yield* CycleChanges.foresee(wanted);
  return Array.map(found, (one) =>
    Consequence.guards.Billing(one)
      ? `${one.day}: ${one.of.amount}`
      : Consequence.guards.Bill(one)
        ? `now: ${one.of.amount - one.credit.amount}`
        : Consequence.guards.Mails(one)
          ? `mail: ${Array.join(one.to ?? [`${one.count}`], " ")}`
          : one._tag,
  );
});

layer(World.layer, { buildPerTest: true })("Another billing cycle for several services", (test) => {
  test.effect("costs what the catalogue asks for or what staff say, from the next period of each", () =>
    Effect.gen(function* () {
      const { email, id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices });
      const first = yield* World.running(id, plan);
      const only = yield* World.running(id, yield* World.addProduct({ prices: { monthly: 300 } }));
      const once = yield* World.running(
        id,
        yield* World.addProduct({ prices: { onetime: 5000 }, values: { payType: "onetime" } }),
      );
      const all = [first.id, only.id, once.id] as const;

      const offers = yield* inquiry(CycleChanges.offers({ services: all, cycle: "annually" }));
      assert.deepStrictEqual(
        Array.map(offers, ({ cycle, listed, price }) => [cycle, price.amount, listed]),
        [
          ["monthly", 1000, 10_000],
          ["monthly", 300, null],
        ],
        "what is paid for once has no cycle, and what is not sold by the year has no price there",
      );
      World.isWith(offers[0] ?? {}, { begins: first.nextInvoice });

      // One that cannot be changed keeps the other as it is.
      const refused = yield* Effect.flip(change(yearly([first.id, only.id])));
      assert.deepInclude(refused, { rule: "cycle_not_offered" });
      World.isWith(yield* World.serviceNow(first.id), { cycle: "monthly", recurringAmount: 1000 });
      assert.deepInclude(yield* Effect.flip(change(yearly([once.id]))), { rule: "work_not_fitting" });

      const services = [
        { id: first.id, price: null },
        { id: only.id, price: World.dollars(2500).amount },
      ] as const;
      const wanted = yearly([first.id], { services, isTold: true });
      const foreseen = yield* told(wanted);
      assert.deepStrictEqual(foreseen, ["2025-02-01: 12500", `mail: ${email}`], "one invoice has both");
      World.isWith(yield* World.serviceNow(first.id), { cycle: "monthly" });

      yield* change(wanted);
      yield* World.work;
      World.isWith(yield* World.serviceNow(first.id), {
        ...Struct.pick(first, ["nextDue", "nextInvoice"]),
        cycle: "annually",
        recurringAmount: 10_000,
      });
      World.isWith(yield* World.serviceNow(only.id), { cycle: "annually", recurringAmount: 2500 });
      assert.strictEqual(yield* World.mailsOf("CyclesChanged"), 1, "one mail tells of all");
    }),
  );

  test.effect("begins on one day for all of them, and until then costs what it did", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const plan = yield* World.addProduct({ prices });
      const first = yield* World.running(id, plan);
      yield* World.liveThrough("2025-01-25");
      const later = yield* World.running(id, plan);
      const startsOn = CalendarDate.make("2025-02-25");
      assert.strictEqual(later.nextInvoice, startsOn);
      const wanted = yearly([first.id, later.id], { startsOn });
      const foreseen = yield* told(wanted);
      assert.include(foreseen, "2025-02-11: 20000", "one invoice has the first period of both");
      assert.lengthOf(Array.filter(foreseen, String.startsWith("now: ")), 1, "and another one the days until then");

      yield* change(wanted);
      for (const service of [first, later]) {
        World.isWith(yield* World.serviceNow(service.id), {
          cycle: "annually",
          recurringAmount: 10_000,
          nextInvoice: startsOn,
        });
      }
      const far = yield* Effect.flip(change(yearly([later.id], { startsOn: CalendarDate.make("2027-02-25") })));
      assert.deepInclude(far, { rule: "due_day_out_of_reach" });
    }),
  );

  test.effect("is for the services of several customers, each in their own currency", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices });
      const { id: ada } = yield* World.addCustomer();
      const { id: hanako } = yield* World.addCustomer("Hanako Yamada", { currency: CurrencyCode.make("JPY") });
      const own = yield* World.running(ada, plan);
      const abroad = yield* World.running(hanako, yield* World.addProduct({ prices: {}, values: { payType: "free" } }));
      assert.lengthOf(yield* inquiry(CycleChanges.offers({ services: [own.id, abroad.id], cycle: "annually" })), 1);
      const { id: grace } = yield* World.addCustomer("Grace Hopper");
      const theirs = yield* World.running(grace, plan);
      const wanted = yearly([own.id, theirs.id], { isTold: true });
      assert.include(yield* told(wanted), "mail: 2");
      yield* change(wanted);
      yield* World.work;
      for (const { id } of [own, theirs]) World.isWith(yield* World.serviceNow(id), { cycle: "annually" });
      assert.strictEqual(yield* World.mailsOf("CyclesChanged"), 2);
    }),
  );
});
