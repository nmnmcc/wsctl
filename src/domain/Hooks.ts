/**
 * Who is told of what happens: programs, the channels of a chat, and people
 * by mail. A hook names the events that it waits for and what has to be true
 * of them. Each event that fits is sent as it was when the operation ended.
 */
import { Array, Redacted, Schema, String, Struct } from "effect";

import { Activity, RecordKind } from "./Activity.ts";
import type { Amount } from "./Amount.ts";
import { CalendarDate } from "./CalendarDate.ts";
import {
  ActivityId,
  CustomerGroupId,
  CustomerId,
  HookDeliveryId,
  DepartmentId,
  DomainId,
  HookId,
  InvoiceId,
  OrderId,
  ProductId,
  QuoteId,
  ServiceId,
  TicketId,
} from "./Ids.ts";
import { Language } from "./Language.ts";
import { Secret } from "./Modules.ts";
import { Currency, Money } from "./Money.ts";
import { PositiveOwnAmount } from "./OwnAmount.ts";
import { inParts } from "./Page.ts";
import type { Permission } from "./Permission.ts";
import { expects, secretly } from "./Problem.ts";
import { ProductName } from "./Reference.ts";
import { SecretView } from "./Secrets.ts";
import { Code, CountryCode, Email, HostName, Line } from "./Text.ts";
import { TicketStatus, TicketStatusId } from "./TicketStatus.ts";
import { TranslatedLine } from "./Translated.ts";
import { folded } from "./Unicode.ts";
import {
  ActorKind,
  DomainStatus,
  InvoiceStatus,
  NewsChoice,
  OrderStatus,
  Priority,
  QuoteStage,
  ServiceStatus,
  TicketMeaning,
} from "./Vocabulary.ts";

/** The parts of wsctl in which events happen. Someone who may look at one may have its events sent elsewhere. */
export const EventArea = Schema.Literals([
  "orders",
  "billing",
  "services",
  "support",
  "projects",
  "customers",
  "catalog",
  "content",
  "settings",
  "admins",
  "logs",
]);
export type EventArea = typeof EventArea.Type;

/**
 * What can be waited for, and what someone must be allowed to see before
 * they may have it sent elsewhere. A test goes to its own hook alone.
 */
