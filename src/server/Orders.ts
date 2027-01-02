/** From a cart to services, domains and the invoice that pays for them. */
import { and, eq, exists, inArray, sql, type SQLWrapper } from "drizzle-orm";
import {
  Array,
  Effect,
  Equal,
  HashMap,
  Option,
  Order,
  pipe,
  Predicate,
  Redacted,
  Ref,
  Result,
  String,
  Struct,
} from "effect";

import type { CustomerSession } from "#domain/Access";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { CartDomain, CartProduct } from "#domain/Cart";
import { givenTime, isOver, untilOf } from "#domain/ContractWithdrawals";
import { after as daysAfter, isRecurring } from "#domain/Cycle";
import * as Discount from "#domain/Discount";
import { Refused } from "#domain/Errors";
import type { Hold } from "#domain/Hold";
import {
  type AffiliateId,
  type BundleId,
  type CustomerId,
  DomainId,
  type OrderId,
  type RenewalForOtherId,
  ServiceId,
  type UpgradeId,
  type UserId,
} from "#domain/Ids";
import type { GatewayName } from "#domain/Modules";
import type { OrderCourse } from "#domain/OrderCourse";
import {
  type Attribution,
  type Awaited,
  type Billed,
  OrderColumn,
  OrderContent,
  type OrderEntry,
  type OrderFilter,
  type OrderNotes,
  type OrderPart,
  type OrderSelection,
  type OrderSummary,
  type OrderView,
  type Placement,
  type Placer,
  type RenewalOrder,
  type StaffOrderView,
} from "#domain/Orders";
import type { PaidOrder } from "#domain/Others";
import { oneMore, pageOf } from "#domain/Page";
import { givenUpOn } from "#domain/Pursuit";
import * as Rate from "#domain/Rate";
import { ownRegistrant } from "#domain/Registrant";
import type { Cell } from "#domain/Reports";
import type { Settings } from "#domain/Settings";
import * as Tax from "#domain/Tax";
import { needsName } from "#domain/TemporaryAddress";
import { resolve } from "#domain/Translated";
import {
  ComingDomainStatus,
  type DomainStatus,
  type InvoiceStatus,
  isOpenDomain,
  isOpenService,
  type OrderStatus,
  type OwnOrderStatus,
  type ServiceStatus,
  type Setup,
} from "#domain/Vocabulary";
import { contentsName } from "#localization/Ordered";
import { placesName } from "#localization/Purchases";

import { Actor, byStaff } from "./Actor.ts";
import * as Affiliates from "./Affiliates.ts";
import { changeFrom, ofChange } from "./AwaitedChanges.ts";
import * as Blocks from "./Blocks.ts";
import * as BundlePrices from "./BundlePrices.ts";
import type * as CartPricing from "./CartPricing.ts";
import * as Carts from "./Carts.ts";
import * as Corrections from "./Corrections.ts";
import { isVerified } from "./Credentials.ts";
import * as CustomFields from "./CustomFields.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, inAnyLanguage, matching, searchable } from "./database/Search.ts";
import * as Decisions from "./Decisions.ts";
import * as Domains from "./Domains.ts";
import * as Failures from "./Failures.ts";
import * as Invoices from "./Invoices.ts";
import { mailStaff } from "./Jobs.ts";
import * as Judging from "./Judging.ts";
import * as Ledger from "./Ledger.ts";
import { Account, asked, auditAccount, first, inPart, known, Office, withAccount } from "./Operation.ts";
import * as Ordering from "./Ordering.ts";
import * as OrderReview from "./OrderReview.ts";
import { stateOf } from "./OrderStates.ts";
import * as OwnFiles from "./OwnFiles.ts";
import * as PanelChoices from "./PanelChoices.ts";
import * as PaymentLinks from "./PaymentLinks.ts";
import * as Payments from "./Payments.ts";
import { type PlacedRegistrant, verifyRegistrant } from "./Places.ts";
import * as Pricing from "./Pricing.ts";
import * as Provisioning from "./Provisioning.ts";
import {
  aboutDomain,
  aboutNamed,
  aboutService,
  nameOf,
  namedNow,
  ofOwnDomain,
  ofOwnService,
  ofPurchase,
  purchasesIn,
} from "./Purchases.ts";
import {
  invoiceMention,
  invoiceName,
  itemName,
  itemTaxable,
  ofCustomer,
  ofInvoice,
  ofPayer,
  ofProduct,
  ofService,
  payerFrom,
  serviceName,
} from "./Reference.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Renewals from "./Renewals.ts";
import * as RenewalsForOthers from "./RenewalsForOthers.ts";
import { Vault } from "./security/Vault.ts";
import * as Services from "./Services.ts";
import * as SiteLeads from "./SiteLeads.ts";
import { permitted } from "./Staff.ts";
import * as Stock from "./Stock.ts";
import * as Taxes from "./Taxes.ts";
import * as TermsOfService from "./TermsOfService.ts";
import * as TicketSight from "./TicketSight.ts";
import * as TimeToPay from "./TimeToPay.ts";
import { together } from "./Together.ts";
import * as TrackingLinks from "./TrackingLinks.ts";
import * as UsagePrices from "./UsagePrices.ts";
import * as Ways from "./Ways.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

/** What everything in an order has from it. */
interface Ordered {
  readonly record: { readonly orderId: OrderId; readonly gateway: GatewayName | null };
  /** Whether its first period counts as paid, as nothing is invoiced for it. */
  readonly isPaid: boolean;
  /** Who answers the custom fields of the products: customers have to, staff may later. */
  readonly asking: CustomFields.Asking;
}

/** An order for which no invoice was written counts as paid. */
export const isSettled = ({ invoice }: { readonly invoice: { readonly status: InvoiceStatus } | null }): boolean =>
  invoice === null || invoice.status === "paid";

type Invoiced = Parameters<typeof isSettled>[0];

/** What says when a service is set up: staff have, or else its product does. */
interface SetUpBy {
  readonly setup: Setup | null;
  readonly product: { readonly setup: Setup } | null;
}

/** What a service waits for that is not set up yet. What is not in the catalogue is left to staff. */
const awaitedBy = (order: Invoiced, { product, setup }: SetUpBy): Awaited => {
  const time = setup ?? product?.setup ?? "never";
  if (time === "never") return "staff";
  return time === "payment" && !isSettled(order) ? "payment" : "acceptance";
};

/** The same for a domain, which never waits for more than its payment. */
const domainAwaits = (order: Invoiced): Awaited => (isSettled(order) ? "acceptance" : "payment");

/** Whether a service is set up once its order is accepted, if nobody says otherwise. What waits for its payment goes on waiting. */
export const isDue = (order: Invoiced, { status, ...service }: SetUpBy & { readonly status: ServiceStatus }): boolean =>
  status === "pending" && awaitedBy(order, service) === "acceptance";

/** The same for a domain. */
export const isDomainDue = (order: Invoiced, { status }: { readonly status: DomainStatus }): boolean =>
  status === "pending" && domainAwaits(order) === "acceptance";

