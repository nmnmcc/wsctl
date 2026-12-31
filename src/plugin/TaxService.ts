/**
 * Services for sales taxes, which know the rate of each address and from which
 * the operator files the returns. One is made with `make`: its settings, the
 * countries whose taxes it knows, and how it is opened with its settings.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { ModuleError } from "#server/modules/ModuleError";
import type { Nature, TaxService } from "#server/modules/TaxService";

import { opening, type Services, type Settings, type TaxServiceKind } from "./Kinds.ts";

export type { Recorded, Sale, Sold, TaxService, Trade } from "#server/modules/TaxService";

/**
 * A rate as wsctl keeps it, from one in percent: to a thousandth of a percent.
 * What is no rate is an answer that makes no sense.
 *
 * @since 0.1.0
 */
export { rateOf } from "#server/modules/TaxService";

/**
 * Makes a service for sales taxes. wsctl asks it for the `rates` of an address
 * before something is billed there, once a month at most, and charges the rate
 * of the tax rule as long as there is no answer. It tells the service of each
 * invoice once that is `paid`, and of the credit notes for it, by the same
 * numbers that the customers see. What the service refuses is shown to staff as
 * a failed job with what it says.
 *
 * **Example** (A service with one rate for all of the United States)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Domain, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open, trade } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Answer = Schema.Struct({ percent: Schema.Number })
 *
 * const house = TaxService.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   countries: [Domain.CountryCode.make("US")],
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const get = (path: string) =>
 *         HttpClientRequest.get(`https://taxes.example.com/${path}`).pipe(
 *           HttpClientRequest.bearerToken(key),
 *           (request) => Http.exchange(verifying, request),
 *           Effect.flatMap(Http.json(Answer))
 *         )
 *       return {
 *         trial: Effect.asVoid(get("me")),
 *         rates: ({ to }, codes) =>
 *           Effect.flatMap(get(`rates/${encodeURIComponent(to.postcode)}`), ({ percent }) =>
 *             Effect.forEach(codes, () => TaxService.rateOf(percent))
 *           ),
 *         sold: ({ number, sold }) =>
 *           Effect.succeed({ reference: number, tax: Money.Amount.sumAll(sold.map(({ tax }) => tax)) }),
 *         returned: ({ number, sold }) =>
 *           Effect.succeed({ reference: number, tax: Money.Amount.sumAll(sold.map(({ tax }) => tax)) })
 *       }
 *     })
 * })
 *
 * const rates = await Effect.runPromise(
 *   open(house, { key: "one" }, () => json({ percent: 10.35 })).pipe(
 *     Effect.flatMap(({ opened }) => opened.rates(trade, ["", "books"])),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(rates, [10350, 10350])
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  countries,
  open,
  settings,
}: Nature & {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<TaxService, ModuleError, Services>;
}): TaxServiceKind<S> => ({ countries, settings, open: opening(settings, open) });