export const needsOfEvent = {
  OrderPlaced: "orders",
  OrderAccepted: "orders",
  OrderAssessed: "orders",
  OrderHeld: "orders",
  OrderCancelled: "orders",
  OrderReopened: "orders",
  OrderNoted: "orders",
  OrderLabelled: "orders",
  OrderLabelsSaved: "orders",
  OrderReferred: "orders",
  OrderNotReferred: "orders",
  OrderCredited: "billing",
  OrderBegun: "orders",
  BeginningAsked: "orders",
  ContractWithdrawn: "orders",
  OrderMarkedFraud: "orders",

  InvoiceCreated: "billing",
  InvoiceIssued: "billing",
  InvoiceEdited: "billing",
  InvoiceReduced: "billing",
  InvoicePaid: "billing",
  InvoiceCancelled: "billing",
  DraftDeleted: "billing",
  InvoiceDeferred: "billing",
  InvoiceResent: "billing",
  InvoiceWayChosen: "billing",
  GatewayReplaced: "billing",
  InvoiceReplaced: "billing",
  InvoiceHeld: "billing",
  ChargeOrdered: "billing",
  SuspensionOrdered: "billing",
  InvoiceReleased: "billing",
  InvoiceReopened: "billing",
  CreditNoteIssued: "billing",
  DebitNoteIssued: "billing",
  InvoiceOpened: "billing",
  LateFeeAdded: "billing",
  PaymentReceived: "billing",
  CreditUsed: "billing",
  PaymentRefunded: "billing",
  RefundFailed: "billing",
  PaymentCredited: "billing",
  PaymentStruck: "billing",
  PaymentMissing: "billing",
  MoneyReceived: "billing",
  MoneyPaidOut: "billing",
  MoneyReturned: "billing",
  MoneyStruck: "billing",
  TransactionEdited: "billing",
  BankStatementRead: "billing",
  BankEntriesIgnored: "billing",
  BankEntriesReopened: "billing",
  DebitFileMade: "billing",
  DebitFileHandedIn: "billing",
  DebitFileWithdrawn: "billing",
  InvoicesGathered: "billing",
  PaymentLinkMade: "billing",
  PaymentLinkWithdrawn: "billing",
  MethodLinkSent: "billing",
  MethodLinkWithdrawn: "billing",
  PaymentReminded: "billing",
  ChargeFailed: "billing",
  PaymentBegun: "billing",
  PaymentFailed: "billing",
  CreditAdjusted: "billing",
  StatementSent: "billing",
  StatementSendingChosen: "billing",
  PayMethodKept: "billing",
  PayMethodsArranged: "billing",
  ChargingChosen: "billing",
  PayMethodRemoved: "billing",
  PayMethodChanged: "billing",
  PayMethodLapsed: "billing",
  DisputeOpened: "billing.disputes",
  DisputeChanged: "billing.disputes",
  DeliveryChanged: "billing",
  DocumentCleared: "billing",
  DocumentSubmitted: "billing",
  PaymentSubmitted: "billing",
  SupplierInvoiceReceived: "billing",
  SupplierInvoiceForwarded: "billing",
  EarlierDocumentsSubmitted: "billing",
  DisputeAnswered: "billing.disputes",
  DisputeAccepted: "billing.disputes",
  DraftCreated: "billing",
  DraftEdited: "billing",
  DraftCancelled: "billing",
  BillableAdded: "billing",
  BillableEdited: "billing",
  BillableStopped: "billing",
  BillableDeleted: "billing",
  ExpenseAdded: "billing",
  ExpenseEdited: "billing",
  ExpenseDeleted: "billing",
  ExpenseFileAdded: "billing",
  ExpenseFileRemoved: "billing",
  QuoteDelivered: "billing",
  QuoteOpened: "billing",
  QuoteMade: "billing",
  QuoteTaken: "billing",
  QuoteMessaged: "billing",
  QuoteChangeRequested: "billing",
  QuoteRenewalRequested: "billing",
  QuoteAccepted: "billing",
  QuoteDeclined: "billing",
  QuoteHeld: "billing",
  QuoteWithdrawn: "billing",
  AffiliateJoined: "billing",
  CommissionApproved: "billing",
  CommissionReversed: "billing",
  CommissionPaid: "billing",
  CommissionSettled: "billing",
  AffiliateCodeChanged: "billing",
  SelfBillingAgreed: "billing",
  SelfBillingEnded: "billing",
  AffiliateStopped: "billing",
  AffiliateResumed: "billing",
  PayoutRequested: "billing",
  PayoutWithdrawn: "billing",
  CreditSentBack: "billing",
  CreditNotSentBack: "billing",
  PayoutDeclined: "billing",

  ServiceSetUp: "services",
  ServiceSuspended: "services",
  ServiceUnsuspended: "services",
  ServiceTerminated: "services",
  ServiceChanged: "services",
  ServicePasswordChanged: "services",
  PanelEntered: "services",
  ServiceUserChanged: "services",
  MachineStarted: "services",
  MachineShutDown: "services",
  MachineRestarted: "services",
  MachineReinstalled: "services",
  DeedDone: "services",
  PluginDeedDone: "logs",
  ForwardConsentAsked: "services",
  ForwardConsentGiven: "services",
  ForwardConsentDeclined: "services",
  LicenseReleased: "services",
  LicenseKeyReplaced: "services",
  PassGiven: "services",
  PassWithdrawn: "services",
  PassUsed: "services",
  MailboxMade: "services",
  MailboxChanged: "services",
  MailboxRemoved: "services",
  SiteForwardsChanged: "services",
  CertificateOrdered: "services",
  CertificateIssued: "services",
  CertificateInstalled: "services",
  CertificateRefused: "services",
  CertificateGivenUp: "services",
  CertificateKeyShown: "services",
  SiteBackupOrdered: "services",
  SiteBackupFailed: "services",
  SiteRestoreOrdered: "services",
  SiteThingMade: "services",
  SiteThingChanged: "services",
  SiteThingRemoved: "services",
  SiteThingEntered: "services",
  SshKeyAdded: "services",
  SshKeyRemoved: "services",
  SiteBackupDownloaded: "services",
  SiteBackupRemoved: "services",
  SiteRestored: "services",
  SiteRestoreFailed: "services",
  RelocationOrdered: "services",
  ServiceRelocated: "services",
  IpAddressGiven: "services",
  IpAddressReturned: "services",
  RelocationFailed: "services",
  RelocationCancelled: "services",
  FormerAccountDeleted: "services",
  UnmatchedMailChanged: "services",
  SiteRedirectsChanged: "services",
  AddressNamed: "services",
  ConnectionsSwitched: "services",
  ServiceEdited: "services",
  ServiceEntered: "services",
  ServiceHandedOver: "services",
  ServiceTakenOver: "services",
  ServiceLost: "services",
  UnenteredHidden: "services",
  UnenteredShown: "services",
  ServiceCorrected: "services",
  PricesChanged: "services",
  PriceChangeWithdrawn: "services",
  ServicePasswordShown: "services",
  ConsoleOpened: "services",
  ServiceFieldPasswordShown: "services",
  CancellationRequested: "services",
  CancellationDismissed: "services",
  UsageLimitSet: "services",
  UsageReported: "services",
  DueDayMoved: "services",
  UpgradeApplied: "services",
  ChangePlanned: "services",
  ChangeWithdrawn: "services",
  DomainActed: "services",
  RegistrantSettled: "services",
  ZoneChanged: "services",
  RecordsCopied: "services",
  DomainEdited: "services",
  TransferPrepared: "services",
  DomainEntered: "services",
  DomainHandedOver: "services",
  DomainRenewedByOther: "services",
  DomainOffered: "services",
  DomainOfferWithdrawn: "services",
  DomainOfferDeclined: "services",
  DomainDifferenceSettled: "services",
  CodeLinkSent: "services",
  CodeLinkWithdrawn: "services",
  DomainOrderSent: "services",
  DomainOrderCodeShown: "services",
  DomainOrderDone: "services",
  DomainOrderDeclined: "services",
  DomainExtraOrdered: "services",
  DomainExtraEnded: "services",
  DomainsDiffer: "services",
  AutoRenewChanged: "services",
  HostedLooksOrdered: "services",
  DomainSyncsOrdered: "services",

  TicketOpened: "support",
  TicketReplied: "support",
  TicketNoted: "support",
  TicketEdited: "support",
  TicketFieldsChanged: "support",
  TicketFieldPasswordShown: "support",
  TicketLinkSent: "support",
  TicketsClaimed: "support",
  TicketClosed: "support",
  TicketReopened: "support",
  TicketJudged: "support",
  TicketDeleted: "support",
  TicketsMerged: "support",
  TicketsSeparated: "support",

  TicketSplit: "support",
  TicketRedacted: "support",
  TicketMessageDeleted: "support",
  TicketMailAdmitted: "support",
  TicketMailDismissed: "support",
  TicketRuled: "support",
  TicketReplyDue: "support",
  TicketPlanned: "support",
  TicketPlanSettled: "support",
  TicketBilled: "support",
  TicketOrdered: "support",
  TicketFeeProposed: "support",
  TicketFeeAccepted: "support",
  TicketFeeDeclined: "support",
  TicketFeeWithdrawn: "support",

  ProjectCreated: "projects",
  ProjectAgreed: "projects",
  ProjectPriceBilled: "projects",
  ProjectEdited: "projects",
  ProjectDeleted: "projects",
  TaskAdded: "projects",
  TaskEdited: "projects",
  TaskDone: "projects",
  TaskReopened: "projects",
  TaskRemoved: "projects",
  TasksArranged: "projects",
  TaskListTaken: "projects",
  TimerStarted: "projects",
  TimerStopped: "projects",
  TimeEntered: "projects",
  TimeEdited: "projects",
  TimeRemoved: "projects",
  TimeBilled: "projects",
  ProjectFileAdded: "projects",
  ProjectFileRemoved: "projects",
  ProjectNoted: "projects",
  ProjectMessaged: "projects",
  ProjectAnswered: "projects",
  TaskConfirmed: "projects",
  TaskReturned: "projects",
  ProjectTicketLinked: "projects",
  ProjectTicketUnlinked: "projects",
  ProjectInvoiceLinked: "projects",
  ProjectInvoiceUnlinked: "projects",

  AccountCreated: "customers",
  AccountClosed: "customers",
  ClosurePlanned: "customers",
  ClosureWithdrawn: "customers",
  ErasurePlanned: "customers",
  DataRequested: "customers",
  DataRequestWithdrawn: "customers",
  DataRequestAnswered: "customers",
  DataRequestPostponed: "customers",
  CustomerErased: "customers",
  CustomersMerged: "customers",
  CustomersSplit: "customers",
  DuplicateIgnored: "customers",
  DuplicateRestored: "customers",
  AccountMarked: "customers",
  AccountEntered: "customers",
  AccountJoined: "customers",
  AccountLeft: "customers",
  InvitationDeclined: "customers",
  InvitationWanted: "customers",
  PermissionsRequested: "customers",
  PermissionsGranted: "customers",
  PermissionsDeclined: "customers",
  PermissionsEnded: "customers",
  AccountOffered: "customers",
  OfferWithdrawn: "customers",
  OfferDeclined: "customers",
  OwnerChanged: "customers",
  ProfileChanged: "customers",
  TermChanged: "customers",
  GroupChanged: "customers",
  FieldPasswordShown: "customers",
  PayerChanged: "customers",
  MailsChosen: "customers",
  CreditUseChosen: "billing",
  ReceivingChosen: "customers",
  ConsentGiven: "customers",
  ConsentWithdrawn: "customers",
  MailingListOrdered: "settings",
  EmailChanged: "customers",
  EmailChangeRequested: "customers",
  EmailRestored: "customers",
  MailReturned: "customers",
  EmailVerified: "customers",
  TaxIdConfirmed: "customers",
  TaxIdUnknown: "customers",
  CustomerDataExported: "customers",
  CustomerDataSent: "customers",
  NoteAdded: "customers",
  NoteEdited: "customers",
  NoteRemoved: "customers",
  AccountFileAdded: "customers",
  AccountFileChanged: "customers",
  AccountFileRemoved: "customers",
  MessageSent: "customers",
  MessageTakenBack: "customers",
  CampaignMoved: "customers",

  SignedIn: "logs",
  SessionsEnded: "logs",
  SignInFailed: "logs",
  ErrandBegun: "logs",
  PasswordChanged: "logs",
  PasswordRemoved: "logs",
  MailCodesAllowed: "logs",
  MailCodesForbidden: "logs",
  SignInNoticesChosen: "logs",
  PersonConfirmed: "logs",
  PasswordResetRequested: "logs",
  TotpEnabled: "logs",
  TotpDisabled: "logs",
  PasskeyAdded: "logs",
  PasskeyRemoved: "logs",
  SecondStepAdded: "logs",
  SecondStepRemoved: "logs",
  RecoveryCodesRenewed: "logs",
  RecoveryCodeUsed: "logs",
  SecondStepsRemoved: "logs",
  LetIn: "logs",
  LetInRefused: "logs",
  SecondStepsEnding: "logs",
  SecondStepsKept: "logs",
  EntryLinkMade: "logs",
  IdentityConnected: "logs",
  IdentityDisconnected: "logs",
  ApplicationAllowed: "logs",
  ApplicationWithdrawn: "logs",
  PhonePinMade: "logs",
  PhonePinCompared: "logs",
  PhoneCodeSent: "logs",
  PhoneCodeCompared: "logs",
  VisitorBlocked: "logs",
  WorkAssigned: "logs",
  WorkScheduled: "logs",
  TodoAdded: "logs",
  TodoEdited: "logs",
  TodoHanded: "logs",
  TodoDone: "logs",
  TodoReopened: "logs",
  TodoStepHanded: "logs",
  TodoStepDone: "logs",
  TodoStepReopened: "logs",
  TodoRemoved: "logs",
  RecordSaved: "logs",
  RecordDeleted: "logs",
  ArticleSaved: "content",
  ArticleWritten: "content",
  ArticlePublished: "content",
  TranslationRemoved: "content",
  PageAdded: "content",
  PagePublished: "content",
  PageWithdrawn: "content",
  VersionReleased: "content",
  VersionWithdrawn: "content",
  VersionOffered: "content",
  IssueTold: "content",
  IssueCompensated: "billing",
  FollowingChanged: "customers",
  NameWatched: "customers",
  NameUnwatched: "customers",
  WatchedNameFree: "customers",
  StockAwaited: "customers",
  StockForgone: "customers",
  StockKept: "customers",
  StockReleased: "customers",
  IssueFollowed: "customers",
  IssueUnfollowed: "customers",
  FollowerAdded: "content",
  FollowerRemoved: "content",
  ServerSilent: "settings",
  ServerAnswering: "settings",
  ServerEntered: "logs",
  CertificateTrusted: "logs",
  RecordsArranged: "logs",
  JobFailed: "logs",
  JobRetried: "logs",
  JobDismissed: "logs",
  TaskPostponed: "logs",
  DailyWorkOrdered: "logs",
  ReportsSent: "logs",
  ExportDownloaded: "logs",
  ReportDownloaded: "logs",
  ListExported: "logs",
  BooksHandedOver: "billing",
  BooksTakenBack: "billing",
  TaxReturnFiled: "billing",
  TaxFilingTakenBack: "billing",
  DailyWorkDone: "logs",

  ProductTried: "catalog",
  CostsChanged: "catalog",
  PricesAdopted: "catalog",
  PromotionCodesMade: "catalog",
  ExtensionsChanged: "catalog",

  UnionRulesAdded: "settings",
  TaxRateChanged: "settings",
  ExchangeRatesTaken: "settings",
  ApplicationSecretRenewed: "settings",
  ApiKeyReplaced: "admins",
  AccountKeyReplaced: "customers",
  CalendarShared: "admins",
  CalendarUnshared: "admins",
  ColleagueLeft: "admins",
  ColleagueLeaving: "admins",
  SiteClosingPlanned: "logs",
  SiteClosingDropped: "logs",
  SiteOpened: "logs",
  EventReported: "logs",
  ColleagueStays: "admins",
  ColleagueReturned: "admins",
  ColleagueArrived: "admins",
  RoleGivenByService: "admins",
  EmergencyAccountSet: "admins",
  AccessRequested: "admins",
  AccessDeclined: "admins",
  LookedAsRole: "admins",
  SecretReplaced: "settings",
  SigningKeyReplaced: "settings",
  EntryLinksAllowed: "settings",
  MailsSwitched: "settings",
  SignInServiceSwitched: "settings",
  NumberAdvanced: "settings",
  TextReworded: "settings",
  FileHomeChanged: "settings",
  FilesMoved: "settings",
  SecretsResealed: "settings",
  FileHeld: "settings",
  FileReleased: "settings",
  BackupsPlanned: "settings",
  BackupsStopped: "settings",
  BackupsSealed: "settings",
  BackupSealProven: "settings",
  BackupsUnsealed: "settings",
  BackupKeyMade: "settings",
  BackupMade: "settings",
  BackupTaken: "settings",
  ImportDone: "settings",
  WorkResumed: "settings",
  VersionChanged: "settings",
} as const satisfies Record<Exclude<Activity["_tag"], "HookTested">, Permission>;

