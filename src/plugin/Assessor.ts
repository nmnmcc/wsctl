/**
 * Services that say how likely an order is a fraud, such as one that was paid
 * with a stolen card. A service is made with `make`: its settings, and how it
 * is opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { Assessor } from "#server/modules/Assessor";
import type { ModuleError } from "#server/modules/ModuleError";

import { type AssessorKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Assessment, Assessor, Placed } from "#server/modules/Assessor";

/**
 * Makes a service that assesses orders. `assess` is told of an order that a
 * customer has placed, and answers how likely it is a fraud, why, and whether
 * staff have to look at it before anything of it is set up. Tell the service
 * no more than it needs. A failure lets nothing pass: the order waits, and the
 * service is asked again later.
 *
 * **Example** (A service that knows networks)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Assessor, Http, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open, order } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const house = Assessor.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => ({
 *       assess: ({ ip }) =>
 *         Effect.gen(function* () {
 *           const answer = yield* Http.exchange(
 *             verifying,
 *             HttpClientRequest.get("https://networks.example.com/risk").pipe(
 *               HttpClientRequest.setUrlParam("ip", ip ?? ""),
 *               HttpClientRequest.bearerToken(key)
 *             )
 *           )
 *           const { risk } = yield* Http.json(Schema.Struct({ risk: Schema.Finite }))(answer)
 *           return { score: risk, reasons: [], reference: "", isSuspicious: risk > 50 }
 *         })
 *     }))
 * })
 *
 * const answer = await Effect.runPromise(
 *   open(house, { key: "one" }, () => json({ risk: 80 })).pipe(
 *     Effect.flatMap(({ opened }) => opened.assess(order)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(answer.isSuspicious, true)
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Assessor, ModuleError, Services>;
}): AssessorKind<S> => ({ settings, open: opening(settings, open) });
