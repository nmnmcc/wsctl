/** Programs with which the operator, or their accountant, keeps the books. */
import type { Effect } from "effect";

import type { Whereabouts } from "#domain/Address";
import type { Amount } from "#domain/Amount";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { Phone } from "#domain/Phone";
import type { CountryCode, CurrencyCode, Email } from "#domain/Text";
import type { BillKind } from "#domain/Vocabulary";

import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** Whoever pays for an account, as they are now. */
export interface Buyer {
  /** By what the customer can be told from others. It stays the same for good. */
  readonly id: CustomerId;
  readonly name: string;
  /** Empty if there is none. */
  readonly company: string;
  /** Empty if there is none. */
  readonly taxId: string;
  /** Nothing is known of how to reach whoever had an account that was erased. The same holds for the telephone and the place. */
  readonly email: Email | null;
  readonly phone: Phone | null;
  readonly where: Whereabouts | null;
}

/**
 * An invoice, a credit note or a debit note, with what it charges. A credit note says what it takes back without a sign, as
 * on the document.
 */
export interface Bill {
  readonly kind: BillKind;
  readonly number: string;
  /** The number of the invoice that a note corrects. */
  readonly corrects: string | null;
  readonly issuedOn: CalendarDate;
  /** By when an invoice is to be paid. A note does not say so. */
  readonly dueOn: CalendarDate | null;
  readonly currency: Currency;
  /** All of it: what is taxed, the taxes, what is not taxed, and what is paid in advance. */
  readonly total: Amount;
  /**
   * What is sold at each rate, without its tax, and that tax. Under reverse charge, what the buyer owes the tax for, at 0. There
   * is no rate where a service for sales taxes has said the tax.
   */
  readonly taxed: ReadonlyArray<{ readonly percent: number | null; readonly amount: Amount; readonly tax: Amount }>;
  /** What another tax adds on the same, such as that of a province. It is nothing nearly everywhere. */
  readonly secondTax: Amount;
  /** What is sold without taxes. */
  readonly untaxed: Amount;
  /** What becomes credit of the customer, and so is no revenue yet. */
  readonly advance: Amount;
  readonly isReverseCharge: boolean;
  /** The countries of whoever sells and whoever buys, as the document names them. */
  readonly seller: CountryCode | null;
  readonly buyer: CountryCode | null;
  /** The document as the customer has it, a PDF. */
  readonly file: { readonly name: string; readonly content: Uint8Array };
}

/** A program for accounting, opened with the settings of the operator. */
export interface Bookkeeper {
  /** Finds out whether the program lets wsctl in, and changes nothing there. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  /**
   * Has the program know a buyer as they are now, and answers with by what it knows them. `known` is what it has answered
   * the last time, or nothing for one whom it has never been told of. If that is gone there, the buyer is made anew.
   */
  readonly customer: (buyer: Buyer, known: string | null) => Effect.Effect<string, ModuleError>;
  /**
   * Enters a bill of a buyer into the books, and answers with where people find it there, if that has an address. An answer
   * can be lost on its way and the same is asked again, so whoever has a bill of this number and kind already enters nothing.
   */
  readonly enter: (bill: Bill, customer: string) => Effect.Effect<{ readonly address: string | null }, ModuleError>;
}

/** What a program for accounting is, apart from its account. */
export interface Nature {
  /** The currencies that it keeps books in, or nothing if it takes any. It gets no bills in others. */
  readonly currencies: ReadonlyArray<CurrencyCode> | null;
}

/** A program for accounting of a plugin. */
export type BookkeeperModule = AccountModule<Nature, Bookkeeper>;
