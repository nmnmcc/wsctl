/** What may make an order suspicious, and how much each of it counts until the order waits for staff. */
import { Array, Schema } from "effect";

import type { OrderChecks } from "./Orders.ts";

export const OrderSignal = Schema.Literals([
  /** The card that paid is from another country than the customer. */
  "card_country",
  /** The order came from a network that is registered in another country than that of the customer. */
  "network_country",
  /** Nobody has opened a mail at the address of the customer. */
  "email_unconfirmed",
  /** The mailbox of the customer is one that anybody opens for nothing. */
  "email_free",
  /** The account was opened less than a day before the order. */
  "account_new",
  /** Several payments for the order did not go through. */
  "payments_failed",
  /** Others have ordered or opened an account from the same address within a day. */
  "address_shared",
  /** An earlier order of the customer was marked as fraud. */
  "fraud_before",
  /** An earlier order of the customer was paid back. */
  "refunded_before",
  /** Somebody else has a website here for a domain in the order. */
  "domain_hosted",
]);
export type OrderSignal = typeof OrderSignal.Type;

/** From so many points on, an order waits for staff. */
export const pointsToHold = 100;

/** How much a signal counts. Nothing at 0, and at the most it has an order wait by itself. */
export const SignalPoints = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: pointsToHold }));

/** How much the operator has each signal count. */
export const SignalWeights = Schema.Record(OrderSignal, SignalPoints);
export type SignalWeights = typeof SignalWeights.Type;

/** As it is before the operator has said anything: nothing counts. */
export const nothingCounts: SignalWeights = {
  card_country: 0,
  network_country: 0,
  email_unconfirmed: 0,
  email_free: 0,
  account_new: 0,
  payments_failed: 0,
  address_shared: 0,
  fraud_before: 0,
  refunded_before: 0,
  domain_hosted: 0,
};

/** What has an order wait for staff: what was found, and how much each of it counted then. */
export const Weighed = Schema.NonEmptyArray(Schema.Struct({ signal: OrderSignal, points: SignalPoints }));
export type Weighed = typeof Weighed.Type;

/** One payment fails easily, and with several somebody may be trying out cards. */
const suspiciousFailures = 3;

/** What is found in an order. What nobody knows is no signal. */
export const signalsIn = ({
  account,
  country: { card, customer, network },
  earlier,
  email,
  failedPayments,
  frauds,
  hosted,
  sameAddress,
}: Omit<OrderChecks, "assessment" | "owed">): ReadonlyArray<OrderSignal> => {
  const isElsewhere = (country: typeof card) => customer !== null && country !== null && country !== customer;
  const found: Readonly<Record<OrderSignal, boolean>> = {
    card_country: isElsewhere(card),
    network_country: isElsewhere(network),
    email_unconfirmed: email !== null && !email.isConfirmed,
    email_free: email !== null && email.freeAt !== null,
    account_new: account.isNew,
    payments_failed: failedPayments >= suspiciousFailures,
    address_shared: sameAddress !== null && sameAddress.orders.length + sameAddress.customers.length > 0,
    fraud_before: Array.isReadonlyArrayNonEmpty(frauds),
    refunded_before: earlier.refunded > 0,
    domain_hosted: Array.isReadonlyArrayNonEmpty(hosted),
  };
  return Array.filter(OrderSignal.literals, (signal) => found[signal]);
};

/** What of some signals has an order wait, as far as it is enough for that. */
export const heldBy = (signals: ReadonlyArray<OrderSignal>, weights: SignalWeights): Weighed | null => {
  const weighed = Array.filter(
    Array.map(signals, (signal) => ({ signal, points: weights[signal] })),
    ({ points }) => points > 0,
  );
  const sum = Array.reduce(weighed, 0, (all, { points }) => all + points);
  return Array.isReadonlyArrayNonEmpty(weighed) && sum >= pointsToHold ? weighed : null;
};
