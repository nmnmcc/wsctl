/**
 * What staff make of a service in one go: another plan, term or options, together with add-ons that it gets for that. All
 * of it is one order with one invoice, and what waits of it is withdrawn as a whole.
 */
import { Array, Effect, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { due } from "#domain/Discount";
import type { ServiceId } from "#domain/Ids";
import type * as Proration from "#domain/Proration";
import type * as Tax from "#domain/Tax";
import type {
  AddedAddon,
  DecidedChange,
  OwnServiceChange,
  StaffChangeQuote,
  StaffServiceChange,
} from "#domain/Upgrades";

import * as Acceptance from "./Acceptance.ts";
import * as Assessing from "./Assessing.ts";
import * as AwaitedChanges from "./AwaitedChanges.ts";
import * as Blocks from "./Blocks.ts";
import * as CartPricing from "./CartPricing.ts";
import * as HeldOrders from "./HeldOrders.ts";
import * as Invoices from "./Invoices.ts";
import { accountMoney, auditAccount } from "./Operation.ts";
import * as Orders from "./Orders.ts";
import * as Pricing from "./Pricing.ts";
import * as Services from "./Services.ts";
import * as Upgrades from "./Upgrades.ts";
import * as Withdrawals from "./Withdrawals.ts";

/** The change and the add-ons with what is billed for them, before anything of it is written down. */
const priced = Effect.fnUntraced(function* (id: ServiceId, { addons, ...change }: StaffServiceChange) {
  const { parent, priced: changed, situation } = yield* Upgrades.withAddons(id, change);
  const items = yield* CartPricing.addedTo(parent, addons, situation.buyer);
  // What begins at once costs nothing before the renewal.
  const isFree = change.starts === "now";
  const lines: ReadonlyArray<Tax.Line> = isFree
    ? []
    : [
        ...(changed === null || changed.due <= 0
          ? []
          : [{ amount: changed.due, ...Struct.pick(changed.product, ["taxable", "taxClassId"]) }]),
        ...Array.flatMap(items, (item) => Array.flatMap(CartPricing.servicesOf(item), Struct.get("lines"))),
      ];
  return { changed, isFree, items, lines, situation };
});

/** What an add-on costs, for as many services as are made of it. */
const shownAddon = Effect.fnUntraced(function* (
  { cycle, product, quantity, recurringAmount, services, ...item }: Pricing.PricedItem,
  { terms }: Pricing.Buyer,
  isFree: boolean,
) {
  const all = (amount: Amount.Amount) => Amount.times(amount, services);
  const timed = isFree ? { first: Amount.zero, setup: Amount.zero, shares: [] } : item.charged;
  return {
    product: Struct.pick(product, ["id", "name"]),
    quantity: quantity * services,
    cycle,
    recurring: yield* accountMoney(all(due(recurringAmount, terms, product))),
    first: yield* accountMoney(all(timed.first)),
    setup: yield* accountMoney(all(timed.setup)),
    shares: yield* Effect.forEach(timed.shares, ({ amount, price, ...days }: Proration.Share) =>
      Upgrades.inMoney({ ...days, amount: all(amount), price: all(price) }),
    ),
  } satisfies AddedAddon;
});

/** Prices all of it without ordering anything. */
export const quote = Effect.fn("ServiceChanges.quote")(function* (id: ServiceId, asked: StaffServiceChange) {
  const { addons, ...change } = asked;
  if (Array.isReadonlyArrayEmpty(addons)) {
    const alone = yield* Upgrades.staffQuote(id, change);
    return {
      change: alone,
      addons: [],
      invoice: alone.due.amount > 0 ? Struct.pick(alone, ["due", "subtotal", "taxes", "taxInclusive"]) : null,
    } satisfies StaffChangeQuote;
  }
  const { changed, isFree, items, lines, situation } = yield* priced(id, asked);
  const invoice = yield* Pricing.invoiced(situation.buyer, lines);
  return {
    change: changed === null ? null : yield* Upgrades.shown(situation, changed),
    addons: yield* Effect.forEach(items, (item) => shownAddon(item, situation.buyer, isFree)),
    invoice: invoice.due.amount > 0 ? invoice : null,
  } satisfies StaffChangeQuote;
});

/** Withdraws a change that waits for its payment, if add-ons were ordered with it: they were priced for what it makes of the service. */
export const withdrawWhole = Effect.fn("ServiceChanges.withdrawWhole")(function* (id: ServiceId) {
  const waiting = yield* AwaitedChanges.unpaidOf(id);
  if (waiting === null) return false;
  const ordered = yield* Orders.find(waiting.order.id);
  if (ordered === undefined || Array.isReadonlyArrayEmpty(ordered.services)) return false;
  yield* Withdrawals.withdraw(waiting.order.id, { endsRunning: false });
  return true;
});

/** Makes what staff have decided, or orders it if it is to be paid. */
export const decide = Effect.fn("ServiceChanges.decide")(function* (id: ServiceId, asked: DecidedChange) {
  yield* withdrawWhole(id);
  const { addons, dueOn, ...change } = asked;
  const payable = yield* Upgrades.dueOnOf(dueOn);
  if (Array.isReadonlyArrayEmpty(addons)) return yield* Upgrades.decide(id, { ...change, dueOn: payable });
  const { changed, isFree, items, lines, situation } = yield* priced(id, asked);
  const { customerId, gateway, payMethodId } = situation.service;
  yield* Blocks.admitOrder(customerId);
  const joined = changed === null ? null : yield* Upgrades.join(situation, changed, change.starts);
  const booked = yield* Orders.book(
    {
      products: items,
      domains: [],
      promotion: undefined,
      renewals: [],
      renewalsForOthers: [],
      renewedServices: [],
      // What plugins add to a cart or take off it is about that alone.
      adjustments: [],
      shares: [],
      held: [],
      totals: yield* Assessing.totals(situation.buyer, lines),
    },
    {
      ...(joined === null ? {} : { change: joined }),
      asking: "staff",
      isPaid: isFree,
      gateway,
      notes: "",
      registrant: null,
    },
  );
  const { order } = booked;
  if (changed !== null) yield* Upgrades.recordDecided(situation, changed, order.id);
  yield* HeldOrders.confirmRight(order);
  if (isFree) {
    yield* Effect.forEach(booked.services, (service) => Services.paid(service.id), { discard: true });
    yield* Acceptance.acceptOwn(order.id);
    return undefined;
  }
  const invoice = yield* Invoices.raise({
    orderId: order.id,
    lines: [...(joined?.lines ?? []), ...booked.lines],
    due: payable,
    gateway: gateway ?? undefined,
    payMethodId: payMethodId ?? undefined,
    announce: true,
  });
  // A change that waits for its payment is accepted with that.
  if (Array.isReadonlyArrayEmpty(joined?.lines ?? [])) yield* Acceptance.acceptOwn(order.id);
  return { ...invoice, order: order.id };
});

/** What a customer orders takes the place of all that staff have ordered for the service with a change. */
export const order = Effect.fn("ServiceChanges.order")(function* (id: ServiceId, asked: OwnServiceChange) {
  yield* withdrawWhole(id);
  return yield* Upgrades.order(id, asked);
});

/** Has a service stay as it is, without the add-ons that were ordered with the change. */
export const giveUp = Effect.fn("ServiceChanges.giveUp")(function* (id: ServiceId) {
  if (!(yield* withdrawWhole(id))) return yield* Upgrades.giveUp(id);
  const service = yield* Services.serviceOf(id);
  return yield* auditAccount({ _tag: "ChangeWithdrawn", ...(yield* Services.reference(service)) });
});
