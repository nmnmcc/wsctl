import { assert, layer } from "@effect/vitest";
import { Array, Effect, HashMap, Ref, Schema, String, Struct } from "effect";

import { DataPart, openParts, partsOf } from "#domain/CustomerData";
import type { CustomerId, OrderId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import { nothingCounts, type SignalWeights } from "#domain/OrderSignals";
import { CountryCode } from "#domain/Text";
import * as Acceptance from "#server/Acceptance";
import * as CustomerData from "#server/CustomerData";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Documents from "#server/documents/Documents";
import * as Ledger from "#server/Ledger";
import * as Modules from "#server/Modules";
import type { Assessment } from "#server/modules/Assessor";
import { known, operation } from "#server/Operation";
import * as OrderAssessments from "#server/OrderAssessments";
import * as Orders from "#server/Orders";
import * as Withdrawals from "#server/Withdrawals";

import * as World from "../support/world.ts";

const inUse = Modules.save("assessor", {
  name: "minfraud",
  enabled: true,
  settings: { accountId: "42", licenseKey: "a1b2", service: "factors", limit: 20 },
});

const suspicious: Assessment = {
  score: 91,
  reasons: ["The address is anonymous"],
  reference: "r-2",
  isSuspicious: true,
};
const says = (verdict: Assessment) => World.Outside.use((outside) => Ref.set(outside.verdict, verdict));
const isSilent = (is: boolean) =>
  World.Outside.use(({ trouble }) => Ref.set(trouble, is ? World.unreachable : undefined));

const asked = World.Outside.use(({ calls }) => Effect.map(Ref.get(calls), Array.filter(String.startsWith("assess "))));

const on = <A, E, R>(id: OrderId, effect: Effect.Effect<A, E, R>) => operation(Orders.withOwnerOf(id)(effect));

/** Where an order stands, with what the service has said of it and what has become of what was ordered. */
const now = Effect.fnUntraced(function* (id: OrderId) {
  const { read } = yield* Database;
  const { assessment, domains, services, status } = yield* known(
    read.query.orders.findFirst({
      where: { id },
      with: { assessment: true, domains: true, services: { orderBy: { id: "asc" } } },
    }),
  );
  return {
    status,
    said: assessment?.state ?? null,
    things: Array.map([...services, ...domains], Struct.get("status")),
  };
});

/** Orders something that is set up at once, something that waits for its payment, and a domain. */
const order = Effect.fnUntraced(function* (id: CustomerId, name = "ada.com") {
  const atOnce = yield* World.addProduct({ prices: { monthly: 1000 }, setup: "order" });
  const later = yield* World.addProduct({ prices: { monthly: 1000 } });
  return yield* World.order(id, {
    products: [World.cartProduct(atOnce), World.cartProduct(later)],
    domains: [World.cartDomain(name)],
  }).pipe(World.asCustomer(id));
});

/** Has some signals count, and nothing else. */
const counting = (some: Partial<SignalWeights>) => World.setRules({ orderSignals: { ...nothingCounts, ...some } });

layer(World.layer, { buildPerTest: true })("An order in which something suspicious is found", (test) => {
  const nothingYet: Effect.Success<ReturnType<typeof now>> = {
    status: "pending",
    said: null,
    things: ["pending", "pending", "pending"],
  };

  test.effect("waits for staff from the first moment, and says which rules hold it", () =>
    Effect.gen(function* () {
      yield* counting({ account_new: 60, email_unconfirmed: 40, email_free: 100 });
      const { id } = yield* World.addCustomer("Ada", { isProven: false });
      const { invoice, order: placed } = yield* order(id);
      yield* World.pay(invoice, "first");
      yield* World.work;
      assert.deepStrictEqual(yield* now(placed.id), nothingYet);
      const { heldFor } = yield* on(placed.id, Orders.staffView(placed.id));
      assert.deepStrictEqual(heldFor, [
        { signal: "email_unconfirmed", points: 40 },
        { signal: "account_new", points: 60 },
      ]);
      yield* on(placed.id, Acceptance.accept(placed.id));
      yield* World.work;
      assert.deepStrictEqual((yield* now(placed.id)).things, ["active", "active", "active"]);
    }),
  );

  test.effect("waits for staff by what only its payment tells, before anything that is paid begins", () =>
    Effect.gen(function* () {
      yield* counting({ card_country: 100 });
      const { id } = yield* World.addCustomer("Ada", { address: World.registrant.address });
      const { invoice, order: placed } = yield* order(id);
      yield* World.onAccount(
        id,
        Effect.flatMap(Ledger.invoiceOf(invoice.id), (owed) =>
          Ledger.receive(owed, {
            gateway: "test",
            reference: "card",
            amount: Ledger.balanceOf(owed),
            cardCountry: CountryCode.make("BR"),
          }),
        ),
      );
      yield* World.work;
      // What was set up before anybody had paid runs.
      assert.deepStrictEqual(yield* now(placed.id), { ...nothingYet, things: ["active", "pending", "pending"] });
    }),
  );

  test.effect("goes on if it comes to less than enough, or if staff have placed it", () =>
    Effect.gen(function* () {
      yield* counting({ account_new: 99 });
      const { id } = yield* World.addCustomer();
      const first = yield* order(id);
      yield* World.pay(first.invoice, "first");
      assert.strictEqual((yield* now(first.order.id)).status, "active");
      yield* counting({ account_new: 100 });
      const other = yield* World.addCustomer("Grace");
      const byStaff = yield* World.order(other.id, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      });
      yield* World.pay(byStaff.invoice, "second");
      assert.strictEqual((yield* now(byStaff.order.id)).status, "active");
    }),
  );

  test.effect("is found in a domain that somebody else has here", () =>
    Effect.gen(function* () {
      yield* counting({ domain_hosted: 100 });
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const ada = yield* World.addCustomer("Ada");
      const service = yield* World.running(ada.id, plan);
      const grace = yield* World.addCustomer("Grace");
      const { order: placed } = yield* World.order(grace.id, { products: [World.cartProduct(plan)] }).pipe(
        World.asCustomer(grace.id),
      );
      const { checks, heldFor } = yield* on(placed.id, Orders.staffView(placed.id));
      assert.deepStrictEqual(heldFor, [{ signal: "domain_hosted", points: 100 }]);
      assert.deepStrictEqual(
        Array.map(checks.hosted, (one) => [one.service.id, one.customer.id]),
        [[service.id, ada.id]],
      );
    }),
  );
});

