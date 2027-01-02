/** What customers bought, and the books. */
import { sql, type SQL, type SQLWrapper } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  foreignKey,
  doublePrecision,
  index,
  inet,
  integer,
  pgEnum,
  primaryKey,
  snakeCase,
  text,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { Schema } from "effect";

import type { Whereabouts } from "#domain/Address";
import { SelfBilling } from "#domain/Affiliates";
import * as Amount from "#domain/Amount";
import { AssessmentState, Finding } from "#domain/Assessments";
import { Holdings } from "#domain/Balances";
import { Plan, Worth } from "#domain/Billables";
import { Charge } from "#domain/Charge";
import { Choices } from "#domain/Choice";
import { WithdrawalRecord, WithdrawalRight } from "#domain/ContractWithdrawals";
import { PremiumCosts } from "#domain/Costs";
import { CreditCause, CreditReason, CreditRefundOutcome } from "#domain/Credit";
import { Printed } from "#domain/CustomFields";
import { Decided, Decision } from "#domain/Decisions";
import type { Agreed } from "#domain/Discount";
import { DisputeCause, DisputeState, Evidence, EvidenceKind } from "#domain/Disputes";
import { DomainDifference, DomainFact, FindingSide } from "#domain/DomainFindings";
import { Arrival, asOrdered, TransferCourse } from "#domain/Domains";
import { Description } from "#domain/Electronic";
import { Hold } from "#domain/Hold";
import { Certificate, CertificateState, Leading } from "#domain/Hosted";
import type {
  AdminId,
  AffiliateId,
  BundleId,
  AwaitedForwardId,
  BillableId,
  CancelRequestId,
  CartId,
  CommissionId,
  ContactId,
  ContractRefundId,
  ContractWithdrawalId,
  CorrectionId,
  CreditEntryId,
  CustomerFileId,
  CustomerGroupId,
  CustomerId,
  DisputeFileId,
  DisputeId,
  DecisionId,
  DomainExtraId,
  DomainFindingId,
  DomainId,
  DomainNoticeId,
  ForwardConsentId,
  InvoiceId,
  InvoiceItemId,
  JointPaymentId,
  MailId,
  MeterId,
  MethodLinkId,
  OrderId,
  OrderLabelId,
  LicensePlaceId,
  LicenseUseId,
  PassId,
  PayableId,
  PayoutId,
  PayoutRequestId,
  PayMethodId,
  ProductId,
  PromotionId,
  QuoteFileId,
  QuoteId,
  QuoteItemId,
  RenewalForOtherId,
  QuoteMessageId,
  ReferralId,
  ServerId,
  ServiceId,
  SiteCertificateId,
  StockWaitId,
  TaxClassId,
  TrackingLinkId,
  TransactionId,
  UpgradeId,
  UserId,
} from "#domain/Ids";
import { LinePart } from "#domain/Invoices";
import { HandWork } from "#domain/Job";
import type { Language } from "#domain/Language";
import { type LicenseKey, LicenseState } from "#domain/Licenses";
import type { ExpiryMessage } from "#domain/Message";
import { Statement, Tariff, UsageLimit, type Warning } from "#domain/Metering";
import { GatewayName, type ModuleName, type RegistrarName } from "#domain/Modules";
import { OrderedAs } from "#domain/Orders";
import { Weighed } from "#domain/OrderSignals";
import { OwnCart } from "#domain/OwnCart";
import type { PanelPage } from "#domain/PanelLinks";
import { Party } from "#domain/Party";
import { KeptKind, PaymentStarter } from "#domain/Payments";
import { PayoutAccount, PayoutOutcome, PayoutSource } from "#domain/Payouts";
import { Named } from "#domain/Purchases";
import { Prospect, QuoteStep, QuoteWish, ToldAcceptance } from "#domain/Quotes";
import type { Rate } from "#domain/Rate";
import { Registrant, RegistrantChange } from "#domain/Registrant";
import { RegistryValues } from "#domain/RegistryFields";
import { type LeavingDoubt, Relocation, type RelocationStep } from "#domain/Relocations";
import { CustomItem } from "#domain/Services";
import { type BackupStep, Restoration } from "#domain/SiteBackups";
import {
  CertificateName,
  type CertificateStep,
  type CertificateWay,
  Proof,
  type ProofKind,
} from "#domain/SiteCertificates";
import { WebLead } from "#domain/SiteLeads";
import { SshKey } from "#domain/SshKey";
import { Scan } from "#domain/StoredFile";
import { Suspension } from "#domain/Suspension";
import * as Tax from "#domain/Tax";
import {
  type CountryCode,
  type CurrencyCode,
  type Email,
  type Extension,
  HostName,
  type NameLanguage,
  type Slug,
} from "#domain/Text";
import { TranslatedBody, TranslatedNotes } from "#domain/Translated";
import { Trouble } from "#domain/Trouble";
import {
  ChangeStart,
  EndCause,
  type CorrectionKind,
  DomainExtra,
  DomainKind,
  DomainStatus,
  ExtraStatus,
  type FileStanding,
  InvoiceItemKind,
  InvoiceStatus,
  PastStanding,
  OrderStatus,
  QuoteStage,
  ServiceStatus,
  Standing,
} from "#domain/Vocabulary";

import type { Placed, PlacedRegistrant } from "../../Places.ts";
import { bytes, day, id, instant, json, ownAmount, sealed } from "../columns.ts";
import { searchable } from "../Search.ts";
import {
  bundles,
  currencies,
  customerGroups,
  cycle,
  metric,
  products,
  promotions,
  servers,
  setup,
  taxClasses,
  tlds,
} from "./catalog.ts";
import { actorKind, contacts, customers, users, payMethods } from "./customers.ts";
import { gateways, registrars } from "./drivers.ts";
import { admins, documentKind, isClosed, storeOf } from "./system.ts";

export const creditCause = pgEnum("credit_cause", CreditCause.literals);
export const endCause = pgEnum("end_cause", EndCause.literals);
export const changeStart = pgEnum("change_start", ChangeStart.literals);
export const domainExtra = pgEnum("domain_extra", DomainExtra.literals);
export const domainKind = pgEnum("domain_kind", DomainKind.literals);
export const webLead = pgEnum("web_lead", WebLead.literals);
export const domainStatus = pgEnum("domain_status", DomainStatus.literals);
export const extraStatus = pgEnum("extra_status", ExtraStatus.literals);
export const paymentStarter = pgEnum("payment_starter", PaymentStarter.literals);
export const invoiceItemKind = pgEnum("invoice_item_kind", InvoiceItemKind.literals);
export const standing = pgEnum("standing", Standing.literals);
export const pastStanding = pgEnum("past_standing", PastStanding.literals);
export const invoiceStatus = pgEnum("invoice_status", InvoiceStatus.literals);
export const leading = pgEnum("leading", Leading.literals);
export const certificateState = pgEnum("certificate_state", CertificateState.literals);
export const orderStatus = pgEnum("order_status", OrderStatus.literals);
export const assessmentState = pgEnum("assessment_state", AssessmentState.literals);
export const domainFact = pgEnum("domain_fact", DomainFact.literals);
export const findingSide = pgEnum("finding_side", FindingSide.literals);
export const quoteStage = pgEnum("quote_stage", QuoteStage.literals);
export const serviceStatus = pgEnum("service_status", ServiceStatus.literals);

/** What the operator calls some of the orders that have a status. */
export const orderLabels = snakeCase.table(
  "order_labels",
  {
    id: id<OrderLabelId>(),
    name: text().notNull(),
    status: orderStatus().notNull(),
    position: integer().notNull(),
  },
  (t) => [unique("order_labels_name_taken").on(t.name), unique("order_labels_status").on(t.id, t.status)],
);

/** What a customer bought at once. */
export const orders = snakeCase.table(
  "orders",
  {
    id: id<OrderId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    promotionId: uuid()
      .$type<PromotionId>()
      .references(() => promotions.id),
    /** The link that the customer has followed before. */
    trackingLinkId: uuid()
      .$type<TrackingLinkId>()
      .references((): AnyPgColumn => trackingLinks.id, { onDelete: "set null" }),
    /** What has to be paid for it. An order that costs nothing has none, and several can be paid with one. */
    invoiceId: uuid()
      .$type<InvoiceId>()
      .references((): AnyPgColumn => invoices.id),
    /** The change of a running service that it is for. Such an order has no services and domains of its own. */
    upgradeId: uuid()
      .$type<UpgradeId>()
      .references((): AnyPgColumn => upgrades.id, { onDelete: "set null" }),
    number: text().notNull(),
    status: orderStatus().notNull().default("pending"),
    labelId: uuid().$type<OrderLabelId>(),
    total: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /**
     * What is paid for the renewals and the change that the promotion lowers, and what it takes off them. What is new says
     * that itself.
     */
    loweredAmount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    loweredBy: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    placedOn: day().notNull(),
    /** When it was accepted. One that is set back waits for that again. */
    acceptedAt: instant(),
    /** When it was cancelled, or marked as fraud. */
    withdrawnAt: instant(),
    /** Who placed it: someone of the staff, or someone who signs in to the account. Nobody, once they are forgotten. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    userId: uuid()
      .$type<UserId>()
      .references(() => users.id, { onDelete: "set null" }),
    /** The address from which the customer placed it. That of staff would say nothing of the customer. */
    ip: inet(),
    notes: text().notNull().default(""),
    /** What its customer was granted if they are a private one and can withdraw from the contract. */
    withdrawal: json(WithdrawalRight),
    /** What had it wait for staff by the rules for suspicious orders. */
    heldFor: json(Weighed),
    /** Whether the statistics of the operator have yet to learn that it was paid. */
    toTell: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("orders_searchable").using("gin", sql`${searchable.order(t)} gin_trgm_ops`),
    unique().on(t.number),
    // The status of the operator is one for the status that the order has.
    foreignKey({
      name: "orders_label",
      columns: [t.labelId, t.status],
      foreignColumns: [orderLabels.id, orderLabels.status],
    }),
    check("orders_placer", sql`${t.adminId} is null or (${t.userId} is null and ${t.ip} is null)`),
    check(
      "orders_accepted",
      sql`(${t.status} <> 'pending' or ${t.acceptedAt} is null) and (${t.status} <> 'active' or ${t.acceptedAt} is not null)`,
    ),
    check("orders_withdrawn", sql`(${t.status} in ('cancelled', 'fraud')) = (${t.withdrawnAt} is not null)`),
    unique().on(t.upgradeId),
    index().on(t.customerId),
    index().on(t.promotionId),
    index().on(t.trackingLinkId),
    index().on(t.labelId),
    index().on(t.invoiceId),
    index().on(t.adminId),
    index().on(t.userId),
    index("orders_network").using("gist", sql`${t.ip} inet_ops`),
    index("orders_pending")
      .on(t.id)
      .where(sql`${t.status} = 'pending'`),
    // Those of which nothing begins before the time to withdraw is over.
    index("orders_held_back")
      .on(t.acceptedAt)
      .where(sql`${t.withdrawal} ->> 'begins' = 'later'`),
  ],
);

/** What a service that looks for fraud says of an order that a customer has placed. */
export const orderAssessments = snakeCase.table(
  "order_assessments",
  {
    orderId: uuid()
      .$type<OrderId>()
      .primaryKey()
      .references(() => orders.id, { onDelete: "cascade" }),
    /** The service that was asked. */
    module: text().$type<ModuleName>().notNull(),
    state: assessmentState().notNull().default("waiting"),
    finding: json(Finding),
    answeredAt: instant(),
  },
  (t) => [
    check(
      "order_assessments_answered",
      sql`(${t.state} = 'waiting') = (${t.finding} is null) and (${t.finding} is null) = (${t.answeredAt} is null)`,
    ),
  ],
);

/**
 * What a private customer has said to withdraw from a contract. It is the evidence of that for both sides, so it stays as
 * it was said, also without its order.
 */
export const contractWithdrawals = snakeCase.table(
  "contract_withdrawals",
  {
    id: id<ContractWithdrawalId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    orderId: uuid()
      .$type<OrderId>()
      .references(() => orders.id, { onDelete: "set null" }),
    said: json(WithdrawalRecord).notNull(),
    /** The day until which what was used is charged, on which the customer has said it. */
    informedOn: day().notNull(),
    /** What the credit notes for it come to. */
    refund: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What of that had come by a transfer. It is credit, and its customer has a right to have it sent to a bank. */
    transfer: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** Whether the customer did it themselves, or staff wrote it down. */
    madeBy: actorKind().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.orderId),
    check("contract_withdrawals_refund", sql`${t.transfer} between 0 and ${t.refund}`),
  ],
);

/**
 * What goes back through a payment provider to a customer who has withdrawn. The provider is asked outside of the
 * operation, so this knows whether that has happened.
 */
