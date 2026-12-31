/**
 * What suppliers have sent to the operator through an access point or a national system for invoices. wsctl asks for the
 * names of what has arrived, takes in each document that it does not have yet, and leaves all of it there as it is.
 */
import type { DateTime, Effect, Stream } from "effect";
import type { NonEmptyReadonlyArray } from "effect/Array";

import type { CalendarDate } from "#domain/CalendarDate";
import type { Money } from "#domain/Money";
import type { BillKind } from "#domain/Vocabulary";

import type { ModuleError } from "./ModuleError.ts";

/** An invoice that a supplier has sent, or a note that corrects one. */
export interface Received {
  readonly kind: BillKind;
  /** The number that the supplier gave it. */
  readonly number: string;
  readonly supplier: { readonly name: string; readonly taxId: string | null };
  readonly issuedOn: CalendarDate;
  readonly dueOn: CalendarDate | null;
  /** With taxes. That of a credit note is above zero too. */
  readonly total: Money;
  /** When it was there. */
  readonly arrivedAt: DateTime.Utc;
  /** The document as the supplier has made it, to the last bit, and then what came with it. wsctl bounds how large they are. */
  readonly files: NonEmptyReadonlyArray<{
    readonly name: string;
    readonly content: Stream.Stream<Uint8Array, ModuleError>;
  }>;
}

/** An inbox, opened with what it is a part of. */
export interface Inbox {
  /**
   * The names of the documents that have arrived since a time, or more than these: wsctl knows which of them it has, and
   * asks for some days more than it would have to, as one can take a while until it is there.
   */
  readonly arrived: (since: DateTime.Utc) => Effect.Effect<ReadonlyArray<string>, ModuleError>;
  /** One of them by its name. */
  readonly fetched: (reference: string) => Effect.Effect<Received, ModuleError>;
}
