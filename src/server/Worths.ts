/** What money was worth in the currency of the operator on the day on which it moved. */
import { type SQL, sql } from "drizzle-orm";

import * as tables from "./database/schema/index.ts";

const { currencies, currencyRates } = tables;

/** The currency of the operator, as every amount names its own. */
export const ownCurrency = sql`(
  select jsonb_build_object('code', standard.code, 'decimals', standard.decimals)
  from ${currencies} as standard where standard.is_default
)`;

/** What the currency of the operator was worth beside another one: by the first of the moments that are meant, in an order. */
const rateBy = (isMeant: SQL, order: SQL) => sql`(
  select ours.rate / theirs.rate
  from ${currencyRates} as theirs
  join ${currencyRates} as ours on ours.since = theirs.since and ours.currency = own.code
  where theirs.currency = used.currency and ${isMeant}
  order by theirs.since ${order}
  limit 1
)`;

/**
 * For each `day` and `currency` of what moved, the `worth` of its smallest unit in that of the operator, by the last rates of the
 * day. For what is older than all rates, the first are taken. Both rates come from the same moment, as at another one the operator
 * may have thought in another currency.
 */
export const worths = (moved: SQL, zone: string): SQL => {
  const isOver = sql`theirs.since < (used.day + 1)::timestamp at time zone ${zone}`;
  return sql`
    select used.day, used.currency, 10::float8 ^ (own.decimals - its.decimals) * case
      when used.currency = own.code then 1
      else coalesce(${rateBy(isOver, sql`desc`)}, ${rateBy(sql`not ${isOver}`, sql`asc`)})
    end as worth
    from (select distinct day, currency from (${moved}) as moved) as used
    join ${currencies} as its on its.code = used.currency
    join ${currencies} as own on own.is_default`;
};

/** An amount in the currency of the operator, each rounded by itself, so that a sum is that of what is listed. */
export const converted = (amount: SQL): SQL => sql`round(((${amount}) * worths.worth)::numeric)::bigint`;

/**
 * What an amount in the currency of a row is worth in that of the operator by the rates of now, in whole units, so that amounts
 * of several currencies can be compared and added up.
 */
export const worth = (amount: SQL): SQL =>
  sql`(${amount}) / (10::float8 ^ ${currencies.decimals} * ${currencies.rate})`;
