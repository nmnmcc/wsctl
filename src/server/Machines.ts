/** What machines do at the moment. Pages ask that every minute for as long as somebody looks at them. */
import { Array, Cache, Context, DateTime, Effect, Exit, Layer, Predicate, String } from "effect";

import type { MachineAddress, MachineRead, ReverseName } from "#domain/Machines";
import { LiveServiceStatus, type ServiceStatus } from "#domain/Vocabulary";

import { beyond } from "./database/Changes.ts";
import { refuse } from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { inquiry, ofAccount } from "./Operation.ts";
import * as Provisioning from "./Provisioning.ts";
import { isOfOwnNetwork } from "./security/Reach.ts";
import * as Services from "./Services.ts";

/** A machine, and the state of its service, as it does something else once that is another one. */
interface Seen extends Provisioning.Subject {
  readonly status: ServiceStatus;
}

/** Some panels answer only so many questions in an hour, and wsctl has more to do there than to look. */
const often: Limits.Limit = { limit: 1000, window: "1 hour" };

/** The network of the operator is nothing that customers learn of. Of a network of IPv6, its first address says where it is. */
const isOutside = ({ address }: MachineAddress): boolean => !isOfOwnNetwork(String.replace(/\/\d+$/, "")(address));

/**
 * Asks the panel of a machine. That it does not answer is nothing that the log should have for every minute: whether
 * servers can be reached is looked at elsewhere, and whoever does something to a machine learns why it was not done.
 */
const ask = Effect.fn("Machines.ask")(
  function* ({ customerId, id }: Seen) {
    const { panel, serverId, service } = yield* Provisioning.live({ customerId, id }, "look");
    if (panel.machine === undefined) return yield* refuse("module_unavailable");
    if (!(yield* Limits.isWithin(["machines", serverId], often))) return null;
    const state = yield* panel.machine(Provisioning.heldOf(service));
    return {
      readAt: yield* DateTime.now,
      ...state,
      addresses: Array.filter(state.addresses, isOutside),
    } satisfies MachineRead;
  },
  Effect.catchTag("ModuleError", () => Effect.succeed(null)),
);

/** What was told of machines, for the many who look at one and for whoever comes back to it at once. */
export class Known extends Context.Service<
  Known,
  Cache.Cache<Seen, Effect.Success<ReturnType<typeof ask>>, Effect.Error<ReturnType<typeof ask>>>
>()("wsctl/server/Machines/Known") {
  static readonly layer = Layer.effect(
    this,
    Cache.makeWith(ask, {
      capacity: 1000,
      // A page that asks every minute gets something new each time.
      timeToLive: (exit) => (Exit.isSuccess(exit) && Predicate.isNotNull(exit.value) ? "50 seconds" : "5 seconds"),
    }),
  );
}

/** What a machine does at the moment. Nothing if its panel does not tell now. */
export const view = Effect.fn("Machines.view")(function* (subject: Provisioning.Subject) {
  yield* beyond;
  // What is known is only for whoever has it now.
  const { status } = yield* inquiry(ofAccount(subject.customerId)(Services.serviceOf(subject.id)));
  if (!(yield* Provisioning.getsTo(status))) return yield* refuse("service_not_active");
  return yield* Effect.flatMap(Known, (known) => Cache.get(known, { ...subject, status }));
});

const forget = (subject: Provisioning.Subject) =>
  Known.use((known) =>
    Effect.forEach(LiveServiceStatus.literals, (status) => Cache.invalidate(known, { ...subject, status }), {
      discard: true,
    }),
  );

/** Does something to a machine, which is not as it was before then. */
export const act = (...asked: Parameters<typeof Provisioning.act>) =>
  Effect.ensuring(Provisioning.act(...asked), forget(asked[0]));

/** Has its panel do something with it that other panels do not know. */
export const doDeed = (...asked: Parameters<typeof Provisioning.doDeed>) =>
  Effect.ensuring(Provisioning.doDeed(...asked), forget(asked[0]));

/** Lets connections of a machine through, or stops them. */
export const letThrough = (...asked: Parameters<typeof Provisioning.letThrough>) =>
  Effect.ensuring(Provisioning.letThrough(...asked), forget(asked[0]));

/** Has one of its addresses lead back to a name. */
export const nameAddress = (subject: Provisioning.Subject, wanted: ReverseName) =>
  Effect.ensuring(Provisioning.nameAddress(subject, wanted), forget(subject));