export const EventName = Schema.Literals(Struct.keys(needsOfEvent));
export type EventName = typeof EventName.Type;

/** Whether an event is one of a part of wsctl, as what it needs is that part or something within it. */
export const isOf = (area: EventArea, event: EventName): boolean => {
  const needs: Permission = needsOfEvent[event];
  return needs === area || String.startsWith(`${area}.`)(needs);
};

/** The part of wsctl in which staff look after records of a kind. An event says of each kind alike that one was saved. */
const areaOfRecord: Readonly<Record<RecordKind, EventArea>> = {
  accessPoint: "settings",
  rateSource: "settings",
  relay: "settings",
  assessor: "settings",
  captcha: "settings",
  secondStep: "settings",
  bookkeeper: "settings",
  connector: "settings",
  decider: "settings",
  taxService: "settings",
  invoiceSystem: "settings",
  mailingList: "settings",
  exporter: "settings",
  certificateSupplier: "settings",
  admin: "admins",
  affiliate: "billing",
  announcement: "content",
  apiKey: "admins",
  accountKey: "customers",
  article: "content",
  block: "settings",
  trustedNetwork: "settings",
  ipRange: "settings",
  identity_provider: "settings",
  botProtection: "settings",
  application: "settings",
  authority: "settings",
  calendarEvent: "projects",
  campaign: "customers",
  conditionSet: "customers",
  cannedReply: "support",
  category: "content",
  contact: "customers",
  currency: "settings",
  customer: "customers",
  customerGroup: "customers",
  ownPage: "content",
  department: "settings",
  dispatch: "billing",
  deliveryServer: "settings",
  extensionCategory: "catalog",
  field: "settings",
  download: "content",
  export: "billing",
  followUp: "customers",
  gateway: "settings",
  hook: "settings",
  domain: "services",
  mailAccount: "settings",
  mailFilter: "settings",
  networkIssue: "content",
  optionGroup: "catalog",
  order: "orders",
  picture: "content",
  plugin: "settings",
  product: "catalog",
  productGroup: "catalog",
  projectStatus: "projects",
  promotion: "catalog",
  trackingLink: "catalog",
  formerAddress: "settings",
  bundle: "catalog",
  quote: "billing",
  registrar: "settings",
  role: "admins",
  savedView: "admins",
  server: "settings",
  serverGroup: "settings",
  service: "services",
  settings: "settings",
  staffNote: "customers",
  store: "settings",
  taxClass: "settings",
  taskList: "projects",
  taxRule: "settings",
  taxReturn: "billing",
  template: "settings",
  ticketRule: "support",
  ticketStatus: "support",
  tld: "catalog",
  user: "customers",
};