/** Records a service that was ordered, and gives the lines that bill it. */
const addService = Effect.fnUntraced(function* (
  { asking, isPaid, record }: Ordered,
  priced: Pricing.PricedService,
  parentId: ServiceId | null,
  { answers = {}, sshKey }: Pick<CartProduct, "answers" | "sshKey"> = {},
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const { anchorDay, cycle, decided, domain, lines, period, product, quantity } = priced;
  if (sshKey !== undefined && !(yield* PanelChoices.takesKey(product))) {
    return yield* new Refused({ rule: "field_unknown", part: "sshKey" });
  }
  // An add-on for a service that is due today begins with the next invoice of that.
  const billedFrom = period?.end ?? today;
  const billed = isRecurring(cycle)
    ? {
        nextDue: isPaid ? billedFrom : today,
        nextInvoice: billedFrom,
        completesOn: Predicate.isNull(product.periods)
          ? null
          : daysAfter(cycle, billedFrom, product.periods - (period === undefined ? 0 : 1), anchorDay),
      }
    : {};
  // Only staff can say then what it is set up for.
  const isLeftToStaff = lacksName(priced, parentId);
  const { id } = yield* known(
    first(
      writer
        .insert(tables.services)
        .values({
          ...Struct.pick(priced, [
            "anchorDay",
            "choices",
            "cycle",
            "domain",
            "firstAmount",
            "firstDiscount",
            "promotionId",
            "quantity",
            "recurringAmount",
            "regularPrice",
          ]),
          customerId: customer.id,
          ...record,
          ordered: {
            ...namedNow({ custom: null, domain, product, quantity }),
            ...Struct.pick(priced, ["choices", "recurringAmount"]),
            cycle,
            withdrawable: product.withdrawable,
          },
          parentId,
          productId: product.id,
          sshKey,
          setup: isLeftToStaff ? "never" : null,
          registeredOn: today,
          ...billed,
        })
        .returning({ id: tables.services.id }),
    ),
  );
  yield* CustomFields.answer({ _tag: "Service", serviceId: id, productId: product.id }, answers, asking);
  return {
    id,
    parentId,
    productId: product.id,
    domain,
    decided,
    lines: Array.map(lines, (line): Invoices.Line => ({ ...line, serviceId: id })),
  };
});

/** Records the services that an entry of a cart comes to, each with its add-ons. */
const addItem = Effect.fnUntraced(function* (ordered: Ordered, item: Pricing.PricedItem) {
  const services = yield* Effect.forEach(Array.replicate(item, item.services), () =>
    Effect.gen(function* () {
      const service = yield* addService(ordered, item, item.parentId, item);
      // The fields of add-ons are for staff, who fill them in later.
      const addons = yield* Effect.forEach(item.addons, (addon) => addService(ordered, addon, service.id));
      return [service, ...addons];
    }),
  );
  return Array.flatten(services);
});

/** Whether something is set up under a name and has none. */
const lacksName = (
  { domain, product }: Pick<Pricing.PricedService, "domain" | "product">,
  parentId: ServiceId | null,
) => needsName(product) && Predicate.isNull(parentId) && Predicate.isNull(domain);

/** Makes sure that what is set up under a name has one. No price depends on it, so a cart may lack it until now. */
export const areNamed = (items: ReadonlyArray<Pricing.PricedItem>) =>
  Effect.forEach(
    items,
    (item, index) =>
      lacksName(item, item.parentId) ? Ledger.refuse("domain_required").pipe(inPart(`products.${index}`)) : Effect.void,
    { discard: true },
  );

/** What an order takes off the stock. */
const countedIn = (items: ReadonlyArray<Pricing.PricedItem>): ReadonlyArray<Stock.Counted> =>
  Array.flatMap(items, (item) =>
    Array.map([item, ...item.addons], ({ product, quantity }) => ({
      productId: product.id,
      quantity: quantity * item.services,
    })),
  );

const sealed = (domain: CartDomain) =>
  Predicate.isNull(domain.authCode)
    ? Effect.succeed(null)
    : Vault.use((vault) => vault.seal("authCode", Redacted.make(domain.authCode ?? "")));

/** A service of an order as far as its domains go to it. */
type Hosting = Pick<typeof tables.services.$inferSelect, "domain" | "id" | "productId">;

const addDomain = Effect.fnUntraced(function* (
  { isPaid, record }: Ordered,
  priced: Pricing.PricedDomain,
  registrant: PlacedRegistrant,
  { autoRenew = true, leadsTo }: Pick<Booking, "autoRenew" | "leadsTo">,
  hostings: ReadonlyArray<Hosting>,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { item, tld, decided, extras, firstAmount, firstDiscount, inclusion, premium, recurringAmount, period, line } =
    priced;
  const own = Array.filter(hostings, ({ domain }) => domain === item.name);
  const { registrar } = tld;
  const { values } = yield* RegistryFields.answeredAt(tld, {}, item.answers ?? {});
  const { id } = yield* known(
    first(
      writer
        .insert(tables.domains)
        .values({
          ...record,
          customerId: customer.id,
          name: item.name,
          registrar,
          kind: item.kind,
          years: item.years,
          orderedYears: item.years,
          orderedAmount: recurringAmount,
          firstAmount,
          firstDiscount,
          recurringAmount,
          registeredOn: period.start,
          nextDue: isPaid ? period.end : period.start,
          nextInvoice: period.end,
          autoRenew,
          authCode: yield* sealed(item),
          premium,
          registrant,
          registryValues: values,
          nameservers: item.nameservers,
          hostingId:
            Array.isReadonlyArrayEmpty(item.nameservers) && leadsTo === undefined ? (own[0]?.id ?? null) : null,
          includedIn:
            inclusion?.lasts === "always"
              ? Option.getOrNull(
                  Option.map(
                    Array.findFirst(own, ({ productId }) => productId === inclusion.product.id),
                    Struct.get("id"),
                  ),
                )
              : null,
          language: item.language,
        })
        .returning({ id: tables.domains.id }),
    ),
  );
  const extraLines = yield* Effect.forEach(extras, (extra) =>
    Effect.map(Domains.addExtra(id, extra), (domainExtraId) => ({ ...extra.line, domainExtraId })),
  );
  if (leadsTo !== undefined) {
    yield* SiteLeads.order({ id, name: item.name, registrar, extras: item.extras }, leadsTo);
  }
  return { id, decided, line: { ...line, domainId: id }, extras: extraLines };
});

const addDomains = Effect.fnUntraced(function* (
  ordered: Ordered,
  domains: ReadonlyArray<Pricing.PricedDomain>,
  { registrant, ...wishes }: Pick<Booking, "autoRenew" | "leadsTo" | "registrant">,
  hostings: ReadonlyArray<Hosting>,
) {
  if (domains.length === 0) return [];
  const { customer } = yield* Account;
  // Most domains are for whoever has the account, unless that does not say enough for a registry.
  const whom = Option.orElse(Option.fromNullOr(registrant), () => ownRegistrant(customer));
  if (Option.isNone(whom)) return yield* Ledger.refuse("registrant_required");
  const placed = yield* verifyRegistrant(whom.value).pipe(inPart("registrant"));
  return yield* Effect.forEach(domains, (domain, index) =>
    addDomain(ordered, domain, placed, wishes, hostings).pipe(inPart(`domains.${index}`)),
  );
});

/** How an order is recorded, whoever places it. */
interface Booking
  extends
    Pick<Placement, "autoRenew" | "beginsAtOnce" | "gateway" | "leadsTo" | "link" | "notes" | "registrant">,
    Pick<Ordered, "asking"> {
  readonly isPaid: boolean;
  /** The change of a service that is ordered with it, and whether nobody can withdraw from that. */
  readonly change?: { readonly id: UpgradeId; readonly isExempt: boolean };
  /** Who has brought it. */
  readonly affiliateId?: AffiliateId | undefined;
}

/** Every product in a cart, each with its add-ons. */
const productsIn = (items: ReadonlyArray<Pricing.PricedItem>) => Array.flatMap(items, (item) => [item, ...item.addons]);

/** What is in a cart, as far as the right to withdraw from it goes. */
interface OrderedCart {
  readonly products: ReadonlyArray<Pricing.PricedItem>;
  readonly domains: ReadonlyArray<Pricing.PricedDomain>;
  /** How much of what is there already it renews. */
  readonly renewed: number;
  readonly total: Amount.Amount;
}

/** Whether nothing of a cart costs anything, today or later. */
const isFree = Effect.fnUntraced(function* ({ domains, products, renewed, total }: OrderedCart) {
  const services = productsIn(products);
  const costs =
    total !== 0 ||
    renewed > 0 ||
    Array.isReadonlyArrayNonEmpty(domains) ||
    Array.some(services, ({ recurringAmount }) => recurringAmount !== 0);
  return !costs && !(yield* UsagePrices.areMetered(Array.map(services, ({ product }) => product.id)));
});

