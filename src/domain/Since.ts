/** What programs ask for from time to time that keep a copy of some records: those that they do not know as they are now. */
import { type DateTime, Schema } from "effect";

/** What a list can be asked for besides, if the log tells what has happened to its entries. */
export const ofLate = { changedSince: Schema.optionalKey(Schema.DateTimeUtcFromString) };

export interface OfLate {
  readonly changedSince?: DateTime.Utc;
}
