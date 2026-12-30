/**
 * Deciders: rules of an operator that wsctl has no setting for. A decider says
 * what a product, a domain or another plan costs somebody, what is added to a
 * cart or taken off it, what an affiliate earns, and whether a late fee or a
 * suspension waits. One is made with `make`: its settings, how it is opened with
 * them, and what it decides.
 *
 * wsctl asks one question at a time and does the rest itself: it checks the
 * answer, charges the taxes, writes the reason on the cart and the invoice, and
 * keeps on record who has decided what, and what it would have been else. A
 * decider reads, and changes nothing. If one fails, nothing is sold at another
 * price instead: whoever orders is told that it does not work just now, a fee or
 * a suspension waits for the next day, and staff see the failure.
 *
 * **Example** (A tenth less for ten or more of a product)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Decider, Money, Setting } from "@nmnmcc/wsctl/plugin"
 * import { asked, database, open } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Schema } from "effect"
 *
 * const volume = Decider.make({
 *   settings: Schema.Struct({ from: Setting.Number }),
 *   open: ({ from }) => Effect.succeed({ from }),
 *   decides: {
 *     Product: ({ price, together }, { from }) =>
 *       Effect.succeed(
 *         together < from
 *           ? null
 *           : { price: Money.Amount.scale(price, 90, 100), reason: { en: `10% less from ${from} on` } }
 *       )
 *   }
 * })
 *
 * const decided = open(volume, { from: 10 }).pipe(
 *   Effect.flatMap(({ opened }) =>
 *     opened.decide("Product", { ...asked.Product, together: 12, price: Money.Amount.Amount.make(500) })
 *   ),
 *   Effect.scoped,
 *   Effect.provide(database())
 * )
 *
 * deepStrictEqual((await Effect.runPromise(decided))?.price, 450)
 * ```
 *
 * @since 0.1.0
 */
import { Effect } from "effect";

import { type Decides, pointsOf } from "#server/modules/Decider";
import type { ModuleError } from "#server/modules/ModuleError";

import { type DeciderKind, opening, type Services, type Settings } from "./Kinds.ts";

export type { Answers, Asked, Decider, Decides, Item, Party, Plan, Question, Questions } from "#server/modules/Decider";

/**
 * Makes a decider. What it decides gets the question and what `open` has given,
 * and answers `null` where wsctl shall go on as it would without it. It may read
 * the database, such as the tables of its plugin, and has two seconds for that.
 * It asks no other system: an order is not to wait for one. The same question on
 * the same day has the same answer, as a cart is priced again when it is ordered.
 *
 * If several plugins decide about the same, the first that has an answer counts.
 * Only what they add to a cart or take off it adds up.
 *
 * @since 0.1.0
 */
export const make = <S extends Settings, O>({
  decides,
  open,
  settings,
}: {
  readonly settings: S;
  readonly open: (settings: S["Type"]) => Effect.Effect<O, ModuleError, Services>;
  readonly decides: Decides<NoInfer<O>>;
}): DeciderKind<S> => ({
  settings,
  decides: pointsOf(decides),
  open: opening(settings, (given) =>
    Effect.map(open(given), (opened) => ({
      decide: (point, question) => Effect.suspend(() => decides[point]?.(question, opened) ?? Effect.succeed(null)),
    })),
  ),
});