export const contractRefunds = snakeCase.table(
  "contract_refunds",
  {
    id: id<ContractRefundId>(),
    withdrawalId: uuid()
      .$type<ContractWithdrawalId>()
      .notNull()
      .references(() => contractWithdrawals.id, { onDelete: "cascade" }),
    paymentId: uuid()
      .$type<TransactionId>()
      .notNull()
      .references((): AnyPgColumn => transactions.id, { onDelete: "cascade" }),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references((): AnyPgColumn => invoices.id, { onDelete: "cascade" }),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What was left of the payment when the provider was asked. A repeated attempt sees by it whether that was booked. */
    leftBefore: bigint({ mode: "number" }).$type<Amount.Amount>(),
    doneAt: instant(),
  },
  (t) => [
    index().on(t.withdrawalId),
    index().on(t.paymentId),
    index().on(t.invoiceId),
    check("contract_refunds_amount", sql`${t.amount} > 0`),
  ],
);

/**
 * A bill. Once it is an invoice with its number, what it says is final, and
 * only credit notes and debit notes change what there is to pay: `payable`.
 * What it holds is `paid + credit`, the sums of the allocations and credit
 * entries that name it. Triggers keep these sums and tie them to the status.
 */
export const invoices = snakeCase.table(
  "invoices",
  {
    id: id<InvoiceId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    /**
     * Whether the customer owes it, as for the renewal of what is running.
     * What is only ordered is not delivered before it is paid, so nobody is
     * charged for it unasked, nor fined for paying late.
     */
    owed: boolean().notNull(),
    /** What people call it. A draft has none, and a proforma gets another one when it becomes an invoice. */
    number: text(),
    /** The number that it has or had as a proforma. */
    proforma: text(),
    /** Whether it is an invoice with a number of the books, which says the same for ever. */
    isFinal: boolean()
      .notNull()
      .generatedAlwaysAs(sql`number is not null and number is distinct from proforma`),
    status: invoiceStatus().notNull(),
    hold: json(Hold),
    /**
     * The last day on which a transfer is waited for that the customer has announced. It is named once, so that nobody
     * puts off what comes by announcing another.
     */
    transferUntil: day(),
    /** Who was the last to have a provider take what is owed. It may tell of the payment days later. */
    startedBy: paymentStarter(),
    /** Whether the last attempt to pay it is known to have failed. One that has begun since has not, as far as anybody knows. */
    lastFailed: boolean().notNull().default(false),
    issuedOn: day().notNull(),
    /** Until when it can be paid. Staff can give more time than the invoice says. */
    dueOn: day().notNull(),
    /**
     * The day on which it is charged first, if its customer had chosen a day of the month when it was issued. Without
     * one that follows from the day on which it is due.
     */
    chargeOn: day(),
    /** The day that the invoice says, as soon as it is final. */
    dueAsIssued: day(),
    /** When all of it was paid for the first time. */
    paidOn: day(),
    /** The language in which it is written. */
    language: text().$type<Language>().notNull(),
    /** Who issued it and who pays it, as they were when it was issued. */
    seller: json(Party).notNull(),
    buyer: json(Party).notNull(),
    /** The custom fields of the customer that it prints, as they were when it was issued. */
    fields: json(Schema.Array(Printed)).notNull().default([]),
    subtotal: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    total: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What debit notes added less what credit notes took back. */
    adjusted: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    payable: bigint({ mode: "number" })
      .$type<Amount.Amount>()
      .notNull()
      .generatedAlwaysAs(sql`total + adjusted`),
    /**
     * The taxes that it knows, for what is of no class and for each class that has others. Their names are in every language
     * that the operator wrote them in: the invoice shows one of them, and a report adds up all.
     */
    taxes: json(Tax.Rates).notNull(),
    /** Those that it charges. */
    charges: json(Schema.Array(Tax.Charge)).notNull(),
    /** The service that has said those without a rate, which its lines have. */
    assessed: json(Tax.Assessor),
    taxCompound: boolean().notNull(),
    taxInclusive: boolean().notNull(),
    /** Whether its readers see lines that are alike as one. */
    groupsLines: boolean().notNull(),
    taxPerLine: boolean().notNull(),
    /** The buyer owes the tax. */
    reverseCharge: boolean().notNull(),
    /** The buyer owes the tax once an authority confirms their number, about which none has said anything yet. */
    awaitsTaxId: boolean().notNull().default(false),
    /** Money received less what was paid back. */
    paid: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** What came from the customer's credit less what went there. */
    credit: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** How it is paid, which decides who is charged. Without one, as the customer likes. */
    gateway: text()
      .$type<GatewayName>()
      .references(() => gateways.name),
    /** The kept payment method that is charged for it before any other, if it is there and can be. */
    payMethodId: uuid()
      .$type<PayMethodId>()
      .references(() => payMethods.id, { onDelete: "set null" }),
    /**
     * The only ways in which it is paid besides the one that was chosen for it, as what it is for had them when that came onto
     * the invoice. Without any it is every one.
     */
    ways: text().$type<GatewayName>().array().notNull().default([]),
    notes: text().notNull().default(""),
    /** The number of the customer's own order, which the invoice names. */
    purchaseOrder: text().notNull().default(""),
    /** When somebody wrote it last. That is before it was issued. */
    writtenAt: instant()
      .notNull()
      .default(sql`now()`),
    /** The one that took its place. */
    replacedById: uuid()
      .$type<InvoiceId>()
      .references((): AnyPgColumn => invoices.id),
    /** Up to which of the notices about it the days have come, and how many attempts to charge it were made. */
    remindersSent: integer().notNull().default(0),
    /** How often its customer was told that it is overdue. */
    overdueNotices: integer().notNull().default(0),
    chargesTried: integer().notNull().default(0),
    /** Whether its customer was told when it is charged. */
    chargeTold: boolean().notNull().default(false),
    lateFeeAdded: boolean().notNull().default(false),
    /** Set if another system has issued it. It is in the books of that one, and here for whoever asks for it. */
    past: pastStanding(),
    /** What it says as EN 16931 describes it, for those who receive electronic invoices. Made when it is issued. */
    electronic: json(Description),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("invoices_searchable").using("gin", sql`${searchable.invoice(t)} gin_trgm_ops`),
    unique("invoices_number_taken").on(t.number),
    unique().on(t.proforma),
    index().on(t.customerId, t.id),
    index().on(t.replacedById),
    index().on(t.payMethodId),
    index("invoices_due")
      .on(t.dueOn)
      .where(sql`${t.status} = 'unpaid'`),
    check("invoices_total", sql`${t.total} >= 0 and ${t.total} = ${t.subtotal} + taxes_of(${t.charges})`),
    check("invoices_assessed", sql`${t.assessed} is not null or said_of(${t.charges}) is null`),
    check("invoices_credited", sql`${t.adjusted} = 0 or (${t.isFinal} and ${t.payable} >= 0)`),
    check(
      "invoices_reverse_charge",
      sql`not ${t.reverseCharge} or (taxes_of(${t.charges}) = 0 and not jsonb_path_exists(${t.taxes}, '$.**.rate ? (@ > 0)'))`,
    ),
    check("invoices_paid", sql`${t.paid} >= 0 and ${t.paid} + ${t.credit} >= 0`),
    check("invoices_numbered", sql`${t.number} is not null or ${t.status} in ('draft', 'cancelled')`),
    check("invoices_paid_final", sql`${t.isFinal} or ${t.status} not in ('paid', 'refunded')`),
    check("invoices_hold", sql`${t.hold} is null or ${t.status} = 'unpaid'`),
    check("invoices_replaced", sql`${t.replacedById} is null or ${t.status} in ('cancelled', 'refunded')`),
    check("invoices_paid_on", sql`${t.paidOn} is not null or ${t.status} not in ('paid', 'refunded')`),
    check("invoices_due_as_issued", sql`(${t.dueAsIssued} is not null) = ${t.isFinal}`),
  ],
);

/**
 * What is billed has an amount for the first period and one for each further
 * period. The days up to which it is paid for and invoiced are known if, and
 * only if, it is billed regularly.
 */
const billed = (
  table: string,
  t: Record<"cycle" | "firstAmount" | "recurringAmount" | "anchorDay" | "nextDue" | "nextInvoice", SQLWrapper>,
) => {
  const recurring: SQL = sql`(${t.cycle} not in ('free', 'onetime'))`;
  return [
    check(`${table}_amounts`, sql`${t.firstAmount} >= 0 and ${t.recurringAmount} >= 0`),
    check(`${table}_anchor_day`, sql`${t.anchorDay} between 1 and 31`),
    check(
      `${table}_due`,
      sql`(${t.nextDue} is not null) = ${recurring} and (${t.nextInvoice} is not null) = ${recurring}`,
    ),
  ];
};

/**
 * A product a customer has. An add-on is a service below another one, which
 * has the same customer. A trigger sees to it that there is nothing below an
 * add-on.
 */
export const services = snakeCase.table(
  "services",
  {
    id: id<ServiceId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    parentId: uuid().$type<ServiceId>(),
    orderId: uuid()
      .$type<OrderId>()
      .references(() => orders.id, { onDelete: "set null" }),
    productId: uuid()
      .$type<ProductId>()
      .references(() => products.id),
    /** What it is, if it is none of the products. */
    custom: json(CustomItem),
    /** The tax class of that, which stays as long as this is of it. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .generatedAlwaysAs(sql`(custom ->> 'taxClassId')::uuid`)
      .references(() => taxClasses.id),
    /** What was ordered with it. Of what it has become since, its order says nothing. */
    ordered: json(OrderedAs),
    quantity: integer().notNull().default(1),
    serverId: uuid()
      .$type<ServerId>()
      .references(() => servers.id),
    /** Set while the promotion lowers the recurring amount. */
    promotionId: uuid()
      .$type<PromotionId>()
      .references(() => promotions.id),
    /** What one costs for each period without that promotion, if it is not the price in the catalogue. */
    regularPrice: bigint({ mode: "number" }).$type<Amount.Amount>(),
    status: serviceStatus().notNull().default("pending"),
    domain: text().$type<HostName>(),
    /** Whether that is an address below a name of the operator, as the database notes with it. Only one service has it. */
    isTemporaryDomain: boolean().notNull().default(false),
    username: text().notNull().default(""),
    password: sealed("service"),
    /** The public key that gets into a machine since it was made. */
    sshKey: text().$type<SshKey>(),
    ip: text().notNull().default(""),
    cycle: cycle().notNull(),
    firstAmount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What a promotion took off that. */
    firstDiscount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    recurringAmount: bigint({ mode: "number" }).$type<Agreed>().notNull(),
    /** No period that begins up to this day costs more than that because prices change. */
    priceGuaranteedUntil: day(),
    anchorDay: integer().notNull(),
    registeredOn: day().notNull(),
    /** The day on which its customer had it for the first time. Nothing before it is set up. */
    begunOn: day(),
    /** The first day that is not paid for. */
    nextDue: day(),
    /** The first day that is not invoiced. */
    nextInvoice: day(),
    /** No period is billed that begins on this day or later. */
    completesOn: day(),
    /** The day on which it ends by itself, whatever was paid. */
    endsOn: day(),
    /** The day of that kind of which its customer was reminded. If it moves, they are reminded again. */
    remindedOf: day(),
    /** The day on which it stopped running. One that never ran has none. */
    terminatedOn: day(),
    /** The day on which the account of a website that has ended is deleted at its panel. Until then it is there, stopped. */
    keptUntil: day(),
    /** Why it is suspended, if it is, and since when. */
    suspension: json(Suspension),
    suspendedOn: day(),
    /** What staff note about that for themselves. */
    suspensionRemark: text().notNull().default(""),
    /** The day on which it runs again by itself. */
    resumesOn: day(),
    /** Since when its time stands still, if it is not billed while it is suspended. */
    billingPausedOn: day(),
    /** What its use may cost in a month, if its customer has said so. */
    usageLimit: json(UsageLimit),
    /** The day on which its use came to that the last time. */
    limitReachedOn: day(),
    overdueExempt: boolean().notNull().default(false),
    /** The last day on which it is not suspended for not paying. */
    spareUntil: day(),
    /** Whether its customer is reminded of what is unpaid until that day. */
    remindsWhileSpared: boolean().notNull().default(true),
    /** The number of a subscription at a payment provider, by which staff find it there. */
    subscription: text().notNull().default(""),
    /** How its renewals are paid, which decides who is charged. Without one, as the customer likes. */
    gateway: text()
      .$type<GatewayName>()
      .references(() => gateways.name),
    /** The kept payment method that is charged for them before any other, if it is there and can be. */
    payMethodId: uuid()
      .$type<PayMethodId>()
      .references(() => payMethods.id, { onDelete: "set null" }),
    /** What was chosen for the options of the product. A trigger keeps the values it names from being deleted. */
    choices: json(Choices).notNull(),
    /** When it is set up, if staff have decided that with its order. Otherwise its product says so. */
    setup: setup(),
    /** Whether its customer gets a mail once it is set up. */
    isWelcomed: boolean().notNull().default(true),
    /** Since when the staff know that they have to set it up, if nothing else does. They are told once. */
    leftToStaffAt: instant(),
    /**
     * Whether its account is still with the user of the customer who had it before, at a panel where a customer is one user.
     * Until it has gone over, nobody is signed in there for it.
     */
    awaitsUser: boolean().notNull().default(false),
    /** Whether its account was made by somebody else, and does not have the mark of the service yet. */
    awaitsMark: boolean().notNull().default(false),
    /** The package at its panel that staff chose in place of the usual one. */
    packageName: text(),
    /** The language of its account there, if staff chose another than that of the customer. */
    language: text().$type<Language>(),
    /** What the module keeps. */
    moduleData: json(Schema.Record(Schema.String, Schema.String)).notNull().default({}),
    notes: text().notNull().default(""),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("services_searchable").using("gin", sql`${searchable.service(t)} gin_trgm_ops`),
    unique("services_owner").on(t.id, t.customerId),
    // So an add-on moves to another customer together with its service.
    foreignKey({ name: "services_parent", columns: [t.parentId, t.customerId], foreignColumns: [t.id, t.customerId] })
      .onUpdate("cascade")
      .onDelete("cascade"),
    index().on(t.parentId),
    index().on(t.customerId),
    index().on(t.orderId),
    index().on(t.productId),
    index().on(t.payMethodId),
    index().on(t.serverId),
    index("services_choices").using("gin", t.choices.op("jsonb_path_ops")),
    index("services_next_invoice")
      .on(t.nextInvoice)
      .where(sql`${t.status} in ('active', 'suspended')`),
    index("services_next_due")
      .on(t.nextDue)
      .where(sql`${t.status} in ('active', 'suspended')`),
    index("services_ends_on").on(t.endsOn),
    uniqueIndex("services_address_taken")
      .on(t.domain)
      .where(
        sql`${t.isTemporaryDomain} and (${t.status} not in ('cancelled', 'terminated') or ${t.keptUntil} is not null)`,
      ),
    check("services_item", sql`num_nonnulls(${t.productId}, ${t.custom}) = 1`),
    check("services_quantity", sql`${t.quantity} >= 1`),
    check(
      "services_regular_price",
      sql`${t.regularPrice} is null or (${t.regularPrice} >= 0 and ${t.promotionId} is not null)`,
    ),
    check("services_ordered", sql`${t.orderId} is null or ${t.ordered} is not null`),
    // What belongs to a suspension is gone with it.
    check(
      "services_suspension",
      sql`${t.status} = 'suspended' or (num_nonnulls(${t.suspension}, ${t.suspendedOn}, ${t.resumesOn}, ${t.billingPausedOn}) = 0
        and ${t.suspensionRemark} = '')`,
    ),
    // Only what has ended has a day on which it stopped, and only then its account is deleted after some days.
    check(
      "services_ended",
      sql`${t.status} in ('terminated', 'cancelled', 'fraud') or num_nonnulls(${t.terminatedOn}, ${t.keptUntil}) = 0`,
    ),
    check("services_kept", sql`${t.keptUntil} is null or ${t.terminatedOn} is not null`),
    check("services_completes_on", sql`${t.completesOn} is null or ${t.nextDue} is not null`),
    ...billed("services", t),
  ],
);

