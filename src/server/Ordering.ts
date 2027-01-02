/** The record of an order, whatever is ordered with it. */
import { Effect, Option, Predicate } from "effect";

import type { Amount } from "#domain/Amount";
import type { WithdrawalRight } from "#domain/ContractWithdrawals";
import type { PromotionId, TrackingLinkId, UpgradeId } from "#domain/Ids";
import { visitorAt } from "#domain/Network";

import { Actor, type ActorKind } from "./Actor.ts";
import { Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { Account, auditAccount, first, known, Office } from "./Operation.ts";
import * as Tokens from "./security/Tokens.ts";
import * as Standing from "./Standing.ts";

/** Who places an order, and from where if it is not staff, whose address says nothing of the customer. */
const placedBy = (actor: ActorKind) => {
  if (actor._tag === "Admin") return { adminId: actor.id };
  return actor._tag === "User" ? { userId: actor.id, ip: Option.getOrNull(visitorAt(actor.ip)) } : {};
};

/** Writes down what is ordered, by whom and when. */
export const enter = Effect.fn("Ordering.enter")(function* ({
  isAccepted = false,
  lowered,
  ...ordered
}: {
  readonly total: Amount;
  /** What is paid for what the promotion lowers of something that there is already, and what it takes off that. */
  readonly lowered?: { readonly amount: Amount; readonly off: Amount };
  /** Whether nobody has to look at it first. */
  readonly isAccepted?: boolean;
  readonly promotionId?: PromotionId | null;
  /** The link that the customer has followed before. */
  readonly trackingLinkId?: TrackingLinkId | undefined;
  readonly upgradeId?: UpgradeId;
  readonly notes?: string;
  readonly toTell?: boolean;
  /** What the customer is granted who can withdraw from it. */
  readonly withdrawal: WithdrawalRight | null;
}) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now, today } = yield* Office;
  const order = yield* known(
    first(
      writer
        .insert(tables.orders)
        .values({
          ...ordered,
          ...(lowered === undefined ? {} : { loweredAmount: lowered.amount, loweredBy: lowered.off }),
          ...(isAccepted ? { status: "active", acceptedAt: now } : {}),
          customerId: customer.id,
          number: yield* Tokens.text(10, "0123456789"),
          placedOn: today,
          ...placedBy(yield* Actor),
        })
        .returning(),
    ),
  );
  // Whoever orders is there again.
  if (customer.status === "inactive") yield* Standing.mark("active");
  yield* auditAccount({ _tag: "OrderPlaced", orderId: order.id, order: order.number });
  return order;
});

/**
 * Whether whoever has ordered can withdraw from it. They keep what they are told of that with the mail that confirms the
 * order, whatever else says that it was placed.
 */
export const hasRight = ({ withdrawal }: Pick<typeof tables.orders.$inferSelect, "withdrawal">) =>
  Predicate.isNotNull(withdrawal);
