/**
 * Programs for accounting that get the invoices, credit notes and debit notes of
 * wsctl with whoever pays them. A program is made with `make`: its settings, the
 * currencies that it takes, and how it is opened with its settings.
 *
 * @since 0.1.0
 */
import type { Effect } from "effect";

import type { Bookkeeper, Nature } from "#server/modules/Bookkeeper";
import type { ModuleError } from "#server/modules/ModuleError";

import { type BookkeeperKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Bill, Bookkeeper, Buyer, Payment } from "#server/modules/Bookkeeper";

/**
 * Why nobody but a person can say where a document belongs in the books,
 * whichever the program is: it also takes a payment in advance, has two taxes on
 * the same, or has a tax without a rate. Nothing if none of this is so. Fail
 * with it as `Failure.refused`, beside what the program itself has no place for.
 *
 * **Example** (A document with two taxes)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Bookkeeper, Money } from "@nmnmcc/wsctl/plugin"
 * import { bill } from "@nmnmcc/wsctl/plugin/testing"
 *
 * const secondTax = Money.Amount.Amount.make(5_00)
 *
 * deepStrictEqual(Bookkeeper.obstacleOf(bill), null)
 * deepStrictEqual(
 *   Bookkeeper.obstacleOf({ ...bill, secondTax }),
 *   "The document has two taxes on the same. Enter it by hand."
 * )
 * ```
 *
 * @since 0.1.0
 */
export { obstacleOf } from "#server/modules/Bookkeeper";

/**
 * Whether a program that computes the taxes itself comes to those of a document,
 * from what each rate charges with its tax. It does not where the tax was
 * rounded for each line, and then it would have another sum than the document.
 *
 * **Example** (A tax of a fifth)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Bookkeeper, Money } from "@nmnmcc/wsctl/plugin"
 * import { bill } from "@nmnmcc/wsctl/plugin/testing"
 *
 * const { make } = Money.Amount.Amount
 * const withTax = (tax: number) => ({ ...bill, taxed: [{ percent: 20, amount: make(100_00), tax: make(tax) }] })
 *
 * deepStrictEqual(Bookkeeper.isComputable(withTax(20_00)), true)
 * deepStrictEqual(Bookkeeper.isComputable(withTax(20_03)), false)
 * ```
 *
 * @since 0.1.0
 */
export { isComputable } from "#server/modules/Bookkeeper";

/**
 * Makes a program for accounting. wsctl first has `customer` tell it who pays,
 * and then `enter` gives it the document, once for each document that is issued.
 * What the program refuses is shown to staff as a failed job with what it says,
 * and what could not be reached is tried again. wsctl asks for one document
 * after the other, so that a program that takes few requests has its time.
 *
 * A program with a `pay` is then told what each document got of a payment, by
 * the `id` with which `enter` has answered. One that is opened without it, as
 * it takes none or as its settings say so, is told of none.
 *
 * **Example** (A program that takes euros)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Bookkeeper, Domain, Http, Money, Setting } from "@nmnmcc/wsctl/plugin"
 * import { bill, buyer, database, json, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 * import { HttpClientRequest } from "effect/http"
 *
 * const Entered = Schema.Struct({ id: Schema.String })
 *
 * const house = Bookkeeper.make({
 *   settings: Schema.Struct({ key: Setting.Secret }),
 *   currencies: [Domain.CurrencyCode.make("EUR")],
 *   open: ({ key }) =>
 *     Effect.map(Http.Http, ({ verifying }) => {
 *       const put = (path: string, body: Record<string, unknown>) =>
 *         HttpClientRequest.put(`https://books.example.com/${path}`).pipe(
 *           HttpClientRequest.bearerToken(key),
 *           HttpClientRequest.bodyJsonUnsafe(body),
 *           (request) => Http.exchange(verifying, request),
 *           Effect.flatMap(Http.json(Entered))
 *         )
 *       return {
 *         customer: ({ id, name }) => Effect.map(put(`customers/${id}`, { name }), (entered) => entered.id),
 *         enter: ({ currency, number, total }, customer) =>
 *           Effect.gen(function* () {
 *             const sum = yield* Money.toDecimal({ amount: total, currency }, 2)
 *             const { id } = yield* put(`bills/${encodeURIComponent(number)}`, { customer, sum })
 *             return { id, address: `https://books.example.com/${id}` }
 *           })
 *       }
 *     })
 * })
 *
 * const { address } = await Effect.runPromise(
 *   open(house, { key: "one" }, () => json({ id: "b-7" })).pipe(
 *     Effect.flatMap(({ opened }) => opened.enter(bill, buyer.id)),
 *     Effect.scoped,
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(address, "https://books.example.com/b-7")
 * ```
 *
 * @since 0.1.0
 */
export const make = <S extends Settings>({
  currencies = null,
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<Bookkeeper, ModuleError, Services>;
} & Partial<Nature>): BookkeeperKind<S> => ({ settings, currencies, open: opening(settings, open) });