/**
 * Whose the users are at panels where a customer is one user. wsctl notes it when it makes a user for a customer or
 * takes one for theirs, and nobody else gets that user then. The address that a user has there says little: it stays
 * when that of the account changes, and may be somebody else's by then.
 */
export const panelUsers = snakeCase.table(
  "panel_users",
  {
    serverId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id, { onDelete: "cascade" }),
    /** By what the panel knows the user, as its driver says it. */
    user: text().notNull(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
  },
  (t) => [primaryKey({ columns: [t.serverId, t.user] }), index("panel_users_customer").on(t.customerId, t.serverId)],
);

/**
 * What a service used of its server on a day, by what is measured. The sizes
 * are in megabytes, as panels tell them. No reading is charged twice or lost,
 * as each day belongs to one meter and does not change once that is closed
 * (see the migration "metering_rules").
 */
export const usageDays = snakeCase.table(
  "usage_days",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    metric: metric().notNull(),
    day: day().notNull(),
    /** What was there when the panel was asked last on that day, or what went through since it was asked before. */
    amount: bigint({ mode: "number" }).notNull(),
    /** Where the counter of the panel stood for what goes through. It begins anew at times, usually with the month. */
    counter: bigint({ mode: "number" }),
    /** What the panel allows. A limit that is none is null. */
    quota: bigint({ mode: "number" }),
    /** When the panel was asked last on that day. */
    readAt: instant().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.serviceId, t.metric, t.day] }),
    index().on(t.day),
    check("usage_days_amounts", sql`${t.amount} >= 0 and coalesce(${t.counter} >= 0, true)`),
  ],
);

/**
 * What counts what a service uses of one thing: from a day on, until the month
 * is over, its plan changes or it ends. Then it is closed with what that costs,
 * which the line of an invoice bills. The meters of a service follow each
 * other without a gap, and no two count the same day.
 */
export const meters = snakeCase.table(
  "meters",
  {
    id: id<MeterId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    metric: metric().notNull(),
    /** The plan whose prices it has, and how many of it. */
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id),
    quantity: integer().notNull(),
    startsOn: day().notNull(),
    /** The first day that it does not count. None while it is running. */
    endsOn: day(),
    /** What is agreed for its days, in the currency of the customer. */
    tariff: json(Tariff).notNull(),
    /** How its sum came about, once it is closed. */
    statement: json(Statement),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>(),
    /** The highest warning that the customer has got for it, in percent of what is included. */
    warned: integer().$type<Warning>(),
  },
  (t) => [
    index().on(t.serviceId, t.metric, t.startsOn),
    uniqueIndex("meters_one_running")
      .on(t.serviceId, t.metric)
      .where(sql`${t.endsOn} is null`),
    check("meters_closed", sql`num_nonnulls(${t.endsOn}, ${t.statement}, ${t.amount}) in (0, 3)`),
    check("meters_amount", sql`${t.amount} >= 0`),
    check(
      "meters_month",
      sql`${t.endsOn} > ${t.startsOn} and ${t.endsOn} <= date_trunc('month', ${t.startsOn}::timestamp) + interval '1 month'`,
    ),
  ],
);

/** Services whose panels did not tell what they use when they were asked last. */
export const unreadServices = snakeCase.table("unread_services", {
  serviceId: uuid()
    .$type<ServiceId>()
    .primaryKey()
    .references(() => services.id, { onDelete: "cascade" }),
  /** When they were first asked in vain. */
  since: instant().notNull(),
  trouble: json(Trouble).notNull(),
});

/** What was last ordered at the backups of a service. As long as it goes on, nothing else is ordered there. */
export const siteBackupRuns = snakeCase.table(
  "site_backup_runs",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .primaryKey()
      .references(() => services.id, { onDelete: "cascade" }),
    step: text().$type<BackupStep>().notNull(),
    /** What is brought back, once a backup was made if one is to be made before. */
    restores: json(Restoration),
    /** With what the machine is made anew once the backup is there, if it is made for that. */
    reinstalls: json(Schema.Struct({ choices: Choices, sshKey: Schema.NullOr(SshKey) })),
    /** The backups that there were. If there is another one, it is the one that was ordered. */
    known: json(Schema.Array(Schema.String)).notNull(),
    startedAt: instant().notNull(),
    /** When the panel was asked for this step, once it was. */
    askedAt: instant(),
    /** When it goes on, or is looked after, until it is over. */
    nextAt: instant(),
    endedAt: instant(),
    /** When the first of its snapshots is to be deleted. */
    expiresAt: instant(),
  },
  (t) => [
    index()
      .on(t.expiresAt)
      .where(sql`${t.expiresAt} is not null`),
    index()
      .on(t.nextAt)
      .where(sql`${t.nextAt} is not null`),
    check("site_backup_runs_ended", sql`num_nonnulls(${t.nextAt}, ${t.endedAt}) = 1`),
    check("site_backup_runs_step", sql`(${t.step} in ('done', 'failed')) = (${t.endedAt} is not null)`),
  ],
);

/**
 * The certificates that were bought for services of a supplier, each with how it comes about. A service has one that is
 * under way at most, beside those that were issued.
 */
export const siteCertificates = snakeCase.table(
  "site_certificates",
  {
    id: id<SiteCertificateId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    supplier: text().$type<ModuleName>().notNull(),
    /** What the supplier calls what it sells, and for how many months it was bought. */
    code: text().notNull(),
    months: integer().notNull(),
    way: text().$type<CertificateWay>().notNull(),
    names: json(Schema.Array(CertificateName)).notNull(),
    request: text().notNull(),
    /** Nothing if the request was made elsewhere, where the key is. */
    key: sealed("certificate"),
    proof: text().$type<ProofKind>().notNull(),
    approver: text().$type<Email>(),
    applicant: json(Registrant).$type<PlacedRegistrant>().notNull(),
    /** The service at whose panel it is installed. */
    placeId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    step: text().$type<CertificateStep>().notNull(),
    /** What the supplier calls the order. Until it has answered, that is the order that comes before, if there is one. */
    reference: text(),
    proofs: json(Schema.Array(Proof)).notNull().default([]),
    /** Whether wsctl has entered the records that prove the names. */
    isEntered: boolean().notNull().default(false),
    chain: text(),
    issuer: text(),
    validFrom: instant(),
    validUntil: instant(),
    /** Until when it can be issued again without being bought again. */
    orderUntil: instant(),
    installedAt: instant(),
    /** What the supplier or the panel has said last, if it refused something. */
    trouble: text(),
    startedAt: instant().notNull(),
    /** When it was ordered the last time. Whoever orders again does not know whether that has arrived. */
    askedAt: instant(),
    /** When its customer was told that there is something to do for them. */
    toldAt: instant(),
    /** When wsctl does the next thing about it: looks at the supplier, or has the next one issued. */
    nextAt: instant(),
  },
  (t) => [
    index().on(t.serviceId),
    index().on(t.placeId),
    index()
      .on(t.nextAt)
      .where(sql`${t.nextAt} is not null`),
    uniqueIndex("site_certificates_under_way")
      .on(t.serviceId)
      .where(sql`${t.step} in ('ordering', 'proving')`),
    check(
      "site_certificates_issued",
      sql`num_nonnulls(${t.chain}, ${t.issuer}, ${t.validFrom}, ${t.validUntil}, ${t.orderUntil}) = case ${t.step} when 'done' then 5 else 0 end`,
    ),
    check("site_certificates_installed", sql`${t.installedAt} is null or ${t.step} = 'done'`),
  ],
);

/**
 * The last move of a service to another server of its panel. The service is at the other server from the moment on that
 * `moved_at` says, and never before. Only then is there an old account that could be deleted. As long as it is not over,
 * neither the service nor one of the servers is deleted from the records, or nobody would know of that account.
 */
export const relocations = snakeCase.table(
  "relocations",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .primaryKey()
      .references(() => services.id),
    step: text().$type<RelocationStep>().notNull(),
    fromId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id),
    toId: uuid()
      .$type<ServerId>()
      .notNull()
      .references(() => servers.id),
    /** The account as it was when the move was ordered, by which the old one is found later. */
    username: text().notNull(),
    domain: text().$type<HostName>(),
    sshPort: integer().notNull(),
    keptFor: integer().notNull(),
    isMailed: boolean().notNull(),
    startsAt: instant().notNull(),
    /** What the panel of the other server calls the work. */
    work: text(),
    /** When that server was told of it. */
    begunAt: instant(),
    movedAt: instant(),
    failure: json(Relocation.fields.failure),
    doubt: text().$type<LeavingDoubt>(),
    /** When it goes on, or is looked after, until it is over. */
    nextAt: instant(),
    endedAt: instant(),
  },
  (t) => [
    index()
      .on(t.nextAt)
      .where(sql`${t.nextAt} is not null`),
    index().on(t.fromId),
    index().on(t.toId),
    check("relocations_elsewhere", sql`${t.fromId} <> ${t.toId}`),
    check("relocations_ended", sql`num_nonnulls(${t.nextAt}, ${t.endedAt}) = 1`),
    check("relocations_step", sql`(${t.step} in ('done', 'failed', 'cancelled')) = (${t.endedAt} is not null)`),
    // An account is only deleted at a server that the service has left.
    check("relocations_moved", sql`(${t.step} in ('left', 'done')) = (${t.movedAt} is not null)`),
    check(
      "relocations_fetched",
      sql`${t.step} not in ('fetching', 'stopping', 'left', 'done') or ${t.work} is not null`,
    ),
    // One that is stopped fails for a reason that is known already, or is cancelled.
    check("relocations_failure", sql`${t.step} = 'stopping' or (${t.step} = 'failed') = (${t.failure} is not null)`),
  ],
);

