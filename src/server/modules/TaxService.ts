/**
 * Services that know the sales tax of each address, where every city can have a rate of its own, and that are told what
 * was sold and taxed there, from which the operator files the returns.
 */
import { Effect, Schema } from "effect";

import type { Address } from "#domain/Address";
import type { Amount } from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import { type Rate, Share } from "#domain/Rate";
import type { CountryCode } from "#domain/Text";

import type { AccountModule } from "../plugins/Module.ts";
import { type ModuleError, undocumented } from "./ModuleError.ts";

/** Between whom something is sold, and on which day. */
export interface Trade {
  /** Where the operator is. */
  readonly from: Address;
  /** Where whoever pays is. */
  readonly to: Address;
  /** The day whose rates count. */
  readonly on: CalendarDate;
}

/** What is sold of one kind, all of it together. */
export interface Sold {
  /** Tells it from other kinds, on every document alike. */
  readonly kind: string;
  /**
   * By what the service knows such things. Empty for what the operator has said nothing of, and nothing for what they never
   * charge a tax on.
   */
  readonly code: string | null;
  /** Without the tax. */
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
  readonly currency: Currency;
  /** By what the customer can be told from others. It stays the same for good. */
  readonly customer: CustomerId;
  /** Whether the operator charges this customer no taxes. */
  readonly isExempt: boolean;
  /** Each kind once, and none without an amount. */
  readonly sold: ReadonlyArray<Sold>;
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
   * The rate of each code at an address, in the order of the codes: the taxes of the state, the city and everybody else
   * together, as a share of the price. Where only a part of the price is taxed, it is as much less. It is nothing where the
   * operator does not have to charge the tax.
   */
  readonly rates: (trade: Trade, codes: ReadonlyArray<string>) => Effect.Effect<ReadonlyArray<Rate>, ModuleError>;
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

/** A rate as wsctl keeps it, to a thousandth of a percent. */
export const rateOf = (percent: number): Effect.Effect<Rate, ModuleError> =>
  Effect.catchTag(Schema.decodeEffect(Share)(Math.round(percent * 1000)), "SchemaError", () => undocumented);