/** What the right to withdraw from an order depends on. */
export const wantedIn = Effect.fnUntraced(function* (priced: OrderedCart) {
  const { domains, products, renewed } = priced;
  const { settings } = yield* Office;
  const isNothingElse = renewed === 0;
  return {
    isFree: yield* isFree(priced),
    // What a cart renews that is there already is done as soon as it is paid.
    canWait: isNothingElse,
    isExempt:
      isNothingElse &&
      WithdrawalRights.exemptIn(settings, {
        products: Array.map(productsIn(products), Struct.get("product")),
        domains,
      }).isAll,
  };
});

/** Records how often each bundle is in an order. */
const recordBundles = Effect.fnUntraced(function* (orderId: OrderId, bundles: ReadonlyArray<BundleId>) {
  if (Array.isReadonlyArrayEmpty(bundles)) return;
  const writer = yield* Writer;
  yield* writer.insert(tables.orderBundles).values(
    Array.map(Array.dedupe(bundles), (bundleId) => ({
      orderId,
      bundleId,
      times: Array.countBy(bundles, (one) => one === bundleId),
    })),
  );
});

/** Has what something costs at first contain its shares of what was added to the cart or taken off it. */
const addShares = Effect.fnUntraced(function* (
  table: typeof tables.domains | typeof tables.services,
  id: DomainId | ServiceId,
  shares: ReadonlyArray<CartPricing.Share>,
) {
  if (Array.isReadonlyArrayEmpty(shares)) return;
  const writer = yield* Writer;
  const sum = Amount.sumAll(Array.map(shares, Struct.get("amount")));
  yield* writer
    .update(table)
    .set({ firstAmount: sql`${table.firstAmount} + ${sum}` })
    .where(eq(table.id, id));
});

/** Records what comes of a cart that is priced: services and domains that wait to be set up, and the lines for them. */
export const book = Effect.fn("Orders.book")(function* (
  {
    adjustments,
    domains,
    held,
    lowered,
    products,
    promotion,
    renewals,
    renewalsForOthers,
    renewedServices,
    shares,
    totals,
  }: Omit<Renewals.PricedCart, "lowered" | "taxInclusive" | "taxes"> & Partial<Pick<Renewals.PricedCart, "lowered">>,
  { affiliateId, asking, beginsAtOnce, change, gateway, isPaid, link, notes, ...wishes }: Booking,
) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  if (customer.status === "closed") return yield* Ledger.refuse("account_closed");
  const waits = Array.flatMap(products, ({ waitId }) => Array.fromNullishOr(waitId));
  yield* Stock.takeKept(countedIn(products), waits);
  const wanted = yield* wantedIn({
    products,
    domains,
    renewed: renewals.length + renewalsForOthers.length + renewedServices.length,
    total: totals.total,
  });
  const order = yield* Ordering.enter({
    total: totals.total,
    promotionId: promotion?.id ?? null,
    ...(lowered === undefined ? {} : { lowered }),
    trackingLinkId: yield* TrackingLinks.idOf(link),
    notes,
    toTell: settings.statistics !== null,
    ...(change === undefined ? {} : { upgradeId: change.id }),
    withdrawal: yield* WithdrawalRights.grant({
      beginsAtOnce,
      ...wanted,
      // What runs already is changed as soon as that is paid.
      ...(change === undefined ? {} : { canWait: false, isExempt: wanted.isExempt && change.isExempt }),
    }),
  });
  yield* recordBundles(order.id, Array.map(held, Struct.get("bundleId")));
  const ordered: Ordered = { record: { orderId: order.id, gateway }, isPaid, asking };
  const services = Array.flatten(yield* Effect.forEach(products, (item) => addItem(ordered, item)));
  const hostings = Array.filter(services, ({ parentId }) => Predicate.isNull(parentId));
  const registered = yield* addDomains(ordered, domains, wishes, hostings);
  yield* Affiliates.refer(affiliateId, { services, domains: Array.map(registered, Struct.get("id")) });
  const sharesOf = yield* Ref.make(shares);
  const nextShares = Ref.modify(sharesOf, (left) => [left[0] ?? [], Array.drop(left, 1)]);
  // Each share is billed right after what it is for.
  const serviceLines = yield* Effect.forEach(
    services,
    Effect.fnUntraced(function* ({ id: serviceId, lines }) {
      const own = yield* nextShares;
      yield* addShares(tables.services, serviceId, own);
      return [...lines, ...Array.map(own, (share): Invoices.Line => ({ ...share, serviceId }))];
    }),
  );
  const domainLines = yield* Effect.forEach(
    registered,
    Effect.fnUntraced(function* ({ extras, id: domainId, line }) {
      const own = yield* nextShares;
      yield* addShares(tables.domains, domainId, own);
      const ofExtras = yield* Effect.forEach(extras, (extra) =>
        Effect.map(nextShares, (theirs) => [
          extra,
          ...Array.map(theirs, (share): Invoices.Line => ({ ...share, domainExtraId: extra.domainExtraId })),
        ]),
      );
      return [line, ...Array.map(own, (share): Invoices.Line => ({ ...share, domainId })), ...Array.flatten(ofExtras)];
    }),
  );
  yield* Decisions.record([
    ...Array.flatMap(services, ({ decided, id: serviceId }) =>
      decided === null ? [] : [{ ...decided, orderId: order.id, serviceId }],
    ),
    ...Array.flatMap(registered, ({ decided, id: domainId }) =>
      decided === null ? [] : [{ ...decided, orderId: order.id, domainId }],
    ),
    ...Array.map(adjustments, ({ amount, ...one }) => ({
      ...one,
      orderId: order.id,
      decision: { _tag: "Cart", amount } as const,
    })),
  ]);
  yield* Renewals.prepare({ renewals, renewedServices });
  const forOthers = yield* RenewalsForOthers.order(renewalsForOthers);
  yield* OrderReview.weigh(order.id);
  yield* OrderReview.assess(order.id);
  yield* Effect.forEach(services, ({ id }) => Services.begin(id), { discard: true });
  return {
    order,
    services,
    domains: Array.map(registered, Struct.get("id")),
    lines: [
      ...Array.flatten(serviceLines),
      ...Array.flatten(domainLines),
      ...Array.flatMap(renewals, Struct.get("lines")),
      ...Array.map(renewedServices, Struct.get("line")),
      ...forOthers,
    ],
  };
});

/** Makes sure that whoever orders can do so now. */
export const admit = Effect.gen(function* () {
  const actor = yield* Actor;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  yield* Blocks.admitOrder(customer.id);
  if (actor._tag === "User" && settings.verifyEmail && !(yield* isVerified(actor.id))) {
    return yield* Ledger.refuse("email_not_verified");
  }
  return undefined;
});

/** What is said of an order that a customer pays for afterwards. */
interface Entering extends Pick<
  Placement,
  "autoRenew" | "beginsAtOnce" | "gateway" | "leadsTo" | "link" | "notes" | "referrer" | "registrant"
> {
  /** Whether the customer gets the mail that confirms the order. Whoever can withdraw from it gets that in any case. */
  readonly isConfirmed: boolean;
  readonly bill: Omit<Invoices.Bill, "gateway" | "lines" | "order">;
}

/** Records an order at the prices that were found for it, and raises its invoice. */
export const enter = Effect.fnUntraced(function* (
  priced: Renewals.PricedCart,
  { bill, isConfirmed, referrer, ...said }: Entering,
) {
  const { gateway } = said;
  yield* areNamed(priced.products);
  const affiliate = yield* Affiliates.referrerOf(referrer);
  const { lines, order } = yield* book(priced, {
    ...said,
    isPaid: false,
    asking: "first",
    affiliateId: affiliate?.id,
  });
  yield* mailStaff({ _tag: "StaffNewOrder", orderId: order.id });
  const invoice = yield* Invoices.raise({
    ...bill,
    lines,
    order: { id: order.id, isConfirmed: isConfirmed || Ordering.hasRight(order) },
    gateway: gateway ?? undefined,
  });
  return { order, invoice };
});