/** The links in the panel of a service to pages here, by the tokens that the panel shows. They change each time. */
export const panelEntries = snakeCase.table(
  "panel_entries",
  {
    digest: bytes().primaryKey(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    page: text().$type<PanelPage>().notNull(),
  },
  (t) => [index().on(t.serviceId)],
);
/** Another plan, term or other options of a service, and what it was before. */
const exchange = () => ({
  productId: uuid()
    .$type<ProductId>()
    .notNull()
    .references(() => products.id),
  cycle: cycle().notNull(),
  quantity: integer().notNull().default(1),
  previousProductId: uuid()
    .$type<ProductId>()
    .notNull()
    .references(() => products.id),
  previousCycle: cycle().notNull(),
  previousQuantity: integer().notNull(),
  previousChoices: json(Choices).notNull(),
  previousAmount: bigint({ mode: "number" }).$type<Agreed>().notNull(),
  previousRegularPrice: bigint({ mode: "number" }).$type<Amount.Amount>(),
  choices: json(Choices).notNull(),
  recurringAmount: bigint({ mode: "number" }).$type<Agreed>().notNull(),
  /** What one costs for each period without the promotion that lowers it, if it is not the price in the catalogue. */
  regularPrice: bigint({ mode: "number" }).$type<Amount.Amount>(),
});

/** Files of an account, such as a contract. */
export const customerFiles = snakeCase.table(
  "customer_files",
  {
    id: id<CustomerFileId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** Whether the customer has sent it, and which contact, unless it was the owner. */
    isSent: boolean().notNull().default(false),
    contactId: uuid()
      .$type<ContactId>()
      .references(() => contacts.id, { onDelete: "set null" }),
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    /** The file that was to be signed, for which the customer has sent this one. */
    answersId: uuid()
      .$type<CustomerFileId>()
      .references((): AnyPgColumn => customerFiles.id, { onDelete: "set null" }),
    /** The mail with which staff have sent it. */
    mailId: uuid().$type<MailId>(),
    title: text().notNull(),
    /** What the sender called it. */
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    standing: text().$type<FileStanding>().notNull(),
    signBy: day(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId, t.id),
    index().on(t.adminId),
    index().on(t.contactId),
    index().on(t.serviceId),
    index().on(t.answersId),
    unique().on(t.storedAs),
    index().on(t.storeId),
    index().on(t.storedAs).where(isClosed(t.scan)),
    check("customer_files_signature", sql`${t.signBy} is null or ${t.standing} = 'to_sign'`),
    check("customer_files_sender", sql`${t.isSent} or num_nonnulls(${t.contactId}, ${t.answersId}) = 0`),
  ],
);

/** A change of plan, cycle or options. One that costs something is made when its invoice is paid. */
export const upgrades = snakeCase.table(
  "upgrades",
  {
    id: id<UpgradeId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    ...exchange(),
    /** What the service is until then. */
    about: json(Named).notNull(),
    /** The day of the month on which the service is billed then. */
    anchorDay: integer().notNull(),
    starts: changeStart().notNull().default("paid"),
    /** The first day that is billed for it, if it comes with a renewal. */
    startsOn: day(),
    /** The day on which it was made. Until its invoice is paid or its day has come there is none. */
    appliedOn: day(),
    /** Up to which day the service was paid for then, and its day of the month, so that it can be again what it was. */
    formerDue: day(),
    formerAnchorDay: integer(),
    /** The day on which one that was to come with a renewal was taken back. */
    withdrawnOn: day(),
    askedBy: actorKind().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.serviceId),
    check("upgrades_starts_on", sql`(${t.starts} = 'renewal') = (${t.startsOn} is not null)`),
    check("upgrades_withdrawn", sql`${t.withdrawnOn} is null or (${t.starts} = 'renewal' and ${t.appliedOn} is null)`),
    // A renewal can bring one change only.
    uniqueIndex("upgrades_planned")
      .on(t.serviceId)
      .where(sql`${t.starts} = 'renewal' and ${t.appliedOn} is null and ${t.withdrawnOn} is null`),
  ],
);

/**
 * Years that an invoice pays for a domain by its name, whoever has it. They come to it once the invoice is paid, in the
 * account that has it by then.
 */
export const renewalsForOthers = snakeCase.table(
  "renewals_for_others",
  {
    id: id<RenewalForOtherId>(),
    domainId: uuid()
      .$type<DomainId>()
      .references(() => domains.id, { onDelete: "set null" }),
    name: text().$type<HostName>().notNull(),
    years: integer().notNull(),
    /** When the domain got them. */
    madeAt: instant(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.domainId), check("renewals_for_others_years", sql`${t.years} between 1 and 10`)],
);

/** Asks for the end of a service. */
export const cancelRequests = snakeCase.table(
  "cancel_requests",
  {
    id: id<CancelRequestId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    /** The first day on which the service is not there any more. */
    endsOn: day().notNull(),
    cause: endCause().notNull().default("wish"),
    /** In the words of the customer, or for the customer. */
    reason: text().notNull().default(""),
    /** Whether what is paid for longer becomes credit then. */
    isRefunded: boolean().notNull().default(false),
    /** For how many days what is in it is kept after that. Nothing leaves that to the rules of the operator. */
    keptFor: integer(),
    /** Whether the customer hears of the end. */
    isMailed: boolean().notNull().default(true),
    askedBy: actorKind().notNull(),
    /** Whether nothing is to come of it any more, as the service has ended or goes on. */
    done: boolean().notNull().default(false),
    /** The day on which it was taken back. */
    withdrawnOn: day(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    uniqueIndex("cancel_requests_one_open")
      .on(t.serviceId)
      .where(sql`not ${t.done}`),
    check("cancel_requests_withdrawn", sql`${t.withdrawnOn} is null or ${t.done}`),
  ],
);

/** A domain name a customer has. */
export const domains = snakeCase.table(
  "domains",
  {
    id: id<DomainId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    orderId: uuid()
      .$type<OrderId>()
      .references(() => orders.id, { onDelete: "set null" }),
    name: text().$type<HostName>().notNull(),
    /** What follows the first label of the name. */
    extension: text()
      .$type<Extension>()
      .notNull()
      .generatedAlwaysAs(sql`substring(name from position('.' in name))`)
      .references(() => tlds.tld),
    registrar: text()
      .$type<RegistrarName>()
      .references(() => registrars.name),
    /** The registrar that was told to get the domain and has not answered yet. */
    orderedFrom: text()
      .$type<RegistrarName>()
      .references(() => registrars.name),
    kind: domainKind().notNull(),
    status: domainStatus().notNull().default("pending"),
    years: integer().notNull(),
    /** For how many years it was ordered. Later it can be renewed for more or less at a time. */
    orderedYears: integer(),
    /** What was agreed then for each renewal. */
    orderedAmount: bigint({ mode: "number" }).$type<Agreed>(),
    firstAmount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What a promotion took off that. */
    firstDiscount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    recurringAmount: bigint({ mode: "number" }).$type<Agreed>().notNull(),
    /** No term that begins up to this day costs more than that because prices change. */
    priceGuaranteedUntil: day(),
    /** The service with which each of its renewals costs nothing instead, as long as it runs. */
    includedIn: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    registeredOn: day().notNull(),
    expiresOn: day(),
    /** The day on which it stopped being here: it expired, was deleted early, or moved away. One that never came has none. */
    endedOn: day(),
    /** The first day that is not paid for. */
    nextDue: day().notNull(),
    /** The first day that is not invoiced. */
    nextInvoice: day().notNull(),
    autoRenew: boolean().notNull().default(true),
    /** How its customer likes to pay for it. Each invoice still leaves the choice. */
    gateway: text()
      .$type<GatewayName>()
      .references(() => gateways.name),
    authCode: sealed("authCode"),
    /** When its customer was asked for that, as its transfer waits for nothing else since then. */
    codeAskedAt: instant(),
    /** How its transfer goes on, from its beginning until it is here. */
    course: json(TransferCourse),
    /** What is to be done once it has come from another registrar. */
    arrival: json(Arrival).notNull().default(asOrdered),
    /** Why its transfer came to nothing, in the words of its registrar, until it begins anew. */
    transferFailure: text(),
    /** What the registrar asks if the registry wants more for this name than for others, as it was accepted. */
    premium: json(PremiumCosts),
    registrant: json(Registrant).$type<PlacedRegistrant>().notNull(),
    /** That somebody still has to agree to that registrant, and whom its registry has until then. */
    registrantChange: json(RegistrantChange),
    /** The first day on which another registrar can get it, by the rules for generic domains. */
    movableFrom: day(),
    nameservers: json(Schema.Array(HostName)).notNull(),
    /** The hosting that was ordered with it, to whose name servers it goes once both are there, as nobody has named others. */
    hostingId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    /** What its registry asks beside the registrant. The registrar says what that is, so no table can. */
    registryValues: json(RegistryValues).notNull().default({}),
    /** The language of a name in other letters than a to z, as its registry is told. */
    language: text().$type<NameLanguage>(),
    notes: text().notNull().default(""),
    /** When the registrar told of it last, and when it was asked last. */
    syncedAt: instant(),
    syncAskedAt: instant(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("domains_searchable").using("gin", sql`${searchable.domain(t)} gin_trgm_ops`),
    index()
      .on(t.includedIn)
      .where(sql`${t.includedIn} is not null`),
    index().on(t.customerId),
    index().on(t.orderId),
    uniqueIndex("domains_name_taken")
      .on(t.name)
      .where(sql`${t.status} not in ('expired', 'cancelled', 'transferred_away', 'fraud')`),
    // The domains that are live, for the calendar.
    index("domains_next_due")
      .on(t.nextDue)
      .where(sql`${t.status} in ('active', 'grace', 'redemption')`),
    index("domains_next_invoice")
      .on(t.nextInvoice)
      .where(sql`${t.status} in ('active', 'grace')`),
    check("domains_name_lower", sql`${t.name} = lower(${t.name})`),
    check("domains_years", sql`${t.years} between 1 and 10`),
    check("domains_ordered", sql`${t.orderId} is null or num_nonnulls(${t.orderedYears}, ${t.orderedAmount}) = 2`),
    check("domains_amounts", sql`${t.firstAmount} >= 0 and ${t.recurringAmount} >= 0`),
    check("domains_premium_yearly", sql`${t.premium} is null or ${t.years} = 1`),
    check("domains_registrant_change", sql`${t.registrantChange} is null or ${t.registrar} is not null`),
    check("domains_language", sql`${t.language} is null or ${t.name} ~ '(^|[.])xn--'`),
  ],
);

/** Where a registrar knew something else of a domain than what was recorded, and which side was right. */
export const domainFindings = snakeCase.table(
  "domain_findings",
  {
    id: id<DomainFindingId>(),
    domainId: uuid()
      .$type<DomainId>()
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    fact: domainFact().notNull(),
    difference: json(DomainDifference).notNull(),
    /** Nothing as long as staff have to decide. */
    side: findingSide(),
    foundAt: instant().notNull(),
    decidedAt: instant(),
    /** The day on which staff were told. */
    toldOn: day(),
  },
  (t) => [
    index().on(t.domainId),
    uniqueIndex("domain_findings_one_open")
      .on(t.domainId, t.fact)
      .where(sql`${t.side} is null`),
    check("domain_findings_decided", sql`(${t.side} is null) = (${t.decidedAt} is null)`),
    index("domain_findings_untold")
      .on(t.id)
      .where(sql`${t.toldOn} is null`),
    index().on(t.toldOn),
  ],
);

/** Whoever waits for a product that is sold out: an account, or an address that somebody has shown to be theirs. */
export const stockWaits = snakeCase.table(
  "stock_waits",
  {
    id: id<StockWaitId>(),
    productId: uuid()
      .$type<ProductId>()
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    customerId: uuid()
      .$type<CustomerId>()
      .references(() => customers.id, { onDelete: "cascade" }),
    email: text().$type<Email>(),
    language: text().$type<Language>(),
    quantity: integer().notNull(),
    choices: json(Choices).notNull(),
    since: instant().notNull(),
    /** Until when what has arrived is off the stock for them. Before that they wait. */
    keptUntil: instant(),
  },
  (t) => [
    unique().on(t.productId, t.customerId),
    unique().on(t.productId, t.email),
    index().on(t.customerId),
    index().on(t.keptUntil),
    check("stock_waits_whose", sql`num_nonnulls(${t.customerId}, ${t.email}) = 1`),
    check("stock_waits_language", sql`(${t.email} is null) = (${t.language} is null)`),
    check("stock_waits_email_lower", sql`${t.email} = lower(${t.email})`),
    check("stock_waits_quantity", sql`${t.quantity} >= 1`),
  ],
);

/** What a person who is signed in has in the cart. They have one, whichever of their accounts it is for in the end. */
export const carts = snakeCase.table(
  "carts",
  {
    id: id<CartId>(),
    userId: uuid()
      .$type<UserId>()
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: "cascade" }),
    /** The account in which they have changed it last. */
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    contents: json(OwnCart).notNull(),
    changedAt: instant().notNull(),
  },
  (t) => [index().on(t.customerId), index().on(t.changedAt)],
);

