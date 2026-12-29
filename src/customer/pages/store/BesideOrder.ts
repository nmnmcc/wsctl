/** An order that is paid with what stands in the form of a provider beside it, before the page goes on. */
import { Effect, Function, Ref } from "effect";

import { type Filled, OpenFields } from "#components/Element";
import type { Placed } from "#domain/Orders";

import { emptied } from "../../Basket.ts";
import { CustomerClient } from "../../Client.ts";
import type { ChosenWay } from "./Ordering.ts";

/** Whether the form of a provider stands beside an order, into which they type what they pay with. */
const hasFields = (way: ChosenWay | null) => way !== null && way.fields !== null;

/**
 * Whether an order is lost if somebody leaves now. While it is paid beside it, the provider may send the browser on to
 * the bank, which is not to be stopped by a question about what was filled in.
 */
export const losing = (way: ChosenWay | null, isUnderway: boolean) =>
  isUnderway && hasFields(way) ? ("nothing" as const) : ("page" as const);

const isLeaving = "pagehide";

/** Does something once whoever waits for this leaves before it has ended: the page, or the whole site. */
const ifLeft = (then: Effect.Effect<void>) => {
  const leaves = () => {
    Effect.runFork(then);
  };
  return <A>(waiting: Effect.Effect<A>): Effect.Effect<A> =>
    Effect.acquireUseRelease(
      Effect.sync(() => window.addEventListener(isLeaving, leaves)),
      () => waiting,
      () => Effect.sync(() => window.removeEventListener(isLeaving, leaves)),
    ).pipe(Effect.onInterrupt(() => then));
};

/**
 * Places an order. If the form of the provider stands beside it, that is looked at first, so that nothing is ordered with
 * a card that is not all there, and then takes what is to be paid. If it does not come to that, the page goes on as it
 * does where no form stands beside the order.
 */
export const ordering = Effect.gen(function* () {
  const { billing } = yield* CustomerClient;
  const open = yield* OpenFields;
  const empties = yield* emptied;

  const paying = Effect.fnUntraced(
    function* ({ id: order, invoice }: Placed, { gateway, isKept }: ChosenWay, { pay }: Filled) {
      if (invoice.status !== "unpaid") return;
      const payload = { gateway, order, keeps: isKept, inFields: true };
      const begun = yield* billing.checkOut({ params: { id: invoice.id }, payload });
      if (begun._tag === "Embedded") yield* pay(begun.element);
    },
    (attempt) => Effect.ignore(attempt),
  );

  return <E, R>(way: ChosenWay | null, isBasket: boolean, place: Effect.Effect<Placed, E, R>) =>
    Effect.gen(function* () {
      const filled = hasFields(way) ? yield* Ref.get(open) : null;
      if (way === null || filled === null) return yield* place;
      yield* filled.check;
      return yield* Effect.uninterruptibleMask((restore) =>
        Effect.tap(place, (placed) =>
          restore(paying(placed, way, filled)).pipe(isBasket ? ifLeft(empties) : Function.identity),
        ),
      );
    });
});
