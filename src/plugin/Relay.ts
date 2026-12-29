/**
 * Services that deliver the emails of wsctl and are spoken to over HTTP, where
 * a mail server cannot be reached or is not wanted. A service is made with
 * `make`: its settings, and how it is opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { ModuleError } from "#server/modules/ModuleError";
import type { Relay } from "#server/modules/Relay";

import { opening, type RelayKind, type Services, type Settings } from "./Kinds.ts";

export type { Letter, Relay } from "#server/modules/Relay";

/**
 * Makes a service that delivers emails. `from` is the address from which they
 * come, and `send` hands over a letter for one reader. Fail with
 * `Failure.refused` only for a letter that the service will never take, as
 * wsctl gives that one up. With any other failure it tries again later.
 *
 * **Example** (A service that takes a letter as a whole)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Domain, Failure, Http, Relay, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, ok, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const house = Relay.make({
 *   settings: Schema.Struct({ from: Setting.Email, key: Setting.Secret }),
 *   open: ({ from, key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => ({
 *       from,
 *       send: ({ to, whole }) =>
 *         Effect.gen(function* () {
 *           const answer = yield* Http.exchange(
 *             verifying,
 *             HttpClientRequest.post("https://mail.example.com/letters").pipe(
 *               HttpClientRequest.setUrlParam("to", to.address),
 *               HttpClientRequest.bearerToken(key),
 *               HttpClientRequest.bodyUint8Array(yield* whole, "message/rfc822")
 *             )
 *           )
 *           if (!Http.isSuccess(answer)) yield* Failure.unreachable(answer.text)
 *         })
 *     }))
 * })
 *
 * const reader = { name: "Ada", address: Domain.Email.make("ada@example.com") }
 * const asked = await Effect.runPromise(
 *   open(house, { from: "billing@example.com", key: "one" }, () => ok("")).pipe(
 *     Effect.tap(({ opened }) =>
 *       opened.send({
 *         from: { name: "Example", address: opened.from },
 *         to: reader,
 *         replyTo: null,
 *         subject: "Welcome",
 *         text: "Hello",
 *         html: "<p>Hello</p>",
 *         headers: {},
 *         isBulk: false,
 *         enclosures: [],
 *         whole: Effect.succeed(new TextEncoder().encode("Subject: Welcome"))
 *       })
 *     ),
 *     Effect.flatMap(({ received }) => received),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(asked.map(({ url }) => url.search), ["?to=ada%40example.com"])
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Relay, ModuleError, Services>;
}): RelayKind<S> => ({ settings, open: opening(settings, open) });