/** Names that somebody else has, and that customers want once they are free. One that is not sold any more is forgotten. */
export const watchedNames = snakeCase.table(
  "watched_names",
  {
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    name: text().$type<HostName>().notNull(),
    extension: text()
      .$type<Extension>()
      .notNull()
      .generatedAlwaysAs(sql`substring(name from position('.' in name))`)
      .references(() => tlds.tld, { onDelete: "cascade" }),
    since: instant().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.customerId, t.name] }),
    index().on(t.extension),
    check("watched_names_lower", sql`${t.name} = lower(${t.name})`),
  ],
);

/** A domain that its customer hands over to whoever reads the mails of an address, once they accept. */
export const domainOffers = snakeCase.table(
  "domain_offers",
  {
    domainId: uuid()
      .$type<DomainId>()
      .primaryKey()
      .references(() => domains.id, { onDelete: "cascade" }),
    /** Who offers it. It goes with them, as it stands only while they could offer it. */
    offererId: uuid()
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text().$type<Email>().notNull(),
    until: day().notNull(),
  },
  (t) => [index().on(t.email)],
);

/** A link with which somebody reads the transfer code of a domain. A new one takes the place of the one before. */
export const codeLinks = snakeCase.table(
  "code_links",
  {
    domainId: uuid()
      .$type<DomainId>()
      .primaryKey()
      .references(() => domains.id, { onDelete: "cascade" }),
    /** Whose domain it was then. As soon as somebody else has it, the link shows nothing. */
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    digest: bytes().notNull(),
    /** Who has got a mail with it. */
    recipient: text().$type<Email>().notNull(),
    /** The last day on which it is good. */
    until: day().notNull(),
  },
  (t) => [uniqueIndex().on(t.digest), index().on(t.customerId)],
);

export const domainWork = pgEnum("domain_work", HandWork.literals);

/**
 * What somebody outside was asked to do for a domain, until they say what has come of it or it is done otherwise. There is
 * one as long as the staff are left with the same work.
 */
export const domainOrders = snakeCase.table(
  "domain_orders",
  {
    domainId: uuid()
      .$type<DomainId>()
      .primaryKey()
      .references(() => domains.id, { onDelete: "cascade" }),
    work: domainWork().notNull(),
    digest: bytes().notNull(),
    /** Who has got the mail with the order. */
    recipient: text().$type<Email>().notNull(),
    sentAt: instant().notNull(),
  },
  (t) => [uniqueIndex().on(t.digest)],
);

/**
 * Whether whoever reads at an address has agreed that mail of a customer goes there, or is asked. Only the digest of what
 * is in the link of the mail is kept.
 */
export const forwardConsents = snakeCase.table(
  "forward_consents",
  {
    id: id<ForwardConsentId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    email: text().$type<Email>().notNull(),
    digest: bytes().notNull(),
    askedAt: instant().notNull(),
    until: instant().notNull(),
    agreedAt: instant(),
  },
  (t) => [unique().on(t.customerId, t.email), uniqueIndex().on(t.digest), index().on(t.email), index().on(t.until)],
);

/** A forward of a domain or of a website that begins once its reader has agreed. */
export const awaitedForwards = snakeCase.table(
  "awaited_forwards",
  {
    id: id<AwaitedForwardId>(),
    consentId: uuid()
      .$type<ForwardConsentId>()
      .notNull()
      .references(() => forwardConsents.id, { onDelete: "cascade" }),
    domainId: uuid()
      .$type<DomainId>()
      .references(() => domains.id, { onDelete: "cascade" }),
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "cascade" }),
    mailbox: text().notNull(),
  },
  (t) => [
    unique().on(t.consentId, t.domainId, t.serviceId, t.mailbox).nullsNotDistinct(),
    index().on(t.domainId),
    index().on(t.serviceId),
    check("awaited_forwards_where", sql`num_nonnulls(${t.domainId}, ${t.serviceId}) = 1`),
  ],
);

/**
 * A pass with which somebody else gets into the panel of a website for a while. Only the digest of what is in its link is
 * kept.
 */
export const passes = snakeCase.table(
  "passes",
  {
    id: id<PassId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    /** Who gave it. It goes with them, as it lets in only while they could let somebody in. */
    giverId: uuid()
      .$type<UserId>()
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    email: text().$type<Email>().notNull(),
    digest: bytes().notNull(),
    createdAt: instant().notNull(),
    until: instant().notNull(),
    uses: integer().notNull().default(0),
  },
  (t) => [
    uniqueIndex().on(t.digest),
    index().on(t.serviceId),
    index().on(t.giverId),
    index().on(t.email),
    index().on(t.until),
  ],
);

/** The key that a service is, if its product makes keys. It stays once the service has ended, so that its program hears that. */
export const licenses = snakeCase.table(
  "licenses",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .primaryKey()
      .references(() => services.id, { onDelete: "cascade" }),
    key: text().$type<LicenseKey>().notNull(),
  },
  (t) => [
    unique("licenses_key_taken").on(t.key),
    index("licenses_searchable").using("gin", sql`${searchable.license(t)} gin_trgm_ops`),
  ],
);

/** Where the program of a license runs, and where it did before. */
export const licensePlaces = snakeCase.table(
  "license_places",
  {
    id: id<LicensePlaceId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => licenses.serviceId, { onDelete: "cascade" }),
    domain: text().notNull(),
    address: text().notNull(),
    directory: text().notNull(),
    boundAt: instant().notNull(),
    releasedAt: instant(),
    /** Whether its customer has done that by themselves, which they can so many times a year. */
    isOwnRelease: boolean().notNull().default(false),
  },
  (t) => [
    uniqueIndex("license_places_one")
      .on(t.serviceId)
      .where(sql`${t.releasedAt} is null`),
    index().on(t.serviceId),
    check("license_places_released", sql`${t.releasedAt} is not null or not ${t.isOwnRelease}`),
  ],
);

/** What a program has asked from one place on one day, and what it was told. */
export const licenseUses = snakeCase.table(
  "license_uses",
  {
    id: id<LicenseUseId>(),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => licenses.serviceId, { onDelete: "cascade" }),
    day: day().notNull(),
    domain: text().notNull(),
    address: text().notNull(),
    directory: text().notNull(),
    version: text().notNull(),
    answer: text({ enum: LicenseState.literals }).notNull(),
    count: integer().notNull().default(1),
    lastAt: instant().notNull(),
  },
  (t) => [
    unique("license_uses_counted").on(t.serviceId, t.day, t.domain, t.address, t.directory, t.version, t.answer),
    index().on(t.serviceId, t.lastAt),
    index().on(t.lastAt),
  ],
);

/** To which website a domain goes on that was ordered for that, until it is there and does so. */
export const siteLeads = snakeCase.table(
  "site_leads",
  {
    domainId: uuid()
      .$type<DomainId>()
      .primaryKey()
      .references(() => domains.id, { onDelete: "cascade" }),
    serviceId: uuid()
      .$type<ServiceId>()
      .notNull()
      .references(() => services.id, { onDelete: "cascade" }),
    web: webLead(),
    mail: boolean().notNull(),
  },
  (t) => [index().on(t.serviceId), check("site_leads_somewhere", sql`${t.mail} or ${t.web} is not null`)],
);

/** What was seen of the name of a domain or of a hosting service when it was looked at last. */
export const looks = snakeCase.table("looks", {
  name: text().$type<HostName>().primaryKey(),
  checkedAt: instant().notNull(),
  /** Nothing if nobody could tell. The same goes for its name servers. */
  addresses: json(Schema.Array(Schema.String)),
  nameservers: json(Schema.Array(HostName)),
  /** Those of them that answer. */
  answering: json(Schema.Array(HostName)),
  mailServers: json(Schema.Array(HostName)),
  certificate: json(Certificate).notNull(),
  certificateState: certificateState().notNull(),
});

/** Whether the name of a hosting service led to its server when it was looked at last. */
export const hostedLooks = snakeCase.table(
  "hosted_looks",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .primaryKey()
      .references(() => services.id, { onDelete: "cascade" }),
    /** The name that was looked at. The service may have another one since. */
    domain: text()
      .$type<HostName>()
      .notNull()
      .references(() => looks.name, { onDelete: "cascade" }),
    leading: leading().notNull(),
    /** The same of the servers that take its mail. */
    mailLeading: leading().notNull(),
    /** The end of the certificate of which its customer was told that it comes. One that is renewed has another. */
    toldOf: instant(),
  },
  (t) => [index().on(t.domain)],
);

/**
 * Names for which registries want more than for others, with what a registrar
 * asked when somebody looked for them last.
 */
export const premiumNames = snakeCase.table(
  "premium_names",
  {
    name: text().$type<HostName>().primaryKey(),
    costs: json(PremiumCosts).notNull(),
    foundAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.foundAt)],
);

/**
 * What a domain has beside its name. It is billed with each renewal of the
 * domain, and is therefore paid for as long as that is.
 */
export const domainExtras = snakeCase.table(
  "domain_extras",
  {
    id: id<DomainExtraId>(),
    domainId: uuid()
      .$type<DomainId>()
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    extra: domainExtra().notNull(),
    status: extraStatus().notNull().default("pending"),
    /** What a year of it costs. */
    recurringAmount: bigint({ mode: "number" }).$type<Agreed>().notNull(),
    /** The first day without it, if it is not renewed any more. */
    endsOn: day(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.domainId),
    uniqueIndex("domain_extras_once")
      .on(t.domainId, t.extra)
      .where(sql`${t.status} in ('pending', 'active')`),
    index("domain_extras_end")
      .on(t.endsOn)
      .where(sql`${t.status} = 'active'`),
    check("domain_extras_amount", sql`${t.recurringAmount} >= 0`),
  ],
);

/**
 * A notice about the expiry of a domain. The log of mails says who got it and
 * when. None is sent twice for the same day of the same term.
 */
