/**
 * Services at which people show the second step of signing in, beside the
 * authenticators and passkeys that wsctl knows by itself. A service either looks
 * at a code that somebody types or a key does, or asks them on pages of its own.
 *
 * @since 0.1.0
 */
import { Effect } from "effect";

import { Audience } from "#domain/SecondSteps";
import type { ModuleError } from "#server/modules/ModuleError";
import type { ByCode, ByVisit } from "#server/modules/SecondStep";

import { opening, type SecondStepKind, type Services, type Settings } from "./Kinds.ts";
import * as Setting from "./Setting.ts";

export type { Arrival, ByCode, ByVisit, Departure, ShownCode } from "#server/modules/SecondStep";

/**
 * The setting with which the operator says who can set this up: everyone, the
 * staff, or customers. Every service has it as `audience`, and wsctl has the
 * words for it.
 *
 * @since 0.1.0
 */
export const audience = Setting.Choice(Audience.literals);

/** The settings of a service, which say who can set it up. */
type StepSettings = Settings & { readonly fields: { readonly audience: typeof audience } };

/**
 * Makes a service that looks at codes. wsctl counts wrong ones, and keeps as whom the
 * service knows somebody when they set it up, so `whose` answers with the same each
 * time. Whoever has several keys sets up each of them.
 *
 * **Example** (A service that knows the number of a key)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Http, SecondStep, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Redacted, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Verdict = Schema.Struct({ key: Schema.NullOr(Schema.String) })
 *
 * const keys = SecondStep.byCode({
 *   settings: Schema.Struct({ audience: SecondStep.audience, address: Setting.Address }),
 *   open: Effect.fnUntraced(function* ({ address, audience }) {
 *     const { verifying } = yield* Http.Http
 *     return {
 *       audience,
 *       whose: ({ code }) =>
 *         Http.exchange(
 *           verifying,
 *           HttpClientRequest.bodyUrlParams(HttpClientRequest.post(address), { code: Redacted.value(code) })
 *         ).pipe(
 *           Effect.flatMap(Http.json(Verdict)),
 *           Effect.map(({ key }) => key)
 *         )
 *     }
 *   })
 * })
 *
 * const settings = { address: "https://keys.example.com/check", audience: "staff" }
 * const holder = await Effect.runPromise(
 *   Effect.gen(function* () {
 *     const { opened } = yield* open(keys, settings, () => json({ key: "4711" }))
 *     return opened.shape === "code"
 *       ? yield* opened.whose({ email: "ada@example.com", code: Redacted.make("123456") })
 *       : null
 *   }).pipe(Effect.scoped, Effect.provide(database()))
 * )
 *
 * deepStrictEqual(holder, "4711")
 * ```
 *
 * @since 0.1.0
 */
export const byCode = <S extends StepSettings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Omit<ByCode, "shape">, ModuleError, Services>;
}): SecondStepKind<S> => ({
  shape: "code",
  settings,
  open: opening(settings, (entered) => Effect.map(open(entered), (opened): ByCode => ({ shape: "code", ...opened }))),
});

/**
 * Makes a service that asks people on pages of its own. Their browser goes to where
 * `depart` says, and comes back to `back` with an answer in the address. That holds
 * the `state` of the departure, and `arrive` asks the service itself whether the
 * rest of it is true. wsctl takes each answer once, and only from the browser that left.
 *
 * @since 0.1.0
 */
export const byVisit = <S extends StepSettings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Omit<ByVisit, "shape">, ModuleError, Services>;
}): SecondStepKind<S> => ({
  shape: "visit",
  settings,
  open: opening(settings, (entered) => Effect.map(open(entered), (opened): ByVisit => ({ shape: "visit", ...opened }))),
});
