/**
 * Orders that staff look at before anything of them is set up: those of people who have nothing running yet, if the operator
 * wants that, those in which enough is found that may be suspicious, and those that a service which looks for fraud has not let
 * pass.
 */
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Predicate, Record } from "effect";

import type { OrderId, UserId } from "#domain/Ids";
import { heldBy, signalsIn } from "#domain/OrderSignals";
import { LiveDomainStatus, LiveServiceStatus } from "#domain/Vocabulary";

import { Actor } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { assessOrder } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import { Account, auditAccount, known, Office } from "./Operation.ts";
import * as OrderFindings from "./OrderFindings.ts";

/**
 * Whether something runs for a person, besides what came with an order. They can have several accounts, and are known in
 * all of them once it does in one.
 */
const isKnown = Effect.fnUntraced(function* (ownerId: UserId, except?: OrderId) {
  const { read } = yield* Database;
  const elsewhere =
    except === undefined ? {} : { OR: [{ orderId: { isNull: true as const } }, { orderId: { ne: except } }] };
  const trusted = yield* read.query.customers.findFirst({
    where: {
      ownerId,
      OR: [
        { services: { status: { in: [...LiveServiceStatus.literals] }, ...elsewhere } },
        { domains: { status: { in: [...LiveDomainStatus.literals] }, ...elsewhere } },
      ],
    },
    columns: { id: true },
  });
  return trusted !== undefined;
});

/** Whether what was ordered waits until staff accept the order, whatever was paid for it. */
export const awaitsStaff = Effect.fn("OrderReview.awaitsStaff")(function* (orderId: OrderId | null) {
  if (Predicate.isNull(orderId)) return false;
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const { assessment, heldFor, status } = yield* known(
    read.query.orders.findFirst({
      where: { id: orderId },
      columns: { status: true, heldFor: true },
      with: { assessment: { columns: { state: true } } },
    }),
  );
  if (status !== "pending") return false;
  if (heldFor !== null) return true;
  if (assessment !== null && assessment.state !== "passed") return true;
  return settings.checkNewCustomers && !(yield* isKnown(customer.ownerId));
});

/**
 * Has an order of a customer wait for staff if enough is found in it that may be suspicious. It is looked at when it is
 * placed, and again when it is paid, as the payment tells more.
 */
export const weigh = Effect.fn("OrderReview.weigh")(function* (id: OrderId) {
  const { settings } = yield* Office;
  const { assessKnownCustomers, orderSignals } = settings;
  if (Array.every(Record.values(orderSignals), (points) => points === 0)) return;
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const order = yield* known(
    writer.query.orders.findFirst({
      where: { id },
      columns: { id: true, number: true, createdAt: true, ip: true, status: true, userId: true, heldFor: true },
      with: {
        invoice: { columns: { id: true, status: true } },
        customer: { columns: { id: true, address: true, createdAt: true, email: true } },
      },
    }),
  );
  // What staff order for a customer they have looked at themselves.
  if (order.status !== "pending" || order.userId === null || order.heldFor !== null) return;
  if (!assessKnownCustomers && (yield* isKnown(customer.ownerId, id))) return;
  const heldFor = heldBy(signalsIn(yield* OrderFindings.of(order)), orderSignals);
  if (heldFor === null) return;
  yield* writer.update(tables.orders).set({ heldFor }).where(eq(tables.orders.id, id));
  yield* auditAccount({ _tag: "OrderHeld", orderId: id, order: order.number, signals: heldFor });
});

/** Whether an order that somebody places now is assessed, by a service that the operator uses for that. */
const assessorFor = Effect.gen(function* () {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  // What staff order for a customer they have looked at themselves.
  if ((yield* Actor)._tag !== "User") return Option.none();
  if (!settings.assessKnownCustomers && (yield* isKnown(customer.ownerId))) return Option.none();
  return yield* Modules.firstInUse("assessor");
});

/** Has an order assessed that was just placed. It waits from now on, so that nothing begins before there is an answer. */
export const assess = Effect.fn("OrderReview.assess")(function* (orderId: OrderId) {
  const writer = yield* Writer;
  const assessor = yield* assessorFor;
  if (Option.isNone(assessor)) return;
  yield* writer.insert(tables.orderAssessments).values({ orderId, module: assessor.value });
  yield* assessOrder(orderId);
});
