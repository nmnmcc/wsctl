/** What currencies are worth in each other on a document, where a country wants to read what is owed there in its own. */
import { Array, Effect, Option } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import { Refused } from "#domain/Errors";
import type { CurrencyCode } from "#domain/Text";

import { Database } from "./database/Database.ts";
import { Office } from "./Operation.ts";

/** What one unit of a currency is worth in another by the rates that were published last, or else by those of the operator. */
export const of = Effect.fn("Exchanges.of")(function* (from: CurrencyCode, to: CurrencyCode) {
  const { today } = yield* Office;
  if (from === to) return { rate: 1, on: today };
  const { read } = yield* Database;
  const all = yield* read.query.currencies.findMany({ where: { code: { in: [from, to] } } });
  const named = (code: CurrencyCode) => Array.findFirst(all, (currency) => currency.code === code);
  const { one, other } = yield* Effect.fromOption(
    Option.all({ one: named(from), other: named(to) }),
    () => new Refused({ rule: "national_currency_unknown" }),
  );
  return one.published === null || other.published === null || one.publishedOn === null || other.publishedOn === null
    ? { rate: other.rate / one.rate, on: today }
    : { rate: other.published / one.published, on: CalendarDate.min(one.publishedOn, other.publishedOn) };
});
