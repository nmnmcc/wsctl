import { Schema } from "effect";

/** What wsctl does by itself, later and outside of transactions, and how it fails. */
import { Brought } from "./Affiliates.ts";
import { CalendarDate } from "./CalendarDate.ts";
import {
  ActivityId,
  AdminId,
  ApplicationId,
  ArrivalId,
  ContactId,
  ContractRefundId,
  CreditEntryId,
  CustomerId,
  DailyRunId,
  DeliveryId,
  DispatchId,
  HookDeliveryId,
  DomainId,
  InvoiceId,
  MailAccountId,
  MailId,
  NetworkIssueId,
  OrderId,
  PayMethodId,
  ProductId,
  PushBrowserId,
  QuoteId,
  RenewalForOtherId,
  ServerId,
  ServiceId,
  SiteCertificateId,
  SettingsPlanId,
  SubmissionId,
  TaxRecordId,
  TrialId,
  UserId,
} from "./Ids.ts";
import { Language } from "./Language.ts";
import type { Matter } from "./Matter.ts";
import { Message, NetworkMessage } from "./Message.ts";
import { AuthorityName, GatewayName, Listener, ModuleName, RegistrarName } from "./Modules.ts";
import { MoneyMoved } from "./MoneyMoved.ts";
import { Person } from "./Person.ts";
import { ProductPart } from "./Products.ts";
import { Departure, Heirs } from "./Staff.ts";
import { FileKind } from "./StoredFile.ts";
import { CountryCode, Email, HostName, Line, ZoneName } from "./Text.ts";
import { StaffNotice } from "./Vocabulary.ts";

/**
 * What is done to the account of a service, and why. The reason is looked at
 * again when the work begins: who has paid meanwhile, for example, is not
 * suspended.
 */
export const ServiceJob = Schema.Literals([
  "create",
  "change",
  "suspendOverdue",
  "unsuspendPaid",
  "terminateOverdue",
  "terminateRequested",
  "terminateWithdrawn",
  "terminateOnDay",
  "deleteKept",
  "suspendWithParent",
  "unsuspendWithParent",
  "terminateWithParent",
  "suspendLimit",
  "unsuspendLimit",
  "unsuspendOnDay",
  "alignStatus",
  "markAccount",
  "rekey",
  "changeUser",
  "links",
  "paidUntil",
  "agreedMail",
]);
export type ServiceJob = typeof ServiceJob.Type;

/** What is done to a domain at its registrar. All but the first four bring that in line with what is recorded here. */
export const DomainJob = Schema.Literals([
  "register",
  "transfer",
  "renew",
  "sync",
  "nameservers",
  "contacts",
  "lock",
  "idProtection",
  "forwards",
  "agreedForwards",
  "leads",
]);
export type DomainJob = typeof DomainJob.Type;

/** What somebody has to do about a domain if no registrar does it. */
export const HandWork = DomainJob.pick(["register", "transfer", "renew"]);
export type HandWork = typeof HandWork.Type;
export const isHandWork = Schema.is(HandWork);

/** What wsctl leaves to the staff about a domain: what no registrar does, or to give it back once a customer has withdrawn. */
export const DomainLeft = Schema.Literals([...HandWork.literals, "giveBack"]);
export type DomainLeft = typeof DomainLeft.Type;
/** What it leaves to them about a service without a panel. One that is not set up waits for them by itself. */
export const ServiceLeft = Schema.Literals(["suspend", "unsuspend", "terminate", "change"]);
export const LeftWork = Schema.Literals([...DomainLeft.literals, ...ServiceLeft.literals]);
export type LeftWork = typeof LeftWork.Type;
/** The same with what it is about, which each of the staff reads in their language. */
export const LeftTitle = Schema.Union([
  Schema.Struct({ work: DomainLeft, domain: HostName }),
  Schema.Struct({ work: ServiceLeft, service: Line }),
]);

/** Somebody of an account: its owner, or one of its contacts. */
export const Addressee = Schema.TaggedUnion({ Owner: {}, Contact: { id: ContactId } });
export type Addressee = typeof Addressee.Type;

