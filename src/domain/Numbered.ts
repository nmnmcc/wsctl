/** What people know by its number, for whoever has only that. */
import { Schema } from "effect";

import { RecordId } from "./Matter.ts";

export const NumberedKind = Schema.Literals(["Customer", "Order", "Invoice", "Quote", "Ticket"]);
export type NumberedKind = typeof NumberedKind.Type;

/** What is there with a number, as far as whoever asks may see it. */
export const Numbered = Schema.Struct({
  /** The ID of what has the number, or had it once: a proforma, or a ticket that is part of another one now. */
  id: Schema.NullOr(RecordId),
  /** The number of the newest one, if there is any. */
  latest: Schema.NullOr(Schema.String),
});
export type Numbered = typeof Numbered.Type;
