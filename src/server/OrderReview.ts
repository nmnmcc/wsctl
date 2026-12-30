/**
 * Orders that staff look at before anything of them is set up: those of people who have nothing running yet, if the operator
 * wants that, and those that a service which looks for fraud has not let pass.
 */
import { Effect, Option, Predicate } from "effect";

import type { OrderId, UserId } from "#domain/Ids";
import { LiveDomainStatus, LiveServiceStatus } from "#domain/Vocabulary";

import { Actor } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { assessOrder } from "./Jobs.ts";
import * as Modules from "./Modules.ts";
import { Account, known, Office } from "./Operation.ts";

/** Whether something runs for a person. They can have several accounts, and are known in all of them once it does in one. */
const isKnown = Effect.fnUntraced(function* (ownerId: UserId) {
  const { read } = yield* Database;
  const trusted = yield* read.query.customers.findFirst({
    where: {
      ownerId,
      OR: [
        { services: { status: { in: [...LiveServiceStatus.literals] } } },
        { domains: { status: { in: [...LiveDomainStatus.literals] } } },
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
  const { assessment, status } = yield* known(
    read.query.orders.findFirst({
      where: { id: orderId },
      columns: { status: true },
      with: { assessment: { columns: { state: true } } },
    }),
  );
  if (status !== "pending") return false;
  if (assessment !== null && assessment.state !== "passed") return true;
  return settings.checkNewCustomers && !(yield* isKnown(customer.ownerId));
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
