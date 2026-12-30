/** What services and domains cost until a day, whatever becomes of the prices of the store. */
import { Array, Effect, Order, pipe } from "effect";

import * as Cycle from "#domain/Cycle";
import { DomainId, ServiceId } from "#domain/Ids";
import { oneMore, pageOf } from "#domain/Page";
import { type GuaranteedPrice, type GuaranteedPriceFilter, PricedServiceStatus } from "#domain/PriceChanges";
import { OpenDomainStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import { since } from "./database/Search.ts";
import { Office } from "./Operation.ts";
import { named, pricedFrom } from "./PriceChanges.ts";

const newestFirst = Order.mapInput(Order.flip(Order.String), ({ id }: GuaranteedPrice): string => id);

/** Those whose price is guaranteed today, that which was made last first. */
export const list = Effect.fn("PriceGuarantees.list")(function* (filter: GuaranteedPriceFilter) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const until = { priceGuaranteedUntil: { gte: today } } as const;
  const services = yield* read.query.services.findMany({
    columns: { ...named.service.columns, cycle: true, recurringAmount: true, priceGuaranteedUntil: true },
    where: { ...until, id: since(ServiceId, filter.before), status: { in: [...PricedServiceStatus.literals] } },
    with: { ...named.service.with, customer: named.customer },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  const domains = yield* read.query.domains.findMany({
    columns: { ...named.domain.columns, years: true, recurringAmount: true, priceGuaranteedUntil: true },
    where: { ...until, id: since(DomainId, filter.before), status: { in: [...OpenDomainStatus.literals] } },
    with: { customer: named.customer },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  const guaranteed = (
    {
      id,
      priceGuaranteedUntil,
    }: Pick<(typeof domains)[number] | (typeof services)[number], "id" | "priceGuaranteedUntil">,
    item: Parameters<typeof pricedFrom>[0],
  ): ReadonlyArray<GuaranteedPrice> =>
    priceGuaranteedUntil === null
      ? []
      : Array.map(pricedFrom(item), (priced) => ({ id, ...priced, until: priceGuaranteedUntil }));
  const found = [
    ...Array.flatMap(services, ({ customer, cycle, recurringAmount: now, ...service }) =>
      Cycle.isRecurring(cycle)
        ? guaranteed(service, { customer, domain: null, months: Cycle.monthsOf(cycle), now, service })
        : [],
    ),
    ...Array.flatMap(domains, ({ customer, recurringAmount: now, years, ...domain }) =>
      guaranteed(domain, {
        customer,
        domain: { id: domain.id, name: domain.name },
        months: 12 * years,
        now,
        service: null,
      }),
    ),
  ];
  return pageOf(pipe(found, Array.sortBy(newestFirst), Array.take(oneMore(filter))), filter);
});
