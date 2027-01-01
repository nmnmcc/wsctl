/** What someone is about to order. */
import { Array, Schema, Struct } from "effect";

import { Choices } from "./Choice.ts";
import { Answers } from "./CustomFields.ts";
import { Cycle } from "./Cycle.ts";
import { mostListed } from "./DomainList.ts";
import { BundleId, DomainId, ProductId, ServiceId, StockWaitId } from "./Ids.ts";
import type { Language } from "./Language.ts";
import { expects, fitting } from "./Problem.ts";
import { PromotionCode } from "./Promotions.ts";
import { SshKey } from "./SshKey.ts";
import { HostName, isInternational, likelyLanguage, Line, NameLanguage } from "./Text.ts";
import { usually } from "./Usual.ts";
import { DomainExtra, DomainKind } from "./Vocabulary.ts";

const isUnique = (items: ReadonlyArray<unknown>): boolean => new Set(items).size === items.length;

export const Nameservers = Schema.Array(HostName).check(
  Schema.isMaxLength(13),
  Schema.makeFilter(isUnique, expects("unique")),
);

export const Quantity = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 }));

/** One of something, unless somebody wants more. */
const howMany = Quantity.pipe(usually(Quantity.make(1)));

/** So many parts a bundle has at most. */
export const mostParts = 20;

/** Which part of which bundle something in a cart is. All parts have to be there for the price of the bundle. */
export const BundledPart = Schema.Struct({
  bundleId: BundleId,
  /** Any name that the parts share which are ordered together, so that a cart can hold the same bundle more than once. */
  set: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(36)),
  /** The place of the part in the bundle, counted from 0. */
  part: Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: mostParts - 1 })),
});
export type BundledPart = typeof BundledPart.Type;

/** What the parts share that are ordered together as one bundle. */
export const BundleSet = Schema.Struct(Struct.pick(BundledPart.fields, ["bundleId", "set"]));
export type BundleSet = typeof BundleSet.Type;

/** Whether something in a cart is part of such a set. */
export const isOfSet =
  ({ bundleId, set }: BundleSet) =>
  ({ bundled }: { readonly bundled?: BundledPart }): boolean =>
    bundled !== undefined && bundled.bundleId === bundleId && bundled.set === set;

/** An add-on that is ordered together with the product that it is for. */
export const CartAddon = Schema.Struct({ productId: ProductId, quantity: howMany });
export type CartAddon = typeof CartAddon.Type;

/** The add-ons that are ordered with a product, each once. */
export const extrasOf = <S extends Schema.Top & { readonly Type: CartAddon }>(addon: S) =>
  Schema.Array(addon).check(
    Schema.isMaxLength(50),
    Schema.makeFilter((addons) => isUnique(Array.map(addons, ({ productId }) => productId)), expects("unique")),
  );

/** A product with what is chosen for it. Whoever leaves something out wants one of it, as it is in the catalogue. */
export const CartProduct = Schema.Struct({
  productId: ProductId,
  /** The service that it is for, if it is an add-on for one that there is already. It decides on the cycle and the domain. */
  parentId: Schema.NullOr(ServiceId).pipe(usually(null)),
  quantity: howMany,
  cycle: Cycle,
  domain: Schema.NullOr(HostName).pipe(usually(null)),
  choices: Choices.pipe(usually([])),
  addons: extrasOf(CartAddon).pipe(usually([])),
  /** The answers to the custom fields of the product. */
  answers: Schema.optionalKey(Answers),
  /** The key that gets into a server. Without one there is only the password, which wsctl chooses. */
  sshKey: Schema.optionalKey(SshKey),
  /** What was kept of it for whoever waited while it was sold out, by the ID in the link of the mail about that. */
  waitId: Schema.optionalKey(StockWaitId),
  /** The bundle that it is ordered with, if it is part of one. */
  bundled: Schema.optionalKey(BundledPart),
});
export type CartProduct = typeof CartProduct.Type;

/** A product as the browser keeps it until it is ordered. What is asked about it may be a password, and comes with the order. */
export const KeptProduct = Schema.Struct(Struct.omit(CartProduct.fields, ["answers"]));

export const Years = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }));

/** Only a new name in other letters than a to z has a language for its registry. */
const hasLanguage = (kind: DomainKind, name: HostName): boolean => kind === "register" && isInternational(name);

/** The rule for the language of a domain, whoever writes it down. */
export const DomainLanguageFits = fitting(
  "language",
  "idn_language",
  ({
    kind,
    language,
    name,
  }: {
    readonly kind: DomainKind;
    readonly language: string | null;
    readonly name: HostName;
  }) => language === null || hasLanguage(kind, name),
);