/** Some of what is done: events, and the kinds of records of which the log only says that one was saved or deleted. */
export interface Doings {
  readonly events: ReadonlyArray<EventName>;
  readonly records: ReadonlyArray<RecordKind>;
}

/** What is done in a part of wsctl. */
export const doingsIn = (area: EventArea): Doings => ({
  events: Array.filter(EventName.literals, (event) => isOf(area, event)),
  records: Array.filter(RecordKind.literals, (kind) => areaOfRecord[kind] === area),
});

const isEvent = Schema.is(EventName);

/** Whether something that was done is among these. */
export const isAmong = (activity: Activity, { events, records }: Doings): boolean =>
  "record" in activity
    ? Array.contains(records, activity.record)
    : isEvent(activity._tag) && Array.contains(events, activity._tag);

/** What someone who handles a hook must be allowed to see. */
export const needsOfHook = ({
  conditions: { countries },
  events,
  withContact,
}: {
  readonly conditions: Pick<HookConditions, "countries">;
  readonly events: ReadonlyArray<EventName>;
  readonly withContact: boolean;
}): ReadonlyArray<Permission> =>
  Array.dedupe([
    ...Array.map(events, (event): Permission => needsOfEvent[event]),
    // Whoever is told only of customers in one country knows where each of them is.
    ...(withContact || Array.isReadonlyArrayNonEmpty(countries) ? (["customers"] as const) : []),
  ]);

