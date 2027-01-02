/**
 * What wsctl asks of a payment provider, which a plugin brings. Card numbers
 * never reach wsctl: a customer pays on a page of the provider, and what is
 * kept for later is a token of the provider.
 *
 * Money is booked only on events that the driver has verified, by a
 * signature or by asking the processor. Each event has the processor's name
 * for the payment, which makes a repeated one harmless.
 */
import type { Array, DateTime, Effect, Redacted } from "effect";
import type { Headers } from "effect/http";

import type { Address } from "#domain/Address";
import type { Holdings } from "#domain/Balances";
import type { Payee } from "#domain/BankTransfers";
import type { CalendarDate } from "#domain/CalendarDate";
import type { Creditor } from "#domain/Debits";
import type { Evidence, EvidenceKind } from "#domain/Disputes";
import type { FileLimits } from "#domain/Files";
import type { CustomerId, PayableId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Means, Merchant, Told, Words } from "#domain/Modules";
import type { Money } from "#domain/Money";
import type { Kept, MoneyMoved } from "#domain/MoneyMoved";
import type { Element, FailureCause, KeptKind, Month, ProviderFields } from "#domain/Payments";
import type { CountryCode, CurrencyCode, Email } from "#domain/Text";
import type { Translated } from "#domain/Translated";

import type { Placed } from "../Places.ts";
import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

export type { Kept, KeptKind };

/** Who pays: the customer, or somebody to whom they have sent a link. */
export interface Payer {
  /** That of the customer, for whom it is paid. */
  readonly name: string;
  readonly email: Email;
  /** The page of the processor is shown in it. */
  readonly language: Language;
  readonly country: CountryCode | null;
}

/** The customer, for whom a payment method can be kept. */
export interface Holder extends Payer {
  readonly id: CustomerId;
}

/** An invoice to be paid, or several at once. */
export interface Payable {
  readonly payableId: PayableId;
  /** The number of the invoice, or those of all of them. */
  readonly number: string;
  /**
   * How often money has come for it or gone back. As long as that is the same, a charge of the same amount is the same
   * charge, and must take the money once. With another turn it is another one, such as the second half.
   */
  readonly turn: number;
  /** What is to be paid now: what is left to pay, or a part of it. */
  readonly amount: Money;
  /** One line for the statement of whoever pays, in their language. */
  readonly description: string;
  readonly payer: Payer;
  /** The customer, if they pay themselves. Nothing is kept of anybody else. */
  readonly holder: Holder | null;
  /** Whether the holder has agreed that what they pay with is kept. */
  readonly keeps: boolean;
  /**
   * Whether they have given in `fields` already what they pay with. What is begun is then finished there, so all that
   * both say of it has to be the same.
   */
  readonly inFields?: boolean;
  /** Where the payer comes back to after paying, and after giving up. */
  readonly returnUrl: URL;
  readonly cancelUrl: URL;
  /** Where the processor tells of it, for those that are told so with each payment. */
  readonly notifyUrl: URL;
}

/** A customer who wants a payment method to be kept without paying now. */
export interface Keeping {
  readonly customer: Holder;
  /** Whether the page may show the form of the processor. Those for staff show nothing of other makers. */
  readonly onPage: boolean;
  /** That of the account, for which the processor finds the ways to pay that fit. */
  readonly currency: CurrencyCode;
  /** One line that the processor may show, in the language of the holder. */
  readonly description: string;
  /** Where they come back to when it is done, and after giving up. */
  readonly returnUrl: URL;
  readonly cancelUrl: URL;
  /** Where the processor tells of it, for those that are told so with each payment. */
  readonly notifyUrl: URL;
  /** The kinds of which it is to be one, of those that `kinds` told. Left out if any will do. */
  readonly kinds?: ReadonlyArray<KeptKind>;
}

