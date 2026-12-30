/** Changes of running services: what can be changed, and what that costs. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Quantity } from "./Cart.ts";
import { Choices } from "./Choice.ts";
import { CartWithdrawal } from "./ContractWithdrawals.ts";
import { Cycle, Period } from "./Cycle.ts";
import { OptionId, OptionValueId, OrderId, ProductId, TraitId } from "./Ids.ts";
import { AttachedDomain } from "./IncludedDomains.ts";
import { UsageOffer } from "./Metering.ts";
import { Money } from "./Money.ts";
import { Range } from "./Options.ts";
import { InvoiceName, ProductName } from "./Reference.ts";
import { Charged } from "./Tax.ts";
import { MaybeLine, TranslatedLine, TranslatedNotes } from "./Translated.ts";
import { ChangeStart, OptionKind, Quantities } from "./Vocabulary.ts";

/** Asks for another plan, another cycle, another quantity or other options. */
export const ServiceChange = Schema.Struct({
  productId: ProductId,
  cycle: Cycle,
  quantity: Quantity,
  choices: Choices,
});
export type ServiceChange = typeof ServiceChange.Type;

/** The same as its customer orders it. */
export const OwnServiceChange = Schema.Struct({
  ...ServiceChange.fields,
  /**
   * Whether private customers who can withdraw from the contract ask for the change to be made before the time for that is
   * over. A change that costs something is made as soon as it is paid, so it is refused without this.
   */
  beginsAtOnce: Schema.optionalKey(Schema.Boolean),
});
export type OwnServiceChange = typeof OwnServiceChange.Type;

/** The same by staff, who also decide when it is made. */
export const StaffServiceChange = Schema.Struct({ ...ServiceChange.fields, starts: ChangeStart });
export type StaffServiceChange = typeof StaffServiceChange.Type;

/** The same as they order it. */
export const DecidedChange = Schema.Struct({
  ...StaffServiceChange.fields,
  /** Until when it is to be paid if it is made once that is done. Without it that is 14 days. */
  dueOn: Schema.optionalKey(CalendarDate),
});
export type DecidedChange = typeof DecidedChange.Type;

/** An option of the plan of a running service, with what it can be set to. */
export const ServiceOption = Schema.Struct({
  id: OptionId,
  name: TranslatedLine,
  kind: OptionKind,
  /** How many there can be of a quantity, and in which unit; no limit without a maximum. */
  ...Range.fields,
  unit: MaybeLine,
  /** With what each adds to the price of the service in its cycle. Of a quantity it is the price of one. */
  values: Schema.NonEmptyArray(Schema.Struct({ id: OptionValueId, name: TranslatedLine, price: Money })),
});
export type ServiceOption = typeof ServiceOption.Type;

/** A plan in one of its cycles, as a running service has it or can have it instead. */
export const PlanOffer = Schema.Struct({
  product: ProductName,
  cycle: Cycle,
  quantities: Quantities,
  /** What each period costs with the options below. */
  recurring: Money,
  /** The options of the service as it is, as far as this plan has them too. */
  choices: Choices,
  options: Schema.Array(ServiceOption),
});
export type PlanOffer = typeof PlanOffer.Type;

/** What plans are compared by in the store. */
const PlanTraits = Schema.Array(Schema.Struct({ id: TraitId, name: TranslatedLine }));

/** A plan with how much it has of that. With an empty text it simply has it, and what is missing it has not. */
const ComparedPlan = Schema.Struct({ ...PlanOffer.fields, traits: Schema.Record(TraitId, MaybeLine) });

/** The plans that a customer can change a service to, and its own first. */
export const OwnPlans = Schema.Struct({
  traits: PlanTraits,
  plans: Schema.Array(
    Schema.Struct({
      ...ComparedPlan.fields,
      /** Whether the service uses more space than this plan has, as far as its panel tells both. It cannot be had then. */
      isTooSmall: Schema.Boolean,
    }),
  ),
});
export type OwnPlans = typeof OwnPlans.Type;

/** What staff can have a service changed to, beside what it is now. */
export const StaffPlans = Schema.Struct({
  /** The first day that is not billed yet, from which on a change holds that comes with the renewal. */
  renewal: Schema.NullOr(CalendarDate),
  /** Whether taxes come on top of the prices of the plans. They are in what is due. */
  areTaxesAdded: Schema.Boolean,
  traits: PlanTraits,
  /** Its own plan first. */
  plans: Schema.Array(
    Schema.Struct({
      ...ComparedPlan.fields,
      /** What is to be paid if it is changed as soon as that is paid. Nothing if it can only come with a renewal. */
      due: Schema.NullOr(Money),
    }),
  ),
});
export type StaffPlans = typeof StaffPlans.Type;

/** What some days of a cycle cost. */
export const CycleShare = Schema.Struct({
  /** What the whole cycle costs. */
  price: Money,
  days: Schema.Int,
  /** How many days the cycle has. */
  of: Schema.Int,
  amount: Money,
});
export type CycleShare = typeof CycleShare.Type;

/** What a change costs. */
export const ChangeQuote = Schema.Struct({
  product: ProductName,
  cycle: Cycle,
  quantity: Schema.Int,
  choices: Choices,
  /** What is chosen, in the language of the customer. */
  labels: Schema.Array(Schema.String),
  /** What each period costs from then on. */
  recurring: Money,
  /** What the rest of the paid time is worth now, and what it costs after the change. */
  credit: Money,
  charge: Money,
  /** How both come about, cycle by cycle. What is paid once has no days. */
  shares: Schema.Struct({ credit: Schema.Array(CycleShare), charge: Schema.Array(CycleShare) }),
  /** What is to be paid for the change, with the taxes on it. If it is negative, the customer gets it as credit. */
  due: Money,
  /** The same less the taxes, if the prices contain them. */
  subtotal: Money,
  taxes: Schema.Array(Charged),
  taxInclusive: Schema.Boolean,
  /** The time that is paid for. */
  period: Schema.NullOr(Period),
  /** What it costs from then on by how much of it is used, on top of the price. */
  usage: Schema.Array(UsageOffer),
  /** The domains whose renewals cost nothing from then on, or cost something again. */
  domains: Schema.Array(AttachedDomain),
  /** What a private customer is told of the right to withdraw from it, if there is one. */
  withdrawal: Schema.NullOr(CartWithdrawal),
});
export type ChangeQuote = typeof ChangeQuote.Type;

/** An add-on that a running service can get. */
export const AddonOffer = Schema.Struct({
  id: ProductId,
  name: TranslatedLine,
  description: TranslatedNotes,
  quantities: Quantities,
  /** How many are left; no limit without a number. */
  stock: Schema.NullOr(Schema.Int),
  cycle: Cycle,
  /** The price of one. */
  recurring: Money,
  /** What is to be paid until the service is due, with the setup and the taxes on both. */
  due: Money,
  period: Schema.NullOr(Period),
});
export type AddonOffer = typeof AddonOffer.Type;

/** The invoice of a change that waits for its payment, and its order. */
export const ChangeInvoice = Schema.Struct({ ...InvoiceName.fields, order: OrderId });
export type ChangeInvoice = typeof ChangeInvoice.Type;