/** What a program is told of a customer. */
const EventCustomer = Schema.Struct({
  id: CustomerId,
  name: Schema.String,
  company: Schema.String,
  group: Schema.NullOr(Schema.Struct({ id: CustomerGroupId, name: Schema.String })),
  /** Only there if the hook says so, for lists of mail addresses that are kept elsewhere. */
  contact: Schema.optionalKey(
    Schema.Struct({
      email: Email,
      language: Language,
      country: Schema.NullOr(CountryCode),
      /** How many mails with news and offers the customer wants. */
      marketing: NewsChoice,
    }),
  ),
});

const EventProduct = Schema.Struct({ id: ProductId, name: Schema.String });

/**
 * What happened, as programs get it. `version` changes when something that
 * was there is gone or means something else. What is added does not change
 * it. Names of products and departments are in the language of the operator.
 */
export const Event = Schema.Struct({
  version: Schema.Literal(1),
  /** The entry in the activity log. It stays the same however often the event is sent. */
  id: ActivityId,
  at: Schema.DateTimeUtc,
  /** Who did it: the name of an administrator, a customer or a contact, if it was one. */
  by: Schema.Struct({ kind: ActorKind, name: Schema.NullOr(Schema.String) }),
  /** The same as in the activity log. Its `_tag` is the name of the event. */
  activity: Activity,
  /** Whose account it concerns. */
  customer: Schema.NullOr(EventCustomer),
  /** What it is about, as it was afterwards. A ticket that was deleted is there as it was until then. */
  order: Schema.optionalKey(
    Schema.Struct({
      id: OrderId,
      number: Schema.String,
      status: OrderStatus,
      total: Money,
      products: Schema.Array(EventProduct),
    }),
  ),
  invoice: Schema.optionalKey(
    Schema.Struct({
      id: InvoiceId,
      /** A draft has none. */
      number: Schema.NullOr(Schema.String),
      status: InvoiceStatus,
      dueOn: CalendarDate,
      total: Money,
      /** What is still to be paid. */
      balance: Money,
    }),
  ),
  quote: Schema.optionalKey(
    Schema.Struct({ id: QuoteId, number: Schema.String, subject: Schema.String, stage: QuoteStage }),
  ),
  service: Schema.optionalKey(
    Schema.Struct({
      id: ServiceId,
      /** What it is called: the name of its product, or the one that staff gave it. */
      name: Schema.String,
      /** None, if staff wrote down by hand what it is. */
      product: Schema.NullOr(EventProduct),
      /** The service of which it is an add-on. */
      parentId: Schema.NullOr(ServiceId),
      domain: Schema.NullOr(HostName),
      status: ServiceStatus,
      nextDue: Schema.NullOr(CalendarDate),
    }),
  ),
  domain: Schema.optionalKey(
    Schema.Struct({
      id: DomainId,
      name: HostName,
      status: DomainStatus,
      expiresOn: Schema.NullOr(CalendarDate),
    }),
  ),
  ticket: Schema.optionalKey(
    Schema.Struct({
      id: TicketId,
      number: Schema.String,
      subject: Schema.String,
      status: TicketStatusId,
      /** In the language of the operator, also of the statuses that they add. */
      statusName: Schema.String,
      /** What the status means: waiting for staff, held, resting or done. */
      meaning: TicketMeaning,
      priority: Priority,
      department: Schema.Struct({ id: DepartmentId, name: Schema.String }),
      /** The administrator whose ticket it is. */
      assignee: Schema.NullOr(Schema.String),
    }),
  ),
  /** The page for staff, if there is one about this. */
  link: Schema.NullOr(Schema.String),
});
export type Event = typeof Event.Type;