/**
 * Turns a cart into services and domains that wait to be set up, and raises
 * the invoice for them.
 */
const turnInto = Effect.fnUntraced(function* (placement: Omit<Placement, "acceptedTerms">) {
  const { cart, gateway, payer } = placement;
  const actor = yield* Actor;
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  yield* admit;
  if (Predicate.isNotNull(cart.promotion)) yield* Pricing.lockPromotion(cart.promotion);
  yield* BundlePrices.lock(cart);
  const buyer = yield* Pricing.buyerOf(customer);
  yield* Pricing.admitBuyer(buyer, cart);
  const priced = yield* Renewals.cart(cart, buyer);
  const { total } = priced.totals;
  yield* Ledger.asTold(placement.total, total);
  const isAgreed = byStaff(actor);
  // Whoever does not know of the credit chooses by the whole sum, and everybody else by what it leaves.
  const due = Amount.subtract(total, yield* Invoices.creditAtOnce(total));
  const only = yield* Ways.ofOrder(priced);
  if (Option.isNone(only) && due > 0 && !isAgreed) return yield* Ledger.refuse("ways_apart");
  const ways = Array.flatten(
    yield* Effect.forEach([total, due], (amount) =>
      Payments.forOrder(
        customer,
        amount,
        Option.getOrElse(only, () => []),
        isAgreed,
      ),
    ),
  );
  if (gateway !== null && !Array.contains(ways, gateway)) return yield* Ledger.refuse("way_not_offered");
  const { invoice, order } = yield* enter(priced, {
    ...placement,
    isConfirmed: true,
    bill: {
      // Whoever pays for them has as long as their link says.
      due: yield* TimeToPay.forOrder(gateway, payer?.days),
      // It takes the place of a bill that would have been charged.
      owed:
        payer === undefined &&
        priced.products.length +
          priced.domains.length +
          priced.renewedServices.length +
          priced.renewalsForOthers.length ===
          0 &&
        Array.every(priced.renewals, ({ domain }) => domain.autoRenew),
      purchaseOrder: placement.purchaseOrder,
      announce: settings.mailFirstInvoice,
    },
  });
  yield* Carts.takeOut(cart);
  if (payer !== undefined && invoice.status === "unpaid") {
    yield* PaymentLinks.share({ ...payer, invoices: [invoice.id] });
  }
  return { order, invoice };
});

/** Orders what is in a cart, for which whoever orders accepts the terms. */
export const place = Effect.fn("Orders.place")(function* ({ acceptedTerms, ...placement }: Placement) {
  const placed = yield* turnInto(placement);
  const { customer } = yield* Account;
  yield* TermsOfService.accept(customer.id, acceptedTerms, { orderId: placed.order.id });
  return placed;
});

/** Orders what a customer renews where it stands. */
export const renew = ({ renewals, renewedServices, ...agreed }: RenewalOrder) =>
  turnInto({
    cart: { products: [], domains: [], renewals, renewedServices, renewedNames: [], promotion: null },
    registrant: null,
    gateway: null,
    notes: "",
    referrer: null,
    ...agreed,
  });

/**
 * The paid orders that the statistics of the operator have yet to learn of,
 * which they learn of now. A browser that fails to tell them does not try
 * again, as an order counted twice is worse than one not counted.
 */
export const tellPaid = Effect.gen(function* () {
  const writer = yield* Writer;
  const { currency, customer } = yield* Account;
  const { settings } = yield* Office;
  const { invoices, orders } = tables;
  const paid = writer
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.id, orders.invoiceId), eq(invoices.status, "paid")));
  const told = yield* writer
    .update(orders)
    .set({ toTell: false })
    .where(and(eq(orders.customerId, customer.id), eq(orders.toTell, true), exists(paid)))
    .returning({ id: orders.id, number: orders.number, total: orders.total });
  const ids = Array.map(told, Struct.get("id"));
  const services = yield* writer.query.services.findMany({
    columns: { orderId: true, firstAmount: true },
    where: { orderId: { in: ids } },
    with: { product: { columns: { id: true, slug: true, name: true, kind: true } } },
  });
  const domains = yield* writer.query.domains.findMany({
    columns: { orderId: true, extension: true, firstAmount: true },
    where: { orderId: { in: ids } },
  });
  const shown = (amount: Amount.Amount) => Amount.format(amount, currency.decimals);
  return Array.map(told, ({ id, number, total }): PaidOrder => ({
    number,
    value: shown(total),
    currency: currency.code,
    items: [
      // What staff gave without a product of the catalog is no item of the store.
      ...Array.filterMap(services, ({ firstAmount, orderId, product }) =>
        orderId === id && product !== null
          ? Result.succeed({
              id: product.slug ?? product.id,
              name: resolve(product.name, [settings.language]),
              category: product.kind,
              price: shown(firstAmount),
            })
          : Result.failVoid,
      ),
      ...Array.filterMap(domains, ({ extension, firstAmount, orderId }) =>
        orderId === id && extension !== null
          ? Result.succeed({ id: extension, name: extension, category: "domain", price: shown(firstAmount) })
          : Result.failVoid,
      ),
    ],
  }));
});

/** Who has brought something. */
const ofReferral = {
  columns: {},
  with: { affiliate: { columns: {}, with: { customer: ofCustomer } } },
} as const;

/** An order of the account, with what came of it. */
export const find = (id: OrderId) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { customer } = yield* Account;
    return yield* read.query.orders.findFirst({
      where: { id, customerId: customer.id },
      with: {
        invoice: { columns: { id: true, status: true, hold: true } },
        upgrade: { columns: { appliedOn: true } },
        services: {
          columns: { id: true, parentId: true, status: true, terminatedOn: true, setup: true, isWelcomed: true },
          with: {
            product: { columns: { module: true, setup: true } },
            parent: { columns: { id: true, status: true } },
          },
        },
        domains: {
          columns: { id: true, kind: true, registrar: true, status: true, orderedFrom: true },
          with: { tld: { columns: { acceptanceRequired: true } } },
        },
      },
    });
  });

/** Whose order it is. */
export const ownerOf = Effect.fnUntraced(function* (id: OrderId) {
  const { read } = yield* Database;
  const { customerId } = yield* asked(read.query.orders.findFirst({ where: { id }, columns: { customerId: true } }));
  return customerId;
});

