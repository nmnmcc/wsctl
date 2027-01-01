/**
 * National systems for invoices. In some countries an authority is told of each invoice and of each note that corrects one,
 * in a file of its own form. In some of them the document is good only once the system has given it a number, in others the
 * records follow each other, and each holds something of the one before.
 *
 * A document is told in two steps. First its file is written, in a transaction that nothing else writes one in. Then what
 * was written is sent, as often as it takes until there is an answer, and it stays the same every time.
 */
import type { DateTime, Duration, Effect, Schema } from "effect";
import type { NonEmptyReadonlyArray } from "effect/Array";

import type { CalendarDate } from "#domain/CalendarDate";
import type { Document, Mark } from "#domain/Clearances";
import type { ClearanceId } from "#domain/Ids";
import type { CountryCode, CurrencyCode } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import type { Inbox } from "./Inbox.ts";
import type { ModuleError } from "./ModuleError.ts";

/** What was made of a document for a system. */
export interface Written {
  /** The file as text, which is what the system gets. */
  readonly content: string;
  /** What the driver has to know again of it, such as its name or its hash, whose form is its own matter. */
  readonly memory: Schema.Json;
  /** The last day on which the system may be told, if the law says one. */
  readonly until: CalendarDate | null;
  /** What the document shows already now, or nothing until the system has taken it. */
  readonly mark: Mark | null;
}

/** A document of the same invoice that the system has taken. */
export interface Taken {
  readonly document: Document;
  readonly registered: string | null;
  /** Nothing if somebody has told the system by another way. */
  readonly memory: Schema.Json | null;
}

/** What was before a document is written. */
export interface Before {
  /** The invoice and the notes for it that the system has taken, the oldest first. Empty if it does not know the invoice. */
  readonly taken: ReadonlyArray<Taken>;
  /** What the driver knew of the same document each time that the system has refused it, the oldest first. */
  readonly refused: ReadonlyArray<Schema.Json>;
  /** What the driver knew of the document that was written last, whichever it was and whatever became of it. */
  readonly last: Schema.Json | null;
  /** When this one is written. */
  readonly now: DateTime.Utc;
}

/** A document that was written. */
export interface Record extends Pick<Written, "content" | "memory"> {
  /** Tells it from all others, also from another try of the same document. */
  readonly id: ClearanceId;
  readonly document: Document;
  readonly writtenAt: DateTime.Utc;
}

/** A document that a system works on, with the name by which it was said to be asked for. */
export interface Sent extends Record {
  readonly reference: string;
}

/** What a system says of a document. */
export type Outcome =
  /** It has not come there, and is sent once more. */
  | { readonly state: "waiting" }
  /** It works on it, and is asked later by this name. */
  | { readonly state: "sent"; readonly reference: string }
  /** It has taken it, under a number if it gives one. What the document shows from now on comes in place of what it showed. */
  | { readonly state: "accepted"; readonly registered: string | null; readonly mark: Mark | null }
  /** It does not want it as it is, for this reason in the words of the system. */
  | { readonly state: "refused"; readonly detail: string };

/** A system, opened with the settings of the operator. */
export interface InvoiceSystem {
  /** Finds out whether the system lets wsctl in, and tells it of nothing. */
  readonly trial: Effect.Effect<void, ModuleError>;
  /**
   * Writes the file for a document, or nothing if the system does not want to know of such a one. It asks nobody. What lacks
   * for the file is refused in words for the staff.
   */
  readonly write: (document: Document, before: Before) => Effect.Effect<Written | null, ModuleError>;
  /**
   * Sends documents, in the order in which they were written, and says of each what came of it. An answer can be lost on
   * its way and the same is sent again, so what the system has already is taken and no second document. Some systems want
   * to rest until they are sent more.
   */
  readonly submit: (
    records: NonEmptyReadonlyArray<Record>,
  ) => Effect.Effect<
    { readonly outcomes: ReadonlyArray<Outcome>; readonly rest: Duration.Duration | null },
    ModuleError
  >;
  /** Asks what has become of documents that were sent, no more at once than go at once, and says it of each. */
  readonly progress: (records: NonEmptyReadonlyArray<Sent>) => Effect.Effect<ReadonlyArray<Outcome>, ModuleError>;
  /** What suppliers have sent to the operator through it, unless it does not hand that out. */
  readonly inbox: Inbox | null;
}

/** What a system is, apart from the account of the operator. */
export interface Nature {
  /** The country whose sellers tell it of their invoices. */
  readonly country: CountryCode;
  /** The currency in which it wants to know the taxes. */
  readonly currency: CurrencyCode;
  /** Whether a document is good only once the system has taken it, so that the customer does not get it before. */
  readonly isAwaited: boolean;
  /**
   * Whether it is told of all that was written, one after the other, whatever became of what was before. Otherwise a note
   * waits until the system has taken the invoice, and is not told if it has refused that.
   */
  readonly isChained: boolean;
  /** Whether buyers are found by an address that they have in it. */
  readonly isAddressed: boolean;
  /** So many documents go at once. */
  readonly most: number;
}

/** A system of a plugin. */
export type InvoiceSystemModule = AccountModule<Nature, InvoiceSystem>;
