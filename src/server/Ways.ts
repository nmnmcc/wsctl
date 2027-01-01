/**
 * How customers see the ways to pay: in which order, under which name, for
 * what they can use each, and from whom it takes how much in which currency.
 */
import { eq, ne, sql } from "drizzle-orm";
import { Array, Effect, HashMap, HashSet, Option, Result, Struct } from "effect";

import type { Amount } from "#domain/Amount";
import { NotFound } from "#domain/Errors";
import type { CustomerGroupId, ProductId } from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import { type OwnAmount, worth } from "#domain/OwnAmount";
import { usualWay, type WayHindrance, type WaySettings, type WaysTried, type WayView } from "#domain/Payments";
import type { CurrencyCode } from "#domain/Text";

import * as Currencies from "./Currencies.ts";
import { remembering } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { last } from "./database/Position.ts";
import { products, wayCurrencies, wayGroups, ways } from "./database/schema/index.ts";
import * as Modules from "./Modules.ts";
import { Account, audit, officeWording } from "./Operation.ts";
import { Registry } from "./plugins/Registry.ts";

const usual = (gateway: GatewayName): WayView => ({ gateway, ...usualWay });

/**
 * A way for each payment provider that the plugins bring, in the order in
 * which customers see them. Those about which nothing was decided follow the
 * others, as the plugins were loaded.
 */
export const list = remembering<ReadonlyArray<WayView>>()(
  "ways",
  Effect.all([
    Effect.map(Registry, Struct.get("gateway")),
    Database.use(({ read }) =>
      read.query.ways.findMany({
        with: { currencies: { orderBy: { currency: "asc" } }, groups: { orderBy: { groupId: "asc" } } },
        orderBy: { position: "asc", gateway: "asc" },
      }),
    ),
  ]).pipe(
    Effect.map(([modules, found]) => {
      const decided = Array.map(
        Array.filter(found, ({ gateway }) => modules.has(gateway)),
        ({ currencies, groups, ...way }): WayView => ({
          ...Struct.omit(way, ["position"]),
          currencies: Array.map(currencies, Struct.get("currency")),
          groups: Array.map(groups, Struct.get("groupId")),
        }),
      );
      const known = HashSet.fromIterable(Array.map(decided, Struct.get("gateway")));
      const others = Array.filter(Array.fromIterable(modules.keys()), (gateway) => !HashSet.has(known, gateway));
      return [...decided, ...Array.map(others, usual)];
    }),
    Effect.orDie,
    Effect.withSpan("Ways.list"),
  ),
);

/** What the operator decided about one way. */
export const of = (gateway: GatewayName) =>
  Effect.map(list, (all) =>
    Array.findFirst(all, (way) => way.gateway === gateway).pipe(Option.getOrElse(() => usual(gateway))),
  );

/** The only ways in which something is paid. Without any it is every one. */
export type Only = ReadonlyArray<GatewayName>;

export const isAmong = (only: Only, gateway: GatewayName): boolean =>
  Array.isReadonlyArrayEmpty(only) || Array.contains(only, gateway);

/** In which ways several things are paid together. Nothing if there is no such way, as each is paid in others. */
export const together = (all: ReadonlyArray<Only>): Option.Option<Only> => {
  const [first, ...others] = Array.filter(all, (only) => Array.isReadonlyArrayNonEmpty(only));
  if (first === undefined) return Option.some([]);
  const common = Array.reduce(others, first, (some: Only, only) => Array.intersection(some, only));
  return Array.isReadonlyArrayEmpty(common) ? Option.none() : Option.some(common);
};

/** In which ways each product is paid. What is of no product is paid in every one. */
export const ofProducts = remembering<(id: ProductId | null) => Only>()(
  "waysOfProducts",
  Database.use(({ read }) =>
    read.select({ id: products.id, ways: products.ways }).from(products).where(ne(products.ways, [])),
  ).pipe(
    Effect.map((found) => {
      const all = HashMap.fromIterable(
        Array.map(found, ({ id, ways: only }): readonly [ProductId, Only] => [id, only]),
      );
      return (id: ProductId | null) =>
        Option.getOrElse(
          Option.flatMap(Option.fromNullOr(id), (known) => HashMap.get(all, known)),
          () => [],
        );
    }),
    Effect.orDie,
    Effect.withSpan("Ways.ofProducts"),
  ),
);

interface Ordered {
  readonly product: { readonly id: ProductId };
}

/** In which ways everything that is in an order is paid together. Nothing if there is no such way. */
export const ofOrder = Effect.fnUntraced(function* ({
  products: ordered,
  renewedServices,
}: {
  readonly products: ReadonlyArray<Ordered & { readonly addons: ReadonlyArray<Ordered> }>;
  readonly renewedServices: ReadonlyArray<{ readonly service: { readonly productId: ProductId | null } }>;
}) {
  const only = yield* ofProducts;
  return together([
    ...Array.flatMap(ordered, (item) => Array.map([item, ...item.addons], ({ product }) => only(product.id))),
    ...Array.map(renewedServices, ({ service }) => only(service.productId)),
  ]);
});

/** Whose money it is, as far as a way asks. */
export interface Payer {
  readonly currency: CurrencyCode;
  readonly groupId: CustomerGroupId | null;
}