export const domainNotices = snakeCase.table(
  "domain_notices",
  {
    id: id<DomainNoticeId>(),
    domainId: uuid()
      .$type<DomainId>()
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    mailId: uuid().$type<MailId>().notNull(),
    message: text().$type<ExpiryMessage>().notNull(),
    expiresOn: day().notNull(),
    /** How long after the expiry it was due; before it the number is negative. */
    days: integer().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [unique("domain_notices_once").on(t.domainId, t.expiresOn, t.days), index().on(t.createdAt)],
);

/**
 * What corrects an invoice: a credit note takes something back, a debit note
 * adds something. Both have positive amounts. Nothing on them ever changes.
 */
export const corrections = snakeCase.table(
  "corrections",
  {
    id: id<CorrectionId>(),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    /** Who issued it. Without anyone, wsctl did, by itself or for what the customer has done. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id),
    kind: documentKind().$type<CorrectionKind>().notNull(),
    number: text().notNull(),
    issuedOn: day().notNull(),
    reason: text().notNull(),
    subtotal: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    charges: json(Schema.Array(Tax.Charge)).notNull(),
    /** The service that was asked for a debit note, as for an invoice. */
    assessed: json(Tax.Assessor),
    total: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What it says as EN 16931 describes it, if its invoice has such a description. */
    electronic: json(Description),
  },
  (t) => [
    unique("corrections_number_taken").on(t.number),
    index().on(t.invoiceId),
    index().on(t.adminId),
    check("corrections_kind", sql`${t.kind} in ('credit_note', 'debit_note')`),
    check("corrections_total", sql`${t.total} >= 0 and ${t.total} = ${t.subtotal} + taxes_of(${t.charges})`),
  ],
);

/** How much of a line a credit note takes back. The lines that a debit note adds are lines of the invoice. */
export const creditedItems = snakeCase.table(
  "credited_items",
  {
    correctionId: uuid()
      .$type<CorrectionId>()
      .notNull()
      .references(() => corrections.id),
    itemId: uuid()
      .$type<InvoiceItemId>()
      .notNull()
      .references(() => invoiceItems.id),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
  },
  (t) => [primaryKey({ columns: [t.correctionId, t.itemId] }), index().on(t.itemId)],
);

/** Something that staff want to be paid for and that is no service. */
export const billables = snakeCase.table(
  "billables",
  {
    id: id<BillableId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    description: text().notNull(),
    /** The day on which it was done, which its invoice says. */
    doneOn: day(),
    worth: json(Worth).notNull(),
    taxable: boolean().notNull(),
    /** What it is taxed as, if not as everything else. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id),
    /** When it is invoiced next. Nothing is left to invoice if there is none. */
    plan: json(Plan),
    /** What only staff read. */
    note: text().notNull().default(""),
    /** Who noted it, unless wsctl or another program did. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId),
    index("billables_searchable").using("gin", sql`${searchable.billable(t)} gin_trgm_ops`),
    check("billables_done_once", sql`${t.doneOn} is null or coalesce(${t.plan} ->> '_tag', '') <> 'Every'`),
  ],
);

/** A line of a bill. Its kind says which of the things it may name it pays for. */
export const invoiceItems = snakeCase.table(
  "invoice_items",
  {
    id: id<InvoiceItemId>(),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id, { onDelete: "cascade" }),
    /** The debit note that added it, if it is not on the invoice itself. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
    kind: invoiceItemKind().notNull(),
    /** These are forgotten with the records, which are only deleted if the invoice was cancelled. */
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    domainId: uuid()
      .$type<DomainId>()
      .references(() => domains.id, { onDelete: "set null" }),
    domainExtraId: uuid()
      .$type<DomainExtraId>()
      .references(() => domainExtras.id, { onDelete: "set null" }),
    upgradeId: uuid()
      .$type<UpgradeId>()
      .references(() => upgrades.id, { onDelete: "set null" }),
    /** The meter whose sum it bills. */
    meterId: uuid()
      .$type<MeterId>()
      .references(() => meters.id, { onDelete: "set null" }),
    billableId: uuid()
      .$type<BillableId>()
      .references(() => billables.id),
    renewalForOtherId: uuid()
      .$type<RenewalForOtherId>()
      .references(() => renewalsForOthers.id),
    description: text().notNull(),
    /**
     * What the service was that it pays for. The database notes with the line what it is at the moment, unless whoever
     * writes the line bills it as something else.
     */
    about: json(Named),
    /** The custom fields of the service that a line prints, as they were when the invoice was issued. */
    fields: json(Schema.Array(Printed)).notNull().default([]),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    taxable: boolean().notNull(),
    /** What it is taxed as, by which the invoice knows its taxes. The invoice says that also when the class is gone. */
    taxClassId: uuid().$type<TaxClassId>(),
    /** The tax that a service has said of it. Without one the rates of the invoice count. */
    tax: bigint({ mode: "number" }).$type<Amount.Amount>(),
    /** The code that authorities have for what it sells, as its class had it when the invoice was issued. */
    code: text().notNull().default(""),
    periodStart: day(),
    periodEnd: day(),
    /** How the amount comes about if that is not the price of one cycle. */
    parts: json(Schema.Array(LinePart)).notNull().default([]),
    /** Whether it pays for the days until another due day that was wanted. That is no renewal. */
    moves: boolean().notNull().default(false),
    standing: standing().notNull().default("billed"),
    /** How much of the amount credit notes took back. */
    credited: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
  },
  (t) => [
    index().on(t.invoiceId),
    index().on(t.correctionId),
    index().on(t.serviceId, t.periodStart),
    index().on(t.domainId, t.periodStart),
    index().on(t.domainExtraId),
    index().on(t.upgradeId),
    index().on(t.billableId),
    index().on(t.renewalForOtherId),
    // Whatever happens at once, nothing that was used is billed twice.
    uniqueIndex("invoice_items_meter_once")
      .on(t.meterId)
      .where(sql`${t.standing} <> 'withdrawn'`),
    // A line names what it is for when it is written (see the migration "records_deleted"), and forgets it only with the
    // record, which changes nothing that the invoice says.
    check(
      "invoice_items_service",
      sql`${t.serviceId} is null or ${t.kind}::text in ('service', 'setup', 'rest', 'promo', 'adjustment')`,
    ),
    check("invoice_items_tax", sql`${t.tax} is null or ${t.taxable}`),
    check("invoice_items_fields", sql`${t.fields} = '[]' or ${t.kind} = 'service'`),
    check(
      "invoice_items_about",
      sql`num_nonnulls(${t.serviceId}, ${t.upgradeId}, ${t.meterId}) = 0 or ${t.about} is not null`,
    ),
    check("invoice_items_moves", sql`not ${t.moves} or ${t.kind} = 'service'`),
    // As text, because a kind that a migration has added cannot be used before the migrations are done.
    check(
      "invoice_items_domain",
      sql`${t.domainId} is null or ${t.kind}::text in ('domain_register', 'domain_transfer', 'domain_renew', 'domain_late', 'adjustment')`,
    ),
    check(
      "invoice_items_domain_extra",
      sql`${t.domainExtraId} is null or ${t.kind}::text in ('domain_extra', 'adjustment')`,
    ),
    check("invoice_items_upgrade", sql`${t.upgradeId} is null or ${t.kind} = 'upgrade'`),
    check("invoice_items_meter", sql`${t.meterId} is null or ${t.kind}::text = 'usage'`),
    check("invoice_items_billable", sql`${t.billableId} is null or ${t.kind} = 'manual'`),
    check(
      "invoice_items_renewal_for_other",
      sql`(${t.renewalForOtherId} is not null) = (${t.kind}::text = 'domain_renew_other')`,
    ),
    check("invoice_items_funds", sql`${t.kind} <> 'funds' or (not ${t.taxable} and ${t.amount} > 0)`),
    check(
      "invoice_items_credited",
      sql`case when ${t.amount} < 0 then ${t.credited} between ${t.amount} and 0 else ${t.credited} between 0 and ${t.amount} end`,
    ),
    check(
      "invoice_items_period",
      sql`num_nonnulls(${t.periodStart}, ${t.periodEnd}) <> 1 and coalesce(${t.periodEnd} > ${t.periodStart}, true)`,
    ),
  ],
);

/**
 * Money that came from a customer, or went to one if the amount is negative.
 * `allocations` say how much of it each invoice got. What none got became
 * credit, or is only noted. Entries are only ever added, but what staff have
 * written about one can be put right.
 */
export const transactions = snakeCase.table(
  "transactions",
  {
    id: id<TransactionId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    /** Who noted it. Without anyone, a processor told of it. */
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id),
    gateway: text().notNull(),
    /** What was charged or debited, as far as somebody told, such as `Visa •••• 4242`. */
    method: text().notNull().default(""),
    /** The gateway's name for it, which makes a repeated notification harmless. */
    reference: text().notNull(),
    /** The day on which the money moved. */
    paidOn: day().notNull(),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    fee: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** The payment that it pays back. */
    refundOf: uuid()
      .$type<TransactionId>()
      .references((): AnyPgColumn => transactions.id),
    /** Why it went back, as its customer reads it. */
    reason: text().notNull().default(""),
    /** The payment that it takes out of the books, or a part of it. */
    strikeOf: uuid()
      .$type<TransactionId>()
      .references((): AnyPgColumn => transactions.id),
    /** The entry that it undoes, which took a payment or a part of it out of the books: the dispute was won after all. */
    restoreOf: uuid()
      .$type<TransactionId>()
      .references((): AnyPgColumn => transactions.id),
    /** Whether nothing of it is left in the books, or another one undoes that it takes one out. A trigger keeps this. */
    isStruck: boolean().notNull().default(false),
    note: text().notNull().default(""),
    /** What the processor took or gave back, if it was another currency than the customer's. */
    takenAmount: bigint({ mode: "number" }).$type<Amount.Amount>(),
    takenCurrency: text()
      .$type<CurrencyCode>()
      .references(() => currencies.code),
    /** What one unit of the customer's currency was worth in that one. */
    rate: doublePrecision(),
    /** Where the card is from that paid, if the processor tells it. */
    cardCountry: text().$type<CountryCode>(),
    /** Who had the processor take it, as far as that is known. */
    startedBy: paymentStarter(),
    /** Whether another system has booked it. */
    isPast: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("transactions_searchable").using("gin", sql`${searchable.transaction(t)} gin_trgm_ops`),
    check(
      "transactions_taken",
      sql`(${t.takenAmount} is null) = (${t.takenCurrency} is null) and (${t.takenAmount} is null) = (${t.rate} is null)
        and (${t.takenAmount} is null or sign(${t.takenAmount}) = sign(${t.amount}) and ${t.rate} > 0)`,
    ),
    // Whoever has noted something wrong can note it again under the same name. Other systems may call several alike.
    uniqueIndex("transactions_reference_taken").on(t.gateway, t.reference)
      .where(sql`${t.strikeOf} is null and ${t.restoreOf} is null and not ${t.isPast}
        and (${t.adminId} is null or not ${t.isStruck})`),
    index().on(t.customerId, t.id),
    index().on(t.refundOf),
    index().on(t.strikeOf),
    index().on(t.restoreOf),
    index().on(t.paidOn),
    check("transactions_amount", sql`${t.amount} <> 0 and (${t.refundOf} is null or ${t.amount} < 0)`),
    check("transactions_kind", sql`num_nonnulls(${t.refundOf}, ${t.strikeOf}, ${t.restoreOf}) <= 1`),
    check("transactions_restore", sql`${t.restoreOf} is null or ${t.amount} > 0`),
  ],
);

/** How customers see a way to pay, for what they can use it, and in which currency it takes what they owe in another one. */
export const ways = snakeCase.table(
  "ways",
  {
    gateway: text()
      .$type<GatewayName>()
      .primaryKey()
      .references(() => gateways.name),
    /** The name that customers read instead of the usual one, in each language that has one. */
    name: json(TranslatedNotes).notNull().default({}),
    position: integer().notNull(),
    /** Whether it is offered when someone orders. */
    atOrder: boolean().notNull().default(true),
    /** Whether it is offered for every invoice. If not, it is only for those for which it was chosen. */
    atInvoice: boolean().notNull().default(true),
    /** Whether what is kept with it is charged by itself. */
    atRenewal: boolean().notNull().default(true),
    convertsTo: text()
      .$type<CurrencyCode>()
      .references(() => currencies.code),
    /** How many working days the money takes at most. */
    arrivesIn: integer(),
    /** The least and the most that it takes. */
    minimum: ownAmount(),
    maximum: ownAmount(),
  },
  (t) => [
    check("ways_range", sql`${t.minimum} > 0 and ${t.maximum} >= coalesce(${t.minimum}, 1)`),
    check("ways_arrives_in", sql`${t.arrivesIn} between 0 and 30`),
  ],
);

/** The currencies of the invoices that a way takes; none means any. One is not deleted as long as a way is for it. */
export const wayCurrencies = snakeCase.table(
  "way_currencies",
  {
    gateway: text()
      .$type<GatewayName>()
      .notNull()
      .references(() => ways.gateway, { onDelete: "cascade" }),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
  },
  (t) => [primaryKey({ columns: [t.gateway, t.currency] })],
);

/** The groups of customers that a way is for; none means all. A group is not deleted as long as one is for it. */
export const wayGroups = snakeCase.table(
  "way_groups",
  {
    gateway: text()
      .$type<GatewayName>()
      .notNull()
      .references(() => ways.gateway, { onDelete: "cascade" }),
    groupId: uuid()
      .$type<CustomerGroupId>()
      .notNull()
      .references(() => customerGroups.id),
  },
  (t) => [primaryKey({ columns: [t.gateway, t.groupId] })],
);

/**
 * What paying in another currency would settle, at the rate of the moment when
 * it was asked for. The amount that the processor takes tells which it was.
 */
export const conversions = snakeCase.table(
  "conversions",
  {
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    payableId: uuid().$type<PayableId>().notNull(),
    gateway: text().$type<GatewayName>().notNull(),
    /** In the currency of the customer. */
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    taken: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    rate: doublePrecision().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    primaryKey({ columns: [t.payableId, t.gateway, t.currency, t.taken] }),
    index().on(t.customerId),
    check("conversions_positive", sql`${t.amount} > 0 and ${t.taken} > 0 and ${t.rate} > 0`),
  ],
);

export const disputeState = pgEnum("dispute_state", DisputeState.literals);
export const disputeCause = pgEnum("dispute_cause", DisputeCause.literals);
export const evidenceKind = pgEnum("evidence_kind", EvidenceKind.literals);

/** A payment that its payer questions at their bank or at the provider. */
export const disputes = snakeCase.table(
  "disputes",
  {
    id: id<DisputeId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    /** The payment that it is about. */
    transactionId: uuid()
      .$type<TransactionId>()
      .notNull()
      .references(() => transactions.id),
    gateway: text().$type<GatewayName>().notNull(),
    /** The provider's name for it, which makes a repeated notification harmless. */
    reference: text().notNull(),
    /** In the currency of the payment. */
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** In the words of the provider. */
    reason: text().notNull(),
    /** In ours, if they say one of these. */
    cause: disputeCause(),
    state: disputeState().notNull(),
    dueBy: instant(),
    /** What the provider keeps for it, in the currency of the payment, as far as it has told. */
    fee: bigint({ mode: "number" }).$type<Amount.Amount>(),
    /** Whether losing it takes the payment back. Otherwise the provider gives it back as a refund. */
    takesBack: boolean().notNull(),
    /** When the provider told the latest of it. What it told before that changes nothing. */
    toldAt: instant()
      .notNull()
      .default(sql`now()`),
    /** What was written for the bank. */
    evidence: json(Evidence),
    submittedAt: instant(),
    /** What took the disputed amount out of the books when the dispute was lost. */
    strikeId: uuid()
      .$type<TransactionId>()
      .references(() => transactions.id),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique().on(t.gateway, t.reference),
    index().on(t.customerId, t.id),
    index().on(t.transactionId),
    index("disputes_searchable").using("gin", sql`${searchable.dispute(t)} gin_trgm_ops`),
    check("disputes_amount", sql`${t.amount} > 0`),
  ],
);

/** What goes to the bank with the evidence of a dispute. There is one file of each kind. */
export const disputeFiles = snakeCase.table(
  "dispute_files",
  {
    id: id<DisputeFileId>(),
    disputeId: uuid()
      .$type<DisputeId>()
      .notNull()
      .references(() => disputes.id, { onDelete: "cascade" }),
    kind: evidenceKind().notNull(),
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
  },
  (t) => [unique().on(t.disputeId, t.kind), unique().on(t.storedAs), index().on(t.storeId)],
);

/** What each payment provider told of what it holds when it was last asked, which stays when it does not answer. */
export const providerBalances = snakeCase.table(
  "provider_balances",
  {
    gateway: text().$type<GatewayName>().primaryKey(),
    askedAt: instant().notNull(),
    holdings: json(Holdings),
    toldAt: instant(),
    /** Why it did not answer the last time, in its own words. */
    problem: text(),
  },
  (t) => [
    check("provider_balances_told", sql`(${t.holdings} is null) = (${t.toldAt} is null)`),
    check("provider_balances_answer", sql`${t.holdings} is not null or ${t.problem} is not null`),
  ],
);

/** How much of some money an invoice got, or gave back if the amount is negative. */
export const allocations = snakeCase.table(
  "allocations",
  {
    transactionId: uuid()
      .$type<TransactionId>()
      .notNull()
      .references(() => transactions.id),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** The credit note that took back what the invoice was paid for, if money went back for it. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
  },
  (t) => [
    primaryKey({ columns: [t.transactionId, t.invoiceId] }),
    index().on(t.invoiceId),
    index().on(t.correctionId),
    check("allocations_amount", sql`${t.amount} <> 0`),
  ],
);

/** One payment for several invoices, as long as the customer has not made it. */
export const jointPayments = snakeCase.table(
  "joint_payments",
  {
    id: id<JointPaymentId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    /** Whether the last attempt to pay it is known to have failed, as for an invoice. */
    lastFailed: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.customerId)],
);