/** A file that goes to the bank with the evidence for a dispute. */
export interface EvidenceFile {
  readonly kind: EvidenceKind;
  readonly name: string;
  /** Its media type, such as `application/pdf`. */
  readonly type: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

/** What the holder of a kept payment method tells the processor. */
export interface Change {
  /** A card that the bank sent anew keeps its number. */
  readonly expires: Month | null;
  /** Where the bills of its holder go, in an area of its country. Without one, those of the account. */
  readonly address: Placed<Address> | null;
}

export type Event =
  | MoneyMoved
  | {
      /** The customer has paid, and the money takes some days, such as a bank debit. `Paid` or `Failed` follows. */
      readonly _tag: "Pending";
      readonly payableId: PayableId;
      readonly reference: string;
      /** The day by which it is known what became of it, if that is known already. */
      readonly until?: CalendarDate;
    }
  | {
      readonly _tag: "Failed";
      readonly payableId: PayableId;
      readonly reference: string;
      /** In the words of the provider, for staff. */
      readonly reason: string;
      /** The same for whoever has paid, if it is one of those that they can do something about. */
      readonly cause?: FailureCause | undefined;
    }
  | {
      /**
       * A refund that the provider took has failed after all, such as one to a
       * closed account, which it may tell more than once. It may have been
       * booked as paid back already; staff learn of it once, and settle it.
       */
      readonly _tag: "RefundFailed";
      readonly payment: string;
      readonly reference: string;
      readonly reason: string;
    }
  | {
      /** A payment method is kept for a customer who has paid nothing with it. */
      readonly _tag: "Kept";
      readonly customerId: CustomerId;
      readonly kept: Kept;
    }
  | {
      /** The processor knows something new of a kept payment method, such as the end of a card that the bank sent anew. */
      readonly _tag: "Renewed";
      readonly kept: Kept;
    }
  | {
      /** A kept payment method can be charged no more, such as a bank account whose mandate its holder revoked. */
      readonly _tag: "Lapsed";
      readonly token: Redacted.Redacted;
    };

/** Where the customer goes to pay at the processor, or to have something kept there. */
export type Redirect = { readonly _tag: "Redirect"; readonly url: URL };

/** A form of the processor that the page of wsctl shows. */
export type Embedded = { readonly _tag: "Embedded"; readonly element: Element };

/**
 * A page of the processor that the browser asks for with a form that it
 * posts, as a token is not given in an address there.
 */
export type Posted = {
  readonly _tag: "Posted";
  readonly url: URL;
  readonly fields: Readonly<Record<string, string>>;
};

/** Where keeping a payment method begins. */
export type Begun = (Redirect | Posted | Embedded) & {
  /**
   * What the processor is asked about when the holder comes back, where it
   * does not say so on the way back. wsctl keeps it sealed with the visit.
   */
  readonly held?: string;
};

/**
 * A code that the customer scans with an app on the telephone, such as a
 * wallet or the app of a bank, which then pays. The page asks wsctl whether
 * it is paid, and wsctl asks the provider.
 */
export type Scan = {
  readonly _tag: "Scan";
  readonly code: string;
  /** With what it is scanned, in every language. */
  readonly text: Translated;
  readonly expiresAt: DateTime.Utc | null;
};

/** Nobody can pay through the provider from this browser. The text says in every language from which they can. */
export type Elsewhere = { readonly _tag: "Elsewhere"; readonly text: Translated };

/**
 * What the customer does to pay: goes to a page of the provider, fills in its
 * form on the page, scans a code, or opens the page in another browser.
 */
export type Checkout = Redirect | Posted | Embedded | Scan | Elsewhere;

/** How customers pay by themselves. */
export interface Instructions {
  /** The account that they send the money to. Nothing if it goes to no bank, such as cash at a counter. */
  readonly payee: Payee | null;
  /** What else there is to say, in as many languages as the operator wants. */
  readonly text: Translated;
}

/** Who is about to pay, as the browser shows them. Providers have pages for computers and for telephones. */
export interface Visitor {
  /** As far as wsctl can tell, as the address of a proxy in front of it is not theirs. */
  readonly ip: string;
  readonly userAgent: string;
}

/**
 * Who started a charge of a kept payment method, which processors tell the
 * banks. A customer who pays with it on a page of wsctl starts it. wsctl
 * starts a renewal by itself on its days, and tries it again. Anything else
 * that wsctl or staff charge without the customer is unscheduled.
 */
export type Started = "customer" | "renewal" | "unscheduled";

/** A notification of the provider, as it arrived. */
export interface Notification {
  /** Where it arrived, which some providers sign. */
  readonly url: URL;
  readonly headers: Headers.Headers;
  readonly body: string;
}

/** Money that a provider has sent to the bank of the operator. */
export interface Settlement {
  /** What the provider calls it. */
  readonly reference: string;
  /** The day on which it is to arrive. */
  readonly day: CalendarDate;
  /** What arrives, in the currency of the bank account. */
  readonly amount: Money;
  /** What the bank writes beside it, such as a number or the name of the provider. */
  readonly statement: string;
  /** The payments whose money is in it, by the names that the provider gave them. */
  readonly payments: ReadonlyArray<string>;
}

/** Who takes debits through their own bank, and how. */
export interface DebitTerms {
  readonly creditor: Creditor;
  /** So many days before money is taken the customer is told how much it is, as they agree to with the mandate. */
  readonly noticeDays: number;
}

/**
 * What a processor calls something that it has kept for another system, as that one wrote it down: the customer there to
 * whom it belongs, if it has one, and the card, the account or the mandate.
 */
export type KeptNames = Redacted.Redacted<Array.NonEmptyReadonlyArray<string>>;

/** A payment that a provider was asked about. */
export interface Known {
  /** What it calls the payment in `events`. It may know it by other names as well. */
  readonly name: string;
  readonly amount: Money;
  /** Whether wsctl began it. Others may use the same account, and of theirs nothing is booked. */
  readonly isOurs: boolean;
  /**
   * What a notification would tell of it now, if it is ours: how it stands, what was paid back, and its disputes. Nothing as
   * long as the customer has not finished it.
   */
  readonly events: ReadonlyArray<Event>;
}

/** What an account at a provider can do besides having the customer pay now. */
export interface Abilities {
  /** The form of the provider that it shows on the pages, if it does. wsctl knows what each loads. */
  readonly element?: Element["_tag"];
  /**
   * The same form before there is a payment, beside an order that is still to be placed: what it needs to know for what is
   * to be paid. The provider is not asked, as this is told with every price of an order.
   */
  readonly fields?: (
    amount: Money,
    payer: Pick<Payer, "country" | "language">,
  ) => Effect.Effect<ProviderFields, ModuleError>;
  /** What the account takes, if not any currency. What is owed in another is converted as the way says. */
  readonly currencies?: ReadonlyArray<CurrencyCode>;
  /** Whether the account is one for tests, which moves no real money. Staff are reminded of it. */
  readonly isTest?: boolean;
  /** Finds out whether the account works, by asking for something that changes nothing. */
  readonly trial?: Effect.Effect<void, ModuleError>;
  /**
   * Whose account it is, unless the key may not see that. A new key that opens another account is not taken in the place
   * of the former one, as the cards that customers keep, and payments that can be paid back, belong to that.
   */
  readonly merchant?: Effect.Effect<Merchant | null, ModuleError>;
  /**
   * Has the provider send its notifications to this address from now on, and answers what belongs into the setting before
   * which `notifications` stand, such as the secret with which it signs them. wsctl asks for that as soon as the account is
   * used and the operator has left the setting empty, which it has to allow.
   */
  readonly subscribe?: (url: URL) => Effect.Effect<Redacted.Redacted, ModuleError>;
  /** Verifies a notification and tells what it reports. What is of no interest reports nothing. */
  readonly notified?: (notification: Notification) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /**
   * Finishes a payment when the customer comes back, with the parameters of
   * the address they came back to.
   */
  readonly returned?: (
    payable: Payable,
    parameters: Readonly<Record<string, string>>,
  ) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /**
   * Charges a kept payment method, saying who started it as the processor
   * documents it. Repeating it for the same payable, turn and amount charges
   * once.
   */
  readonly charge?: (
    payable: Payable,
    token: Redacted.Redacted,
    started: Started,
  ) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /**
   * What it keeps can be charged only without its holder, who pays on a page
   * of the processor instead.
   */
  readonly chargesAbsentOnly?: boolean;
  /**
   * Pays money back. `key` tells a repeated call from a second refund of the
   * same amount. Nothing is reported while it is pending.
   */
  readonly refund?: (payment: string, amount: Money, key: string) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /**
   * Tells all of a payment that staff look up by one of the names that it has at the provider. It fails in the words of the
   * provider if there is none.
   */
  readonly lookUp?: (reference: string) => Effect.Effect<Known, ModuleError>;
  /**
   * Takes over a payment method that another system has kept at the same account, for a customer who comes from there:
   * finds out how its holder knows it, and has the processor know whose it is from now on. Doing it again changes nothing
   * more.
   */
  readonly adopt?: (customer: Holder, names: KeptNames) => Effect.Effect<Kept, ModuleError>;
  /** Makes the processor forget a kept payment method. */
  readonly forget?: (token: Redacted.Redacted) => Effect.Effect<void, ModuleError>;
  /** Whether it takes money only from what it keeps for the customer, so that nobody can pay for them. */
  readonly paysFromKept?: boolean;
  /** The kinds of payment method that the account keeps in a currency, for a processor that has more than one. */
  readonly kinds?: (currency: CurrencyCode) => Effect.Effect<ReadonlyArray<KeptKind>, ModuleError>;
  /** Begins to keep a payment method without a payment. */
  readonly keep?: (keeping: Keeping) => Effect.Effect<Begun, ModuleError>;
  /**
   * Only the holder can give a payment method, such as an account into which
   * they sign in. Staff then cannot add one for them.
   */
  readonly keepsFromHolder?: boolean;
  /**
   * Finishes keeping one when the customer comes back, with the parameters of
   * the address they came back to, and what `keep` held, if this visit began it.
   */
  readonly kept?: (
    customer: Holder,
    parameters: Readonly<Record<string, string>>,
    held: string | null,
  ) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /** Tells the processor what the holder changed of a kept payment method. */
  readonly change?: (token: Redacted.Redacted, change: Change) => Effect.Effect<void, ModuleError>;
  /**
   * Gives the processor evidence for a dispute, which goes to the bank if `submit` is set. Only then there are files with it,
   * at most one of each kind.
   */
  readonly answer?: (
    dispute: string,
    evidence: Evidence,
    submit: boolean,
    files: ReadonlyArray<EvidenceFile>,
  ) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /** Which files can go along with evidence, and how large all of them can be together. Without it, there are none. */
  readonly evidenceFiles?: Pick<FileLimits, "megabytes" | "types">;
  /** Gives up a dispute, so that the payer keeps the money. */
  readonly accept?: (dispute: string) => Effect.Effect<ReadonlyArray<Event>, ModuleError>;
  /** Where staff answer disputes at the processor, if they do so there. */
  readonly disputesPage?: URL;
  /** What it holds for the operator now, in each currency, and what of it is not ready to be paid out. */
  readonly balance?: Effect.Effect<Holdings, ModuleError>;
  /**
   * What it has sent to the bank of the operator, all that arrives on a day or later. What the bank did not take is not
   * among it. Only staff see it.
   */
  readonly settlements?: (since: CalendarDate) => Effect.Effect<ReadonlyArray<Settlement>, ModuleError>;
}

/** A processor, opened with the account of the operator. */
export interface Processor extends Abilities {
  /** Begins a payment of the customer. */
  readonly checkout: (payable: Payable, visitor: Visitor) => Effect.Effect<Checkout, ModuleError>;
}

/** A way to pay in which no processor takes part, so that staff enter the money when it is there. */
export interface ByHand extends Abilities {
  readonly instructions: Instructions;
}

/** Debits that the operator collects through their own bank. wsctl keeps the mandates, and staff hand in what it gathers. */
export interface ByDebit extends Abilities {
  readonly debits: DebitTerms;
}

/** What a plugin opens. */
export type Gateway = Processor | ByHand | ByDebit;

/** wsctl itself, as the processor of such debits. */
export interface OwnProcessor extends Processor {
  readonly debits: DebitTerms;
}

/** What wsctl makes of it: whatever is no way to pay by hand has a processor. */
export type Opened = Processor | ByHand | OwnProcessor;

export type { Means };

/** What a provider wants to read back from a notification that was taken, if not an empty answer. */
export interface Taken {
  readonly type: string;
  readonly body: string;
}

/** What a payment provider is, apart from its account: everything that wsctl can know of it before it is set up. */
export interface Nature {
  readonly means: Means;
  /** What the button says with which customers pay through it, in every language. */
  readonly pay: Words;
  /** What the provider wants to be said where customers choose it, in every language. */
  readonly notice: Words | null;
  /** Whether customers can keep something there that wsctl charges by itself, if the account is set up like that. */
  readonly charges: boolean;
  /** What the operator switches on at the provider, if it notifies of events that are chosen there. */
  readonly notifications: Told | null;
  readonly taken: Taken | null;
}

/** A payment provider of a plugin. */
export type GatewayModule = AccountModule<Nature, Gateway>;