/** Who gets a message: a customer and the contacts who asked for copies, one person alone, or the addresses given. */
export const Recipient = Schema.TaggedUnion({
  Customer: { id: CustomerId },
  /** The customer alone, for what is not for the contacts who get copies. */
  Owner: { customerId: CustomerId },
  /** Those of an account to whom staff write, whatever they get otherwise. */
  Chosen: { customerId: CustomerId, to: Schema.NonEmptyArray(Addressee) },
  /** Whoever of an account has a mail of the log once more, if they may read what it tells. */
  Again: { customerId: CustomerId, to: Addressee, language: Language },
  /** The customer who has a domain, and whoever it is registered for, if that is somebody else. */
  Registrant: { customerId: CustomerId, domainId: DomainId },
  /** For what nobody else may see, such as a link that sets a new password. */
  Person: { person: Person },
  /** Someone at an address with which they do not sign in any more, or not yet. */
  PersonAt: { person: Person, address: Email },
  /** Someone who wants an account, or something that is sold out, and is nobody here yet. */
  Newcomer: {
    email: Email,
    language: Language,
    /** Those of the browser in which they have just asked for the mail. */
    region: Schema.optionalKey(Schema.NullOr(CountryCode)),
    timeZone: Schema.optionalKey(Schema.NullOr(ZoneName)),
  },
  /** Someone who is invited into an account. */
  Contact: { id: ContactId },
  Addresses: { customerId: Schema.NullOr(CustomerId), to: Schema.Array(Email) },
  /** Whoever a customer names to pay for them, who is nobody here. */
  Payer: { customerId: CustomerId, to: Email, language: Language },
  /** Whoever a quote is for, without being a customer. */
  Prospect: { quoteId: QuoteId },
  /** Those of the staff who get some reports, as long as they may see them. */
  Subscribers: { dispatchId: DispatchId },
  /** Others who get them, as long as whoever has said so may see them. */
  Outsiders: { dispatchId: DispatchId },
  /** Somebody without an account who follows the network, or is asked whether they want to. */
  Follower: { email: Email },
  /** An administrator, as far as they want to be told of such things. */
  Colleague: { id: AdminId, notice: StaffNotice },
  /** Every administrator who wants to be told of such things. */
  Staff: {
    notice: StaffNotice,
    /** Others who are told in any case. */
    also: Schema.optionalKey(Schema.Array(AdminId)),
  },
});
export type Recipient = typeof Recipient.Type;

/** The IDs of the records and the addresses that a job names. They stand beside it, as the job itself is sealed. */
export const Names = Schema.Array(Schema.String);
export type Names = typeof Names.Type;

