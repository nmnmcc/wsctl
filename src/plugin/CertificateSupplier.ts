/**
 * Companies that sell certificates for websites, where the operator buys those
 * that customers want. One is made with `make`: its settings, and how it is
 * opened with them.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { CertificateSupplier } from "#server/modules/CertificateSupplier";
import type { ModuleError } from "#server/modules/ModuleError";

import { type CertificateSupplierKind, opening, type Services, type Settings } from "./Kinds.ts";

export { CertificateName } from "#server/modules/CertificateSupplier";
export type {
  CertificateOffer,
  CertificateState,
  CertificateSupplier,
  Proof,
  ProofKind,
  WantedCertificate,
} from "#server/modules/CertificateSupplier";

/**
 * Makes a supplier of certificates. wsctl makes the request, unless the
 * customer has one, and orders the certificate once its customer has said for
 * which names. It asks with `find` what has become of it, more often at first:
 * what proves the names is entered where wsctl keeps the records of a domain,
 * or else shown to the customer. Before a certificate ends, wsctl has the next
 * one issued with `reissue`, or buys it with `renew` if the order is over.
 *
 * An order that is made again after its answer was lost has the same `key`,
 * and says in `askedAt` when that was. Whoever buys something then must look first
 * whether it is there.
 *
 * **Example** (A supplier with one certificate)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { CertificateSupplier, Http, Setting } from "@nmnmcc/wsctl/plugin"
 * import { database, json, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Order = Schema.Struct({ id: Schema.String })
 * const Standing = Schema.Struct({
 *   chain: Schema.NullOr(Schema.String),
 *   until: Schema.DateTimeUtcFromString
 * })
 *
 * const house = CertificateSupplier.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const ask = (request: HttpClientRequest.HttpClientRequest) =>
 *         Http.exchange(
 *           verifying,
 *           request.pipe(
 *             HttpClientRequest.prependUrl("https://certificates.example.com"),
 *             HttpClientRequest.bearerToken(key)
 *           )
 *         )
 *       const at = (reference: string) => `/orders/${encodeURIComponent(reference)}`
 *       const order = ({ key: name, names, request }: CertificateSupplier.WantedCertificate) =>
 *         HttpClientRequest.put(at(name)).pipe(
 *           HttpClientRequest.bodyJsonUnsafe({ names, request }),
 *           ask,
 *           Effect.flatMap(Http.json(Order)),
 *           Effect.map(({ id }) => id)
 *         )
 *       return {
 *         offers: Effect.succeed([
 *           {
 *             code: "simple",
 *             name: "Simple",
 *             validation: "domain",
 *             months: [12],
 *             names: { included: 1, most: 1 },
 *             wildcards: "none",
 *             proofs: ["dns"]
 *           }
 *         ]),
 *         order,
 *         reissue: (_, wanted) => order(wanted),
 *         find: (reference) =>
 *           ask(HttpClientRequest.get(at(reference))).pipe(
 *             Effect.flatMap(Http.json(Standing)),
 *             Effect.map(({ chain, until }) =>
 *               chain === null
 *                 ? { _tag: "Proving", proofs: [] }
 *                 : { _tag: "Issued", chain, orderUntil: until }
 *             )
 *           ),
 *         cancel: (reference) => Effect.asVoid(ask(HttpClientRequest.delete(at(reference))))
 *       }
 *     })
 * })
 *
 * const standing = await Effect.runPromise(
 *   open(house, { key: "one" }, () => json({ chain: null, until: "2028-01-01T00:00:00Z" })).pipe(
 *     Effect.flatMap(({ opened }) => opened.find("42")),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(standing, { _tag: "Proving", proofs: [] })
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<CertificateSupplier, ModuleError, Services>;
}): CertificateSupplierKind<S> => ({ settings, open: opening(settings, open) });
