/**
 * Sources of exchange rates, such as a central bank or a service that knows
 * currencies which the European Central Bank does not publish. A source is
 * made with `make`: its settings, and how it is opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { RateSource } from "#server/modules/ExchangeRates";
import type { ModuleError } from "#server/modules/ModuleError";

import { opening, type RateSourceKind, type Services, type Settings } from "./Kinds.ts";

export type { Published, RateSource } from "#server/modules/ExchangeRates";

/**
 * Makes a source of exchange rates. `latest` gives the rates that it has
 * published last, with their day: what one and the same amount is in each
 * currency, whichever that is. wsctl asks when staff look the rates up, and
 * once a day if they want that. A currency gets the rate of the first source
 * that has one, and the European Central Bank is the last of them.
 *
 * **Example** (A bank that publishes two currencies)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Domain, RateSource } from "@nmnmcc/wsctl/plugin"
 * import { database, ok, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, HashMap, Schema } from "effect"
 *
 * const house = RateSource.make({
 *   settings: Schema.Struct({}),
 *   open: () =>
 *     Effect.succeed({
 *       latest: Effect.succeed({
 *         day: Domain.CalendarDate.make("2026-01-02"),
 *         rates: HashMap.make([Domain.CurrencyCode.make("USD"), 1], [Domain.CurrencyCode.make("KES"), 129.2])
 *       })
 *     })
 * })
 *
 * const told = await Effect.runPromise(
 *   open(house, {}, () => ok("")).pipe(
 *     Effect.flatMap(({ opened }) => opened.latest),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(HashMap.size(told.rates), 2)
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<RateSource, ModuleError, Services>;
}): RateSourceKind<S> => ({ settings, open: opening(settings, open) });
