/** The files that go with a message, such as the document of an invoice. */
import { Context, Effect } from "effect";

import type { ClearanceId } from "#domain/Ids";
import type { Message } from "#domain/Message";

export interface Enclosure {
  readonly name: string;
  /** Its media type, such as `application/pdf`. */
  readonly type: string;
  readonly content: Uint8Array;
}

/** The files of a message, as what they say was read. */
export interface Enclosing {
  /** What national systems for invoices are still to say before their reader may have them. */
  readonly awaits: ReadonlyArray<ClearanceId>;
  readonly make: Effect.Effect<ReadonlyArray<Enclosure>>;
}
export const nothing: Enclosing = { awaits: [], make: Effect.succeed([]) };

/** Reads what the files of a message say. Without a layer for it there are none. */
export const Enclosures = Context.Reference<(message: Message) => Effect.Effect<Enclosing>>(
  "wsctl/server/mail/Enclosures",
  { defaultValue: () => () => Effect.succeed(nothing) },
);
