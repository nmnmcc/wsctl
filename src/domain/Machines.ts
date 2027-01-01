/** What a machine of a customer does at the moment, as its panel tells it. */
import { Schema } from "effect";

import { OptionValueId } from "./Ids.ts";
import { type MachineAction, MachineConnection } from "./Modules.ts";
import { NamedKey, SshKey } from "./SshKey.ts";
import { HostName } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { Ipv4, Ipv6 } from "./Zone.ts";

/** An address of a machine on the internet. */
export const MachineAddress = Schema.Struct({
  /** An address of IPv4 or IPv6, or the network of IPv6 that belongs to the machine, such as `2001:db8::/64`. */
  address: Schema.String,
  /** The name to which it leads back. Nothing if the panel does not tell. */
  reverse: Schema.NullOr(HostName),
});
export type MachineAddress = typeof MachineAddress.Type;

/**
 * Which connections of a machine get through. What answers to one that was let through gets through in any case, so
 * somebody can work on a machine by SSH that connects to nobody.
 */
export const MachineConnections = Schema.Record(MachineConnection, Schema.Boolean);
export type MachineConnections = typeof MachineConnections.Type;

const Megabytes = Schema.Finite;

/** What is `null` is not told by the panel, or not while the machine is off. */
export const MachineState = Schema.Struct({
  /** Whether it is on. */
  isRunning: Schema.Boolean,
  /** How many processors it has. */
  cores: Schema.NullOr(Schema.Finite),
  /** How much of all its processors is in use: 0 is nothing, and 1 is everything. */
  load: Schema.NullOr(Schema.Finite),
  memoryMegabytes: Schema.NullOr(Megabytes),
  memoryLimit: Schema.NullOr(Megabytes),
  diskMegabytes: Schema.NullOr(Megabytes),
  diskLimit: Schema.NullOr(Megabytes),
  /** Those of IPv4 before the others. */
  addresses: Schema.Array(MachineAddress),
  /** Which connections wsctl lets through. Nothing if it cannot stop any there. */
  connections: Schema.NullOr(MachineConnections),
});
export type MachineState = typeof MachineState.Type;

/** How far back it is told what a machine did. */
export const CourseSpan = Schema.Literals(["hour", "day", "week", "month"]);
export type CourseSpan = typeof CourseSpan.Type;

const BytesPerSecond = Schema.NullOr(Schema.Finite);

/** What a machine did on average from some moment on, until the next one. What is `null` is not told by the panel. */
export const MachineMoment = Schema.Struct({
  at: Schema.DateTimeUtc,
  /** How much of all its processors was in use: 0 is nothing, and 1 is everything. */
  load: Schema.NullOr(Schema.Finite),
  memoryMegabytes: Schema.NullOr(Megabytes),
  /** What came from the network, and what went there. */
  received: BytesPerSecond,
  sent: BytesPerSecond,
  /** What was read from its disk, and what was written there. */
  read: BytesPerSecond,
  written: BytesPerSecond,
});
export type MachineMoment = typeof MachineMoment.Type;

/** All that is measured of a machine. */
export const Gauge = Schema.Literals(["load", "memoryMegabytes", "received", "sent", "read", "written"]);
export type Gauge = typeof Gauge.Type;

/** Whether something makes sense for a machine as it is now, as far as that is known. One that is off has nothing to shut down. */
export const isUseful = (action: MachineAction, machine: Pick<MachineState, "isRunning"> | null): boolean =>
  machine === null || action === "reinstall" || (action === "start") !== machine.isRunning;

/** What a machine did when its panel was asked last. */
export const MachineRead = Schema.Struct({ readAt: Schema.DateTimeUtc, ...MachineState.fields });
export type MachineRead = typeof MachineRead.Type;

/**
 * What lets one browser to the screen and the keyboard of a machine, once and within a minute. The browser connects to the
 * provider itself, or to wsctl where only that gets to the machine.
 */
export const ConsoleAccess = Schema.Struct({
  /** Where a program for VNC over WebSocket connects to. */
  url: Schema.Redacted(Schema.String),
  password: Schema.Redacted(Schema.String),
});
export type ConsoleAccess = typeof ConsoleAccess.Type;

/** An operating system that a machine can have. */
const System = Schema.Struct({ id: OptionValueId, name: TranslatedLine });

/** What its customer can choose when a machine is made anew. */
export const ReinstallOffer = Schema.Struct({
  /** The option of the product for its operating system. Nothing if the product has only one. */
  system: Schema.NullOr(
    Schema.Struct({
      name: TranslatedLine,
      /** What the machine has. Nothing if that was never chosen. */
      value: Schema.NullOr(OptionValueId),
      /** Those that cost the same. For another one, the plan is changed. */
      values: Schema.Array(System),
    }),
  ),
  /** The keys of the machines of the customer, that of this one first. Nothing if its panel takes no key. */
  keys: Schema.NullOr(Schema.Array(NamedKey)),
  /** For how many days a snapshot of the machine as it is now would be kept. Nothing if none can be made. */
  snapshotFor: Schema.NullOr(Schema.Int),
  /** Whether the snapshots that its customer has made are deleted with it. */
  losesSnapshots: Schema.Boolean,
});
export type ReinstallOffer = typeof ReinstallOffer.Type;

/** How a machine is made anew. */
export const Reinstallation = Schema.Struct({
  /** The operating system that it gets, one of those that are offered. `null` leaves the one that it has. */
  system: Schema.NullOr(OptionValueId),
  /** The key that gets in from then on. With `null`, only the password does. */
  sshKey: Schema.NullOr(SshKey),
  /** Whether a snapshot is made before, to which the machine can go back. It is made anew once that is there. */
  snapshot: Schema.Boolean,
});
export type Reinstallation = typeof Reinstallation.Type;

/** The name to which an address of a machine is to lead back. */
export const ReverseName = Schema.Struct({
  /** An address of the machine, or one in its network of IPv6. */
  address: Schema.Union([Ipv4, Ipv6]),
  /** With `null` it gets the name again that it had at first. */
  name: Schema.NullOr(HostName),
});
export type ReverseName = typeof ReverseName.Type;