export interface WayInUse {
  readonly way: WayView;
  /** What keeps it from taking anything from someone. */
  readonly hindrance: (payer: Payer) => WayHindrance | null;
  /** Whether it takes so much in a currency. Nothing stands for what is not known yet. */
  readonly takes: (amount: Amount, currency: CurrencyCode) => boolean;
}

/** The ways in use, in their order. A provider may take only some currencies, of which its way can convert into one. */
export const inUse = remembering<ReadonlyArray<WayInUse>>()(
  "waysInUse",
  Effect.gen(function* () {
    const offered = yield* Modules.offeredGateways;
    const all = yield* Currencies.list;
    const standard = Array.findFirst(all, Struct.get("isDefault"));
    const limitIn = (limit: OwnAmount | null, code: CurrencyCode) =>
      Option.zipWith(
        Option.all([Option.fromNullOr(limit), standard]),
        Array.findFirst(all, (each) => each.code === code),
        ([own, from], to) => worth(own, from, to),
      );
    return yield* Effect.filterMapEffect(yield* list, (way) => {
      const { convertsTo, currencies, gateway, groups, maximum, minimum } = way;
      const isFor = (groupId: CustomerGroupId | null) =>
        Array.isReadonlyArrayEmpty(groups) || (groupId !== null && Array.contains(groups, groupId));
      return !Array.contains(offered, gateway)
        ? Effect.succeed(Result.failVoid)
        : Modules.gateway(gateway).pipe(
            Effect.map(({ currencies: taken }) => {
              const isIn = (currency: CurrencyCode) =>
                (Array.isReadonlyArrayEmpty(currencies) || Array.contains(currencies, currency)) &&
                (taken === undefined || Array.contains(taken, convertsTo ?? currency));
              return Result.succeed({
                way,
                hindrance: ({ currency, groupId }) => (isIn(currency) ? (isFor(groupId) ? null : "group") : "currency"),
                takes: (amount, currency) =>
                  amount <= 0 ||
                  (!Option.exists(limitIn(minimum, currency), (least) => amount < least) &&
                    !Option.exists(limitIn(maximum, currency), (most) => amount > most)),
              } satisfies WayInUse);
            }),
            Effect.orElseSucceed(() => Result.failVoid),
          );
    });
  }).pipe(Effect.withSpan("Ways.inUse")),
);

/** Which of the ways in use take so much from someone. */
export const taking = (all: ReadonlyArray<WayInUse>, payer: Payer, amount: Amount): ReadonlyArray<WayView> =>
  Array.filterMap(all, ({ hindrance, takes, way }) =>
    hindrance(payer) === null && takes(amount, payer.currency) ? Result.succeed(way) : Result.failVoid,
  );

/** Which of the ways in use the account has, and what is in the way of the others. */
export const tried = Effect.gen(function* () {
  const { customer } = yield* Account;
  return {
    customer: Struct.pick(customer, ["id", "name"]),
    currency: customer.currency,
    ways: Array.map(yield* inUse, ({ hindrance, way: { gateway } }) => ({ gateway, hindrance: hindrance(customer) })),
  } satisfies WaysTried;
}).pipe(Effect.withSpan("Ways.tried"));

const moduleOf = Effect.fnUntraced(function* (gateway: GatewayName) {
  const { gateway: modules } = yield* Registry;
  return yield* Effect.fromOption(Option.fromNullishOr(modules.get(gateway)), () => new NotFound());
});

export const save = Effect.fn("Ways.save")(function* (
  gateway: GatewayName,
  { currencies, groups, ...settings }: WaySettings,
) {
  const { label } = yield* moduleOf(gateway);
  const writer = yield* Writer;
  yield* writer
    .insert(ways)
    .values({ gateway, position: last(ways.position), ...settings })
    .onConflictDoUpdate({ target: ways.gateway, set: settings });
  yield* writer.delete(wayCurrencies).where(eq(wayCurrencies.gateway, gateway));
  yield* writer.delete(wayGroups).where(eq(wayGroups.gateway, gateway));
  if (Array.isReadonlyArrayNonEmpty(currencies)) {
    yield* writer.insert(wayCurrencies).values(Array.map(currencies, (currency) => ({ gateway, currency })));
  }
  if (Array.isReadonlyArrayNonEmpty(groups)) {
    yield* writer.insert(wayGroups).values(Array.map(groups, (groupId) => ({ gateway, groupId })));
  }
  const { language } = yield* officeWording;
  yield* audit({ _tag: "RecordSaved", record: "gateway", name: Modules.labelOf(label, gateway, language) });
});

/** Puts some ways into an order, before those that are not named. */
export const arrange = Effect.fn("Ways.arrange")(function* (gateways: ReadonlyArray<GatewayName>) {
  yield* Effect.forEach(gateways, moduleOf, { discard: true });
  const writer = yield* Writer;
  const rest = Array.filter(
    Array.map(
      yield* writer.select({ gateway: ways.gateway }).from(ways).orderBy(ways.position, ways.gateway),
      Struct.get("gateway"),
    ),
    (gateway) => !Array.contains(gateways, gateway),
  );
  const values = Array.map([...gateways, ...rest], (gateway, position) => ({ gateway, position }));
  if (Array.isReadonlyArrayNonEmpty(values)) {
    yield* writer
      .insert(ways)
      .values(values)
      .onConflictDoUpdate({ target: ways.gateway, set: { position: sql`excluded.position` } });
  }
  yield* audit({ _tag: "RecordsArranged", record: "gateway" });
});