export const jointPaymentInvoices = snakeCase.table(
  "joint_payment_invoices",
  {
    jointPaymentId: uuid()
      .$type<JointPaymentId>()
      .notNull()
      .references(() => jointPayments.id),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
  },
  (t) => [primaryKey({ columns: [t.jointPaymentId, t.invoiceId] }), index().on(t.invoiceId)],
);

/**
 * A link with which whoever has it makes a joint payment without signing in.
 * Only the digest of what is in it is kept.
 */
export const paymentLinks = snakeCase.table(
  "payment_links",
  {
    jointPaymentId: uuid()
      .$type<JointPaymentId>()
      .primaryKey()
      .references(() => jointPayments.id, { onDelete: "cascade" }),
    digest: bytes().notNull(),
    /** The last day on which it is good. */
    until: day().notNull(),
    /** In which whoever pays is written to. */
    language: text().$type<Language>().notNull(),
    /** Who made it, unless staff did. */
    senderId: uuid()
      .$type<UserId>()
      .references(() => users.id, { onDelete: "set null" }),
    note: text().notNull(),
    /** Who has got a mail with it. */
    recipient: text().$type<Email>(),
    createdAt: instant().notNull(),
  },
  (t) => [uniqueIndex().on(t.digest), index().on(t.senderId)],
);

/**
 * Where whoever pays wants the receipt as well, beside those of the account who always get it. It belongs to what is paid
 * with one attempt, and is forgotten once the receipt was sent, or somebody tries to pay in another way.
 */
export const receiptAddresses = snakeCase.table(
  "receipt_addresses",
  {
    /** An invoice, or several that are paid at once. */
    payableId: uuid().$type<PayableId>().primaryKey(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    email: text().$type<Email>().notNull(),
    /** In which they are written to. */
    language: text().$type<Language>().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.customerId)],
);

/**
 * A link with which whoever has it leaves a payment method for a customer without signing in. Only the digest of what is
 * in it is kept. It is used up by the first method that is kept with it.
 */
export const methodLinks = snakeCase.table(
  "method_links",
  {
    id: id<MethodLinkId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    digest: bytes().notNull(),
    /** Who has got a mail with it. */
    recipient: text().$type<Email>().notNull(),
    /** The last day on which it is good. */
    until: day().notNull(),
    /** The payment providers of which whoever has it can choose one. */
    gateways: json(Schema.Array(GatewayName)).notNull(),
    /** Of which kinds the method can be, where a provider keeps several. Nothing if any will do. */
    kinds: json(Schema.Array(KeptKind)),
    /** The invoices that are charged to the method, if any. */
    jointPaymentId: uuid()
      .$type<JointPaymentId>()
      .references(() => jointPayments.id, { onDelete: "set null" }),
    isFirst: boolean().notNull(),
    isAutomatic: boolean().notNull(),
    /** When a method was left with it. */
    keptAt: instant(),
    createdAt: instant().notNull(),
  },
  (t) => [uniqueIndex().on(t.digest), index().on(t.customerId), index().on(t.jointPaymentId)],
);

/** A link that shows its customer the password of a service once. A new one takes the place of the one before. */
export const passwordLinks = snakeCase.table(
  "password_links",
  {
    serviceId: uuid()
      .$type<ServiceId>()
      .primaryKey()
      .references(() => services.id, { onDelete: "cascade" }),
    /** Who got it. If the service is given to somebody else, it shows nothing any more. */
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    digest: bytes().notNull(),
    expiresAt: instant().notNull(),
  },
  (t) => [uniqueIndex().on(t.digest), index().on(t.customerId), index().on(t.expiresAt)],
);

/**
 * A change of a customer's credit. With an invoice it moves credit between
 * the two; without one, credit was granted or taken away. Entries are only
 * ever added.
 */
export const creditEntries = snakeCase.table(
  "credit_entries",
  {
    id: id<CreditEntryId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .references(() => invoices.id),
    /** The credit note for which the invoice gave it. */
    correctionId: uuid()
      .$type<CorrectionId>()
      .references(() => corrections.id),
    /** The money that it came with or went with, if no invoice got it. */
    transactionId: uuid()
      .$type<TransactionId>()
      .references(() => transactions.id),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    reason: json(CreditReason).notNull(),
    /** What staff call it who have given it. It is for them alone, so it stands beside what the customer reads. */
    cause: creditCause(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId, t.id),
    index().on(t.invoiceId),
    index().on(t.correctionId),
    index().on(t.transactionId),
    check("credit_entries_amount", sql`${t.amount} <> 0`),
    check("credit_entries_cause", sql`${t.cause} is null or ${t.reason} ->> '_tag' = 'Adjusted'`),
    check("credit_entries_source", sql`${t.invoiceId} is null or ${t.transactionId} is null`),
  ],
);

/** An offer that becomes an invoice when accepted. */
export const quotes = snakeCase.table(
  "quotes",
  {
    id: id<QuoteId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .references(() => customers.id),
    /** Whom it is for, if not for a customer, and in which currency. A customer has one in the account. */
    prospect: json(Prospect).$type<Prospect & { readonly address: Placed<Whereabouts> }>(),
    currency: text()
      .$type<CurrencyCode>()
      .references(() => currencies.code),
    /** What it has become: all of it, or the rest if a deposit was due first. */
    invoiceId: uuid()
      .$type<InvoiceId>()
      .references(() => invoices.id),
    depositInvoiceId: uuid()
      .$type<InvoiceId>()
      .references(() => invoices.id),
    depositShare: bigint({ mode: "number" }).$type<Rate>(),
    /** How many days after the deposit the rest is due. */
    restAfter: integer(),
    number: text().notNull(),
    subject: text().notNull(),
    stage: quoteStage().notNull().default("draft"),
    /** Goes up with each change of what it says. Whoever accepts the quote has read this one. */
    version: integer().notNull().default(1),
    validUntil: day().notNull(),
    /** How many days before its last one its reader is reminded of it, and how often. */
    remindDays: integer(),
    remindTimes: integer(),
    /** The day on which its reader has heard last when it ends: when they got it, or when they were reminded. */
    toldOn: day(),
    /** How often its customer has opened it, and when they did for the last time. */
    openings: integer().notNull().default(0),
    openedAt: instant(),
    introduction: text().notNull().default(""),
    notes: text().notNull().default(""),
    staffNotes: text().notNull().default(""),
    /** In which steps the work is done. */
    steps: json(Schema.Array(QuoteStep)).notNull().default([]),
    /** When it was sent for the last time, and by whom. */
    sentAt: instant(),
    senderId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** Since when the customer waits for an answer to what they have written. */
    askedAt: instant(),
    /** What staff wrote down when they accepted it for the customer. */
    told: json(ToldAcceptance),
    /** Why staff have closed it or put it on hold. */
    closedFor: text().notNull().default(""),
    /** When staff have changed it for the last time. */
    writtenAt: instant()
      .notNull()
      .default(sql`now()`),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index("quotes_searchable").using("gin", sql`${searchable.quote(t)} gin_trgm_ops`),
    unique().on(t.number),
    index().on(t.customerId),
    index().on(t.invoiceId),
    index().on(t.depositInvoiceId),
    index()
      .on(t.askedAt)
      .where(sql`${t.askedAt} is not null`),
    check("quotes_invoice", sql`(${t.invoiceId} is not null) = (${t.stage} = 'accepted')`),
    check("quotes_told", sql`${t.told} is null or ${t.stage} = 'accepted'`),
    check("quotes_closed", sql`${t.closedFor} = '' or ${t.stage} in ('on_hold', 'lost', 'withdrawn')`),
    check("quotes_reminder", sql`(${t.remindDays} is null) = (${t.remindTimes} is null)`),
    check("quotes_remind_days", sql`${t.remindDays} between 0 and 3650`),
    check("quotes_remind_times", sql`${t.remindTimes} between 1 and 5`),
    check("quotes_deposit", sql`(${t.depositShare} is null) = (${t.restAfter} is null)`),
    check("quotes_deposit_share", sql`${t.depositShare} between 1 and 99999`),
    check("quotes_rest_after", sql`${t.restAfter} > 0`),
    check("quotes_openings", sql`(${t.openings} > 0) = (${t.openedAt} is not null)`),
    check(
      "quotes_deposit_invoice",
      sql`(${t.depositInvoiceId} is not null) = (${t.stage} = 'accepted' and ${t.depositShare} is not null)`,
    ),
    check(
      "quotes_recipient",
      sql`(${t.customerId} is null) = (${t.prospect} is not null) and (${t.customerId} is null) = (${t.currency} is not null)`,
    ),
  ],
);

export const quoteItems = snakeCase.table(
  "quote_items",
  {
    id: id<QuoteItemId>(),
    quoteId: uuid()
      .$type<QuoteId>()
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    description: text().notNull(),
    details: text().notNull().default(""),
    quantity: integer().notNull(),
    unitPrice: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    discount: bigint({ mode: "number" }).$type<Rate>().notNull(),
    taxable: boolean().notNull(),
    /** What it is taxed as, if not as everything else. */
    taxClassId: uuid()
      .$type<TaxClassId>()
      .references(() => taxClasses.id),
    /** Whether it is what the change of a service costs that the quote offers. */
    isChange: boolean().notNull().default(false),
    /** What it sells, and for which domain. Without a product it is only billed. */
    productId: uuid()
      .$type<ProductId>()
      .references((): AnyPgColumn => products.id, { onDelete: "set null" }),
    cycle: cycle(),
    domain: text().$type<HostName>(),
  },
  (t) => [
    index().on(t.quoteId),
    uniqueIndex("quote_items_change")
      .on(t.quoteId)
      .where(sql`${t.isChange}`),
    index().on(t.productId),
    check("quote_items_quantity", sql`${t.quantity} > 0`),
    check("quote_items_cycle", sql`${t.productId} is null or ${t.cycle} is not null`),
    check("quote_items_order", sql`${t.productId} is null or not ${t.isChange}`),
    check("quote_items_discount", sql`${t.discount} between 0 and 100000`),
  ],
);

/** What a service becomes once the quote is accepted and paid, and what it was when the quote was written. */
export const quoteChanges = snakeCase.table(
  "quote_changes",
  {
    quoteId: uuid()
      .$type<QuoteId>()
      .primaryKey()
      .references(() => quotes.id, { onDelete: "cascade" }),
    /** Without one it is gone, and nobody can accept the quote any more. */
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    ...exchange(),
    /** The day on which the service was due next. With its renewal the price is another one. */
    previousDue: day(),
    /** What plugins have decided about its price. */
    decided: json(Schema.Array(Decided)).notNull().default([]),
  },
  (t) => [index().on(t.serviceId)],
);

/** What a customer orders with a quote that they have made of their cart. It is gone as soon as it is ordered. */
export const quoteOrders = snakeCase.table("quote_orders", {
  quoteId: uuid()
    .$type<QuoteId>()
    .primaryKey()
    .references(() => quotes.id, { onDelete: "cascade" }),
  /** The order with its prices. It is sealed, as passwords of servers and codes for transfers can be in it. */
  held: sealed("order").notNull(),
  /** The domains that it registers, which somebody else can take until then. */
  registers: json(Schema.Array(HostName)).notNull(),
});

