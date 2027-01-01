/** What machines do at the moment. Pages ask that every minute for as long as somebody looks at them. */
import { Array, Cache, Context, DateTime, Effect, Exit, Layer, Number, Predicate, String } from "effect";

import type { CourseSpan, Gauge, MachineAddress, MachineMoment, MachineRead, ReverseName } from "#domain/Machines";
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

/** In how many parts of how many minutes each span is told, as many as people can tell from each other. */
const parted: Readonly<Record<CourseSpan, { readonly parts: number; readonly minutes: number }>> = {
  hour: { parts: 12, minutes: 5 },
  day: { parts: 24, minutes: 60 },
  week: { parts: 28, minutes: 6 * 60 },
  month: { parts: 30, minutes: 24 * 60 },
};

/** The average of what is known. */
const averageOf = (values: ReadonlyArray<number | null>): number | null => {
  const known = Array.filter(values, Predicate.isNotNull);
  return Array.isReadonlyArrayEmpty(known) ? null : Number.sumAll(known) / known.length;
};

/** What a machine did in each part of a span that ends with the part in which `now` is. */
export const averaged = (
  moments: ReadonlyArray<MachineMoment>,
  span: CourseSpan,
  now: DateTime.Utc,
): ReadonlyArray<MachineMoment> => {
  const { minutes, parts } = parted[span];
  const partOf = (moment: DateTime.Utc) => Math.floor(DateTime.toEpochMillis(moment) / (minutes * 60_000));
  const last = partOf(now);
  return Array.flatMap(Array.range(last - parts + 1, last), (part) => {
    const within = Array.filter(moments, ({ at }) => partOf(at) === part);
    if (Array.isReadonlyArrayEmpty(within)) return [];
    const mean = (gauge: Gauge) => averageOf(Array.map(within, (moment) => moment[gauge]));
    return [
      {
        at: DateTime.makeUnsafe(part * minutes * 60_000),
        load: mean("load"),
        memoryMegabytes: mean("memoryMegabytes"),
        received: mean("received"),
        sent: mean("sent"),
        read: mean("read"),
        written: mean("written"),
      },
    ];
  });
};

/** What a machine did before, as far as its panel tells now. */
export const course = Effect.fn("Machines.course")(
  function* (subject: Provisioning.Subject, span: CourseSpan) {
    yield* beyond;
    const { panel, serverId, service } = yield* Provisioning.live(subject, "look");
    if (!(yield* Provisioning.getsTo(service.status))) return yield* refuse("service_not_active");
    if (panel.course === undefined) return yield* refuse("module_unavailable");
    if (!(yield* Limits.isWithin(["machines", serverId], often))) return null;
    const moments = yield* panel.course(Provisioning.heldOf(service), span);
    return averaged(moments, span, yield* DateTime.now);
  },
  Effect.catchTag("ModuleError", () => Effect.succeed(null)),
);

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
