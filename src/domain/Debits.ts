/**
 * Debits that the operator collects through their own bank, as SEPA has them. A customer gives a mandate for their account,
 * wsctl gathers what is to be taken from it, and staff hand that in at the bank as a file.
 */
import { Array, Schema, String } from "effect";

import { Address } from "./Address.ts";
import { inBankLetters } from "./BankLetters.ts";
import { compact } from "./BankTransfers.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { leavesOne } from "./CheckDigits.ts";
import { BankAccount, isIban } from "./Electronic.ts";
import { memberStates } from "./EuropeanUnion.ts";
import { DebitFileId, DebitId } from "./Ids.ts";
import { GatewayName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { inParts } from "./Page.ts";
import { Party } from "./Party.ts";
import { expects, fitting } from "./Problem.ts";
import { CustomerName, InvoiceName } from "./Reference.ts";
import { CurrencyCode, Line } from "./Text.ts";

/** The only currency in which banks take such debits. */
export const debitCurrency = CurrencyCode.make("EUR");

/** Who takes the money. */
export const Creditor = Schema.Struct({
  /** As the bank of the customer names them. */
  name: Schema.String,
  /** What the central bank of their country has given them, such as `DE98ZZZ09999999999`. */
  identifier: Schema.String,
  /** The IBAN of the account on which the money arrives. */
  number: Schema.String,
  /** The code of its bank, which only few banks still want to have. */
  bic: Schema.String,
});
export type Creditor = typeof Creditor.Type;

/**
 * Whether the identifier of a creditor is one: its country, two check digits, three characters that count for nothing, and
 * what the country has given.
 *
 * **Example** (The one that the Bundesbank has for tests)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert/strict";
 *
 * import { isCreditorId } from "#domain/Debits";
 *
 * deepStrictEqual(isCreditorId("DE98 ZZZ 09999999999"), true);
 * deepStrictEqual(isCreditorId("DE98 001 09999999999"), true);
 * deepStrictEqual(isCreditorId("DE97 ZZZ 09999999999"), false);
 * ```
 */
export const isCreditorId = (text: string): boolean => {
  const id = compact(text);
  return (
    /^[A-Z]{2}\d{2}[A-Z0-9]{3}[A-Z0-9]{1,28}$/u.test(id) && leavesOne(`${String.slice(7)(id)}${String.slice(0, 4)(id)}`)
  );
};

/** The countries of the European Economic Area, as the number of an account begins there. */
const within: ReadonlyArray<string> = [...memberStates, "IS", "LI", "NO"];

/** The others whose banks take part. */
const beyond: ReadonlyArray<string> = ["AD", "AL", "CH", "GB", "GI", "MC", "MD", "ME", "MK", "RS", "SM", "VA"];

const countryOf = (number: string): string => String.slice(0, 2)(compact(number));

/** Whether money can be taken from an account by such a debit. */
export const isDebitable = (number: string): boolean =>
  isIban(compact(number)) && Array.contains([...within, ...beyond], countryOf(number));

/**
 * Whether banks also want to know where the holder of an account lives, which they do if one of the two accounts is outside
 * the European Economic Area.
 */
export const needsAddress = (number: string): boolean => Array.contains(beyond, countryOf(number));

/** Whose account it is, as their bank knows them. */
export const AccountHolder = Line.check(
  Schema.isMaxLength(70),
  Schema.makeFilter((name) => inBankLetters(name) !== "", expects("bank_letters")),
);

/** The IBAN of an account from which money can be taken. */
export const DebitableAccount = BankAccount.check(Schema.makeFilter(isDebitable, expects("sepa_iban")));

/** What the banks call a mandate. They take no other letters in it. */
export const MandateReference = Line.check(
  Schema.isPattern(/^[A-Za-z0-9/?:().,'+ -]{1,35}$/, {
    expected: "at most 35 letters that banks know",
    problem: { _tag: "Unknown" },
  }),
);

/** The account from which somebody lets the operator take money. */
export const MandateInput = Schema.Struct({
  holder: AccountHolder,
  number: DebitableAccount,
  /** Where the holder lives. It is needed if one of the two accounts is outside the European Economic Area. */
  address: Schema.NullOr(Address),
}).check(fitting("address", "address_needed", ({ address, number }) => address !== null || !needsAddress(number)));
export type MandateInput = typeof MandateInput.Type;

/** What somebody reads who gives a mandate. */
export const MandateRequest = Schema.TaggedUnion({
  Open: {
    /** The customer for whom it is given. */
    customer: Schema.String,
    /** Who takes the money, with the address that a mandate has to name, and what banks know them by. */
    creditor: Party,
    creditorId: Schema.String,
    /** So many days before money is taken they are told how much it is, and on which day. */
    noticeDays: Schema.Int,
    /** Whether an address is needed whatever the account is. */
    needsAddress: Schema.Boolean,
    /** What is taken first, and on which day, if something is to be paid with it. */
    first: Schema.NullOr(Schema.Struct({ number: Schema.String, amount: Money, day: CalendarDate })),
    /** Where the browser goes to if they would rather not. */
    cancelUrl: Schema.URLFromString,
  },
  /** The page was open for too long. It is asked for anew where they came from. */
  Over: {},
});
export type MandateRequest = typeof MandateRequest.Type;

/** Where the browser goes to once a mandate is given. */
export const MandateGiven = Schema.Struct({ url: Schema.URLFromString });

/**
 * How a debit stands: it waits for a file, is in one, or was taken. It came back if the bank of the customer did not pay it,
 * or wanted the money again, and was left out if it is not wanted any more, such as if the invoice was paid in another way.
 */
export const DebitState = Schema.Literals(["waiting", "filed", "taken", "returned", "dropped"]);
export type DebitState = typeof DebitState.Type;

/** Why a debit came back, as far as it matters for what is done next. */
export const DebitReturn = Schema.Literals([
  /** There was not enough money on the account. */
  "funds",
  /** The account does not exist, is closed or takes no debits. Nothing is taken from it any more. */
  "account",
  /** The holder says that there is no mandate, or has withdrawn it. Nothing is taken with it any more. */
  "mandate",
  /** The holder wanted the money back, which they can do for eight weeks without a reason. */
  "objection",
  "other",
]);
export type DebitReturn = typeof DebitReturn.Type;

/** How a file stands: it was made, was handed in at the bank, or its money was taken. */
export const DebitFileState = Schema.Literals(["made", "handedIn", "collected"]);
export type DebitFileState = typeof DebitFileState.Type;

/** What tells a file from all others. The bank writes it beside the sum. */
const FileName = Schema.Struct({ id: DebitFileId, name: Schema.String });

/** A debit in a list. */
export const DebitEntry = Schema.Struct({
  id: DebitId,
  /** What both banks call it. */
  reference: Schema.String,
  customer: CustomerName,
  /** What it pays for. */
  invoices: Schema.Array(InvoiceName),
  amount: Money,
  /** The account from which it is taken, by its last digits. */
  account: Schema.String,
  /** What the mandate is called, which the bank of the customer may ask for. */
  mandate: Schema.String,
  /** The first day on which it can be taken, as the customer was told. */
  dueOn: CalendarDate,
  state: DebitState,
  returned: Schema.NullOr(DebitReturn),
  file: Schema.NullOr(FileName),
});
export type DebitEntry = typeof DebitEntry.Type;

export const DebitFilter = Schema.Struct({
  state: Schema.optionalKey(DebitState),
  /** Only those in this file for the bank. */
  file: Schema.optionalKey(DebitFileId),
  ...inParts(DebitId),
});
export type DebitFilter = typeof DebitFilter.Type;

/** A file for the bank in a list. */
export const DebitFileEntry = Schema.Struct({
  ...FileName.fields,
  gateway: GatewayName,
  /** The day on which the money is taken. */
  day: CalendarDate,
  /** The last day on which the bank takes the file. */
  handInBy: CalendarDate,
  count: Schema.Int,
  total: Money,
  /** How much of it came back. */
  returned: Money,
  state: DebitFileState,
  madeAt: Schema.DateTimeUtcFromString,
});
export type DebitFileEntry = typeof DebitFileEntry.Type;

export const DebitFileFilter = Schema.Struct(inParts(DebitFileId));
export type DebitFileFilter = typeof DebitFileFilter.Type;

/** What waits for a file, in each way to pay. */
export const DebitsWaiting = Schema.Struct({
  gateway: GatewayName,
  count: Schema.Int,
  total: Money,
  /** The day by which the first of them is due. */
  dueOn: CalendarDate,
  /** The day that is best for a file now. */
  day: CalendarDate,
});
export type DebitsWaiting = typeof DebitsWaiting.Type;

/** What a file is made of: all that waits and is due by a day. */
export const NewDebitFile = Schema.Struct({
  gateway: GatewayName,
  /** The day on which the money is taken, on which banks have to be open. */
  day: CalendarDate,
});
export type NewDebitFile = typeof NewDebitFile.Type;

/** That a debit came back, and why. */
export const DebitReturned = Schema.Struct({ reason: DebitReturn });
export type DebitReturned = typeof DebitReturned.Type;
