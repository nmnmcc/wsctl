/** The account of a service on its way to another server of the same panel. */
import { Schema } from "effect";

import { ServerId } from "./Ids.ts";
import { HostName } from "./Text.ts";

const Megabytes = Schema.Int;

/** Something that the server needs that is to get an account, and whether that is so. */
export const ArrivalCheck = Schema.TaggedUnion({
  /** The plan of the account, which the server has to know. */
  Plan: { name: Schema.String, isMet: Schema.Boolean },
  /** Room for the account while it is copied. Nothing if the panel does not tell, which is not enough. */
  Space: { needed: Schema.NullOr(Megabytes), free: Schema.NullOr(Megabytes), isMet: Schema.Boolean },
  /** The name of the account, which nobody has there. */
  Username: { name: Schema.String, isMet: Schema.Boolean },
  /** The key with which the server gets the account from the one that has it, by the name that it has there. */
  Key: { name: Schema.String, isMet: Schema.Boolean },
});
export type ArrivalCheck = typeof ArrivalCheck.Type;

/** What is known of a server before somebody orders a move to it. */
export const Arrival = Schema.Struct({
  /** What it needs. If anything of it is missing, no move can be ordered. */
  checks: Schema.NonEmptyArray(ArrivalCheck),
  /**
   * Who answers for the domain of the service, and whether it then leads to the new server without anybody's help. Nothing
   * if the service has no domain of its own, or if nobody could tell.
   */
  zone: Schema.NullOr(Schema.Struct({ nameservers: Schema.NonEmptyArray(HostName), isAutomatic: Schema.Boolean })),
});
export type Arrival = typeof Arrival.Type;

/**
 * How far it is. It is `planned` until its time comes, `fetching` while the other server gets the account, and `left` once
 * the service is at the other server and only the old account is still to be deleted. While it is `stopping`, the other
 * server was told to stop and has not ended yet: it may still have come to the end before. A move that `failed` or was
 * `cancelled` has left the service where it was.
 */
export const RelocationStep = Schema.Literals([
  "planned",
  "fetching",
  "stopping",
  "left",
  "done",
  "failed",
  "cancelled",
]);
export type RelocationStep = typeof RelocationStep.Type;

/** Why the old account is not deleted although its days are over. Nobody deletes it as long as one of these is so. */
export const LeavingDoubt = Schema.Literals([
  /** The domain does not lead to the new server, as far as anybody knows. */
  "domain",
  /** A service stands for the account. */
  "record",
  /** The server where the service is now has no account of it, or does not say so. The old one may be the only one left. */
  "absent",
  /** It is not suspended, so somebody uses it. */
  "running",
  /** The panel did not want to delete it. */
  "refused",
]);
export type LeavingDoubt = typeof LeavingDoubt.Type;

const Days = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 90 }));
const Port = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65_535 }));

/** Says to which server the account of a service goes. */
export const RelocationInput = Schema.Struct({
  serverId: ServerId,
  /** Without a time it begins at once. */
  startsAt: Schema.NullOr(Schema.DateTimeUtc),
  /** The port on which the present server takes SSH, by which the other one gets the account. */
  sshPort: Port,
  /** For how many days the old account is kept once the service is at the other server. */
  keptFor: Days,
  /** Whether the customer is told once it is there. */
  isMailed: Schema.Boolean,
});
export type RelocationInput = typeof RelocationInput.Type;

const Place = Schema.Struct({ id: ServerId, name: Schema.String });

/** The last move of a service to another server. One that is over is told of for a week. */
export const Relocation = Schema.Struct({
  step: RelocationStep,
  from: Place,
  to: Place,
  startsAt: Schema.DateTimeUtc,
  /** When the service was at the other server. */
  movedAt: Schema.NullOr(Schema.DateTimeUtc),
  /** When the old account is deleted, or is looked at again. */
  leavesAt: Schema.NullOr(Schema.DateTimeUtc),
  doubt: Schema.NullOr(LeavingDoubt),
  /** Why it failed, in the words of the panel where it has said something. */
  failure: Schema.NullOr(
    Schema.TaggedUnion({
      /** The other server lacked this when its time came. */
      Unready: { lacking: Schema.NonEmptyArray(ArrivalCheck) },
      /** The record of the service was changed in the meantime. */
      Changed: {},
      /** The other server had it for longer than anybody waits. */
      Late: {},
      /** The panel said that all is there, and one of the servers says otherwise. */
      Unclear: {},
      Said: { text: Schema.String },
    }),
  ),
});
export type Relocation = typeof Relocation.Type;

/** What there is to say of the server of a service: its last move, and where it could go. */
export const RelocationView = Schema.Struct({
  relocation: Schema.NullOr(Relocation),
  /** The other servers of its panel. None if it cannot go anywhere now. */
  targets: Schema.Array(Place),
});
export type RelocationView = typeof RelocationView.Type;

/** Whether nothing more comes of it. */
export const isOver = (step: RelocationStep): boolean => step === "done" || step === "failed" || step === "cancelled";

/** Whether something of a move is still to be done, so that no other one can begin. */
export const isUnderWay = (relocation: Pick<Relocation, "step"> | null): boolean =>
  relocation !== null && !isOver(relocation.step);