const some = <S extends Schema.Constraint>(one: S) => Schema.Array(one).check(Schema.isMaxLength(500));

/**
 * What has to be true of an event. Each condition speaks only of the events
 * that it can be asked of, and an empty one of none: a department holds back
 * tickets of others, but no payments.
 */
export const HookConditions = Schema.Struct({
  /** Only what concerns the customers of these groups. */
  groups: some(CustomerGroupId),
  /** Only what concerns customers whose address is in one of these. To choose any, you need `customers`. */
  countries: some(CountryCode),
  departments: some(DepartmentId),
  /**
   * What stands in the subject of the ticket. One of the entries has to be there, with each of its words, whatever its
   * case and accents.
   */
  words: Schema.Array(Line).check(Schema.isMaxLength(50)),
  priorities: some(Priority),
  ticketStatuses: some(TicketStatusId),
  products: some(ProductId),
  orderStatuses: some(OrderStatus),
  invoiceStatuses: some(InvoiceStatus),
  serviceStatuses: some(ServiceStatus),
  domainStatuses: some(DomainStatus),
  /** In the currency of the operator. Amounts in others are converted. */
  atLeast: Schema.NullOr(PositiveOwnAmount),
  atMost: Schema.NullOr(PositiveOwnAmount),
}).check(
  Schema.makeFilter(
    ({ atLeast, atMost }) =>
      atLeast === null || atMost === null || atLeast <= atMost || { path: ["atMost"], issue: "maximum_after_minimum" },
    expects("maximum_after_minimum"),
  ),
);
export type HookConditions = typeof HookConditions.Type;

export const unconditional: HookConditions = {
  groups: [],
  countries: [],
  departments: [],
  words: [],
  priorities: [],
  ticketStatuses: [],
  products: [],
  orderStatuses: [],
  invoiceStatuses: [],
  serviceStatuses: [],
  domainStatuses: [],
  atLeast: null,
  atMost: null,
};

/** How often each event has happened within the last 30 days. One that is not named has not. */
export const EventCounts = Schema.Array(Schema.Struct({ event: EventName, count: Schema.Int }));
export type EventCounts = typeof EventCounts.Type;

/** What the conditions can name, and how often events happen. */
export const HookChoices = Schema.Struct({
  groups: Schema.Array(Schema.Struct({ id: CustomerGroupId, name: Schema.String })),
  /** Those in which there are customers, for whoever may see customers. Every other one can be named as well. */
  countries: Schema.Array(CountryCode),
  departments: Schema.Array(Schema.Struct({ id: DepartmentId, name: TranslatedLine })),
  products: Schema.Array(ProductName),
  ticketStatuses: Schema.Array(TicketStatus),
  currency: Currency,
  counts: EventCounts,
});
export type HookChoices = typeof HookChoices.Type;

