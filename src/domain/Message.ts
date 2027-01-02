/**
 * The messages wsctl sends. Each names the records it is about, and its
 * template gets those and nothing else.
 */
import { Array, Effect, Record, type Redacted, Schema, Struct } from "effect";

import { Realm } from "./Access.ts";
import { CalendarDate } from "./CalendarDate.ts";
import { ServiceConditions } from "./Conditions.ts";
import { PermissionRequest, Permissions } from "./ContactRights.ts";
import { Recurring } from "./Cycle.ts";
import { Agreed } from "./Discount.ts";
import { DisputeOutcome } from "./Disputes.ts";
import { Rule } from "./Errors.ts";
import { RespiteKind } from "./Hold.ts";
import {
  ActivityId,
  AdminId,
  AffiliateId,
  ApiKeyId,
  CampaignId,
  CancelRequestId,
  CartId,
  ContractWithdrawalId,
  ClearanceId,
  ContactId,
  CorrectionId,
  CustomerFileId,
  CustomerId,
  DataRequestId,
  CustomerNoteId,
  DailyRunId,
  DeliveryId,
  DispatchId,
  DisputeId,
  DomainId,
  DownloadVersionId,
  EmailLogId,
  FailureId,
  ForwardConsentId,
  HookDeliveryId,
  InvoiceId,
  IssueUpdateId,
  JointPaymentId,
  MeterId,
  MethodLinkId,
  NetworkIssueId,
  OrderId,
  PassId,
  PayableId,
  PayMethodId,
  PayoutId,
  PriceChangeId,
  ProductId,
  ProjectId,
  ProjectMessageId,
  ProjectTaskId,
  QuoteId,
  QuoteMessageId,
  SavedViewId,
  ServerId,
  ServiceId,
  StockWaitId,
  SupplierInvoiceId,
  TaxIdCheckId,
  TemplateId,
  TicketFeeId,
  TicketId,
  TicketReplyId,
  TodoId,
  TransactionId,
  UpgradeId,
} from "./Ids.ts";
import { Language } from "./Language.ts";
import { matters } from "./Matter.ts";
import { Warning } from "./Metering.ts";
import { Money } from "./Money.ts";
import { AccountEnding } from "./Payouts.ts";
import { DeliveryState } from "./Peppol.ts";
import type { Permission } from "./Permission.ts";
import { Share } from "./Rate.ts";
import { Device } from "./Sessions.ts";
import { CertificateName } from "./SiteCertificates.ts";
import { Span } from "./Spans.ts";
import { Held } from "./StoredFile.ts";
import { Body, Email, HostName, Line } from "./Text.ts";
import { inEach, inSomeLanguage, MaybeLine } from "./Translated.ts";
import { Halt } from "./Trouble.ts";
import {
  ContactPermission,
  LockableField,
  type MailKind,
  QueueKind,
  QuoteStage,
  RefusedMail,
  ServerCheck,
  SignInChange,
  type StaffNotice,
} from "./Vocabulary.ts";

/** What someone writes to be sent. Variables in it are filled in for each reader. */
export const Draft = Schema.Struct({ subject: Line, body: Body });
export type Draft = typeof Draft.Type;

/** Drafts in any number of languages. A reader whose language is missing gets something else. */
export const Drafts = inEach(Draft);
export type Drafts = typeof Drafts.Type;

export const TranslatedDraft = Drafts.check(inSomeLanguage);

/** What staff write to customers of themselves: a notice of what concerns them, such as works on their server, news, or an offer. */
export const MailingKind = Schema.Literals(["notice", "news", "offer"]);
export type MailingKind = typeof MailingKind.Type;

/** Whether only those get it who want such mails, each with a link to end them. Customers choose once, for news and offers. */
export const needsConsent = (kind: MailingKind): boolean => kind !== "notice";

/** From whom a mail comes. What is null is as usual: the name of the company, and the address of the mail account. */
export const Sender = Schema.Struct({ name: Schema.NullOr(Line), address: Schema.NullOr(Email) });
export type Sender = typeof Sender.Type;

export const usualSender: Sender = { name: null, address: null };

/**
 * The language that readers get for whom there is no text in theirs. Without one, or without a text in it, they get that of
 * the operator, or else any that there is.
 */
export const Substitute = Schema.NullOr(Language).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null)));

/** What staff can choose to write about, to whoever has it. */
export const topics = Struct.pick(matters, ["Customer", "Service", "Domain", "Invoice", "Project"]);
export const Chosen = Schema.TaggedUnion(topics);
export type Chosen = typeof Chosen.Type;

/** What a mail that staff write is about. Its text can name the facts of that. A cart comes up by itself, as staff see none. */
export const About = Schema.TaggedUnion({ ...topics, Cart: { id: CartId } });
export type About = typeof About.Type;

export const Topic = Schema.Literals(Struct.keys(About.cases));
export type Topic = typeof Topic.Type;

/** It lets its reader in, so it is as secret as a password. */
const Link = Schema.RedactedFromValue(Schema.String);
const Code = Schema.RedactedFromValue(Schema.String);
const Returned = Schema.Struct({ invoiceId: InvoiceId, amount: Money, correctionId: Schema.NullOr(CorrectionId) });
export type Returned = typeof Returned.Type;
const Holdings = { services: Schema.Array(ServiceId), domains: Schema.Array(DomainId) };

/** What a service was called when it was given away, as whoever had it knew it. */
export const GivenService = Schema.Struct({
  product: MaybeLine,
  quantity: Schema.Int,
  domain: Schema.NullOr(HostName),
});

