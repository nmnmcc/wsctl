/**
 * Services for sales taxes, which compute the tax at each address and from
 * which the operator files the returns. One is made with `make`: its settings,
 * the countries whose taxes it knows, and how it is opened with its settings.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { ModuleError } from "#server/modules/ModuleError";
import type { Nature, TaxService } from "#server/modules/TaxService";

import { opening, type Services, type Settings, type TaxServiceKind } from "./Kinds.ts";

export type { Assessed, Priced, Question, Recorded, Sale, Sold, TaxService, Trade } from "#server/modules/TaxService";

/**
 * Makes a service for sales taxes. wsctl has it `assess` each document that it
 * is about to write, and each cart and order that somebody looks at before. It
 * charges the amounts as they are and keeps no rate. If there is no answer, the
 * rate of the tax rule counts for that document. It tells the service of each
 * invoice once that is `sold`, which is when it is paid, and of the credit
 * notes for it, by the same numbers that the customers see. What the service
 * refuses is shown to staff as a failed job with what it says.
 *
 * **Example** (A service that says the tax on each kind of what is sold)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Domain, Http, Money, Setting, TaxService } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open, question } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Answer = Schema.Struct({ cents: Schema.Array(Money.Amount.Amount) })
 *
 * const house = TaxService.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   countries: [Domain.CountryCode.make("US")],
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const ask = (about: object) =>
 *         HttpClientRequest.post("https://taxes.example.com/orders").pipe(
 *           HttpClientRequest.bearerToken(key),
 *           HttpClientRequest.bodyJsonUnsafe(about),
 *           (request) => Http.exchange(verifying, request),
 *           Effect.flatMap(Http.json(Answer))
 *         )
 *       return {
 *         trial: Effect.asVoid(ask({})),
 *         assess: ({ isIncluded, sold, to }) =>
 *           Effect.map(ask({ isIncluded, sold, zip: to.postcode }), ({ cents }) => ({ reference: "", taxes: cents })),
 *         sold: ({ number, sold }) =>
 *           Effect.succeed({ reference: number, tax: Money.Amount.sumAll(sold.map(({ tax }) => tax)) }),
 *         returned: ({ number, sold }) =>
 *           Effect.succeed({ reference: number, tax: Money.Amount.sumAll(sold.map(({ tax }) => tax)) })
 *       }
 *     })
 * })
 *
 * const { taxes } = await Effect.runPromise(
 *   open(house, { key: "one" }, () => json({ cents: [1035] })).pipe(
 *     Effect.flatMap(({ opened }) => opened.assess(question)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(taxes, [1035])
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
