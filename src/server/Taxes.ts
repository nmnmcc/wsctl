/** Which taxes someone pays, and what comes off the prices that contain others. */
import { Array, Effect, HashMap, Option, Predicate, Record, Struct } from "effect";

import { addressIn } from "#domain/Address";
import { Amount } from "#domain/Amount";
import type { ContactId, CustomerId, TaxClassId } from "#domain/Ids";
import * as Tax from "#domain/Tax";
import { taxation, type Taxed, type TaxRule } from "#domain/TaxRules";
import { holds } from "#domain/Terms";
import { type Extension, extensionOf, type HostName } from "#domain/Text";
import { catalogs } from "#localization/Catalogs";

import { remembering } from "./database/Changes.ts";
import { Database } from "./database/Database.ts";
import * as Issuing from "./Issuing.ts";
import * as Modules from "./Modules.ts";
import { Office } from "./Operation.ts";
import { termsOf } from "./Terms.ts";

const rules = remembering<ReadonlyArray<TaxRule>>()(
  "rules",
  Database.use(({ read }) => read.query.taxRules.findMany()).pipe(Effect.orDie, Effect.withSpan("Taxes.rules")),
);

const reverseCharge = Record.map(catalogs, ({ document }) => document.reverseCharge);

/** The countries whose taxes a service computes, which is only asked if a rule says so. */
const served = Effect.map(Modules.taxServices, Array.flatMap(Struct.get("countries")));

/** How the operator charges taxes now. */
export const now = Effect.gen(function* () {
  const { settings } = yield* Office;
  const all = yield* rules;
  return taxation(all, settings, reverseCharge, Array.some(all, Struct.get("asked")) ? yield* served : []);
});

/** The classes of the extensions whose domains have one. */
const extensionClasses = remembering<HashMap.HashMap<Extension, TaxClassId>>()(
  "extensionClasses",
  Database.use(({ read }) =>
    read.query.tlds.findMany({ where: { taxClassId: { isNotNull: true } }, columns: { tld: true, taxClassId: true } }),
  ).pipe(
    Effect.map((found) =>
      HashMap.fromIterable(
        Array.flatMap(found, ({ taxClassId, tld }) => (taxClassId === null ? [] : [[tld, taxClassId] as const])),
      ),
    ),
    Effect.orDie,
    Effect.withSpan("Taxes.extensionClasses"),
  ),
);

/** What domains are taxed as: all or none are taxed, each as its extension is. */
export const ofExtensions = Effect.gen(function* () {
  const { settings } = yield* Office;
  const classes = yield* extensionClasses;
  return (extension: Extension): Tax.Taxable => ({
    taxable: settings.taxDomains,
    taxClassId: Option.getOrNull(HashMap.get(classes, extension)),
  });
});

/** The same for domains by their names. */
export const ofDomains = Effect.map(
  ofExtensions,
  (taxedAs) =>
    (name: HostName): Tax.Taxable =>
      Option.match(extensionOf(name), {
        // What is no name below an extension is never sold.
        onNone: () => ({ taxable: false, taxClassId: null }),
        onSome: taxedAs,
      }),
);

/** The taxes that the prices of domains contain. Nothing if they come on top, or if there are none on domains. */
export const inDomains = Effect.gen(function* () {
  const { settings } = yield* Office;
  return settings.taxDomains ? (yield* now).contained : null;
});

/** Those within the prices of one extension. */
export const inExtensions = Effect.gen(function* () {
  const contained = yield* inDomains;
  const taxedAs = yield* ofExtensions;
  return (extension: Extension): Tax.Within | null =>
    contained === null ? null : Tax.within(contained, taxedAs(extension).taxClassId);
});

/**
 * The taxes that someone pays now, those that prices contain without them paying any, whether they can buy at all, and
 * whether nobody knows the taxes before they say their exact address.
 */
export const of = (who: Taxed) =>
  Effect.map(now, ({ isAsked, isServed, policyFor, reliefFor }) => {
    const taxes = policyFor(who);
    const followsAddress = isAsked(who) && addressIn(who.address) === null;
    return { taxes, relief: reliefFor(taxes), isServed: isServed(who), followsAddress };
  });

type Payer = Issuing.Payer &
  Omit<Taxed, "taxExempt"> &
  Parameters<typeof termsOf>[0] & { readonly payerId: ContactId | null };

/**
 * What decides the taxes of an account, which follow whoever pays for it. The number of a
 * contact who pays counts as confirmed if it is the one that was confirmed for the account.
 */
export const taxedOf = Effect.fn("Taxes.taxedOf")(function* (customer: Payer) {
  const { address, taxId } = yield* Issuing.payerOf(customer);
  const { taxExempt } = yield* termsOf(customer);
  return { ...customer, address, taxId, taxExempt };
});

/** The taxes of an account. */
export const ofAccount = Effect.fn("Taxes.ofAccount")(function* (customer: Payer) {
  return yield* of(yield* taxedOf(customer));
});

/** The customers who do not pay the taxes that the prices of a class contain, and the share of such a price that they pay. */
export interface Relieved {
  readonly taxClassId: TaxClassId | null;
  readonly customers: ReadonlyArray<CustomerId>;
  readonly share: number;
}

/** Everybody to whom that applies now, for what is of no class before each class that has other taxes for anybody. */
export const relieved = Effect.gen(function* () {
  const { read } = yield* Database;
  const { contained, policyFor, reliefFor } = yield* now;
  if (Predicate.isNull(contained)) return [];
  const customers = yield* read.query.customers.findMany({
    columns: {
      id: true,
      address: true,
      taxExempt: true,
      taxId: true,
      confirmedTaxId: true,
      payerId: true,
    },
    with: { group: { columns: { taxExempt: true } } },
  });
  // The taxes of an account follow the contact who pays for it, if there is one.
  const payers = yield* read.query.contacts.findMany({
    where: { id: { in: Array.filter(Array.map(customers, Struct.get("payerId")), Predicate.isNotNull) } },
    columns: { id: true, address: true, taxId: true },
  });
  const paying = ({ group, payerId, ...customer }: (typeof customers)[number]): Taxed => {
    const { address, taxId } = Option.getOrElse(
      Array.findFirst(payers, ({ id }) => id === payerId),
      () => customer,
    );
    return { ...customer, address, taxId, taxExempt: holds("taxExempt", customer, group) };
  };
  const reliefs = Array.map(customers, (customer) => ({
    id: customer.id,
    relief: reliefFor(policyFor(paying(customer))),
  }));
  const much = Amount.make(1_000_000_000);
  return Array.map([null, ...Array.map(contained.classes, Struct.get("id"))], (taxClassId): Relieved => ({
    taxClassId,
    customers: Array.flatMap(reliefs, ({ id, relief }) =>
      relief === null || Tax.areFree(Tax.levelsOf(relief, taxClassId)) ? [] : [id],
    ),
    share: Tax.net(Tax.within(contained, taxClassId), much) / much,
  }));
}).pipe(Effect.withSpan("Taxes.relieved"));