/** Runs an effect on the locked account of the customer whose order it is. */
export const withOwnerOf =
  (id: OrderId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(ownerOf(id), (customerId) => withAccount(customerId)(effect));

export const reference = ({ id, number }: { readonly id: OrderId; readonly number: string }) => ({
  orderId: id,
  order: number,
});

export type Found = NonNullable<Effect.Success<ReturnType<typeof find>>>;

/** Orders with something in them, whether that is new, changed or renewed. */
const having = <Service, Domain>(service: Service, domain: Domain) => [
  { services: service },
  { domains: domain },
  { upgrade: { service } },
  { invoice: { items: { OR: [{ service }, { domain }] } } },
];

const isPending = ({ status }: { readonly status: DomainStatus | ServiceStatus }) => status === "pending";

/** Nobody is told what they were suspected of. */
export const toldStatus = ({ status }: { readonly status: OrderStatus }): OwnOrderStatus =>
  status === "fraud" ? "cancelled" : status;

/** Whether a service or a domain still belongs to a customer, as it can have been given to somebody else since. */
const isOf =
  (customerId: CustomerId) =>
  <A extends { readonly customerId: CustomerId }>(one: A | null): one is A =>
    one?.customerId === customerId;

/** How many of the different things in an order a list names. */
const mentioned = 3;

/** What a list reads of an order to name what is in it. */
const ofContents = {
  invoice: {
    columns: { ...ofInvoice.columns, hold: true },
    with: { items: { ...ofPurchase, columns: { ...ofPurchase.columns, kind: true } } },
  },
  services: { columns: { id: true, ordered: true, status: true }, orderBy: { id: "asc" } },
  domains: { columns: { id: true, name: true, kind: true, orderedYears: true, status: true }, orderBy: { id: "asc" } },
  upgrade: ofChange,
} as const;

const withContents = Effect.fnUntraced(function* (ids: ReadonlyArray<OrderId>) {
  const { read } = yield* Database;
  return yield* read.query.orders.findMany({
    where: { id: { in: [...ids] } },
    columns: { id: true, customerId: true },
    with: ofContents,
  });
});
type WithContents = Effect.Success<ReturnType<typeof withContents>>[number];

/** The day on which an order is cancelled by itself. Money that is waited for has until then. */
const lapsesOn = (
  { dueOn, hold }: { readonly dueOn: CalendarDate.CalendarDate; readonly hold: Hold | null },
  settings: Settings,
) => {
  const day = givenUpOn(dueOn, settings);
  return day === null || hold === null || hold._tag === "Collections"
    ? day
    : CalendarDate.max(day, CalendarDate.addDays(hold.until, 1));
};

/** What is in an order, and what it is for. */
const contentsOf = (
  customerId: CustomerId,
  { domains, invoice, services, upgrade: change }: Pick<WithContents, keyof typeof ofContents>,
): Pick<OrderEntry, "about" | "contents"> => {
  const isOwn = isOf(customerId);
  const upgrade = change !== null && isOwn(change.service) ? change : null;
  const own = new Set<DomainId | ServiceId>(Array.map([...services, ...domains], Struct.get("id")));
  const ordered = Array.flatMap(services, ({ id, ordered: as }) => (as === null ? [] : [{ id, as }]));
  const lines = invoice?.items ?? [];
  const contents = together<OrderContent>([
    ...Array.map(ordered, ({ as: { product, quantity } }): OrderContent => ({ _tag: "Service", product, quantity })),
    ...Array.flatMap(domains, ({ kind, orderedYears: years }): ReadonlyArray<OrderContent> =>
      years === null ? [] : [{ _tag: "Domain", kind, years }],
    ),
    ...(upgrade === null ? [] : [OrderContent.cases.Change.make(changeFrom(upgrade))]),
    // What an order renews is only on its invoice.
    ...Array.flatMap(lines, ({ about, domain, kind, service }): ReadonlyArray<OrderContent> => {
      if (kind === "domain_renew_other" || (kind === "domain_renew" && isOwn(domain))) {
        return [{ _tag: "DomainRenewal" }];
      }
      return kind === "service" && isOwn(service) && about !== null && !own.has(service.id)
        ? [{ _tag: "ServiceRenewal", product: about.product }]
        : [];
    }),
  ]);
  return {
    contents: { first: Array.take(contents, mentioned), count: contents.length },
    about: purchasesIn(customerId, lines, [
      ...Array.map(ordered, ({ as, id }) => aboutNamed({ id }, as)),
      ...Array.map(domains, aboutDomain),
      ...(upgrade === null ? [] : [aboutNamed(upgrade.service, upgrade.about)]),
    ]),
  };
};

/** The same of some orders of any customers, by the order. */
export const contentsIn = (ids: ReadonlyArray<OrderId>) =>
  Effect.map(withContents(ids), (found) =>
    HashMap.fromIterable(Array.map(found, (order) => [order.id, contentsOf(order.customerId, order)] as const)),
  );

/** The statuses of a domain that is still to come. */
const coming = ["pending", ...ComingDomainStatus.literals] as const;

/** How an order stands for whoever placed it, and the day on which it begins if it waits for one. */
export const courseOf = (
  {
    domains,
    services,
    ...order
  }: Pick<typeof tables.orders.$inferSelect, keyof typeof WithdrawalRights.ofWait.columns> & {
    readonly services: ReadonlyArray<{ readonly status: ServiceStatus }>;
    readonly domains: ReadonlyArray<{ readonly status: DomainStatus }>;
  },
  settings: Settings,
): OrderCourse => {
  const isWaiting = Array.some([...services, ...domains], isPending);
  return {
    status: toldStatus(order),
    isUnderWay:
      order.status === "active" &&
      (isWaiting || Array.some(domains, (domain) => Array.contains<DomainStatus>(coming, domain.status))),
    waitsUntil: isWaiting ? WithdrawalRights.waitsUntil({ status: "pending", order }, settings) : null,
  };
};

/** The same for whoever looks for orders: what still waits for something, what was done, and what came to nothing. */
const isInPart = ({ id, status }: Pick<typeof tables.orders, "id" | "status">, part: OrderPart) => {
  const { domains, services } = tables;
  const comes = sql`(exists (select from ${services} where ${services.orderId} = ${id} and ${services.status} = 'pending')
    or exists (select from ${domains} where ${domains.orderId} = ${id} and ${inArray(domains.status, [...coming])}))`;
  return {
    open: sql`(${status} = 'pending' or ${status} = 'active' and ${comes})`,
    done: sql`(${status} = 'active' and not ${comes})`,
    withdrawn: sql`${status} in ('cancelled', 'fraud')`,
  }[part];
};

/** The orders of the account that are asked for, the newest first: so many of them at most, or all. */
const select = Effect.fnUntraced(function* (
  { about, from, part, search = "", until }: OrderSelection,
  before?: OrderId,
  limit?: number,
) {
  const { read } = yield* Database;
  const { currency, customer } = yield* Account;
  const { settings } = yield* Office;
  const isNamed = { RAW: ({ name }: typeof tables.products) => given(matching(search, inAnyLanguage(name))) };
  /** Whether something was called so when it was ordered. */
  const isCalled = (ordered: SQLWrapper) => given(matching(search, inAnyLanguage(sql`${ordered} -> 'product'`)));
  const found = yield* read.query.orders.findMany({
    where: {
      customerId: customer.id,
      id: after(before),
      placedOn: { gte: given(from), lte: given(until) },
      RAW: (order) => given(part === undefined ? undefined : isInPart(order, part)),
      OR: given(
        String.isEmpty(search)
          ? undefined
          : [
              { RAW: (order: typeof tables.orders) => given(matching(search, searchable.order(order))) },
              { upgrade: { OR: [{ product: isNamed }, { RAW: (change) => isCalled(change.about) }] } },
              { services: { RAW: ({ ordered }) => isCalled(ordered) } },
              { invoice: { items: { RAW: (line) => isCalled(line.about) } } },
              ...having(
                { RAW: (service: typeof tables.services) => given(matching(search, searchable.service(service))) },
                { RAW: (domain: typeof tables.domains) => given(matching(search, searchable.domain(domain))) },
              ),
            ],
      ),
      AND: given(
        about === undefined ? undefined : [{ OR: having({ id: ServiceId.make(about) }, { id: DomainId.make(about) }) }],
      ),
    },
    columns: { id: true, number: true, total: true, placedOn: true, ...WithdrawalRights.ofWait.columns },
    with: ofContents,
    orderBy: { id: "desc" },
    ...(limit === undefined ? {} : { limit }),
  });
  const money = Struct.pick(currency, ["code", "decimals"]);
  return Array.map(found, ({ domains, invoice, services, total: amount, upgrade, ...order }): OrderEntry => ({
    ...Struct.pick(order, ["id", "number", "placedOn"]),
    ...courseOf({ ...order, services, domains }, settings),
    invoice: invoice === null ? null : invoiceMention(invoiceName(invoice)),
    total: { amount, currency: money },
    ...contentsOf(customer.id, { domains, invoice, services, upgrade }),
  }));
});

/** The orders of the account, the newest first. */
export const list = Effect.fn("Orders.list")(({ before, ...selection }: OrderFilter) =>
  Effect.map(select(selection, before, oneMore(selection)), (found) => pageOf(found, selection)),
);

/** How many orders the account has, and what they can be for. */
export const summary = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const { orders } = tables;
  const count = (part: OrderPart) =>
    read.$count(orders, and(eq(orders.customerId, customer.id), isInPart(orders, part)));
  const parts = yield* Effect.all({ open: count("open"), done: count("done"), withdrawn: count("withdrawn") });
  const services = yield* read.query.services.findMany({
    ...ofService,
    columns: { ...ofService.columns, quantity: true },
    where: { customerId: customer.id, parentId: { isNull: true } },
    orderBy: { id: "asc" },
  });
  const domains = yield* read.query.domains.findMany({
    where: { customerId: customer.id },
    columns: { id: true, name: true },
    orderBy: { id: "asc" },
  });
  return {
    all: parts.open + parts.done + parts.withdrawn,
    parts,
    products: [...Array.map(services, aboutService), ...Array.map(domains, aboutDomain)],
  } satisfies OrderSummary;
}).pipe(Effect.withSpan("Orders.summary"));