/** A domain as the browser keeps it until it is ordered. */
export const KeptDomain = Schema.Struct({
  name: HostName,
  kind: DomainKind,
  years: Years,
  /** Allows the transfer from another registrar. */
  authCode: Schema.NullOr(Line),
  extras: Schema.Array(DomainExtra).check(Schema.makeFilter(isUnique, expects("unique"))),
  nameservers: Nameservers,
  /**
   * The language of a new name in other letters than a to z, which some
   * registries want to know. Other names have none, and without it the
   * registrar is told none.
   */
  language: Schema.NullOr(NameLanguage),
  /** The bundle that it is ordered with, if it is part of one. */
  bundled: Schema.optionalKey(BundledPart),
}).check(DomainLanguageFits);
export type KeptDomain = typeof KeptDomain.Type;

export const CartDomain = Schema.Struct({
  ...KeptDomain.fields,
  /** What the registry of the extension asks. It is only said when the order is placed, as it tells who someone is. */
  answers: Schema.optionalKey(Answers),
}).check(DomainLanguageFits);
export type CartDomain = typeof CartDomain.Type;

/** The language of a domain as it was chosen, or as it is likely for whoever reads `reader`, where it has one. */
export const languageFor = (
  kind: DomainKind,
  name: HostName,
  chosen: NameLanguage | null,
  reader: Language,
): NameLanguage | null => (hasLanguage(kind, name) ? (chosen ?? likelyLanguage(name, reader)) : null);

/** A domain that its customer has here already and wants to pay for in advance. */
export const CartRenewal = Schema.Struct({ domainId: DomainId, years: Years });
export type CartRenewal = typeof CartRenewal.Type;

/** A domain that is here already and is paid for in advance by its name, whoever has it. */
export const NamedRenewal = Schema.Struct({ name: HostName, years: Years });
export type NamedRenewal = typeof NamedRenewal.Type;

interface Contents {
  readonly products: ReadonlyArray<unknown>;
  readonly domains: ReadonlyArray<Pick<CartDomain, "name">>;
  readonly renewals?: ReadonlyArray<Pick<CartRenewal, "domainId">>;
  readonly renewedServices?: ReadonlyArray<ServiceId>;
  readonly renewedNames?: ReadonlyArray<Pick<NamedRenewal, "name">>;
}

/** How many other things there are than new domains, of which somebody may order a whole list. */
const othersIn = ({ products, renewals = [], renewedNames = [], renewedServices = [] }: Contents) =>
  products.length + renewals.length + renewedServices.length + renewedNames.length;

/** How many of them one order has at most. */
export const mostOthers = 50;

/** What is ordered at once is something, not too much, and nothing twice. */
export const isOrderable = [
  Schema.makeFilter(
    (cart: Contents) => cart.domains.length <= mostListed && othersIn(cart) <= mostOthers,
    expects("cart_small"),
  ),
  Schema.makeFilter((cart: Contents) => cart.domains.length + othersIn(cart) > 0, expects("cart_filled")),
  Schema.makeFilter(
    ({ domains, renewals = [], renewedNames = [], renewedServices = [] }: Contents) =>
      isUnique(Array.map(domains, Struct.get("name"))) &&
      isUnique(Array.map(renewals, Struct.get("domainId"))) &&
      isUnique(renewedServices) &&
      isUnique(Array.map(renewedNames, Struct.get("name"))),
    expects("unique"),
  ),
] as const;

/** What there is in a cart besides products and domains that are new. */
const others = {
  /** Domains of the customer that shall be paid for in advance. */
  renewals: Schema.Array(CartRenewal).pipe(usually([])),
  /** Services of the customer that shall be paid for one period more. */
  renewedServices: Schema.Array(ServiceId).pipe(usually([])),
  /**
   * Domains that shall be paid for in advance by their names. They need not be the customer's: whoever has them gets the
   * years once they are paid, and nobody learns who that is.
   */
  renewedNames: Schema.Array(NamedRenewal).pipe(usually([])),
  promotion: Schema.NullOr(PromotionCode).pipe(usually(null)),
};

/** Everything of a cart that is left out is not ordered. */
export const Cart = Schema.Struct({
  products: Schema.Array(CartProduct).pipe(usually([])),
  domains: Schema.Array(CartDomain).pipe(usually([])),
  ...others,
}).check(...isOrderable);
export type Cart = typeof Cart.Type;

/**
 * A cart before anything is asked about what is in it. That is all that decides what it costs. It holds no secret, so that
 * a page can be sent with its price.
 */
export const KeptCart = Schema.Struct({
  products: Schema.Array(KeptProduct).pipe(usually([])),
  domains: Schema.Array(KeptDomain).pipe(usually([])),
  ...others,
}).check(...isOrderable);
export type KeptCart = typeof KeptCart.Type;
