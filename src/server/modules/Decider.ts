/**
 * Rules of the operator that no setting of wsctl has: what something costs somebody, what an affiliate earns, and what
 * waits. wsctl asks one question at a time and answers with what comes back. A decider changes nothing by itself.
 */
import { Array, type Effect, Schema } from "effect";

import type { Brought } from "#domain/Affiliates";
import type { Amount } from "#domain/Amount";
import { Amount as AnyAmount, Price } from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { Choices } from "#domain/Choice";
import type { Cycle } from "#domain/Cycle";
import { DecisionPoint } from "#domain/Decisions";
import type { AffiliateId, CustomerGroupId, CustomerId, InvoiceId, ProductId, ServiceId } from "#domain/Ids";
import type { Currency } from "#domain/Money";
import type { PromotionCode } from "#domain/Promotions";
import type { CountryCode, Extension, HostName } from "#domain/Text";
import { TranslatedBody } from "#domain/Translated";
import type { DomainKind } from "#domain/Vocabulary";

import type { Database, Failure } from "../database/Database.ts";
import type { AccountModule } from "../plugins/Module.ts";
import type { ModuleError } from "./ModuleError.ts";

/** Whom it is about, as far as that is known. */
export interface Party {
  /** Nobody while a visitor has no account. */
  readonly customer: CustomerId | null;
  readonly group: CustomerGroupId | null;
  readonly country: CountryCode | null;
}

/** What every question says. The day is the one where the operator is. */
export interface Asked {
  readonly today: CalendarDate;
  readonly party: Party;
  /** What the amounts are in, and what the answer has to be in. */
  readonly currency: Currency;
}

/** A product as somebody wants or has it. */
export interface Plan {
  readonly product: ProductId;
  readonly cycle: Cycle;
  /** How many each service has of what is counted, or one. */
  readonly quantity: number;
  readonly choices: Choices;
}

/** A part of a cart, with what is charged for all of it now. */
export type Item =
  | { readonly _tag: "Product"; readonly product: ProductId; readonly quantity: number; readonly amount: Amount }
  | { readonly _tag: "Domain"; readonly name: HostName; readonly years: number; readonly amount: Amount };

/** What a question is about, for each thing that can be decided. */
export interface Matters {
  /**
   * What one of a product costs that is ordered, or that a service becomes. The amounts are those of the catalogue with the
   * chosen options. Promotions and the discount of the customer's group come off what is answered.
   */
  readonly Product: Plan & {
    /** How many of the product everything has together that is ordered at once. */
    readonly together: number;
    /** The product that it is an add-on for, if it is one. */
    readonly addonOf: ProductId | null;
    /** The service that is changed, if it is one. */
    readonly service: ServiceId | null;
    readonly price: Amount;
    readonly setup: Amount;
  };
  /** What a domain costs for so many years, at first and for each renewal. */
  readonly Domain: {
    readonly name: HostName;
    readonly extension: Extension;
    readonly kind: DomainKind;
    readonly years: number;
    /** How many domains are ordered at once. */
    readonly together: number;
    readonly first: Amount;
    readonly renewal: Amount;
  };
  /**
   * What another plan costs a service for the time that is paid for already, as the customer is charged it. The unused
   * part of the former plan is taken off that afterwards.
   */
  readonly Change: {
    readonly service: ServiceId;
    readonly from: Plan;
    readonly to: Plan;
    readonly charge: Amount;
    readonly credit: Amount;
  };
  /** What is added to a cart or taken off it, whose parts say what they come to after everything else. */
  readonly Cart: {
    /** What is ordered. What is only renewed with it costs what was agreed for it. */
    readonly items: ReadonlyArray<Item>;
    /** What all of them come to, with what others have added or taken off before. No more than that can be taken off. */
    readonly sum: Amount;
    /** Whether the amounts have their taxes in them. */
    readonly inclusive: boolean;
    readonly promotion: PromotionCode | null;
  };
  /** What an affiliate earns with a payment, in the currency of the affiliate. The party is whoever has paid. */
  readonly Commission: {
    readonly affiliate: AffiliateId;
    /** What was paid for. When it is paid for the first time, it is still to be set up. */
    readonly brought: Brought;
    /** Whether that is a service which was added to another. */
    readonly isAddon: boolean;
    /** Nothing for a domain, and for what is none of the products. */
    readonly product: ProductId | null;
    /** Whether the affiliate has earned with it before. */
    readonly isRenewal: boolean;
    /** What was paid for it, without taxes. */
    readonly paid: Amount;
    /** What the affiliate earns by the rules of the operator, which may be nothing. */
    readonly earned: Amount;
  };
  /** Whether a late fee waits that would be added to an invoice today. */
  readonly LateFee: {
    readonly invoice: InvoiceId;
    readonly dueOn: CalendarDate;
    /** What is left to pay. */
    readonly open: Amount;
  };
  /** Whether a service goes on that would be suspended today, as it is not paid for. */
  readonly Suspension: {
    readonly service: ServiceId;
    readonly product: ProductId | null;
    /** The day until which it is paid for, if it is billed by periods. */
    readonly dueOn: CalendarDate | null;
  };
}

export type Question<Point extends DecisionPoint> = Asked & Matters[Point];
export type Questions = { readonly [Point in DecisionPoint]: Question<Point> };

const reason = { reason: TranslatedBody };

/** What can be answered. What is left out stays as it was asked. */
export const answers = {
  Product: Schema.Struct({ price: Schema.optionalKey(Price), setup: Schema.optionalKey(Price), ...reason }),
  Domain: Schema.Struct({ first: Schema.optionalKey(Price), renewal: Schema.optionalKey(Price), ...reason }),
  Change: Schema.Struct({ charge: Price, ...reason }),
  Cart: Schema.Struct({ amount: AnyAmount, ...reason }),
  Commission: Schema.Struct({ earned: Price, ...reason }),
  LateFee: Schema.Struct({ until: CalendarDate, ...reason }),
  Suspension: Schema.Struct({ until: CalendarDate, ...reason }),
} satisfies Record<DecisionPoint, unknown>;

export type Answers = { readonly [Point in DecisionPoint]: (typeof answers)[Point]["Type"] };

/** What a decider does for each of the things about which it decides, with what its `open` has given. */
export type Decides<Opened> = {
  readonly [Point in DecisionPoint]?: (
    question: Question<Point>,
    opened: Opened,
  ) => Effect.Effect<Answers[Point] | null, ModuleError | Failure, Database>;
};

/** Rules that are opened with the settings of the operator. */
export interface Decider {
  /** Decides, or answers nothing if it has nothing to say to that. */
  readonly decide: <Point extends DecisionPoint>(
    point: Point,
    question: Question<Point>,
  ) => Effect.Effect<Answers[Point] | null, ModuleError | Failure, Database>;
}

/** What is known of it before anyone has set it up. */
export interface Nature {
  readonly decides: ReadonlyArray<DecisionPoint>;
}

export type DeciderModule = AccountModule<Nature, Decider>;

/** About what something decides. */
export const pointsOf = (decides: Decides<never>): ReadonlyArray<DecisionPoint> =>
  Array.filter(DecisionPoint.literals, (point) => decides[point] !== undefined);
