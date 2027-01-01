/**
 * Services that compute the sales tax at each address, where every city can have a rate of its own, and that are told what
 * was sold and taxed there, from which the operator files the returns. What they say is charged as it is, for the one
 * document that they were asked about. wsctl knows none of their rates, keeps none and computes nothing with any, as some
 * of them do not allow that.
 */
import type { Effect } from "effect";

import type { Address } from "#domain/Address";
import type { Amount } from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { CountryCode } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** Between whom something is sold, and on which day. */
export interface Trade {
  /** Where the operator is. */
  readonly from: Address;
  /** Where whoever pays is. */
  readonly to: Address;
  /** The day whose taxes count. */
  readonly on: CalendarDate;
  readonly currency: Currency;
}

/** What is sold of one kind, all of it together. */
export interface Priced {
  /** Tells it from other kinds, on every document alike. */
  readonly kind: string;
  /**
   * By what the service knows such things. Empty for what the operator has said nothing of, and nothing for what they never
   * charge a tax on.
   */
  readonly code: string | null;
  /** What it costs, which is more than nothing. */
  readonly amount: Amount;
}

/** What is about to be sold, in one document. */
export interface Question extends Trade {
  /**
   * By what the customer can be told from others. Nothing for somebody who only looks at a cart, or whose account comes with
   * the document.
   */
  readonly customer: CustomerId | null;
  /** Whether what it costs contains the tax, as with a price list for consumers. */
  readonly isIncluded: boolean;
  /** Each kind once, also what nobody taxes. */
  readonly sold: readonly [Priced, ...ReadonlyArray<Priced>];
}

/** What a service says of a document that is about to be written. */
export interface Assessed {
  /** By what it knows what it has computed, if the same can be written down later. Empty if it keeps nothing. */
  readonly reference: string;
  /** The taxes of the state, the city and everybody else together, on each kind in the order of the question. */
  readonly taxes: ReadonlyArray<Amount>;
}

/** What was sold of one kind, all of it together. */
export interface Sold extends Priced {
  /** Without the tax. It is less than nothing if more was taken off than is left. */
  readonly amount: Amount;
  /** The tax that was charged on it. */
  readonly tax: Amount;
}

/** A document of the books that is paid, or a credit note, which says without a sign what it gives back. */
export interface Sale extends Trade {
  /** The number of the document, which no other has. */
  readonly number: string;
  /** The day to whose return it belongs: that on which it was paid, or a credit note was issued. */
  readonly countsOn: CalendarDate;
  /** By what the customer can be told from others. It stays the same for good. */
  readonly customer: CustomerId;
  /** Whether the operator charges this customer no taxes. */
  readonly isExempt: boolean;
  /** Each kind once, and none without an amount. */
  readonly sold: ReadonlyArray<Sold>;
  /**
   * By what the service knows what it has computed for this document, if all taxes on it are of that. It may have
   * forgotten it since. Nothing for a credit note.
   */
  readonly assessed: string | null;
}

/** What a service has written down of a document. */
export interface Recorded {
  /** By what it knows the document. */
  readonly reference: string;
  /** What the tax is by its own account. It can differ from what was charged by a rounding. */
  readonly tax: Amount;
}

/** A service, opened with the settings of the operator. */
export interface TaxService {
  /** Finds out whether the service lets wsctl in, and changes nothing there. */
  readonly trial: Effect.Effect<void, ModuleError>;
  /**
   * The taxes on what somebody is about to buy. Nothing is sold by this, so the service writes nothing down. They are zero
   * where the operator does not have to charge them. Somebody waits for the answer, and it counts for this question alone.
   */
  readonly assess: (question: Question) => Effect.Effect<Assessed, ModuleError>;
  /**
   * Writes down a document. An answer can be lost on its way and the same is asked again, so a number that the service has
   * already is no second sale.
   */
  readonly sold: (sale: Sale) => Effect.Effect<Recorded, ModuleError>;
  /** Writes down a credit note for a document that was written down as `of`. The same holds for its number. */
  readonly returned: (
    note: Sale,
    of: { readonly number: string; readonly on: CalendarDate; readonly reference: string },
  ) => Effect.Effect<Recorded, ModuleError>;
}

/** What a service is, apart from its account. */
export interface Nature {
  /** The countries whose taxes it knows. */
  readonly countries: ReadonlyArray<CountryCode>;
}

/** A service of a plugin. */
export type TaxServiceModule = AccountModule<Nature, TaxService>;