const text = (value: string): Cell => ({ _tag: "Text", value });

/** The list as a file for a spreadsheet, all of it at once. */
export const file = Effect.fn("Orders.file")(function* (session: CustomerSession, selection: OrderSelection) {
  const found = yield* select(selection);
  return yield* OwnFiles.table(session, "orders", OrderColumn.literals, (wording) =>
    Array.map(found, (entry) => ({
      order: text(entry.number),
      contents: text(contentsName(wording, entry.contents)),
      product: text(placesName(wording, entry.about)),
      orderedOn: { _tag: "Day", value: entry.placedOn },
      status: text(wording.messages.vocabulary.ownOrderStatus[entry.status]),
      invoice: text(entry.invoice?.number ?? ""),
      amount: { _tag: "Money", value: entry.total },
    })),
  );
});

/** Who placed an order, as far as they are still known. */
export const placerOf = (
  admin: { readonly name: string } | null,
  user: { readonly id: UserId; readonly name: string } | null,
  ownerId: UserId | null,
): Placer | null => {
  if (admin !== null) return { as: "staff", name: admin.name };
  return user === null ? null : { as: user.id === ownerId ? "owner" : "contact", name: user.name };
};

/** The invoice of an order with all that it says of the taxes and the lines. */
const ofBill = {
  columns: {
    ...ofInvoice.columns,
    gateway: true,
    dueOn: true,
    hold: true,
    reverseCharge: true,
    taxes: true,
    taxCompound: true,
    taxInclusive: true,
    taxPerLine: true,
  },
  with: {
    items: {
      columns: {
        about: true,
        kind: true,
        amount: true,
        taxable: true,
        taxClassId: true,
        tax: true,
        periodStart: true,
        periodEnd: true,
      },
      // What a debit note added is about something else.
      where: { correctionId: { isNull: true } },
      with: {
        service: { ...ofOwnService, columns: { ...ofOwnService.columns, orderId: true } },
        domain: ofOwnDomain,
        domainExtra: { columns: { domainId: true } },
        upgrade: { columns: { serviceId: true } },
        renewalForOther: { columns: { id: true, name: true, years: true, madeAt: true } },
      },
      orderBy: { id: "asc" },
    },
  },
} as const;

const ofServer = { columns: { id: true, name: true } } as const;

const details = Effect.fnUntraced(function* (id: OrderId, customerId?: CustomerId) {
  const { read } = yield* Database;
  const { domains, services, ...order } = yield* asked(
    read.query.orders.findFirst({
      where: { id, customerId: given(customerId) },
      columns: {
        id: true,
        number: true,
        status: true,
        total: true,
        placedOn: true,
        notes: true,
        ip: true,
        acceptedAt: true,
        withdrawnAt: true,
        createdAt: true,
        withdrawal: true,
        heldFor: true,
      },
      with: {
        customer: {
          ...ofPayer,
          columns: { ...ofPayer.columns, createdAt: true, email: true, language: true, ownerId: true },
        },
        admin: { columns: { name: true } },
        user: { columns: { id: true, name: true } },
        invoice: ofBill,
        label: true,
        promotion: { columns: { code: true, discount: true } },
        trackingLink: { columns: { id: true, name: true } },
        bundles: { columns: { id: true, name: true }, orderBy: { id: "asc" } },
        services: {
          columns: {
            ...ofService.columns,
            productId: true,
            parentId: true,
            status: true,
            ordered: true,
            cycle: true,
            quantity: true,
            username: true,
            choices: true,
            setup: true,
            isWelcomed: true,
            packageName: true,
            language: true,
            recurringAmount: true,
            nextDue: true,
            completesOn: true,
            endsOn: true,
          },
          with: {
            product: {
              columns: {
                ...ofProduct.columns,
                module: true,
                moduleSettings: true,
                serverGroup: true,
                setup: true,
                taxable: true,
                taxClassId: true,
              },
            },
            server: ofServer,
            parent: { columns: { serverId: true }, with: { server: ofServer } },
            referral: ofReferral,
          },
          orderBy: { id: "asc" },
        },
        domains: {
          columns: {
            id: true,
            name: true,
            kind: true,
            years: true,
            orderedYears: true,
            orderedAmount: true,
            status: true,
            registrar: true,
            orderedFrom: true,
            recurringAmount: true,
            nextDue: true,
            autoRenew: true,
            authCode: true,
          },
          with: {
            extras: { where: { endsOn: { isNull: true } }, columns: { recurringAmount: true } },
            tld: { columns: { authCodeRequired: true } },
            referral: ofReferral,
          },
          orderBy: { id: "asc" },
        },
        upgrade: ofChange,
      },
    }),
  );
  return {
    ...order,
    // The database sees to it that whatever came with an order has what was ordered.
    services: Array.flatMap(services, ({ ordered, ...service }) => (ordered === null ? [] : [{ ...service, ordered }])),
    domains: Array.flatMap(domains, ({ orderedAmount, orderedYears, ...domain }) =>
      orderedAmount === null || orderedYears === null ? [] : [{ ...domain, orderedAmount, orderedYears }],
    ),
  };
});
type Details = Effect.Success<ReturnType<typeof details>>;

/**
 * What the invoice of an order says of each service and domain on it. The extras of a domain are with the domain, and
 * the fees for setting something up with their service.
 */
const bills = ({ customer: { money: currency }, invoice }: Details) => {
  if (invoice === null) return () => null;
  const policy = Corrections.policyOf(invoice);
  const taxes = Tax.byLine(policy, invoice.items);
  const lines = Array.map(
    Array.zip(invoice.items, taxes),
    ([{ domain, domainExtra, service, upgrade, ...item }, tax]) => ({
      ...item,
      tax,
      about: service?.id ?? upgrade?.serviceId ?? domain?.id ?? domainExtra?.domainId ?? item.renewalForOther?.id,
    }),
  );
  const money = (amount: Amount.Amount) => ({ amount, currency });
  return (id: DomainId | RenewalForOtherId | ServiceId): Billed | null => {
    const own = Array.filter(lines, ({ about }) => about === id);
    if (Array.isReadonlyArrayEmpty(own)) return null;
    const sumOf = (some: typeof own) => Amount.sumAll(Array.map(some, Struct.get("amount")));
    const [taken, charged] = Array.partition(own, (line) =>
      line.kind === "promo" || ((line.kind === "adjustment" || line.kind === "setup") && line.amount < 0)
        ? Result.succeed(line)
        : Result.fail(line),
    );
    const tax = Amount.sumAll(Array.map(own, Struct.get("tax")));
    return {
      period: Option.getOrNull(
        Array.findFirst(own, ({ periodEnd: end, periodStart: start }) =>
          Predicate.isNull(start) || Predicate.isNull(end) ? Option.none() : Option.some({ start, end }),
        ),
      ),
      price: money(sumOf(charged)),
      discount: money(Amount.negate(sumOf(taken))),
      tax: money(tax),
      total: money(policy.inclusive ? sumOf(own) : Amount.sum(sumOf(own), tax)),
    };
  };
};

/**
 * Whether nothing of an order is paid, runs or is on its way. Only then can its customer cancel it. Nobody has seen the
 * money yet that they have only said to send themselves.
 */
