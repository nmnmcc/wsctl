/**
 * What people who are signed in have in their cart. It is kept with them, so that they find it on every device, and so that
 * they can be reminded of it.
 */
import { eq, sql } from "drizzle-orm";
import { Array, Effect } from "effect";

import type { Cart } from "#domain/Cart";
import type { UserId } from "#domain/Ids";
import { isEmpty, nothing, type OwnCart } from "#domain/OwnCart";

import { Actor } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import { carts } from "./database/schema/index.ts";
import { Account, Office } from "./Operation.ts";

export const own = Effect.fn("Carts.own")(function* (userId: UserId) {
  const { read } = yield* Database;
  const cart = yield* read.query.carts.findFirst({ where: { userId }, columns: { contents: true } });
  return cart?.contents ?? nothing;
});

/** Keeps what is in the cart now. The same once more is no change, and with nothing in it there is no cart. */
export const keep = Effect.fn("Carts.keep")(function* (userId: UserId, contents: OwnCart) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const { customer } = yield* Account;
  if (isEmpty(contents)) {
    yield* writer.delete(carts).where(eq(carts.userId, userId));
    return;
  }
  const kept = { customerId: customer.id, contents, changedAt: now };
  yield* writer
    .insert(carts)
    .values({ userId, ...kept })
    .onConflictDoUpdate({
      target: carts.userId,
      set: kept,
      setWhere: sql`(${carts.customerId}, ${carts.contents}) is distinct from (excluded.customer_id, excluded.contents)`,
    });
});

/** Takes what somebody orders out of their cart, so that no other device offers it again and no mail reminds of it. */
export const takeOut = Effect.fn("Carts.takeOut")(function* ({
  domains,
  products,
}: Pick<Cart, "domains" | "products">) {
  const actor = yield* Actor;
  if (actor._tag !== "User") return;
  const writer = yield* Writer;
  const { items, ...cart } = yield* own(actor.id);
  const isOrdered = ({ product }: OwnCart["items"][number]) =>
    Array.some(products, ({ domain, productId }) => productId === product.productId && domain === product.domain);
  const left: OwnCart = {
    ...cart,
    items: Array.filter(items, (item) => !isOrdered(item)),
    domains: Array.filter(cart.domains, ({ name }) => !Array.some(domains, (domain) => domain.name === name)),
  };
  yield* isEmpty(left)
    ? writer.delete(carts).where(eq(carts.userId, actor.id))
    : writer.update(carts).set({ contents: left }).where(eq(carts.userId, actor.id));
});