/** Which records an event is about. */
export const subjectsOf = (name: Activity["_tag"]) => {
  const { fields } = Activity.cases[name];
  return {
    ticket: "ticketId" in fields,
    order: "orderId" in fields,
    invoice: "invoiceId" in fields,
    service: "serviceId" in fields,
    domain: "domainId" in fields,
    /** It has a subject or a name that somebody wrote. */
    words: "ticketId" in fields || name === "EventReported",
    amount: Array.some(["amount", "fee", "total", "orderId", "invoiceId"], (field) => field in fields),
  };
};
export type Subject = keyof ReturnType<typeof subjectsOf>;

/** The amount that an event is about: what was paid, for example, or else the total of the invoice or the order. */
export const amountOf = ({ activity, invoice, order }: Event): Money | undefined =>
  "amount" in activity
    ? activity.amount
    : "fee" in activity
      ? activity.fee
      : "total" in activity
        ? activity.total
        : (invoice?.total ?? order?.total);

const admits = <A>(allowed: ReadonlyArray<A>, actual: ReadonlyArray<A>): boolean =>
  Array.isReadonlyArrayEmpty(allowed) || Array.some(actual, (each) => Array.contains(allowed, each));

/** Whether a text has every word of one of some entries. An entry of signs that are no word, such as an accent, is in no text. */
const says = (entries: ReadonlyArray<string>, text: string): boolean => {
  const all = folded(text);
  return Array.some(entries, (entry) => {
    const words = Array.filter(String.split(/\s+/u)(folded(entry)), String.isNonEmpty);
    return Array.isReadonlyArrayNonEmpty(words) && Array.every(words, (word) => String.includes(word)(all));
  });
};

/** What somebody wrote of it in a line: the subject of a ticket, or how another program calls it. */
const wordsOf = ({ activity, ticket }: Event): string =>
  activity._tag === "EventReported" ? activity.name : (ticket?.subject ?? "");

/**
 * Whether an event is one that a hook waits for. `worth` is its amount in the currency of the operator, and the event has
 * the contact data of its customer, whether the hook tells them or not.
 */
export const fits = (conditions: HookConditions, event: Event, worth: Amount | null): boolean => {
  const { customer, domain, invoice, order, service, ticket } = event;
  // What an event is about its kind says, not what is there: a record that is gone fits no condition about it.
  const about = subjectsOf(event.activity._tag);
  const products = about.service ? [service?.product] : (order?.products ?? []);
  const isWorth = (is: (amount: number) => boolean) => !about.amount || (worth !== null && is(Math.abs(worth)));
  const { atLeast, atMost } = conditions;
  return (
    admits(conditions.groups, [customer?.group?.id]) &&
    admits(conditions.countries, [customer?.contact?.country]) &&
    (!about.words || Array.isReadonlyArrayEmpty(conditions.words) || says(conditions.words, wordsOf(event))) &&
    (!about.ticket ||
      (admits(conditions.departments, [ticket?.department.id]) &&
        admits(conditions.priorities, [ticket?.priority]) &&
        admits(conditions.ticketStatuses, [ticket?.status]))) &&
    (!(about.service || about.order) ||
      admits(
        conditions.products,
        Array.map(products, (product) => product?.id),
      )) &&
    (!about.order || admits(conditions.orderStatuses, [order?.status])) &&
    (!about.invoice || admits(conditions.invoiceStatuses, [invoice?.status])) &&
    (!about.service || admits(conditions.serviceStatuses, [service?.status])) &&
    (!about.domain || admits(conditions.domainStatuses, [domain?.status])) &&
    (atLeast === null || isWorth((amount) => amount >= atLeast)) &&
    (atMost === null || isWorth((amount) => amount <= atMost))
  );
};

const isAddress = (text: string): boolean => {
  const url = URL.parse(text);
  return url !== null && /^https?:$/.test(url.protocol) && url.username === "" && url.password === "";
};

/** Where a program listens. */
const HookAddress = Code.check(Schema.isMaxLength(2000), Schema.makeFilter(isAddress, expects("web_address")));

/** The address of a channel lets everyone write there who knows it. */
const SecretAddress = Secret.check(secretly((text) => isAddress(String.trim(text)), expects("web_address")));

/** Where a hook sends what happens. */
export const Destination = Schema.TaggedUnion({
  /** A program, which gets the event itself, with a signature. */
  Program: { url: HookAddress },
  /** Slack, and what takes its messages, such as Mattermost and Rocket.Chat. */
  Slack: { url: SecretAddress },
  Discord: { url: SecretAddress },
  Teams: { url: SecretAddress },
  Telegram: {
    /** The token of the bot that writes. */
    token: Secret,
    /** The ID of a chat, or the name of a channel with an @ before it. */
    chat: Line,
  },
  Mail: { to: Schema.Array(Email).check(Schema.isNonEmpty(), Schema.isMaxLength(20), Schema.isUnique()) },
});
export type Destination = typeof Destination.Type;