layer(World.layer, { buildPerTest: true })("An order that a service assesses", (test) => {
  test.effect("begins once the service has let it pass, with all that was to begin until then", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { invoice, order: placed } = yield* order(id);
      assert.deepStrictEqual(yield* World.waiting, ["assess"]);
      yield* World.pay(invoice, "first");
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "pending",
        said: "waiting",
        things: ["pending", "pending", "pending"],
      });
      yield* World.work;
      assert.deepStrictEqual(yield* asked, [`assess ${placed.number}`]);
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "active",
        said: "passed",
        things: ["active", "active", "active"],
      });
    }),
  );

  test.effect("begins only with what waits for nothing else as long as it is not paid", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { invoice, order: placed } = yield* order(id);
      yield* World.work;
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "pending",
        said: "passed",
        things: ["active", "pending", "pending"],
      });
      yield* World.pay(invoice, "first");
      yield* World.work;
      assert.deepStrictEqual((yield* now(placed.id)).things, ["active", "active", "active"]);
    }),
  );

  test.effect("waits for staff if the service finds it suspicious, whatever is paid, and says why", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* says(suspicious);
      const { id } = yield* World.addCustomer();
      const { invoice, order: placed } = yield* order(id);
      yield* World.work;
      yield* World.pay(invoice, "first");
      yield* World.work;
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "pending",
        said: "held",
        things: ["pending", "pending", "pending"],
      });
      const { checks } = yield* on(placed.id, Orders.staffView(placed.id));
      World.isWith(checks.assessment ?? undefined, { by: "minfraud", state: "held" });
      World.isWith(checks.assessment?.answer ?? undefined, {
        score: 91,
        reasons: ["The address is anonymous"],
        reference: "r-2",
      });
      yield* on(placed.id, Acceptance.accept(placed.id));
      yield* World.work;
      assert.deepStrictEqual((yield* now(placed.id)).things, ["active", "active", "active"]);
    }),
  );

  test.effect("is told apart from all else that is kept, as its service can forbid to tell the customer", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* says(suspicious);
      const { id } = yield* World.addCustomer();
      yield* order(id);
      yield* World.work;
      const copyOf = Effect.fnUntraced(function* (parts: ReadonlyArray<DataPart>) {
        const { content } = yield* World.onAccount(id, CustomerData.file(parts));
        const { printable } = yield* World.onAccount(id, Documents.dataSheet(parts));
        return [new TextDecoder().decode(content), yield* Schema.encodeEffect(World.Printed)(printable)] as const;
      });
      const [file, sheet] = yield* copyOf(Array.filter(DataPart.literals, (part) => part !== "assessments"));
      for (const said of ["The address is anonymous", "r-2", "OrderAssessed"]) assert.notInclude(file, said);
      assert.notInclude(sheet, "91 of 100");
      const [itself, printed] = yield* copyOf(["assessments"]);
      for (const said of ["The address is anonymous", "r-2", "OrderAssessed"]) assert.include(itself, said);
      assert.include(printed, "91 of 100");
      assert.deepStrictEqual(partsOf({}), openParts);
      assert.notInclude(openParts, "assessments");
    }),
  );

  test.effect("waits as long as the service does not answer, and goes on when staff ask again", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* isSilent(true);
      const { id } = yield* World.addCustomer();
      const { order: placed } = yield* order(id);
      yield* World.work;
      World.isWith(yield* now(placed.id), { said: "waiting", things: ["pending", "pending", "pending"] });
      assert.strictEqual((yield* Effect.flip(OrderAssessments.again(placed.id)))._tag, "ModuleError");
      yield* isSilent(false);
      yield* OrderAssessments.again(placed.id);
      yield* World.work;
      World.isWith(yield* now(placed.id), { said: "passed", things: ["active", "pending", "pending"] });
    }),
  );

  test.effect("changes nothing any more when staff ask about one that runs", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { invoice, order: placed } = yield* order(id);
      yield* World.pay(invoice, "first");
      yield* World.work;
      yield* says(suspicious);
      yield* OrderAssessments.again(placed.id);
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "active",
        said: "held",
        things: ["active", "active", "active"],
      });
    }),
  );

  test.effect("is no concern of the service any more once staff have decided about it", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { order: accepted } = yield* order(id);
      yield* on(accepted.id, Acceptance.accept(accepted.id));
      const other = yield* World.addCustomer("Bo");
      const { order: cancelled } = yield* World.order(other.id, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      }).pipe(World.asCustomer(other.id));
      yield* on(cancelled.id, Withdrawals.withdraw(cancelled.id, { endsRunning: false }));
      yield* World.work;
      assert.deepStrictEqual(yield* asked, []);
    }),
  );

  test.effect("is one of somebody who has nothing yet, unless the operator wants all of them assessed", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { customer } = yield* World.holding();
      yield* order(customer.id);
      assert.notInclude(yield* World.waiting, "assess");
      yield* World.setRules({ assessKnownCustomers: true });
      const { order: placed } = yield* order(customer.id, "bo.com");
      assert.include(yield* World.waiting, "assess");
      World.isWith(yield* now(placed.id), { said: "waiting" });
    }),
  );

  test.effect("is none that staff place, nor any without a service in use", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const { order: before } = yield* order(id);
      World.isWith(yield* now(before.id), { said: null });
      yield* inUse;
      const other = yield* World.addCustomer("Bo");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 }, setup: "order" });
      const { order: own } = yield* World.order(other.id, { products: [World.cartProduct(plan)] });
      World.isWith(yield* now(own.id), { said: null });
      assert.strictEqual((yield* Effect.flip(OrderAssessments.again(own.id)))._tag, "NotFound");
    }),
  );

  test.effect("still waits for staff if they look at all orders of new customers", () =>
    Effect.gen(function* () {
      yield* inUse;
      yield* World.setRules({ checkNewCustomers: true });
      const { id } = yield* World.addCustomer();
      const { invoice, order: placed } = yield* order(id);
      yield* World.pay(invoice, "first");
      yield* World.work;
      assert.deepStrictEqual(yield* now(placed.id), {
        status: "pending",
        said: "passed",
        things: ["pending", "pending", "pending"],
      });
    }),
  );

  test.effect("keeps no more of what the service says than can be read and stored", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { order: placed } = yield* order(id);
      const reason = `Bad\0\nnews ${String.repeat(1000)("x")}`;
      yield* says({ ...suspicious, reasons: ["\0", ...Array.replicate(reason, 40)] });
      yield* World.work;
      const { checks } = yield* on(placed.id, Orders.staffView(placed.id));
      const reasons = checks.assessment?.answer?.reasons ?? [];
      assert.strictEqual(reasons.length, 10);
      assert.isTrue(String.startsWith("Bad news xxx")(reasons[0] ?? ""));
      assert.isAtMost(reasons[0]?.length ?? 0, 300);
      // A score that is none leaves the order where it is.
      yield* says({ ...World.harmless, score: 101 });
      assert.strictEqual((yield* Effect.flip(OrderAssessments.again(placed.id)))._tag, "ModuleError");
      World.isWith(yield* now(placed.id), { said: "held" });
    }),
  );

  test.effect("waits for staff if the service is gone before it has answered", () =>
    Effect.gen(function* () {
      yield* inUse;
      const { id } = yield* World.addCustomer();
      const { order: placed } = yield* order(id);
      yield* operation(
        Writer.use((writer) => writer.update(tables.orderAssessments).set({ module: ModuleName.make("gone") })),
      );
      yield* World.work;
      World.isWith(yield* now(placed.id), { said: "waiting", things: ["pending", "pending", "pending"] });
      assert.strictEqual(HashMap.size(yield* World.Outside.use(({ accounts }) => Ref.get(accounts))), 0);
    }),
  );
});