export const Job = Schema.TaggedUnion({
  Provision: { serviceId: ServiceId, work: ServiceJob },
  Registrar: { domainId: DomainId, work: DomainJob },
  /** Pays an invoice with the payment method kept for it. */
  /** Some payment methods may have been declined for it today. */
  Charge: { invoiceId: InvoiceId, declined: Schema.Array(PayMethodId) },
  /** Books money that has moved, of which a provider told at a time and which could not be booked then. */
  Book: { gateway: GatewayName, event: MoneyMoved, toldAt: Schema.DateTimeUtcFromString },
  /**
   * Has a processor say how a payment method is known that it has kept for another system, and keeps that here. It was
   * noted by what it is called there, and comes as the first, the second or a later one of its customer.
   */
  Adopt: {
    customerId: CustomerId,
    payMethodId: PayMethodId,
    gateway: GatewayName,
    names: Schema.Uint8ArrayFromBase64Url.pipe(Schema.brand("payment")),
    position: Schema.Int,
  },
  /** Has a processor forget a payment method that is no longer kept here. */
  Forget: { gateway: GatewayName, token: Schema.Uint8ArrayFromBase64Url.pipe(Schema.brand("payment")) },
  /** By its ID a repeated attempt knows who has got the mail already. */
  Mail: { id: MailId, recipient: Recipient, message: Message },
  /** Sends what happened to where a hook leads. */
  Tell: { deliveryId: HookDeliveryId },
  /** Tells an application whose sign-ins have ended here. */
  TellApplication: { applicationId: ApplicationId },
  /** Tells a plugin of an activity that it listens for, or its connector, and whom that concerns. Both can have one name. */
  Hear: {
    listener: Listener,
    event: Schema.String,
    activityId: ActivityId,
    customerId: Schema.NullOr(CustomerId),
  },
  /** Asks an authority about a number that a customer has entered. */
  TaxId: { customerId: CustomerId, number: Schema.String },
  /** Asks an authority about all numbers for which it has no answer, or an old one. */
  TaxIds: { authority: AuthorityName },
  /** Asks for the published tax rates, and has the rules follow them. */
  TaxRates: {},
  /** Asks a registrar what extensions cost, and has the prices follow that are made by a rule of its own accord. */
  Costs: { registrar: RegistrarName },
  /** Hands an e-invoice to the access point to Peppol, or asks it what has become of one. */
  Deliver: { deliveryId: DeliveryId, invoiceId: InvoiceId },
  /** Takes in what has arrived in a mailbox. */
  Mailbox: { accountId: MailAccountId },
  /** Takes in one mail that could not be taken in together with the others. */
  File: { accountId: MailAccountId, validity: Schema.BigIntFromString, uid: Schema.Int },
  /** Asks the panel of a server what each of its services uses. */
  Usage: { serverId: ServerId },
  /** Compares the accounts of a server with the services here. */
  Compare: { serverId: ServerId },
  /** Deletes the account of a trial of a product. */
  EndTrial: { trialId: TrialId },
  /** Shows customers parts of a product as they were when their time came, for whoever wanted that. */
  Publish: {
    productId: ProductId,
    parts: Schema.UniqueArray(ProductPart),
    dueAt: Schema.DateTimeUtc,
    adminId: Schema.NullOr(AdminId),
  },
  /** Has rules of the operator hold whose time has come, for whoever wanted that. */
  PublishRules: { planId: SettingsPlanId },
  /** Shuts a colleague out whose time has come, by the word of another. */
  Leave: {
    leaverId: AdminId,
    ...Departure.fields,
    byId: Schema.NullOr(AdminId),
    /** Whether that word counts no more, as whoever gave it was signed out everywhere since. Staff see then that nothing came of it. */
    isTakenBack: Schema.Boolean,
  },
  /** Takes the second steps of somebody away who has lost them, a day after one of the staff has seen to that. */
  EndSecondSteps: {
    userId: UserId,
    byId: Schema.NullOr(AdminId),
    /** The same as of a colleague who is to leave. */
    isTakenBack: Schema.Boolean,
  },
  /** Puts the files of reports and exports that go out on the server for them, with the time counted from a day. */
  DeliverReports: { dispatchId: DispatchId, day: CalendarDate },
  /** Gives the work of a colleague who has left to others, by the word of another. */
  HandOver: { leaverId: AdminId, heirs: Heirs, byId: Schema.NullOr(AdminId) },
  /** Gives a customer the credit that is theirs for trouble with a server. */
  Compensate: { issueId: NetworkIssueId, customerId: CustomerId },
  /** Pays a customer back who has withdrawn from a contract. */
  Reimburse: { refundId: ContractRefundId, invoiceId: InvoiceId },
  /** Has credit go back to what an invoice was paid with, as its customer wants. */
  RefundCredit: { entryId: CreditEntryId, invoiceId: InvoiceId },
  /** Asks a service that looks for fraud about an order. */
  Assess: { orderId: OrderId },
  /** Gives an affiliate the commission about which a plugin could not decide when the invoice was paid. */
  Earn: { invoiceId: InvoiceId, brought: Brought },
  /** Has a program for accounting get a document of an invoice. */
  Submit: { submissionId: SubmissionId, invoiceId: InvoiceId },
  /** Tells a service for sales taxes of a document of an invoice. */
  RecordTax: { taxRecordId: TaxRecordId, invoiceId: InvoiceId },
  /** Tells a national system for invoices of all documents that wait for it, and asks about those that it works on. */
  Clear: { system: ModuleName },
  /** Asks an access point or a national system what suppliers have sent to the operator. */
  LookIntoInbox: { source: ModuleName },
  /** Takes in one document that a supplier has sent. */
  TakeIn: { arrivalId: ArrivalId },
  /** Does the next thing about a certificate that was bought for a service. */
  Certify: { certificateId: SiteCertificateId, serviceId: ServiceId },
  /** Renews a domain for whoever has it, as somebody else has paid an invoice for that. */
  RenewForOther: { renewalId: RenewalForOtherId, invoiceId: InvoiceId },
  /** Has a browser show what is new about the network. */
  Push: { browserId: PushBrowserId, message: NetworkMessage },
  Daily: { runId: DailyRunId },
  /** Looks at where some names lead, and at the certificates of their websites. */
  Look: { names: Schema.Array(HostName).check(Schema.isMaxLength(50)) },
  /** Asks whether some names are free that customers want, and tells them of those that are. */
  WatchedNames: { names: Schema.Array(HostName).check(Schema.isMaxLength(50)) },
  /** Moves the files of a kind that do not lie where such files go. */
  Move: { kind: FileKind },
  /** Makes a copy of everything. */
  Backup: {},
  /** Removes the copies that are older than they are to be kept. */
  Prune: {},
});
export type Job = typeof Job.Type;

/** Every kind of work, by the name under which people read about it. */
export const Task = Schema.Literals([
  ...ServiceJob.literals,
  ...DomainJob.literals,
  "charge",
  "book",
  "adopt",
  "forget",
  "mail",
  "tell",
  "tellApplication",
  "hear",
  "taxId",
  "taxIds",
  "taxRates",
  "costs",
  "deliver",
  "mailbox",
  "file",
  "usage",
  "compare",
  "endTrial",
  "publish",
  "publishRules",
  "leave",
  "endSecondSteps",
  "deliverReports",
  "handOver",
  "compensate",
  "reimburse",
  "assess",
  "earn",
  "submit",
  "recordTax",
  "clear",
  "lookIntoInbox",
  "takeIn",
  "certify",
  "renewForOther",
  "push",
  "daily",
  "look",
  "watchedNames",
  "move",
  "backup",
  "prune",
]);
export type Task = typeof Task.Type;

