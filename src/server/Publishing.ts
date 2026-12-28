/**
 * Has rules of the operator hold. An overdue notice has told customers when their services are suspended, so whoever moves
 * that day can have them hear of it.
 */
import { Effect, Stream } from "effect";

import type { GuardedPublication } from "#domain/SettingsVersions";

import { counting } from "./Consequences.ts";
import { mailCustomer } from "./Jobs.ts";
import { Office } from "./Operation.ts";
import * as OwnWords from "./OwnWords.ts";
import * as Settings from "./Settings.ts";
import * as Simulation from "./Simulation.ts";

/** The invoices about which there is a mail. Nobody hears that nothing is suspended any more, as they can do nothing about it. */
const corrected = (now: number | null, { suspendAfter = now, tellsCustomers = false }: GuardedPublication) =>
  tellsCustomers
    ? Stream.filter(
        Simulation.movedBetween({ now, next: suspendAfter }, { isAnnounced: true }),
        ({ drafted }) => drafted !== null,
      )
    : Stream.empty;

/** Has some rules hold from now on, and answers the number of the version that holds then. */
export const publish = Effect.fn("Publishing.publish")(function* (publication: GuardedPublication) {
  const { ownWords, suspendAfter } = yield* Settings.locked;
  const number = yield* Settings.save(publication);
  yield* OwnWords.note(ownWords, publication.ownWords ?? ownWords);
  yield* Stream.runForEach(corrected(suspendAfter, publication), ({ invoice: { customerId, id }, now }) =>
    mailCustomer(customerId, { _tag: "SuspensionMoved", invoiceId: id, was: now }),
  );
  return number;
});

/** What that would bring with it. */
export const foresee = Effect.fn("Publishing.foresee")(function* (publication: GuardedPublication) {
  const { settings } = yield* Office;
  return counting("Mails", yield* Stream.runCount(corrected(settings.suspendAfter, publication)));
});
