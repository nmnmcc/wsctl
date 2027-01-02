/** Programs with which the operator, or their accountant, keeps the books. */
import { Array, type Effect } from "effect";

import type { Whereabouts } from "#domain/Address";
import { type Amount, zero } from "#domain/Amount";
import type { Hindrance } from "#domain/Books";
import type { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, TransactionId } from "#domain/Ids";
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
  /** The customer number, which stays the same as well, and which people can say. */
  readonly number: number;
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
  /** The country whose tax is charged, also where the seller declares it from another one. Nothing if none is, or nobody can say. */
  readonly taxedIn: CountryCode | null;
  /** The countries of whoever sells and whoever buys, as the document names them. */
  readonly seller: CountryCode | null;
  readonly buyer: CountryCode | null;
  /** The document as the customer has it, a PDF. */
  readonly file: { readonly name: string; readonly content: Uint8Array };
}

/** What of a bill only a person can enter into books, whichever the program is. */
const obstacles = {
  advance: "The document also takes a payment in advance. Enter it by hand.",
  two_taxes: "The document has two taxes on the same. Enter it by hand.",
  no_rate: "A service for sales taxes has computed the tax, without a rate. Enter the document by hand.",
} as const satisfies Partial<Record<Hindrance, string>>;

/** Why nobody but a person can say where a bill belongs in the books, whichever the program is. Nothing if anybody can. */
export const hindranceOf = ({
  advance,
  secondTax,
  taxed,
}: Pick<Bill, "advance" | "secondTax" | "taxed">): keyof typeof obstacles | null => {
  if (advance !== zero) return "advance";
  if (secondTax !== zero) return "two_taxes";
  return Array.some(taxed, ({ percent }) => percent === null) ? "no_rate" : null;
};

/** The same as whoever reads of a failure is told it. */
export const obstacleOf = (bill: Pick<Bill, "advance" | "secondTax" | "taxed">): string | null => {
  const hindrance = hindranceOf(bill);
  return hindrance === null ? null : obstacles[hindrance];
};

/**
 * Whether a program that computes the taxes itself comes to those of a bill, from what each rate charges with its tax. It does not
 * where the tax was rounded for each line.
 */
export const isComputable = ({ taxed }: Pick<Bill, "taxed">): boolean =>
  Array.every(taxed, ({ amount, percent, tax }) => {
    const rate = percent ?? 0;
    return Math.round(((amount + tax) * rate) / (100 + rate)) === tax;
  });

/** What a document got of money that moved, or what went back from it. */
export interface Payment {
  /** By what it can be told from every other one. It stays the same for good. */
  readonly id: TransactionId;
  readonly document: Pick<Bill, "kind" | "number">;
  readonly paidOn: CalendarDate;
  /** It is negative if the money went back to the customer, also where a credit note says so. */
  readonly amount: Amount;
  readonly currency: Currency;
  /** What staff call the payment provider or the way by which it came. */
  readonly through: string;
  /** By what the payment provider knows it. */
  readonly reference: string;
  /** The payment that this one takes out of the books again, such as a direct debit that the bank has returned. */
  readonly strikes: Pick<Payment, "id" | "reference"> | null;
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
   * Enters a bill of a buyer into the books, and answers with by what the program knows it and where people find it there, if
   * that has an address. An answer can be lost on its way and the same is asked again, so whoever has a bill of this number
   * and kind already enters nothing.
   */
  readonly enter: (
    bill: Bill,
    customer: string,
  ) => Effect.Effect<{ readonly id: string; readonly address: string | null }, ModuleError>;
  /**
   * Notes a payment of a bill that it has, by what it knows the bill. Like a bill, the same payment can be told twice. A
   * program without this is told of no payments, be it that it takes none or that the operator does not want that.
   */
  readonly pay?: (payment: Payment, bill: string) => Effect.Effect<void, ModuleError>;
}

/** What a program for accounting is, apart from its account. */
export interface Nature {
  /** The currencies that it keeps books in, or nothing if it takes any. It gets no bills in others. */
  readonly currencies: ReadonlyArray<CurrencyCode> | null;
}

/** A program for accounting of a plugin. */
export type BookkeeperModule = AccountModule<Nature, Bookkeeper>;
