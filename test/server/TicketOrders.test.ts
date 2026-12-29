import { assert, layer } from "@effect/vitest";
import { Array, Effect, Struct } from "effect";

import type { AdminId, CustomerId, OrderId, ProductId, TicketId } from "#domain/Ids";
import * as Filing from "#server/Filing";
import { inquiry, operation } from "#server/Operation";
import * as OrderList from "#server/OrderList";
import * as Orders from "#server/Orders";
import * as Selling from "#server/Selling";

import {
  addAdmin,
  addClerk,
  addDepartment,
  answerOf,
  asAdmin,
  open,
  openAsGuest,
  question,
  staffView,
} from "../support/desk.ts";
import * as World from "../support/world.ts";

/** Sells a plan to a customer who has asked for it in a ticket. */
const sell = (by: AdminId, id: CustomerId, productId: ProductId, ticketId: TicketId) =>
  World.onAccount(
    id,
    Selling.sell({
      cart: {
        products: [{ ...World.cartProduct(productId), addons: [], fees: null }],
        domains: [],
        reduction: null,
      },
      registrant: null,
      gateway: null,
      notes: "",
      isAccepted: false,
      isConfirmed: false,
      invoicing: "sent",
      ticketId,
    }),
  ).pipe(asAdmin(by));

const seen = (by: AdminId, id: OrderId) =>
  Effect.map(inquiry(Orders.staffView(id)).pipe(asAdmin(by)), Struct.get("ticket"));

const orderedIn = (ticketId: TicketId) =>
  Effect.map(inquiry(OrderList.list({ ticketId })), ({ entries }) => Array.map(entries, Struct.get("id")));

const office = Effect.gen(function* () {
  const { id } = yield* World.addCustomer();
  const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
  return { id, plan, desk: yield* addDepartment("Desk"), admin: yield* addAdmin("Grace") };
});

layer(World.layer, { buildPerTest: true })("What customers ask for in a ticket", (test) => {
  test.effect("is ordered from there, and each leads to the other for those who may see it", () =>
    Effect.gen(function* () {
      const { admin, desk, id, plan } = yield* office;
      const { id: ticketId, number } = yield* open(id, desk);
      const order = yield* sell(admin, id, plan, ticketId);
      assert.deepStrictEqual(yield* seen(admin, order.id), { id: ticketId, number, subject: question.subject });
      assert.deepStrictEqual(yield* orderedIn(ticketId), [order.id]);
      const { events } = yield* staffView(admin, ticketId);
      World.isWith(events[0]?.activity, { _tag: "TicketOrdered", ticket: number, order: order.number });

      assert.isNull(yield* seen(yield* addClerk("seller", ["orders"]), order.id));
      assert.isNull(yield* seen(yield* addAdmin("Elsewhere", [yield* addDepartment("Other")]), order.id));

      yield* operation(Filing.remove(ticketId)).pipe(asAdmin(admin));
      assert.isNull(yield* seen(admin, order.id));
    }),
  );

  test.effect("is only ordered for whoever asks there", () =>
    Effect.gen(function* () {
      const { admin, desk, id, plan } = yield* office;
      const other = yield* World.addCustomer("eve@example.com");
      const theirs = yield* open(other.id, desk);
      const guest = yield* openAsGuest(desk);
      for (const ticketId of [theirs.id, guest.id])
        assert.strictEqual(yield* answerOf(sell(admin, id, plan, ticketId)), "NotFound");
    }),
  );

  test.effect("goes with the ticket into another one, and stays with whoever has ordered", () =>
    Effect.gen(function* () {
      const { admin, desk, id, plan } = yield* office;
      const one = yield* open(id, desk);
      const two = yield* open(id, desk);
      const first = yield* sell(admin, id, plan, two.id);
      yield* operation(Filing.merge({ into: one.id, tickets: [one.id, two.id] })).pipe(asAdmin(admin));
      const second = yield* sell(admin, id, plan, two.id);
      assert.deepStrictEqual(yield* orderedIn(one.id), [second.id, first.id]);

      yield* Filing.separateSome({ tickets: [two.id] }).pipe(asAdmin(admin));
      assert.deepStrictEqual(yield* orderedIn(one.id), [second.id]);
      assert.deepStrictEqual(yield* orderedIn(two.id), [first.id]);

      const other = yield* World.addCustomer("eve@example.com");
      yield* operation(Filing.move(one.id, { customerId: other.id, contactId: null })).pipe(asAdmin(admin));
      assert.isEmpty(yield* orderedIn(one.id));
    }),
  );
});