export const Message = Schema.TaggedUnion({
  Welcome: {},
  VerifyEmail: {
    link: Link,
    until: Schema.DateTimeUtc,
    /** The account that was made with the address just now, and whether a password was chosen for it. */
    opened: Schema.optionalKey(Schema.Struct({ account: Schema.String, hasPassword: Schema.Boolean })),
  },
  /** Somebody asked for it on the page for that, or staff did it for them. */
  ResetPassword: {
    link: Link,
    until: Schema.DateTimeUtc,
    from: Schema.NullOr(Schema.Struct({ device: Device, ip: Schema.String })),
  },
  /** They signed in. The browser that asked for the code needs it as well. */
  SignInCode: { code: Code, until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** They want to choose a new password. */
  PasswordCode: { code: Code, until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /**
   * They are signed in and want to change something for which they have to show again who they are. Whoever is asked for
   * the code by somebody else has to see that it approves something, and does not just sign somebody in.
   */
  ConfirmationCode: { code: Code, until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** They want an account, with which they show that the address is theirs. */
  AccountCode: { code: Code, until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** Staff have somebody on the phone who says that they are them, and says the code if that is so. */
  PhoneCode: { code: Code, until: Schema.DateTimeUtc },
  /** They asked for a code, but have switched off that they get in with one. */
  MailCodesOff: { device: Device, ip: Schema.String },
  /** The service with which alone they signed in is not offered any more, so they get in with a code by mail. */
  SignInServiceOff: { service: Schema.String },
  /** Somebody has tried too many wrong passwords for their address. */
  PasswordLocked: { until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** Somebody got past the first step of signing in as them, and has tried too many wrong codes for the second. */
  SecondStepLocked: { realm: Realm, until: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** Staff take the second step away, and with the link they keep it. */
  SecondStepsEnding: { until: Schema.DateTimeUtc, link: Link },
  /** Someone else made an account for them; the link lets them choose a password. */
  Invitation: { link: Link, until: Schema.DateTimeUtc },
  /** The owner of an account asks a contact to come in. */
  AccountInvitation: { contactId: ContactId, link: Link, until: Schema.DateTimeUtc },
  /** Staff have invited somebody into their account. */
  MemberInvited: { customerId: CustomerId, name: Schema.String, permissions: Schema.Array(ContactPermission) },
  /** Somebody whom they have invited into an account does not want to come. */
  InvitationDeclined: { customerId: CustomerId, name: Schema.String },
  /** Somebody whom they have invited came when the link did not work any more, and wants another one. */
  InvitationWanted: { customerId: CustomerId, name: Schema.String },
  /** A member of their account asks to do more there, and why. */
  PermissionsRequested: {
    customerId: CustomerId,
    contactId: ContactId,
    name: Schema.String,
    ...PermissionRequest.fields,
  },
  /** They may do in an account what they have asked for, until then or from now on. */
  PermissionsGranted: {
    customerId: CustomerId,
    permissions: Permissions,
    until: Schema.NullOr(Schema.DateTimeUtc),
  },
  /** They may not. */
  PermissionsDeclined: { customerId: CustomerId, permissions: Permissions },
  /** Goes to the address with which someone signed in before. */
  EmailChanged: { email: Schema.String },
  /** The same after they have changed it themselves. With the link it is taken back. */
  EmailReplaced: { email: Schema.String, until: Schema.DateTimeUtc, link: Link },
  /** Goes to the one whose sign-in was changed. */
  SignInChanged: { change: SignInChange },
  /** Somebody signed in with a browser that they have not used before. */
  NewSignIn: { realm: Realm, at: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** A key with which a program of the reader acts in an account ends soon. */
  KeyEnding: { customerId: CustomerId, keyId: ApiKeyId },
  /** Goes to where everything about an account was sent before. */
  AddressChanged: { email: Schema.String },
  /** Goes to both the former owner of an account and the new one. */
  OwnerChanged: { customerId: CustomerId },
  /** Goes to the owners of two accounts that have become one, which had this name and this address. */
  AccountsMerged: { customerId: CustomerId, other: Schema.String, email: Schema.String },
  /** Goes to the owner of an account that was one with another one for some days, which has this name and this address. */
  AccountsSplit: { customerId: CustomerId, other: Schema.String, email: Schema.String },
  /** Goes to a member who is to own the account from then on. */
  AccountOffered: { customerId: CustomerId, until: CalendarDate },
  /** A member does not want to own the account. */
  OfferDeclined: { customerId: CustomerId, name: Schema.String },
  /** Staff have said on which day the account closes. */
  AccountCloses: { customerId: CustomerId },
  /** It does not close after all. */
  AccountStays: { customerId: CustomerId },
  /** The account has closed: its owner wanted that, or its day has come. */
  AccountClosed: { customerId: CustomerId },
  /** Somebody has loaded what is kept about the account, which its owner has to know if it was not them. */
  DataLoaded: { customerId: CustomerId, at: Schema.DateTimeUtc },
  /** What the owner asked to be done with the data has arrived, and is answered by a day. */
  DataRequested: { dataRequestId: DataRequestId },
  /** It was taken back, which its owner has to know if it was not them. */
  DataRequestWithdrawn: { dataRequestId: DataRequestId },
  /** What staff tell somebody who wanted to know what is kept about them. */
  DataTold: { dataRequestId: DataRequestId },
  /** Nothing is erased now, and why. */
  ErasureDeclined: { dataRequestId: DataRequestId },
  /** The answer comes later than was said. */
  DataRequestPostponed: { dataRequestId: DataRequestId },
  /** The day on which everything is erased of a customer who asked for that, and whose account has closed. */
  ErasurePlanned: { customerId: CustomerId },
  /** Staff want the customer to sign a file. */
  SignatureWanted: { fileId: CustomerFileId },
  OrderConfirmation: { orderId: OrderId },
  /** With what staff have written about it, if anything. */
  OrderCancelled: {
    orderId: OrderId,
    message: Schema.String,
    /** What became of what was paid: how much goes back, and how much is credit now. Nothing, if nothing was given back. */
    back: Schema.NullOr(Schema.Struct({ refund: Money, credited: Money })),
  },
  /** A withdrawal from a contract was received. It says what was said and when, so that its customer can keep that. */
  ContractWithdrawn: { withdrawalId: ContractWithdrawalId },
  InvoiceCreated: {
    invoiceId: InvoiceId,
    /** The order that a mail confirms with the same. Whoever gets that one needs no other. */
    confirmed: Schema.optionalKey(OrderId),
  },
  InvoiceReminder: { invoiceId: InvoiceId },
  /** How many of these there are about the invoice, with this one. */
  InvoiceOverdue: { invoiceId: InvoiceId, notice: Schema.Int },
  /** The services of an unpaid invoice are suspended on another day than its customer was told, which was the one here. */
  SuspensionMoved: { invoiceId: InvoiceId, was: Schema.NullOr(CalendarDate) },
  /** Staff leave an unpaid invoice alone, and want its customer to know. */
  InvoiceHeld: { invoiceId: InvoiceId, respite: RespiteKind },
  /** With the last payment for it, if it was not paid from the credit alone. */
  InvoicePaid: { invoiceId: InvoiceId, transactionId: Schema.optionalKey(TransactionId) },
  /** A payment was begun that takes some days, such as a bank debit. */
  PaymentPending: { payableId: PayableId },
  PaymentFailed: { payableId: PayableId },
  /** An invoice is charged in some days, of which its customer wanted to be told. */
  ChargeAhead: { invoiceId: InvoiceId },
  /** An invoice was to be charged in a way of which nothing is kept. */
  ChargeImpossible: { payableId: PayableId },
  /** A kept card ends this month. */
  PayMethodEnding: { payMethodId: PayMethodId },
  /** The operator has left the payment provider that keeps these, and nothing else of the customer can be charged. */
  PayMethodWanted: { payMethods: Schema.NonEmptyArray(PayMethodId) },
  /** Staff remind of what a customer has not paid, in one mail. Without something to pay it with there is no link. */
  PaymentReminder: {
    invoices: Schema.NonEmptyArray(InvoiceId),
    payableId: Schema.NullOr(PayableId),
    isEnclosed: Schema.Boolean,
    /** The template of the operator's own whose words it has, if one was chosen. */
    templateId: Schema.NullOr(TemplateId),
  },
  /** Asks for the payment of several invoices at once. */
  PaymentRequested: { payableId: PayableId, isEnclosed: Schema.Boolean },
  /** Asks somebody to pay for a customer, with a link that lets them do nothing else. */
  PaymentShared: { linkId: JointPaymentId, link: Link, isEnclosed: Schema.Boolean },
  /** The receipt for somebody who has paid with such a link. */
  PaymentReceipt: { payableId: PayableId },
  /** Asks a customer for a payment method, with a link that lets whoever has it do nothing else. */
  MethodRequested: { linkId: MethodLinkId, link: Link },
  /** A payment went back, or became credit, with the credit note if there had to be one. */
  PaymentRefunded: { ...Returned.fields, refundId: TransactionId },
  PaymentCredited: Returned.fields,
  /** Staff have entered money that has arrived, or that was paid to the customer. */
  PaymentRecorded: { transactionId: TransactionId },
  PayoutRecorded: { transactionId: TransactionId },
  /** Staff gave credit, or took some of it if the amount is negative. */
  CreditChanged: { customerId: CustomerId, amount: Money, reason: Schema.String },
  CreditNoteIssued: { correctionId: CorrectionId },
  DebitNoteIssued: { correctionId: CorrectionId },
  ServiceWelcome: { serviceId: ServiceId },
  ServicePassword: { serviceId: ServiceId, until: Schema.DateTimeUtc, link: Link },
  /** Asks whoever reads the mails of an address whether mail of a customer may be forwarded to it. */
  ForwardRequested: { consentId: ForwardConsentId, link: Link },
  /** A customer lets whoever reads the mails of an address into the panel of a website for a while. */
  PassGiven: { passId: PassId, link: Link },
  /** What programs for mail have to be told, for whoever gets a new mailbox. */
  MailboxSettings: { serviceId: ServiceId, address: Schema.String },
  /** For anything but a debt. */
  ServiceSuspended: { serviceId: ServiceId },
  /** It runs again once what is owed for it is paid. */
  SuspendedUnpaid: { serviceId: ServiceId },
  ServiceUnsuspended: { serviceId: ServiceId },
  /** A service that is suspended is deleted with its data in some days if nobody pays for it until then. */
  DeletionAhead: { serviceId: ServiceId },
  /** Its account is at another server of its panel, with another address and maybe other name servers. */
  ServiceMoved: { serviceId: ServiceId },
  /** The files, databases and mailboxes of a website that has ended are deleted in some days. */
  ServiceDeletedSoon: { serviceId: ServiceId },
  /** It has another plan, another term or other options. */
  ServiceChanged: { serviceId: ServiceId },
  /** A change that was ordered is not made, as nobody had paid for it when the next period was billed. */
  ChangeDropped: { serviceId: ServiceId, upgradeId: UpgradeId },
  /** Some of what a customer has costs something else from a day on. */
  PricesChanged: { customerId: CustomerId, changeId: PriceChangeId },
  /** All that a customer has costs something else, as their group has another discount. */
  DiscountChanged: { customerId: CustomerId, before: Share, after: Share },
  /** Some services are billed in another cycle from the days on with which their next periods begin. */
  CyclesChanged: {
    customerId: CustomerId,
    before: Schema.NonEmptyArray(
      Schema.Struct({
        serviceId: ServiceId,
        cycle: Recurring,
        price: Agreed,
        /** Nothing is known of that before it is set up. */
        begins: Schema.NullOr(CalendarDate),
      }),
    ),
    cycle: Recurring,
  },
  /** Most or all is used up of what a month includes. */
  UsageWarning: { meterId: MeterId, percent: Warning },
  /** The use of a month costs as much as the customer has set as its limit. */
  UsageLimitReached: { serviceId: ServiceId },
  CancellationReceived: { requestId: CancelRequestId },
  /** Staff have decided on the end, and nobody has asked for it. */
  ServiceEnding: { requestId: CancelRequestId },
  /** It goes on, although its customer has heard that it was to end. */
  ServiceKept: { serviceId: ServiceId },
  /** A service ends by itself soon, such as a trial. */
  LastDayAhead: { serviceId: ServiceId },
  /** The website of a service shows a certificate that ends soon, and that nobody has renewed. */
  CertificateEnding: { serviceId: ServiceId, validUntil: Schema.DateTimeUtcFromString },
  /** A certificate was bought, and it is not known yet for which names. */
  CertificateWanted: { serviceId: ServiceId },
  /** An authority wants to see that names are the customer's, and that is for them to show. */
  CertificateProof: { serviceId: ServiceId, names: Schema.Array(CertificateName) },
  /** It was issued. wsctl installs it at the website, or the customer where it is needed if there is none. */
  CertificateIssued: {
    serviceId: ServiceId,
    names: Schema.Array(CertificateName),
    website: Schema.NullOr(HostName),
  },
  CertificateRefused: { serviceId: ServiceId, names: Schema.Array(CertificateName) },
  ServiceEnded: { serviceId: ServiceId },
  /** Another customer has taken over what is named, and those who have it now hear of it too. */
  HoldingsGiven: { ...Holdings, named: Schema.Array(GivenService) },
  HoldingsTaken: Holdings,
  DomainRegistered: { domainId: DomainId },
  /** Its order is accepted, and only the code of the transfer is missing. */
  TransferCodeMissing: { domainId: DomainId },
  DomainTransferBegun: { domainId: DomainId },
  DomainTransferred: { domainId: DomainId },
  /** It did not come, for a reason in the words of the registrar. */
  DomainTransferFailed: { domainId: DomainId, reason: Schema.String },
  /** Staff have stopped it, for a reason in their words. */
  DomainTransferStopped: { domainId: DomainId, reason: Schema.String },
  DomainRenewed: { domainId: DomainId },
  /** Somebody else had it, and the customer wanted to know of this day. */
  DomainFree: { name: HostName },
  /** Another customer hands a domain over to whoever reads the mails of an address. */
  DomainOffered: { domainId: DomainId, until: CalendarDate },
  /** Nobody there wants it. */
  DomainOfferDeclined: { domainId: DomainId, invited: Schema.String },
  /** Staff send the code with which the domain goes to another provider. Only the page behind the link has it. */
  TransferCodeSent: { domainId: DomainId, link: Link },
  /** Somebody outside is to register, transfer or renew a domain for the operator, and to say by the link what came of it. */
  DomainOrdered: { domainId: DomainId, link: Link },
  /** Before a domain expires, after it has, and when nobody can renew it any more. */
  DomainExpiring: { domainId: DomainId },
  DomainExpired: { domainId: DomainId },
  DomainEnded: { domainId: DomainId },
  TicketOpened: { replyId: TicketReplyId },
  TicketReplied: { replyId: TicketReplyId },
  /** A new link to a ticket for whoever opened it without an account, who has asked for it. */
  TicketLink: { ticketId: TicketId },
  /** Paid work was proposed in a ticket, which the customer can accept. */
  TicketFee: { feeId: TicketFeeId },
  /** wsctl has closed a ticket because nobody answered any more. */
  TicketClosed: { ticketId: TicketId, asksOpinion: Schema.Boolean },
  /** Asks whoever opened a ticket how good the help was. */
  TicketOpinion: { ticketId: TicketId },
  /** Nobody has got what someone wrote to a department. */
  MailRefused: { subject: Schema.String, reason: RefusedMail },
  /** There is a new version of a file that belongs to a product of theirs. */
  VersionReleased: { versionId: DownloadVersionId },
  /** What was told of an outage or of planned work. */
  IssueTold: { updateId: IssueUpdateId },
  /** Planned work begins in a few days. */
  WorkAhead: { issueId: NetworkIssueId },
  /** What was learned from an outage or from work. */
  IssueSummary: { issueId: NetworkIssueId },
  /** Asks whether an address belongs to whoever wants to wait for a product that is sold out, without having an account. */
  StockWaitInvited: { productId: ProductId, validUntil: Schema.DateTimeUtc, link: Link },
  /** What somebody has waited for is kept for them now. */
  StockArrived: { waitId: StockWaitId },
  /** Asks whether an address belongs to whoever wants mails about the network without having an account. */
  FollowerInvited: { language: Language, validUntil: Schema.DateTimeUtc, link: Link },
  QuoteDelivered: { quoteId: QuoteId },
  /** What a customer would order, for whoever they have chosen to decide about it. */
  QuoteShared: { quoteId: QuoteId },
  /** It can be accepted for a few more days. */
  QuoteEnding: { quoteId: QuoteId },
  /** Says what was agreed on, and when which part of it is to be paid. */
  QuoteAccepted: { quoteId: QuoteId },
  /** Staff have answered the customer about a quote. */
  QuoteMessage: { messageId: QuoteMessageId },
  /** Staff have written to the customer about a project. */
  ProjectMessage: { messageId: ProjectMessageId },
  /** A task of a project waits for the customer. */
  TaskWaiting: { taskId: ProjectTaskId },
  /** Says what was answered to such a task. */
  TaskAnswered: { messageId: ProjectMessageId },
  /** Comes with the invoice that was written for the affiliate, if they get one. */
  CommissionPaid: { amount: Money, payoutId: PayoutId },
  /** Money is to be sent to the bank account of the customer. */
  PayoutRequested: { amount: Money, account: AccountEnding },
  PayoutSent: {
    amount: Money,
    /** Nothing if it was not sent to a bank account that the customer has named. */
    account: Schema.NullOr(AccountEnding),
    reference: Schema.String,
    /** What was paid out of commission. It comes with the invoice that was written for the affiliate, if they get one. */
    payoutId: Schema.NullOr(PayoutId),
  },
  PayoutDeclined: { amount: Money, reason: Schema.String },
  /** What an affiliate earns from a day on. */
  AffiliateTerms: { affiliateId: AffiliateId, startsOn: CalendarDate },
  /** What came through the link of an affiliate in a month. */
  AffiliateMonthly: { affiliateId: AffiliateId, span: Span },
  /** The statement of the account for some days. */
  Statement: { customerId: CustomerId, span: Span },
  /** An authority says that the tax number of the customer is not valid. */
  TaxIdUnknown: { checkId: TaxIdCheckId },
  /** Written by staff for one occasion. */
  Custom: {
    draft: TranslatedDraft,
    /** The language that readers get for whom there is no text in theirs, before that of the operator. */
    substitute: Schema.optionalKey(Language),
    about: About,
    /** Of the services of a customer it lists only those that fit one of these, and all if none do any more. */
    meant: Schema.optionalKey(Schema.Array(ServiceConditions)),
    /** The template that it began with, which says who sends it and what goes along. */
    templateId: Schema.NullOr(TemplateId),
    /** From whom it comes, where that is not for the template to say. */
    sender: Schema.optionalKey(Sender),
    /** Whether it is news or an offer, which only those get who want them. */
    kind: MailingKind,
    /** Files of the account that go along. */
    files: Schema.optionalKey(Schema.Array(CustomerFileId)),
    /** The campaign that it belongs to, whose files go along. */
    campaignId: Schema.optionalKey(CampaignId),
  },
  StaffNewOrder: { orderId: OrderId },
  StaffTicket: { replyId: TicketReplyId },
  /** A customer wants a service to end. */
  StaffCancellation: { serviceId: ServiceId },
  StaffContractWithdrawn: { withdrawalId: ContractWithdrawalId },
  /** The customer has accepted a quote, or does not want it. */
  StaffQuoteAnswered: { quoteId: QuoteId, stage: QuoteStage.pick(["accepted", "lost"]) },
  /** The customer has written about a quote, or wants a change of it or a new one. */
  StaffQuoteMessage: { messageId: QuoteMessageId },
  /** Someone has written to a ticket in which they have no part. */
  StaffHeldMail: { replyId: TicketReplyId },
  /** Goes to the one to whom a colleague has given a ticket. */
  StaffAssignment: { ticketId: TicketId, activityId: ActivityId },
  /** The same for what else waits, by the entry of the log that tells of it. */
  StaffWork: { activityId: ActivityId, kind: QueueKind },
  /** A customer has changed what they say about themselves. */
  StaffProfileChanged: {
    customerId: CustomerId,
    changes: Schema.Array(Schema.Struct({ field: LockableField, before: Schema.String, after: Schema.String })),
  },
  /** A customer wants something to be done with their data. */
  StaffDataRequest: { dataRequestId: DataRequestId },
  /** A customer has sent a file. */
  StaffFileReceived: { fileId: CustomerFileId },
  /** Somebody waits for an answer that is due soon, or was. */
  StaffReplyDue: { replyId: TicketReplyId, dueAt: Schema.DateTimeUtc },
  /** An answer of the reader was not sent after all, for this reason, and waits as a draft. */
  StaffAnswerUnsent: { ticketId: TicketId, rule: Rule },
  /** A rule of the operator has found a ticket that is left waiting. */
  StaffTicketRule: { ticketId: TicketId, rule: Schema.String },
  /** What somebody has planned for a ticket is done. */
  StaffTicketPlan: { ticketId: TicketId },
  /** Something has happened to a ticket that the reader watches. The message is named if one was written. */
  StaffTicketNews: { activityId: ActivityId, ticketId: TicketId, replyId: Schema.NullOr(TicketReplyId) },
  /** A colleague has named the reader in a note. */
  StaffMention: { replyId: TicketReplyId },
  /** Something has happened to a project that the reader watches. */
  StaffProjectNews: { activityId: ActivityId, projectId: ProjectId },
  /** A colleague has named the reader in a message of a project. */
  StaffProjectMention: { messageId: ProjectMessageId },
  /** A colleague has named the reader in a note about a customer. */
  StaffNoteMention: { noteId: CustomerNoteId },
  /** What the reader wants to be told of once a day. */
  StaffDigest: { adminId: AdminId, toldAt: Schema.DateTimeUtcFromString },
  /** Something that wsctl was to do by itself has failed for good. */
  StaffFailure: { failureId: FailureId },
  /** Somebody has to do something. */
  StaffTodo: { todoId: TodoId },
  /** Somebody has to set up a service, as no panel does it. */
  StaffSetup: { serviceId: ServiceId },
  /** Something has come into a view that the reader watches. The names are those of the entries made last. */
  StaffView: { viewId: SavedViewId, count: Schema.Int, names: Schema.Array(Schema.String) },
  /** Reports and exports that go out by themselves, on the day from which their time is counted. */
  StaffReports: {
    dispatchId: DispatchId,
    day: CalendarDate,
    /** Where those who do not work here get the invoices that go out with them. */
    invoices: Schema.NullOr(Link),
  },
  /** What the daily work has done on a day. */
  StaffSummary: { runId: DailyRunId },
  /** Goes to the addresses that a hook leads to. */
  StaffEvent: { deliveryId: HookDeliveryId },
  StaffDispute: { disputeId: DisputeId },
  /** A dispute is over. It says what that means for the payment. */
  StaffDisputeDecided: { disputeId: DisputeId, outcome: DisputeOutcome },
  /** A refund that the provider took has failed after all. */
  StaffRefundFailed: { transactionId: TransactionId, refund: Schema.String, reason: Schema.String },
  /** An e-invoice, or one of its credit and debit notes, was delivered through Peppol, or could not be. */
  StaffDelivery: { deliveryId: DeliveryId, state: DeliveryState.pick(["delivered", "failed"]) },
  /** A national system for invoices has refused an invoice, or one of its credit and debit notes. */
  StaffClearance: { clearanceId: ClearanceId },
  /** Sends on what a supplier has sent, with its files, to whoever keeps the books. */
  StaffSupplierInvoice: { supplierInvoiceId: SupplierInvoiceId },
  /** A mail to somebody outside of the staff could not be delivered. */
  StaffMailReturned: { logId: EmailLogId },
  /** A campaign did not begin, or rests, although nobody has stopped it. */
  StaffCampaignHalted: { campaignId: CampaignId, halt: Halt },
  /** A server no longer takes connections where it is looked at, or does again. */
  StaffServer: {
    serverId: ServerId,
    name: Schema.String,
    checks: Schema.NonEmptyArray(ServerCheck),
    isAnswering: Schema.Boolean,
  },
  /** Another program has told of something that happened elsewhere. */
  StaffReported: { activityId: ActivityId },
  /** Someone has tried to sign in as an administrator, and cannot go on for a while. */
  StaffVisitorBlocked: { network: Schema.String, email: Schema.String, until: Schema.DateTimeUtc },
  /** Somebody signed in with an emergency account, while everybody else needs the service of the company for that. */
  StaffEmergencySignIn: { adminId: AdminId, at: Schema.DateTimeUtc, device: Device, ip: Schema.String },
  /** The scanner has found something in files that somebody has sent, or does not take any that are as large. */
  StaffFilesHeld: { files: Schema.NonEmptyArray(Schema.Struct({ name: Schema.String, scan: Held })) },
  /** Where registrars knew something else of domains than what was recorded here, as it was summed up on a day. */
  StaffDomains: { day: CalendarDate },
  /** A key of the API that an administrator has made ends soon. */
  StaffKeyEnding: { keyId: ApiKeyId },
  /** An account among the staff was made for the reader, who signs in to it for the first time with the link. */
  StaffInvitation: { adminId: AdminId, link: Link, until: Schema.DateTimeUtc },
});
export type Message = typeof Message.Type;

export const MessageName = Schema.Literals(Struct.keys(Message.cases));
export type MessageName = typeof MessageName.Type;

/** The messages that tell of the expiry of a domain. Registrars have to prove that they were sent. */
export const ExpiryMessage = MessageName.pick(["DomainExpiring", "DomainExpired", "DomainEnded"]);
export type ExpiryMessage = typeof ExpiryMessage.Type;

/** A message whose link or code lets its reader into an account. Nobody else may get it. */
export type PrivateMessage = Extract<
  Message,
  { readonly code: Redacted.Redacted } | { readonly link: Redacted.Redacted }
>;
export type OpenMessage = Exclude<Message, PrivateMessage>;

/** Whether a message is one of those. */
export const letsIn = (name: MessageName): boolean => {
  const { fields } = Message.cases[name];
  return "link" in fields || "code" in fields;
};

export const isOpen = (message: Message): message is OpenMessage => !letsIn(message._tag);

const { IssueSummary, IssueTold, WorkAhead } = Message.cases;

/** The messages about the state of the network, which go to whoever follows it. */
export const NetworkMessage = Schema.Union([IssueSummary, IssueTold, WorkAhead]);
export type NetworkMessage = typeof NetworkMessage.Type;

/** The messages that go to whoever among the staff wants them, and what that is. */
export const noticeOf = {
  StaffNewOrder: "orders",
  StaffTicket: "tickets",
  StaffCancellation: "cancellations",
  StaffContractWithdrawn: "cancellations",
  StaffQuoteAnswered: "orders",
  StaffQuoteMessage: "orders",
  StaffProfileChanged: "customers",
  StaffDataRequest: "customers",
  StaffFileReceived: "customers",
  StaffHeldMail: "tickets",
  StaffReplyDue: "tickets",
  StaffFailure: "failures",
  StaffTodo: "todos",
  StaffSetup: "todos",
  StaffSummary: "summary",
  StaffDispute: "disputes",
  StaffDisputeDecided: "disputes",
  StaffRefundFailed: "failures",
  StaffDelivery: "einvoices",
  StaffClearance: "einvoices",
  StaffMailReturned: "mails",
  StaffCampaignHalted: "failures",
  StaffServer: "servers",
  StaffReported: "reported",
  StaffVisitorBlocked: "security",
  StaffEmergencySignIn: "security",
  StaffFilesHeld: "security",
  StaffDomains: "domains",
} as const satisfies Partial<Record<MessageName, StaffNotice>>;
export type StaffMessage = Extract<Message, { readonly _tag: keyof typeof noticeOf }>;

/** Whether a message is as good the next day, so that it can be gathered. A reminder of what is due soon is not. */
export const canWait = (name: MessageName): boolean => name !== "StaffReplyDue";

/** The messages for which wsctl has words. Staff write their own. */
export type WordedName = Exclude<MessageName, "Custom">;

/** What words are for: a message of wsctl, or whatever staff write about a topic. */
export const Purpose = Schema.Literals([
  ...Array.filter(MessageName.literals, (name): name is WordedName => name !== "Custom"),
  ...Topic.literals,
]);
export type Purpose = typeof Purpose.Type;

export const purposeOf = (message: Message): Purpose => (message._tag === "Custom" ? message.about._tag : message._tag);

/** Of what kind the mails about something are, and what somebody has to be allowed to see before they read one in the log. */
const mails = {
  Welcome: ["general", "customers"],
  VerifyEmail: ["signIn", "customers"],
  ResetPassword: ["signIn", "customers"],
  SignInCode: ["signIn", "customers"],
  PasswordCode: ["signIn", "customers"],
  ConfirmationCode: ["signIn", "customers"],
  AccountCode: ["signIn", "customers"],
  PhoneCode: ["signIn", "customers"],
  MailCodesOff: ["signIn", "customers"],
  SignInServiceOff: ["signIn", "customers"],
  PasswordLocked: ["signIn", "customers"],
  SecondStepLocked: ["signIn", "customers"],
  SecondStepsEnding: ["signIn", "customers"],
  Invitation: ["signIn", "customers"],
  AccountInvitation: ["general", "customers"],
  MemberInvited: ["general", "customers"],
  InvitationDeclined: ["general", "customers"],
  InvitationWanted: ["general", "customers"],
  PermissionsRequested: ["general", "customers"],
  PermissionsGranted: ["general", "customers"],
  PermissionsDeclined: ["general", "customers"],
  EmailChanged: ["signIn", "customers"],
  EmailReplaced: ["signIn", "customers"],
  SignInChanged: ["signIn", "customers"],
  NewSignIn: ["signIn", "customers"],
  KeyEnding: ["general", "customers"],
  AddressChanged: ["general", "customers"],
  OwnerChanged: ["general", "customers"],
  AccountsMerged: ["general", "customers"],
  AccountsSplit: ["general", "customers"],
  AccountCloses: ["general", "customers"],
  AccountStays: ["general", "customers"],
  AccountClosed: ["general", "customers"],
  DataLoaded: ["general", "customers"],
  DataRequested: ["general", "customers"],
  DataRequestWithdrawn: ["general", "customers"],
  DataTold: ["general", "customers"],
  ErasureDeclined: ["general", "customers"],
  DataRequestPostponed: ["general", "customers"],
  ErasurePlanned: ["general", "customers"],
  SignatureWanted: ["general", "customers"],
  AccountOffered: ["general", "customers"],
  OfferDeclined: ["general", "customers"],
  OrderConfirmation: ["product", "orders"],
  OrderCancelled: ["product", "orders"],
  ContractWithdrawn: ["product", "orders"],
  InvoiceCreated: ["invoice", "billing"],
  InvoiceReminder: ["invoice", "billing"],
  InvoiceOverdue: ["invoice", "billing"],
  SuspensionMoved: ["invoice", "billing"],
  InvoiceHeld: ["invoice", "billing"],
  InvoicePaid: ["invoice", "billing"],
  PaymentPending: ["invoice", "billing"],
  PaymentFailed: ["invoice", "billing"],
  ChargeAhead: ["invoice", "billing"],
  ChargeImpossible: ["invoice", "billing"],
  PayMethodEnding: ["invoice", "billing"],
  PayMethodWanted: ["invoice", "billing"],
  PaymentReminder: ["invoice", "billing"],
  PaymentRequested: ["invoice", "billing"],
  PaymentShared: ["invoice", "billing"],
  PaymentReceipt: ["invoice", "billing"],
  MethodRequested: ["invoice", "billing"],
  PaymentRefunded: ["invoice", "billing"],
  PaymentCredited: ["invoice", "billing"],
  PaymentRecorded: ["invoice", "billing"],
  PayoutRecorded: ["invoice", "billing"],
  CreditChanged: ["invoice", "billing"],
  CreditNoteIssued: ["invoice", "billing"],
  DebitNoteIssued: ["invoice", "billing"],
  ServiceWelcome: ["product", "services"],
  ServicePassword: ["product", "services"],
  ForwardRequested: ["domain", "services"],
  PassGiven: ["product", "services"],
  MailboxSettings: ["product", "services"],
  ServiceSuspended: ["product", "services"],
  SuspendedUnpaid: ["product", "services"],
  ServiceUnsuspended: ["product", "services"],
  DeletionAhead: ["product", "services"],
  ServiceMoved: ["product", "services"],
  ServiceChanged: ["product", "services"],
  ChangeDropped: ["product", "services"],
  PricesChanged: ["product", "services"],
  DiscountChanged: ["product", "services"],
  CyclesChanged: ["product", "services"],
  UsageWarning: ["product", "services"],
  UsageLimitReached: ["product", "services"],
  CancellationReceived: ["product", "services"],
  ServiceEnding: ["product", "services"],
  ServiceKept: ["product", "services"],
  LastDayAhead: ["product", "services"],
  CertificateEnding: ["product", "services"],
  CertificateWanted: ["product", "services"],
  CertificateProof: ["product", "services"],
  CertificateIssued: ["product", "services"],
  CertificateRefused: ["product", "services"],
  ServiceEnded: ["product", "services"],
  ServiceDeletedSoon: ["product", "services"],
  HoldingsGiven: ["product", "services"],
  HoldingsTaken: ["product", "services"],
  DomainRegistered: ["domain", "services"],
  TransferCodeMissing: ["domain", "services"],
  DomainTransferBegun: ["domain", "services"],
  DomainTransferred: ["domain", "services"],
  DomainTransferFailed: ["domain", "services"],
  DomainTransferStopped: ["domain", "services"],
  DomainRenewed: ["domain", "services"],
  DomainFree: ["domain", "services"],
  DomainOffered: ["domain", "services"],
  DomainOfferDeclined: ["domain", "services"],
  TransferCodeSent: ["domain", "services"],
  DomainOrdered: ["domain", "services"],
  DomainExpiring: ["domain", "services"],
  DomainExpired: ["domain", "services"],
  DomainEnded: ["domain", "services"],
  TicketOpened: ["support", "support"],
  TicketReplied: ["support", "support"],
  TicketLink: ["support", "support"],
  TicketFee: ["support", "support"],
  TicketClosed: ["support", "support"],
  TicketOpinion: ["support", "support"],
  MailRefused: ["support", "support"],
  VersionReleased: ["product", "content"],
  IssueTold: ["network", "content"],
  WorkAhead: ["network", "content"],
  IssueSummary: ["network", "content"],
  StockWaitInvited: ["product", "services"],
  StockArrived: ["product", "services"],
  FollowerInvited: ["network", "content"],
  QuoteDelivered: ["invoice", "billing"],
  QuoteShared: ["invoice", "billing"],
  QuoteEnding: ["invoice", "billing"],
  QuoteAccepted: ["invoice", "billing"],
  QuoteMessage: ["invoice", "billing"],
  ProjectMessage: ["general", "projects"],
  TaskWaiting: ["general", "projects"],
  TaskAnswered: ["general", "projects"],
  CommissionPaid: ["affiliate", "billing"],
  PayoutRequested: ["invoice", "billing"],
  PayoutSent: ["invoice", "billing"],
  PayoutDeclined: ["invoice", "billing"],
  AffiliateTerms: ["affiliate", "billing"],
  AffiliateMonthly: ["affiliate", "billing"],
  Statement: ["invoice", "billing"],
  TaxIdUnknown: ["invoice", "customers"],
  Customer: ["general", "customers"],
  Service: ["product", "services"],
  Domain: ["domain", "services"],
  Invoice: ["invoice", "billing"],
  Project: ["general", "projects"],
  Cart: ["general", "orders"],
  StaffNewOrder: ["staff", "orders"],
  StaffTicket: ["staff", "support"],
  StaffHeldMail: ["staff", "support"],
  StaffAssignment: ["staff", "support"],
  // It can be about anything that waits.
  StaffWork: ["staff", "all"],
  StaffCancellation: ["staff", "services"],
  StaffContractWithdrawn: ["staff", "orders"],
  StaffQuoteAnswered: ["staff", "billing"],
  StaffQuoteMessage: ["staff", "billing"],
  StaffProfileChanged: ["staff", "customers"],
  StaffDataRequest: ["staff", "customers.close"],
  StaffFileReceived: ["staff", "customers"],
  StaffReplyDue: ["staff", "support"],
  StaffAnswerUnsent: ["staff", "support"],
  StaffTicketRule: ["staff", "support"],
  StaffTicketPlan: ["staff", "support"],
  StaffTicketNews: ["staff", "support"],
  StaffMention: ["staff", "support"],
  StaffProjectNews: ["staff", "projects"],
  StaffProjectMention: ["staff", "projects"],
  StaffNoteMention: ["staff", "customers"],
  StaffDigest: ["staff", "logs"],
  StaffFailure: ["staff", "logs"],
  StaffTodo: ["staff", "services"],
  StaffSetup: ["staff", "services"],
  StaffView: ["staff", "all"],
  // It can have figures of any area.
  StaffReports: ["staff", "all"],
  StaffSummary: ["staff", "logs"],
  StaffEvent: ["staff", "all"],
  StaffDispute: ["staff", "billing.disputes"],
  StaffDisputeDecided: ["staff", "billing.disputes"],
  StaffRefundFailed: ["staff", "billing"],
  StaffDelivery: ["staff", "billing"],
  StaffClearance: ["staff", "billing"],
  StaffSupplierInvoice: ["staff", "billing"],
  StaffMailReturned: ["staff", "logs"],
  StaffCampaignHalted: ["staff", "logs"],
  StaffServer: ["staff", "settings"],
  StaffReported: ["staff", "logs"],
  StaffVisitorBlocked: ["staff", "all"],
  StaffEmergencySignIn: ["staff", "admins"],
  StaffFilesHeld: ["staff", "settings"],
  StaffDomains: ["staff", "services"],
  StaffKeyEnding: ["staff", "admins"],
  StaffInvitation: ["staff", "admins"],
} as const satisfies Record<Purpose, readonly [MailKind, Permission]>;

export const kinds: Record<Purpose, MailKind> = Record.map(mails, ([kind]) => kind);
export const needsOfMail: Record<Purpose, Permission> = Record.map(mails, ([, needs]) => needs);

/**
 * Mails about what colleagues did and about strangers. Whoever answers one by
 * mail would write to the requester, who knows nothing of it.
 */
const asides: ReadonlyArray<Purpose> = ["StaffHeldMail", "StaffTicketNews", "StaffMention"];

/** Whether an answer by mail to words about a ticket goes into the ticket. */
export const isAnswerable = (purpose: Purpose): boolean => !Array.contains(asides, purpose);
