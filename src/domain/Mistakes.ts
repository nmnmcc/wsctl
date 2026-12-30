/** What wsctl itself has failed at. */
import { Schema, String } from "effect";

import { MistakeId } from "./Ids.ts";
import { CustomerName } from "./Reference.ts";
import { Device } from "./Sessions.ts";

/** Something at which wsctl itself has failed. Why, stands in the log of the program alone. */
export const MistakeEntry = Schema.Struct({
  id: MistakeId,
  /** The trace of the request. It begins with the code that whoever asked was told. */
  trace: Schema.String,
  method: Schema.String,
  /** The address that was asked for, without what names a record or is secret. */
  path: Schema.String,
  /** Whose account whoever asked had open, if they were signed in as a customer. */
  customer: Schema.NullOr(CustomerName),
  /** With what they came. */
  device: Device,
  createdAt: Schema.DateTimeUtc,
});
export type MistakeEntry = typeof MistakeEntry.Type;

/** What people are told of a trace, as it is short enough to be read out. */
export const codeOf = (trace: string): string => String.slice(0, 8)(trace);

/** The same with each time that wsctl has failed there. */
export const MistakeView = Schema.Struct({
  ...MistakeEntry.fields,
  /** The version of wsctl that has failed. */
  version: Schema.String,
  /** How often it did at this address, this time included. */
  times: Schema.Int,
  /** How many accounts met it. */
  customers: Schema.Int,
  firstAt: Schema.DateTimeUtc,
  lastAt: Schema.DateTimeUtc,
  /** The latest of these times. */
  latest: Schema.Array(MistakeEntry),
});
export type MistakeView = typeof MistakeView.Type;