const { Discord, Program, Slack, Teams, Telegram } = Destination.cases;

/** What is sent to see whether it arrives, before there is a hook. Mails go out later, so nobody would learn it here. */
export const HookTrial = Schema.Struct({
  destination: Schema.Union([Program, Slack, Discord, Teams, Telegram]),
  /** The language of messages for people. */
  language: Language,
});
export type HookTrial = typeof HookTrial.Type;

export const Channel = Schema.Literals(Struct.keys(Destination.cases));
export type Channel = typeof Channel.Type;

const hostOf = (url: Redacted.Redacted): string => URL.parse(Redacted.value(url))?.host ?? "";

/** A destination without what is secret about it. */
export const Place = Schema.Struct({ channel: Channel, name: Schema.String });

export const placeOf = (destination: Destination): typeof Place.Type => ({
  channel: destination._tag,
  name: Destination.match(destination, {
    Program: Struct.get("url"),
    Slack: ({ url }) => hostOf(url),
    Discord: ({ url }) => hostOf(url),
    Teams: ({ url }) => hostOf(url),
    Telegram: Struct.get("chat"),
    Mail: ({ to }) => Array.join(to, ", "),
  }),
});

/** When something is told, and how. */
export const HookInput = Schema.Struct({
  name: Line,
  enabled: Schema.Boolean,
  /** Without any it tells nothing until one is chosen. */
  events: Schema.Array(EventName).check(Schema.isUnique()),
  conditions: HookConditions,
  /** Whether programs also get the address, the language, the country and the wishes of the customer. */
  withContact: Schema.Boolean,
  /** The language of messages for people. */
  language: Language,
});
export type HookInput = typeof HookInput.Type;

export const NewHook = Schema.Struct({ ...HookInput.fields, destination: Destination });
export type NewHook = typeof NewHook.Type;

/** The key with which a program finds out that an event comes from wsctl. It is shown only once. */
export const SigningSecret = Schema.Struct({ secret: Schema.Redacted(Schema.String) });

/** A hook that was just made. Only programs need the secret. */
export const MadeHook = Schema.Struct({ id: HookId, secret: Schema.NullOr(Schema.Redacted(Schema.String)) });

export const HookView = Schema.Struct({
  ...HookInput.fields,
  id: HookId,
  /** Its name is empty if the key is lost that has sealed it, so that it has to be entered again. */
  place: Place,
  /** With what events are signed, the present secret first. */
  secrets: Schema.Array(SecretView),
  /** Since when nothing has arrived, after the last event was given up. */
  failingSince: Schema.NullOr(Schema.DateTimeUtc),
});
export type HookView = typeof HookView.Type;

export const DeliveryStatus = Schema.Literals(["waiting", "delivered", "failed"]);
export type DeliveryStatus = typeof DeliveryStatus.Type;

/** One try to send an event. */
export const Attempt = Schema.Struct({
  at: Schema.DateTimeUtc,
  /** How many milliseconds it took. */
  took: Schema.Int,
  /** Missing if there was no answer at all. */
  status: Schema.NullOr(Schema.Int),
  /** The beginning of what came back, or why nothing did. */
  answer: Schema.String,
});
export type Attempt = typeof Attempt.Type;

export const DeliveryEntry = Schema.Struct({
  id: HookDeliveryId,
  event: Activity,
  customer: Schema.NullOr(Schema.Struct({ id: CustomerId, name: Schema.String })),
  status: DeliveryStatus,
  createdAt: Schema.DateTimeUtc,
  /** How often it was tried to send it. */
  attempts: Schema.Int,
  /** When it is tried the next time. Missing if it is under way, and once it has arrived or was given up. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
});
export type DeliveryEntry = typeof DeliveryEntry.Type;

export const DeliveryFilter = Schema.Struct({
  /** How it stands with them. Those that are `undelivered` wait or were given up. */
  status: Schema.optionalKey(Schema.Literals(["undelivered", ...DeliveryStatus.literals])),
  ...inParts(HookDeliveryId),
});
export type DeliveryFilter = typeof DeliveryFilter.Type;

/** What a message about an event says, by the last one that has happened. */
export const EventPreview = Schema.Struct({
  at: Schema.DateTimeUtc,
  /** Who did what. */
  title: Schema.String,
  facts: Schema.Array(Schema.Struct({ name: Schema.String, value: Schema.String })),
  /** What the link says that leads to wsctl. */
  link: Schema.NullOr(Schema.String),
});
export type EventPreview = typeof EventPreview.Type;

export const DeliveryView = Schema.Struct({
  id: HookDeliveryId,
  hook: Schema.Struct({ id: HookId, name: Schema.String, place: Place }),
  status: DeliveryStatus,
  createdAt: Schema.DateTimeUtc,
  /** When it is tried the next time. Missing if it is under way, and once it has arrived or was given up. */
  nextAt: Schema.NullOr(Schema.DateTimeUtc),
  attempts: Schema.Array(Attempt),
  event: Event,
});
export type DeliveryView = typeof DeliveryView.Type;