export const isUntouched = ({
  domains,
  invoice,
  services,
  status,
}: {
  readonly status: OrderStatus;
  readonly invoice: { readonly status: InvoiceStatus; readonly hold: Hold | null } | null;
  readonly services: ReadonlyArray<{ readonly status: ServiceStatus }>;
  readonly domains: ReadonlyArray<{ readonly status: DomainStatus; readonly orderedFrom: string | null }>;
}): boolean =>
  status === "pending" &&
  invoice?.status === "unpaid" &&
  (invoice.hold === null || invoice.hold._tag === "Transfer") &&
  Array.every(services, isPending) &&
  Array.every(domains, (domain) => isPending(domain) && domain.orderedFrom === null);

/** An order with what came of it, and what its invoice says of each thing in it. */
const told = (order: Details) => {
  const { customer, domains, id, invoice, notes, number, placedOn, services, total, upgrade, withdrawal } = order;
  const items = invoice?.items ?? [];
  const billOf = bills(order);
  const isOwn = isOf(customer.id);
  const billed = <A extends { readonly id: DomainId | RenewalForOtherId | ServiceId }>(one: A) => ({
    ...one,
    billed: billOf(one.id),
  });
  // What waits has its time from the day on which it begins, which nobody knows before the order is accepted.
  const isUnsettled = withdrawal?.begins === "later" && order.acceptedAt === null;
  /** What is new with the order, with the time that it really gets for what its invoice asks. */
  const begun = <A extends { readonly id: DomainId | ServiceId }>(one: A) => {
    const bill = billOf(one.id);
    return {
      ...one,
      billed:
        bill === null || bill.period === null
          ? bill
          : isUnsettled
            ? { ...bill, period: null }
            : { ...bill, period: givenTime(placedOn, withdrawal)(bill.period) },
    };
  };
  return {
    id,
    number,
    placedOn,
    notes,
    total: { amount: total, currency: customer.money },
    invoice: invoice === null ? null : invoiceName(invoice),
    renewals: Array.filterMap(items, ({ domain, kind, periodEnd }) =>
      kind !== "domain_renew" || !isOwn(domain) || Predicate.isNull(periodEnd)
        ? Result.failVoid
        : Result.succeed(billed({ ...Struct.pick(domain, ["id", "name"]), until: periodEnd })),
    ),
    // One that has expired has a line for its fee as well.
    renewalsForOthers: pipe(
      Array.flatMap(items, ({ renewalForOther }) => Array.fromNullishOr(renewalForOther)),
      Array.dedupeWith((one, other) => one.id === other.id),
      Array.map(({ madeAt, ...renewal }) => billed({ ...renewal, isMade: Predicate.isNotNull(madeAt) })),
    ),
    renewedServices: Array.filterMap(items, ({ about, kind, periodEnd: end, periodStart: start, service }) =>
      kind !== "service" ||
      !isOwn(service) ||
      about === null ||
      service.orderId === id ||
      Predicate.isNull(start) ||
      Predicate.isNull(end)
        ? Result.failVoid
        : Result.succeed(billed({ ...nameOf(service, about), period: { start, end } })),
    ),
    services: Array.map(services, (service) =>
      begun({
        ...nameOf(service, service.ordered),
        ...Struct.pick(service, ["parentId", "productId", "status"]),
        ...Struct.pick(service.ordered, ["quantity", "cycle"]),
      }),
    ),
    domains: Array.map(domains, (domain) =>
      begun({
        ...Struct.pick(domain, ["id", "name", "kind", "status"]),
        years: domain.orderedYears,
        lacksCode: Domains.lacksCode(domain),
      }),
    ),
    change:
      upgrade === null || !isOwn(upgrade.service)
        ? null
        : {
            service: nameOf(upgrade.service, upgrade.about),
            ...changeFrom(upgrade),
            isMade: upgrade.appliedOn !== null,
            billed: billOf(upgrade.service.id),
          },
  };
};

/** The day from which more is due for a service. That of one that is not set up yet begins with its order. */
const renewalOf = (service: Details["services"][number]) =>
  isPending(service) ? service.nextDue : Services.nextPayment(service);

/** The same for a domain, unless it ends then. */
const renewalOfDomain = ({ autoRenew, nextDue, status }: Details["domains"][number]) =>
  isOpenDomain(status) && autoRenew ? nextDue : null;

/** The first day on which something in an order is paid again. Before it is accepted, nobody knows from when it runs. */
const renewsOn = ({ domains, services, status }: Details, today: CalendarDate.CalendarDate) =>
  status === "active"
    ? pipe(
        Array.filter([...Array.map(services, renewalOf), ...Array.map(domains, renewalOfDomain)], Predicate.isNotNull),
        Array.filter((day) => CalendarDate.isAfter(day, today)),
        Array.sortWith((day) => day, Order.String),
        Array.head,
        Option.getOrNull,
      )
    : null;

/** What the customer pays then, with the taxes of today. */
const nextOf = Effect.fnUntraced(function* (order: Details) {
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const on = renewsOn(order, today);
  if (on === null) return null;
  const { relief, taxes } = yield* Taxes.ofAccount(customer);
  const terms = { discount: order.customer.group?.discount ?? Rate.zero, relief };
  const line = (agreed: Discount.Agreed, times: number, what: Tax.Taxable) => ({
    ...what,
    amount: Amount.times(Discount.due(agreed, terms, what), times),
  });
  const taxedAs = yield* Taxes.ofDomains;
  const lines = [
    ...Array.flatMap(order.services, (service) =>
      renewalOf(service) === on ? [line(service.recurringAmount, 1, itemTaxable(service))] : [],
    ),
    ...Array.flatMap(order.domains, (domain) =>
      renewalOfDomain(domain) === on
        ? [
            line(domain.recurringAmount, 1, taxedAs(domain.name)),
            ...Array.map(domain.extras, ({ recurringAmount: yearly }) =>
              line(yearly, domain.years, taxedAs(domain.name)),
            ),
          ]
        : [],
    ),
  ];
  return { on, total: Tax.expected(taxes, lines, order.customer.money) };
});

/** An order of the account as its customer sees it. */
export const view = Effect.fn("Orders.view")(function* (id: OrderId) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const order = yield* details(id, customer.id);
  const { admin, createdAt, invoice, promotion, user } = order;
  const isCancellable = isUntouched(order);
  const course = courseOf(order, settings);
  return {
    ...told(order),
    invoice: invoice === null ? null : invoiceMention(invoiceName(invoice)),
    ...course,
    waitsFor: order.withdrawal?.begins === "later" && course.status !== "cancelled" ? order.withdrawal.days : null,
    placedAt: createdAt,
    placedBy:
      admin === null && user === null ? null : { kind: user === null ? "admin" : "customer", name: user?.name ?? null },
    promotion: promotion?.code ?? null,
    isCancellable,
    givenUpOn: isCancellable && invoice !== null ? lapsesOn(invoice, settings) : null,
    next: yield* nextOf(order),
    acceptedTerms: yield* TermsOfService.withOrder(id),
  } satisfies OrderView;
});

/** Writes down what the customer has to say about an order, as long as nobody has dealt with it. */
export const note = Effect.fn("Orders.note")(function* (id: OrderId, { notes }: OrderNotes) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { orders } = tables;
  const order = yield* asked(writer.query.orders.findFirst({ where: { id, customerId: customer.id } }));
  if (order.status !== "pending") return yield* Ledger.refuse("order_not_pending");
  if (order.notes === notes) return undefined;
  yield* writer.update(orders).set({ notes }).where(eq(orders.id, id));
  return yield* auditAccount({ _tag: "OrderNoted", ...reference(order) });
});

/** What of a service tells that it is not any more what was ordered. */
const changeable = ({
  choices,
  cycle,
  productId,
  quantity,
  recurringAmount,
}: Pick<
  Details["services"][number]["ordered"],
  "choices" | "cycle" | "productId" | "quantity" | "recurringAmount"
>) => [choices, cycle, productId, quantity, recurringAmount];

