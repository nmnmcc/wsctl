/**
 * Signs what goes to a program that has to know that wsctl sent it, in the way
 * of Standard Webhooks, as the notifications of wsctl are signed. So one check
 * is enough for a program that gets both.
 *
 * **Example** (A signed body)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { NodeCrypto } from "@effect/platform-node"
 * import { Signing } from "@nmnmcc/wsctl/plugin"
 * import { Effect, Redacted } from "effect"
 *
 * const secret = Redacted.make("whsec_AAECAwQFBgcICQoLDA0ODxAREhMUFRYX")
 * const headers = Effect.fromOption(Signing.keyIn(secret)).pipe(
 *   Effect.flatMap((key) => Signing.signed("msg_1", '{"action":"test"}', [key])),
 *   Effect.provide(NodeCrypto.layer)
 * )
 *
 * Effect.runPromise(headers).then((sent) => deepStrictEqual(sent["webhook-id"], "msg_1"))
 * ```
 *
 * @since 0.1.0
 */
export { keyIn, signed, type SigningKey } from "#server/modules/Signing";
