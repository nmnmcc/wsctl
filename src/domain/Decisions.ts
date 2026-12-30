/**
 * What plugins decide in place of wsctl: what something costs somebody, what an affiliate earns, and whether something
 * that would happen by itself waits. Each decision is kept with who has made it, why, and what it would have been else.
 */
import { Schema, Struct } from "effect";

import { orAllBut } from "./AllBut.ts";
import { Amount, Price } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { DecisionId } from "./Ids.ts";
import { RelatedKind } from "./Matter.ts";
import { ModuleName, Words } from "./Modules.ts";
import { Currency } from "./Money.ts";
import { inParts } from "./Page.ts";
import { CustomerName, DomainName, InvoiceName, OrderName, ServiceName } from "./Reference.ts";
import { TranslatedBody } from "./Translated.ts";

const fees = Schema.Struct({ price: Price, setup: Price });
const domainFees = Schema.Struct({ first: Price, renewal: Price });

/** What was decided. All amounts are as they stand in the list, before the discount of the customer's group, unless it says otherwise. */
export const Decision = Schema.TaggedUnion({
  /** What one of a product costs for each period and to set up, with its options. `usual` is what the catalogue asks. */
  Product: { usual: fees, decided: fees },
  /** What a domain costs at first and when it is renewed. */
  Domain: { usual: domainFees, decided: domainFees },
  /** What another plan costs for the time that is paid for, as the customer is charged it. */
  Change: { usual: Price, decided: Price },
  /** What is added to a cart, or taken off it if it is negative, as the customer is charged it. */
  Cart: { amount: Amount },
  /** What an affiliate earns with a payment, in the currency of the affiliate. */
  Commission: { usual: Price, decided: Price },
  /** Until which day no late fee is added to an invoice. On that day it is asked again. */
  LateFee: { until: CalendarDate },
  /** Until which day a service that is not paid for goes on. On that day it is asked again. */
  Suspension: { until: CalendarDate },
});
export type Decision = typeof Decision.Type;

/** What can be decided. */
export const DecisionPoint = Schema.Literals([
  "Product",
  "Domain",
  "Change",
  "Cart",
  "Commission",
  "LateFee",
  "Suspension",
] satisfies ReadonlyArray<Decision["_tag"]>);
export type DecisionPoint = typeof DecisionPoint.Type;

/** A decision with the module that has made it, and why, as customers read it. */
export const Decided = Schema.Struct({ by: ModuleName, reason: TranslatedBody, decision: Decision });
export type Decided = typeof Decided.Type;

/** What a plugin has added to what a cart comes to, or taken off it. */
export const Adjustment = Schema.Struct({ by: ModuleName, reason: TranslatedBody, amount: Amount });
export type Adjustment = typeof Adjustment.Type;

/** A decision that is on record. */
export const DecisionView = Schema.Struct({
  id: DecisionId,
  ...Decided.fields,
  createdAt: Schema.DateTimeUtc,
  /** What the amounts are in. */
  currency: Currency,
  /** Whose account it was about. For a commission that is whoever has paid. */
  customer: CustomerName,
  order: Schema.NullOr(OrderName),
  invoice: Schema.NullOr(Schema.Struct(Struct.pick(InvoiceName.fields, ["id", "number"]))),
  service: Schema.NullOr(ServiceName),
  domain: Schema.NullOr(DomainName),
});
export type DecisionView = typeof DecisionView.Type;

/** Which decisions to list. Without anything it is all of them. */
export const DecisionFilter = Schema.Struct({
  ...inParts(DecisionId),
  /** Only those about one thing that can be decided. */
  point: Schema.optionalKey(orAllBut(DecisionPoint)),
  /** Only those of one module of a plugin. */
  by: Schema.optionalKey(orAllBut(ModuleName)),
});
export type DecisionFilter = typeof DecisionFilter.Type;

/** The records on whose pages it stands what was decided about them. */
export const DecidedKind = RelatedKind.pick(["Order", "Invoice", "Service", "Domain"]);
export type DecidedKind = typeof DecidedKind.Type;

/** For how many days it is told how often something was decided. */
export const decisionDays = 30;

/** Who decides about something: the modules that can, in the order in which they are asked. */
export const DecidingView = Schema.Struct({
  point: DecisionPoint,
  modules: Schema.Array(
    Schema.Struct({
      name: ModuleName,
      /** What it is called. One that is not set up yet is named nowhere else. */
      label: Words,
      /** Whether it is asked. One that is not set up or is off is not. */
      enabled: Schema.Boolean,
      /** How often it has decided so in the last thirty days. */
      count: Schema.Int,
    }),
  ),
});
export type DecidingView = typeof DecidingView.Type;