/** What a customer and staff write to each other about a quote. */
export const quoteMessages = snakeCase.table(
  "quote_messages",
  {
    id: id<QuoteMessageId>(),
    quoteId: uuid()
      .$type<QuoteId>()
      .notNull()
      .references(() => quotes.id, { onDelete: "cascade" }),
    /** Whether the operator says it, and not the customer. */
    isStaff: boolean().notNull(),
    adminId: uuid()
      .$type<AdminId>()
      .references(() => admins.id, { onDelete: "set null" }),
    /** Whom the customer has let in, if it was one of them. */
    contactId: uuid()
      .$type<ContactId>()
      .references(() => contacts.id, { onDelete: "set null" }),
    wish: json(QuoteWish),
    message: text().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.quoteId, t.id)],
);

/** A file that came with such a message. It lies where the files of tickets lie. */
export const quoteFiles = snakeCase.table(
  "quote_files",
  {
    id: id<QuoteFileId>(),
    messageId: uuid()
      .$type<QuoteMessageId>()
      .notNull()
      .references(() => quoteMessages.id, { onDelete: "cascade" }),
    /** What the sender called it. */
    name: text().notNull(),
    size: bigint({ mode: "number" }).notNull(),
    /** A random name, by which its store knows it. */
    storedAs: text().notNull(),
    storeId: storeOf(),
    /** What the scanner says of it. */
    scan: json(Scan).notNull(),
  },
  (t) => [
    index().on(t.messageId),
    unique().on(t.storedAs),
    index().on(t.storeId),
    index().on(t.storedAs).where(isClosed(t.scan)),
  ],
);

/**
 * A customer who earns commission on referrals. The balance is what has
 * matured less what was paid out; it is never stored.
 */
export const affiliates = snakeCase.table(
  "affiliates",
  {
    id: id<AffiliateId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    code: text().notNull(),
    /** What they have said to get invoices about their commission, or nothing if they get none. */
    billing: json(SelfBilling),
    /** What they got for joining, in the currency of their account. */
    gift: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** What another system still owed them when they came from there, in the currency of their account. */
    carried: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** Whether they can have it sent to a bank account, or nothing if that is as for all others. */
    toBank: boolean(),
    /** Since when staff have stopped them, if they have. */
    stoppedOn: day(),
    /** The last day of the month about which they were told what it brought. */
    toldUntil: day(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique("affiliates_one_per_customer").on(t.customerId),
    unique("affiliates_code_taken").on(t.code),
    check("affiliates_gift", sql`${t.gift} >= 0`),
    check("affiliates_carried", sql`${t.carried} >= 0`),
  ],
);

/** What an affiliate earns from a day on, until the next such day. Before the first one, it is what all others earn. */
export const affiliateTerms = snakeCase.table(
  "affiliate_terms",
  {
    affiliateId: uuid()
      .$type<AffiliateId>()
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    startsOn: day().notNull(),
    /** What was agreed with them, or nothing if they earn what all others do. */
    commission: json(Charge),
    /** Whether it was agreed that renewals earn commission too. */
    recurring: boolean().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.affiliateId, t.startsOn] }),
    check("affiliate_terms_agreed", sql`${t.commission} is not null or not ${t.recurring}`),
  ],
);

/** A link of the operator that counts who follows it. */
export const trackingLinks = snakeCase.table(
  "tracking_links",
  {
    id: id<TrackingLinkId>(),
    name: text().notNull(),
    slug: text().$type<Slug>().notNull(),
    /** A page here by its path, or one anywhere on the web. */
    target: text().notNull(),
    promotionId: uuid()
      .$type<PromotionId>()
      .references(() => promotions.id, { onDelete: "set null" }),
    /** For how many days an order counts for it. */
    days: integer().notNull(),
    createdOn: day().notNull(),
  },
  (t) => [
    unique("tracking_links_slug_taken").on(t.slug),
    index().on(t.promotionId),
    check("tracking_links_days", sql`${t.days} between 1 and 365`),
  ],
);

/** How often an order has a bundle. A bundle that was ordered is not deleted. */
export const orderBundles = snakeCase.table(
  "order_bundles",
  {
    orderId: uuid()
      .$type<OrderId>()
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    bundleId: uuid()
      .$type<BundleId>()
      .notNull()
      .references(() => bundles.id),
    times: integer().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.bundleId] }),
    index().on(t.bundleId),
    check("order_bundles_times", sql`${t.times} > 0`),
  ],
);

/** How many followed a link on a day, and how many of all who did have begun a cart then. */
export const trackingLinkDays = snakeCase.table(
  "tracking_link_days",
  {
    linkId: uuid()
      .$type<TrackingLinkId>()
      .notNull()
      .references(() => trackingLinks.id, { onDelete: "cascade" }),
    day: day().notNull(),
    visitors: integer().notNull().default(0),
    carts: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.linkId, t.day] }),
    check("tracking_link_days_counted", sql`${t.visitors} >= 0 and ${t.carts} >= 0 and ${t.visitors} + ${t.carts} > 0`),
  ],
);

/** How many followed the link of an affiliate in a month. */
export const affiliateVisits = snakeCase.table(
  "affiliate_visits",
  {
    affiliateId: uuid()
      .$type<AffiliateId>()
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** The first day of the month. */
    month: day().notNull(),
    visitors: bigint({ mode: "number" }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.affiliateId, t.month] }),
    check("affiliate_visits_month", sql`extract(day from ${t.month}) = 1 and ${t.visitors} > 0`),
  ],
);

/** A service bought through an affiliate. */
export const referrals = snakeCase.table(
  "referrals",
  {
    id: id<ReferralId>(),
    affiliateId: uuid()
      .$type<AffiliateId>()
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    /** What was bought. It is forgotten with the account of its customer, and what the affiliate earned stays. */
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "set null" }),
    domainId: uuid()
      .$type<DomainId>()
      .references(() => domains.id, { onDelete: "set null" }),
    /** Whether its first payment was made in another system, so that all that are made here are for renewals. */
    renews: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique().on(t.serviceId),
    unique().on(t.domainId),
    index().on(t.affiliateId),
    check("referrals_one", sql`num_nonnulls(${t.serviceId}, ${t.domainId}) <= 1`),
  ],
);

/**
 * What an affiliate earned with an invoice for a referral. The database works
 * out the amount: the share that is left of what was billed when it was
 * earned, and nothing while the invoice is not paid.
 */
export const commissions = snakeCase.table(
  "commissions",
  {
    id: id<CommissionId>(),
    affiliateId: uuid()
      .$type<AffiliateId>()
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    referralId: uuid()
      .$type<ReferralId>()
      .notNull()
      .references(() => referrals.id, { onDelete: "cascade" }),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .notNull()
      .references(() => invoices.id),
    /** What it was at first. */
    earned: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** What was billed for what was brought then, in the currency of its customer. One that is fixed depends on none. */
    price: bigint({ mode: "number" }).$type<Amount.Amount>(),
    /** The share of that price that it is. */
    rate: integer().$type<Rate>(),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull().default(Amount.zero),
    /** The day from which it can be paid out, or none while the payment of the invoice is taken back. */
    maturesOn: day(),
    /** Staff have taken it back, whatever was paid. */
    reversed: boolean().notNull().default(false),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    unique().on(t.referralId, t.invoiceId),
    index().on(t.affiliateId),
    index().on(t.invoiceId),
    check("commissions_amount", sql`${t.earned} > 0 and ${t.amount} between 0 and ${t.earned}`),
    check("commissions_price", sql`${t.price} > 0 and (${t.rate} is null or ${t.price} is not null)`),
  ],
);

/** Commission that the affiliate got. Nothing of it ever changes, as it is in the books. */
export const payouts = snakeCase.table(
  "payouts",
  {
    id: id<PayoutId>(),
    affiliateId: uuid()
      .$type<AffiliateId>()
      .notNull()
      .references(() => affiliates.id, { onDelete: "cascade" }),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** Under which name staff have paid it by themselves. Without one it became credit. */
    reference: text(),
    paidOn: day().notNull(),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [index().on(t.affiliateId), check("payouts_amount", sql`${t.amount} > 0`)],
);

/**
 * The invoice about commission that the operator writes in the place of the affiliate who supplies it. The taxes on it
 * come on top of what was paid out. Nothing on it ever changes.
 */
export const selfBillings = snakeCase.table(
  "self_billings",
  {
    payoutId: uuid()
      .$type<PayoutId>()
      .primaryKey()
      .references(() => payouts.id, { onDelete: "cascade" }),
    number: text().notNull(),
    issuedOn: day().notNull(),
    /** The first and the last day on which the commission was earned that it is about. */
    startsOn: day().notNull(),
    endsOn: day().notNull(),
    language: text().$type<Language>().notNull(),
    /** The affiliate. */
    supplier: json(Party).notNull(),
    /** The operator. */
    recipient: json(Party).notNull(),
    charges: json(Schema.Array(Tax.Charge)).notNull(),
    /** Whether the operator owes the tax, as the affiliate is a company in another country. */
    reverseCharge: boolean().notNull(),
    /** What it says as EN 16931 describes it, for an affiliate who receives e-invoices. */
    electronic: json(Description),
  },
  (t) => [
    unique("self_billings_number_taken").on(t.number),
    check("self_billings_days", sql`${t.startsOn} <= ${t.endsOn}`),
    check("self_billings_charges", sql`taxes_of(${t.charges}) >= 0`),
    check("self_billings_reversed", sql`not ${t.reverseCharge} or taxes_of(${t.charges}) = 0`),
  ],
);

/**
 * Credit that goes back to what an invoice was paid with, as its customer wants. A credit entry holds it from the
 * moment on which they say so, and gets its invoice once the refund is booked. The payment provider is asked outside of
 * the operation.
 */
export const creditRefunds = snakeCase.table(
  "credit_refunds",
  {
    entryId: uuid()
      .$type<CreditEntryId>()
      .primaryKey()
      .references(() => creditEntries.id, { onDelete: "cascade" }),
    paymentId: uuid()
      .$type<TransactionId>()
      .notNull()
      .references(() => transactions.id, { onDelete: "cascade" }),
    /** What became of it. Nothing as long as the provider has not told. */
    outcome: text({ enum: CreditRefundOutcome.literals }),
  },
  (t) => [index().on(t.paymentId)],
);

/**
 * Money that a customer wants to have on a bank account. What it takes from
 * their credit is gone from there at once, and what it takes from their
 * commission cannot be paid out again as long as it waits.
 */
export const payoutRequests = snakeCase.table(
  "payout_requests",
  {
    id: id<PayoutRequestId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    source: text({ enum: PayoutSource.literals }).notNull(),
    amount: bigint({ mode: "number" }).$type<Amount.Amount>().notNull(),
    /** Where it was to go when it was asked for, whatever the customer says afterwards. */
    account: json(PayoutAccount).notNull(),
    /** What became of it, and when. */
    outcome: text({ enum: PayoutOutcome.literals }),
    closedAt: instant(),
    /** Under which it was paid, or why it was declined. */
    note: text().notNull().default(""),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId),
    index("payout_requests_waiting")
      .on(t.id)
      .where(sql`${t.outcome} is null`),
    check("payout_requests_amount", sql`${t.amount} > 0`),
    check("payout_requests_closed", sql`(${t.outcome} is null) = (${t.closedAt} is null)`),
  ],
);

/** What a plugin has decided in place of wsctl. It stays when the plugin is gone, and goes with what it was about. */
export const decisions = snakeCase.table(
  "decisions",
  {
    id: id<DecisionId>(),
    customerId: uuid()
      .$type<CustomerId>()
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    orderId: uuid()
      .$type<OrderId>()
      .references(() => orders.id, { onDelete: "cascade" }),
    invoiceId: uuid()
      .$type<InvoiceId>()
      .references(() => invoices.id, { onDelete: "cascade" }),
    serviceId: uuid()
      .$type<ServiceId>()
      .references(() => services.id, { onDelete: "cascade" }),
    domainId: uuid()
      .$type<DomainId>()
      .references(() => domains.id, { onDelete: "cascade" }),
    /** The module that has made it. */
    by: text().$type<ModuleName>().notNull(),
    reason: json(TranslatedBody).notNull(),
    decision: json(Decision).notNull(),
    /** What its amounts are in. */
    currency: text()
      .$type<CurrencyCode>()
      .notNull()
      .references(() => currencies.code),
    createdAt: instant()
      .notNull()
      .default(sql`now()`),
  },
  (t) => [
    index().on(t.customerId),
    index().on(t.orderId),
    index().on(t.invoiceId),
    index().on(t.serviceId),
    index().on(t.domainId),
    index().on(t.createdAt),
    check("decisions_about", sql`num_nonnulls(${t.orderId}, ${t.invoiceId}, ${t.serviceId}, ${t.domainId}) > 0`),
  ],
);