/** What was agreed for the things in an order, where they are, and what has become of them where that is something else. */
const goingOn = Effect.fnUntraced(function* ({ customer, domains, services }: Details) {
  const taxedAs = yield* Taxes.ofDomains;
  const chosen = yield* Services.chosenAmong(Array.map(services, ({ ordered }) => ordered.choices));
  const { due } = payerFrom(customer, yield* Taxes.now);
  const stoppable = Array.map(yield* Effect.filter(domains, Domains.isStoppable), Struct.get("id"));
  return {
    keptFor: (service: Details["services"][number]) => {
      const { cycle, ordered, quantity, recurringAmount, status } = service;
      const costs = (agreed: Discount.Agreed) => due(agreed, itemTaxable(service));
      return {
        server: service.server ?? service.parent?.server ?? null,
        options: chosen(ordered.choices),
        recurring: isRecurring(ordered.cycle) ? costs(ordered.recurringAmount) : null,
        now:
          !isOpenService(status) || Equal.equals(changeable(service), changeable(ordered))
            ? null
            : {
                product: itemName(service),
                quantity,
                cycle,
                recurring: renewalOf(service) === null ? null : costs(recurringAmount),
              },
      };
    },
    heldFor: ({
      id,
      name,
      orderedAmount,
      orderedYears,
      recurringAmount,
      registrar,
      status,
      years,
    }: Details["domains"][number]) => {
      const costs = (agreed: Discount.Agreed) => due(agreed, taxedAs(name));
      const isSame = orderedAmount === recurringAmount && orderedYears === years;
      return {
        registrar,
        isStoppable: Array.contains(stoppable, id),
        recurring: costs(orderedAmount),
        now: !isOpenDomain(status) || isSame ? null : { years, recurring: costs(recurringAmount) },
      };
    },
  };
});

/** The records of all that came with an order. */
const contained = ({
  domains,
  services,
}: {
  readonly domains: ReadonlyArray<{ readonly id: DomainId }>;
  readonly services: ReadonlyArray<{ readonly id: ServiceId }>;
}): ReadonlyArray<DomainId | ServiceId> => [
  ...Array.map(services, Struct.get("id")),
  ...Array.map(domains, Struct.get("id")),
];

/** Has everything in an order tried again now that a panel or a registrar could not do so far. */
export const tryAgain = Effect.fn("Orders.tryAgain")(function* (id: OrderId) {
  const order = yield* asked(find(id));
  if (!(yield* Failures.retryAbout(contained(order)))) return yield* Ledger.refuse("order_has_no_failure");
  return undefined;
});

/** The ticket in which the customer asked for an order, if whoever looks is somebody who may see it. */
const askedIn = Effect.fnUntraced(function* (id: OrderId) {
  if ((yield* Actor)._tag !== "Admin") return null;
  const { read } = yield* Database;
  const found = yield* read.query.tickets.findFirst({
    where: { orders: { id }, ...(yield* TicketSight.seen) },
    columns: { id: true, number: true, subject: true },
  });
  return found ?? null;
});

/** The quote of which an order came, if whoever looks is somebody who may see it. */
export const quoteOf = Effect.fnUntraced(function* (id: OrderId) {
  if ((yield* Actor)._tag !== "Admin" || !(yield* permitted)("billing")) return null;
  const { read } = yield* Database;
  const forIt = { orders: { id } };
  const found = yield* read.query.quotes.findFirst({
    // An order is on the first invoice of its quote, which is that of the deposit if there is one.
    where: { OR: [{ invoice: forIt }, { depositInvoice: forIt }] },
    columns: { id: true, number: true },
  });
  return found ?? null;
});

/** An order as staff see it. */
export const staffView = Effect.fn("Orders.staffView")(function* (id: OrderId) {
  const order = yield* details(id);
  const { admin, bundles, customer, domains, invoice, ip, label, promotion, services, trackingLink, user } = order;
  const seen = told(order);
  const { settings, today } = yield* Office;
  const { heldFor, keptFor } = yield* goingOn(order);
  const { withdrawal: right } = order;
  const begunOn = WithdrawalRights.acceptedOn(order.acceptedAt, settings);
  return {
    ...seen,
    services: Array.zipWith(seen.services, services, (service, kept) => ({ ...service, ...keptFor(kept) })),
    domains: Array.zipWith(seen.domains, domains, (domain, held) => ({ ...domain, ...heldFor(held) })),
    status: order.status,
    state: yield* stateOf(id),
    acceptedAt: order.acceptedAt,
    withdrawnAt: order.withdrawnAt,
    withdrawal:
      right === null
        ? null
        : { until: untilOf(right, begunOn), isOver: isOver(right, begunOn, today), begins: right.begins },
    dueOn: invoice?.status === "unpaid" ? invoice.dueOn : null,
    renewsOn: renewsOn(order, today),
    ticket: yield* askedIn(id),
    quote: yield* quoteOf(id),
    acceptedTerms: yield* TermsOfService.withOrder(id),
    placedAt: order.createdAt,
    promotion,
    label,
    customer: Struct.pick(customer, ["id", "name"]),
    email: customer.email,
    language: customer.language,
    gateway: invoice?.gateway ?? null,
    placedBy: placerOf(admin, user, customer.ownerId),
    ip,
    affiliate: pipe(
      [...services, ...domains],
      Array.findFirst(({ referral }) => Predicate.isNotNullish(referral)),
      Option.flatMapNullishOr(({ referral }) => referral?.affiliate.customer),
      Option.map(Struct.omit(["money"])),
      Option.getOrNull,
    ),
    trackingLink,
    bundles,
    checks: yield* Judging.checksOf(order),
    heldFor: order.heldFor,
    payment: yield* Judging.paymentOf(order),
    failures: yield* Failures.about(contained(order)),
    retried: yield* Failures.retriedAbout(contained(order)),
    waiting: {
      services: yield* Effect.forEach(Array.filter(services, isPending), (service) => {
        const { parent, product, server } = service;
        const panel = product?.module ?? null;
        return Effect.all([
          Predicate.isNull(product) || Predicate.isNull(panel)
            ? Effect.succeedNone
            : Provisioning.nextServer(panel, product.serverGroup, parent?.serverId ?? null),
          PanelChoices.view(service, product),
        ]).pipe(
          Effect.map(([next, account]) => ({
            ...serviceName(service),
            ...Struct.pick(service, ["isWelcomed", "username"]),
            server,
            waitsFor: awaitedBy({ invoice }, service),
            panel,
            next: Option.getOrNull(Option.map(next, Struct.pick(["id", "name"]))),
            account,
          })),
        );
      }),
      domains: Array.map(Array.filter(domains, isPending), (domain) => ({
        ...Struct.pick(domain, ["id", "name", "kind", "registrar"]),
        waitsFor: domainAwaits({ invoice }),
      })),
    },
  } satisfies StaffOrderView;
});

/** Says which customer has brought an order as an affiliate, or that nobody has. */
export const attribute = Effect.fn("Orders.attribute")(function* (
  id: OrderId,
  { customerId }: typeof Attribution.Type,
) {
  const order = yield* asked(find(id));
  const affiliate = Predicate.isNull(customerId) ? null : yield* Affiliates.asAffiliate(customerId);
  const gained = yield* Affiliates.attribute(
    [
      ...Array.map(order.services, ({ id: service }) => ({ _tag: "Service", id: service }) as const),
      ...Array.map(order.domains, ({ id: domain }) => ({ _tag: "Domain", id: domain }) as const),
    ],
    affiliate?.id ?? null,
  );
  if (Predicate.isNotNullish(order.invoice) && order.invoice.status === "paid") {
    const invoice = yield* Ledger.invoiceOf(order.invoice.id);
    yield* Effect.forEach(gained, (brought) => Affiliates.earn(invoice, brought), { discard: true });
  }
  yield* auditAccount(
    affiliate === null
      ? { _tag: "OrderNotReferred", ...reference(order) }
      : { _tag: "OrderReferred", ...reference(order), affiliate: affiliate.name },
  );
});