/** Whether it gets something for a customer that was not there before. */
export const isBeginning = Schema.is(Task.pick(["create", "register", "transfer"]));

/** Whether it deletes the account of a service. */
export const isDeletion = Schema.is(
  Task.pick([
    "terminateOverdue",
    "terminateRequested",
    "terminateWithdrawn",
    "terminateOnDay",
    "terminateWithParent",
    "deleteKept",
  ]),
);

export const taskOf = Job.match({
  Provision: ({ work }): Task => work,
  Registrar: ({ work }): Task => work,
  Charge: (): Task => "charge",
  Book: (): Task => "book",
  Adopt: (): Task => "adopt",
  Forget: (): Task => "forget",
  Mail: (): Task => "mail",
  Tell: (): Task => "tell",
  TellApplication: (): Task => "tellApplication",
  Hear: (): Task => "hear",
  TaxId: (): Task => "taxId",
  TaxIds: (): Task => "taxIds",
  TaxRates: (): Task => "taxRates",
  Costs: (): Task => "costs",
  Deliver: (): Task => "deliver",
  Mailbox: (): Task => "mailbox",
  File: (): Task => "file",
  Usage: (): Task => "usage",
  Compare: (): Task => "compare",
  EndTrial: (): Task => "endTrial",
  Publish: (): Task => "publish",
  PublishRules: (): Task => "publishRules",
  Leave: (): Task => "leave",
  EndSecondSteps: (): Task => "endSecondSteps",
  DeliverReports: (): Task => "deliverReports",
  HandOver: (): Task => "handOver",
  Compensate: (): Task => "compensate",
  Reimburse: (): Task => "reimburse",
  RefundCredit: (): Task => "reimburse",
  Assess: (): Task => "assess",
  Earn: (): Task => "earn",
  Submit: (): Task => "submit",
  RecordTax: (): Task => "recordTax",
  Clear: (): Task => "clear",
  LookIntoInbox: (): Task => "lookIntoInbox",
  TakeIn: (): Task => "takeIn",
  Certify: (): Task => "certify",
  RenewForOther: (): Task => "renewForOther",
  Push: (): Task => "push",
  Daily: (): Task => "daily",
  Look: (): Task => "look",
  WatchedNames: (): Task => "watchedNames",
  Move: (): Task => "move",
  Backup: (): Task => "backup",
  Prune: (): Task => "prune",
});

/** The record that a job is about, if it is about one. */
export const matterOf = Job.match({
  Provision: ({ serviceId: id }): Matter => ({ _tag: "Service", id }),
  Registrar: ({ domainId: id }): Matter => ({ _tag: "Domain", id }),
  Charge: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  // What was paid may be several invoices, or one that is not there.
  Book: () => null,
  Adopt: ({ customerId: id }): Matter => ({ _tag: "Customer", id }),
  Forget: () => null,
  Deliver: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  Mail: ({ recipient }): Matter | null =>
    recipient._tag === "Customer" ? { _tag: "Customer", id: recipient.id } : null,
  // The hook is named, and its page has the attempts.
  Tell: () => null,
  TellApplication: () => null,
  Hear: ({ customerId: id }): Matter | null => (id === null ? null : { _tag: "Customer", id }),
  TaxId: ({ customerId: id }): Matter => ({ _tag: "Customer", id }),
  TaxIds: () => null,
  TaxRates: () => null,
  Costs: () => null,
  Look: () => null,
  WatchedNames: () => null,
  Mailbox: ({ accountId: id }): Matter => ({ _tag: "MailAccount", id }),
  File: ({ accountId: id }): Matter => ({ _tag: "MailAccount", id }),
  Usage: ({ serverId: id }): Matter => ({ _tag: "Server", id }),
  Compare: ({ serverId: id }): Matter => ({ _tag: "Server", id }),
  EndTrial: () => null,
  Publish: () => null,
  PublishRules: () => null,
  Leave: () => null,
  EndSecondSteps: () => null,
  DeliverReports: () => null,
  HandOver: () => null,
  Compensate: ({ customerId: id }): Matter => ({ _tag: "Customer", id }),
  Reimburse: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  RefundCredit: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  Assess: ({ orderId: id }): Matter => ({ _tag: "Order", id }),
  Earn: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  Submit: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  RecordTax: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  Certify: ({ serviceId: id }): Matter => ({ _tag: "Service", id }),
  Clear: () => null,
  LookIntoInbox: () => null,
  TakeIn: () => null,
  // If it cannot be done, whoever has paid gets the money back.
  RenewForOther: ({ invoiceId: id }): Matter => ({ _tag: "Invoice", id }),
  Push: () => null,
  Daily: () => null,
  Move: () => null,
  Backup: () => null,
  Prune: () => null,
});
