/** The IP addresses that staff give to a service by hand and take back, such as one that its machine had before wsctl knew it. */
import { Array, Effect, Option, Struct } from "effect";

import type { IpAssignmentId, ServiceId } from "#domain/Ids";
import type { IpAssignmentInput } from "#domain/IpRanges";
import { isOpenService } from "#domain/Vocabulary";

import * as IpRanges from "./IpRanges.ts";
import { refuse } from "./Ledger.ts";
import { asked, auditAccount } from "./Operation.ts";
import * as Services from "./Services.ts";

/** Gives a service an address that staff name, or the next one of a range. Its machine is not told of it. */
export const give = Effect.fn("GivenAddresses.give")(function* (id: ServiceId, input: IpAssignmentInput) {
  const service = yield* Services.serviceOf(id);
  if (!isOpenService(service.status)) return yield* refuse("service_not_in_state");
  const before = Array.map(yield* IpRanges.of(id), Struct.get("id"));
  yield* IpRanges.give(id, input);
  const reference = yield* Services.reference(service);
  return yield* Effect.forEach(
    Array.filter(yield* IpRanges.of(id), (address) => !Array.contains(before, address.id)),
    ({ ip }) => auditAccount({ _tag: "IpAddressGiven", ...reference, ip }),
    { discard: true },
  );
});

/** Takes an address back from a service. It is free for another one from then on. */
export const withdraw = Effect.fn("GivenAddresses.withdraw")(function* (id: ServiceId, assignment: IpAssignmentId) {
  const service = yield* Services.serviceOf(id);
  const held = Array.findFirst(yield* IpRanges.of(id), (address) => address.id === assignment);
  const { ip } = yield* asked(Effect.succeed(Option.getOrUndefined(held)));
  yield* IpRanges.takeBack(id, [assignment]);
  yield* auditAccount({ _tag: "IpAddressReturned", ...(yield* Services.reference(service)), ip });
});
