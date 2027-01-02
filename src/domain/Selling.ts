/** What staff sell to a customer: an order that they place, at the prices of the catalogue or at others. */
import { Schema, Struct } from "effect";

import { Whereabouts } from "./Address.ts";
import { Price } from "./Amount.ts";
import { BundleContent, BundleView } from "./Bundles.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { CartAddon, CartDomain, CartProduct, extrasOf, isOrderable, Years } from "./Cart.ts";
import { Cycle } from "./Cycle.ts";
import { Agreed } from "./Discount.ts";
import { Renewable } from "./Domains.ts";
import { Reason } from "./Errors.ts";
import { CustomerId, PayMethodId, TicketId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { GatewayName } from "./Modules.ts";
import { Currency, Money } from "./Money.ts";
import { KeptMethod } from "./Payments.ts";
import { DomainsInPromotion, PromotionCode, PromotionInput } from "./Promotions.ts";
import { InvoiceName, OrderName, ProductName } from "./Reference.ts";
import { Registrant } from "./Registrant.ts";
import { RegistryField } from "./RegistryFields.ts";
import { CartQuote, StoreExtension } from "./Store.ts";
import { Policy } from "./Tax.ts";
import { CountryCode, Notes, OptionalLine } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { ServiceOption } from "./Upgrades.ts";
import { usually } from "./Usual.ts";
import { PayType, Quantities } from "./Vocabulary.ts";

/**
 * What one of a product costs in place of the catalogue's price, with its
 * options and before the discount of the customer's group. With it a product
 * can be sold in a cycle that it has no price for.
 */
export const OwnFees = Schema.Struct({ price: Price, setup: Price });
export type OwnFees = typeof OwnFees.Type;

/** Without them it costs what the catalogue says. */
const fees = Schema.NullOr(OwnFees).pipe(usually(null));

export const SoldAddon = Schema.Struct({ ...CartAddon.fields, fees });

export const SoldProduct = Schema.Struct({
  ...CartProduct.fields,
  fees,
  addons: extrasOf(SoldAddon).pipe(usually([])),
});
export type SoldProduct = typeof SoldProduct.Type;

/** What a domain costs in place of the catalogue's price, before the discount of the customer's group. */
export const OwnDomainFees = Schema.Struct({
  first: Price,
  /** What each renewal costs. */
  renewal: Agreed,
});
export type OwnDomainFees = typeof OwnDomainFees.Type;

export const SoldDomain = Schema.Struct({
  ...CartDomain.fields,
  fees: Schema.NullOr(OwnDomainFees).pipe(usually(null)),
});
export type SoldDomain = typeof SoldDomain.Type;

const { discount, products, recurring, renewals } = PromotionInput.fields;

/** What is taken off an order: what a code says, or something that was agreed for this order alone. */
export const Reduction = Schema.TaggedUnion({
  Code: { code: PromotionCode },
  Own: {
    discount,
    recurring,
    renewals,
    /** The products of the order that it is for; none means all. */
    products: products.pipe(usually([])),
    /** With it, it is for domains and for no products. */
    domains: Schema.NullOr(DomainsInPromotion).pipe(usually(null)),
  },
});
export type Reduction = typeof Reduction.Type;

export const SoldCart = Schema.Struct({
  products: Schema.Array(SoldProduct).pipe(usually([])),
  domains: Schema.Array(SoldDomain).pipe(usually([])),
  reduction: Schema.NullOr(Reduction).pipe(usually(null)),
}).check(...isOrderable);
export type SoldCart = typeof SoldCart.Type;

/**
 * What becomes of the invoice: the customer gets a mail about it or not, or it is paid at once with a payment method that is
 * kept for them, for which `billing.change` is needed as well. Without one, what is ordered counts as paid until its first
 * renewal.
 */
export const Invoicing = Schema.TaggedUnion({
  Sent: {},
  Silent: {},
  Charged: { payMethodId: PayMethodId },
  None: {},
});
export type Invoicing = typeof Invoicing.Type;

export const Sale = Schema.Struct({
  cart: SoldCart,
  /** For whom the domains are registered. */
  registrant: Schema.NullOr(Registrant).pipe(usually(null)),
  /** How the customer wants to pay. */
  gateway: Schema.NullOr(GatewayName).pipe(usually(null)),
  notes: Notes.pipe(usually("")),
  /** What staff write down for each other. It becomes a note about the order. */
  remark: OptionalLine.pipe(usually("")),
  /** Whether the order is accepted at once. */
  isAccepted: Schema.Boolean,
  /** Whether the customer gets the mail that confirms the order. */
  isConfirmed: Schema.Boolean,
  /**
   * Whether the customer, if they are a private one who can withdraw from the contract, has asked for it to begin before
   * the time for that is over. It begins in any case, but nobody pays for what they have had without asking for it.
   */
  beginsAtOnce: Schema.optionalKey(Schema.Boolean),
  invoicing: Invoicing,
  /** Until when the invoice is to be paid. Without it, that follows from the ways to pay that are open to the customer. */
  dueOn: Schema.optionalKey(CalendarDate),
  /** The ticket in which the customer asked for it. */
  ticketId: Schema.optionalKey(TicketId),
  /** The customer who has brought it as an affiliate. */
  affiliateId: Schema.NullOr(CustomerId).pipe(usually(null)),
});
export type Sale = typeof Sale.Type;

/** What is said of an order before it is priced: who reads it, and how the customer wants to pay, if that is known. */
export const SaleReading = Schema.Struct({
  language: Language,
  /** Whose way to write days and amounts the reader is used to, for what the answer says in words. */
  region: Schema.optionalKey(CountryCode),
  gateway: Schema.optionalKey(GatewayName),
});
export type SaleReading = typeof SaleReading.Type;

/** What an order would cost, and until when its invoice would have to be paid. */
export const SaleQuote = Schema.Struct({ ...CartQuote.fields, dueOn: CalendarDate });
export type SaleQuote = typeof SaleQuote.Type;

/** For how many years staff can renew a domain today or from when on, what that costs its customer, and what can be charged for it. */
export const RenewalChoices = Schema.Struct({
  ...Struct.pick(Renewable.fields, ["from", "offers"]),
  /** The fee that is in each of these prices, if the domain has expired. */
  fee: Schema.NullOr(Money),
  /** Only for those with `billing.change`. */
  payMethods: Schema.Array(KeptMethod),
});
export type RenewalChoices = typeof RenewalChoices.Type;

/** The renewal of a domain that staff order for its customer. */
export const DomainRenewal = Schema.Struct({
  years: Years,
  /** What becomes of the invoice. The domain is renewed once it is paid. */
  invoicing: Schema.Union([Invoicing.cases.Sent, Invoicing.cases.Silent, Invoicing.cases.Charged]),
});
export type DomainRenewal = typeof DomainRenewal.Type;

/** What staff would sell to a customer, for a quote. Once that is accepted, all of it is ordered as it was written. */
export const SaleToQuote = Schema.Struct(Struct.pick(Sale.fields, ["cart", "notes", "registrant", "remark"]));
export type SaleToQuote = typeof SaleToQuote.Type;

/** What came of a sale. */
export const Sold = Schema.Struct({
  ...OrderName.fields,
  invoice: Schema.NullOr(InvoiceName),
  /** Why the invoice was not paid at once, if it was to be. The order stands all the same. */
  refusal: Schema.NullOr(Reason),
});
export type Sold = typeof Sold.Type;

/** A product as staff can sell it, hidden ones and add-ons included. */
export const SellableProduct = Schema.Struct({
  ...ProductName.fields,
  /** Its section of the store. Add-ons are in none. */
  group: Schema.NullOr(TranslatedLine),
  isHidden: Schema.Boolean,
  payType: PayType,
  quantities: Quantities,
  /** Whether it is only ordered for a domain, a host name or a temporary address. */
  needsName: Schema.Boolean,
  /** The cycles that it has a price for, with what the customer pays for it. */
  offers: Schema.Array(Schema.Struct({ cycle: Cycle, price: Money, setup: Money })),
});
export type SellableProduct = typeof SellableProduct.Type;

/** A bundle that the customer can have now, with what it leaves to choose. */
export const SellableBundle = Schema.Struct({
  ...Struct.pick(BundleView.fields, ["id", "name"]),
  parts: Schema.Array(BundleContent),
  /** What it costs at least. */
  price: Money,
});
export type SellableBundle = typeof SellableBundle.Type;

/** What staff can sell to a customer, and what is known about whoever a domain would be registered for. */
export const Assortment = Schema.Struct({
  currency: Currency,
  /** The taxes that the customer pays on what is taxed. */
  taxes: Policy,
  products: Schema.Array(SellableProduct),
  bundles: Schema.Array(SellableBundle),
  /** With what the registry of each asks when a name is ordered. */
  extensions: Schema.Array(Schema.Struct({ ...StoreExtension.fields, fields: Schema.Array(RegistryField) })),
  contact: Schema.Struct({
    name: Schema.String,
    company: Schema.String,
    email: Schema.String,
    phone: Schema.String,
    address: Schema.NullOr(Whereabouts),
  }),
  /** What the invoice can be paid with at once, the usual one first. It is nothing for whoever may not charge the customer. */
  payMethods: Schema.Array(KeptMethod),
  /** What the customer has to pay already. It is not there for whoever may not see invoices. */
  owed: Schema.optionalKey(Money),
});
export type Assortment = typeof Assortment.Type;

/** What can be chosen with a product in one of its cycles. */
export const Choosable = Schema.Struct({
  options: Schema.Array(ServiceOption),
  addons: Schema.Array(
    Schema.Struct({
      ...ProductName.fields,
      quantities: Quantities,
      /** Nothing if it has no price for that cycle. */
      price: Schema.NullOr(Money),
    }),
  ),
});
export type Choosable = typeof Choosable.Type;

/** The same for whoever puts a product into a bundle. */
export const BundleChoosable = Schema.Struct({ ...Choosable.fields, quantities: Quantities });
export type BundleChoosable = typeof BundleChoosable.Type;
