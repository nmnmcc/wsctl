/** Changes of services that were ordered and are made once they are paid, and from what to what any change leads. */
import { Effect } from "effect";

import type { Cycle } from "#domain/Cycle";
import type { ServiceId } from "#domain/Ids";
import type { Named } from "#domain/Purchases";
import type { Translated } from "#domain/Translated";

import { Database } from "./database/Database.ts";
import { ofOwnService } from "./Purchases.ts";
import { ofProduct } from "./Reference.ts";

/** What is read of what an order changes. */
export const ofChange = {
  columns: { about: true, cycle: true, quantity: true, previousCycle: true, previousQuantity: true, appliedOn: true },
  with: { product: ofProduct, service: ofOwnService },
} as const;

export const changeFrom = ({
  about,
  cycle,
  previousCycle,
  previousQuantity,
  product,
  quantity,
}: {
  readonly about: Named;
  readonly cycle: Cycle;
  readonly previousCycle: Cycle;
  readonly previousQuantity: number;
  readonly product: { readonly name: Translated };
  readonly quantity: number;
}) => ({
  from: { product: about.product, cycle: previousCycle, quantity: previousQuantity },
  to: { product: product.name, cycle, quantity },
});

/** The change of a service that was ordered and is not paid yet, with its order and its invoice. */
export const unpaidOf = Effect.fn("AwaitedChanges.unpaidOf")(function* (id: ServiceId) {
  const { read } = yield* Database;
  const found = yield* read.query.orders.findFirst({
    where: {
      status: "pending",
      upgrade: { serviceId: id, appliedOn: { isNull: true } },
      invoice: { status: "unpaid" },
    },
    columns: { id: true, number: true, status: true },
    with: { upgrade: ofChange, invoice: true },
  });
  if (found === undefined || found.upgrade === null || found.invoice === null) return null;
  const { invoice, status, upgrade, ...order } = found;
  return { ...changeFrom(upgrade), order, status, invoice };
});
