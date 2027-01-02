/** The templates of the mails, in which operators replace the words of wsctl by their own. */
import { Array, Option, Record, Schema, String, Struct } from "effect";

import { FieldKey } from "./CustomFields.ts";
import { EmailLogId, ProductId, TemplateFileId, TemplateId, TemplateVersionId } from "./Ids.ts";
import { Language } from "./Language.ts";
import { Destination } from "./Mailings.ts";
import { Draft, kinds, letsIn, Purpose, Topic, TranslatedDraft, type WordedName } from "./Message.ts";
import type { Permission } from "./Permission.ts";
import { maxAttachments } from "./Support.ts";
import { Email, Line } from "./Text.ts";
import { TranslatedLine } from "./Translated.ts";
import { MailKind } from "./Vocabulary.ts";

/** The names by which a template refers to facts. A name means the same in every message that has it. */
export const Variable = Schema.Literals([
  "actor",
  "amount",
  "assignee",
  "at",
  "awaitedUntil",
  "collectOn",
  "creditorId",
  "mandate",
  "balance",
  "change",
  "changes",
  "chargeOn",
  "closing",
  "commission",
  "commissionFor",
  "code",
  "company",
  "count",
  "credit",
  "credited",
  "customer",
  "cycle",
  "day",
  "daysLate",
  "deposit",
  "description",
  "details",
  "device",
  "document",
  "domain",
  "domains",
  "dueBy",
  "dueOn",
  "earlier",
  "earned",
  "email",
  "ending",
  "entries",
  "endsOn",
  "event",
  "expiresOn",
  "failures",
  "file",
  "other",
  "heldBack",
  "fields",
  "greeting",
  "holder",
  "holdings",
  "included",
  "invited",
  "invoice",
  "invoices",
  "ip",
  "issuedOn",
  "items",
  "limit",
  "lines",
  "link",
  "maturing",
  "member",
  "message",
  "metric",
  "name",
  "names",
  "nameservers",
  "network",
  "note",
  "notice",
  "opinion",
  "order",
  "origin",
  "owner",
  "paidOn",
  "paidOut",
  "password",
  "payMethod",
  "payable",
  "payment",
  "period",
  "permissions",
  "price",
  "product",
  "project",
  "provider",
  "quote",
  "reason",
  "reference",
  "referred",
  "renewableUntil",
  "renewal",
  "renewsOn",
  "report",
  "reports",
  "rest",
  "restOn",
  "resumesOn",
  "role",
  "rule",
  "server",
  "serviceFields",
  "services",
  "share",
  "signature",
  "signInService",
  "startsOn",
  "status",
  "step",
  "steps",
  "subject",
  "supplier",
  "suspendOn",
  "task",
  "taxId",
  "ticket",
  "time",
  "todo",
  "total",
  "transfer",
  "unpaid",
  "unreserved",
  "until",
  "used",
  "mailbox",
  "username",
  "license",
  "validUntil",
  "version",
  "view",
  "website",
  "withdrawal",
]);
export type Variable = typeof Variable.Type;

/** What every template can say: who writes, and who reads. */
export const common = ["company", "greeting", "name", "signature"] as const satisfies ReadonlyArray<Variable>;

/**
 * The variables that are lists, and what there is to say about each entry.
 * That stands between `{{#lines}}` and `{{/lines}}`, for example.
 */
export const lists = {
  domains: ["domain", "expiresOn", "link"],
  earlier: ["actor", "at", "message"],
  entries: ["at", "subject", "link"],
  invoices: ["invoice", "balance", "dueOn", "link"],
  lines: ["description", "amount"],
  reports: ["report", "details", "reason", "link"],
  services: ["product", "domain", "server", "link"],
  steps: ["step", "assignee"],
} as const satisfies Partial<Record<Variable, ReadonlyArray<Variable>>>;
export type List = keyof typeof lists;

/**
 * The variables that have a text for each custom field, by its key. A template
 * names one after a dot, such as `{{fields.origin}}`. Passwords are none of them.
 */
export const keyed = ["fields", "serviceFields"] as const satisfies ReadonlyArray<Variable>;
export type Keyed = (typeof keyed)[number];

/** The variables that can name several of a kind, so that the word in front of them depends on how many it is. */
export const countable = [
  "holdings",
  "invoice",
  "nameservers",
  "permissions",
] as const satisfies ReadonlyArray<Variable>;
export type Countable = (typeof countable)[number];

/**
 * How many of them a mail names. After one of these and a dot, a variable is only there if it is so many: a template says
 * `{{one.invoice}}` behind the word for one invoice, and `{{several.invoice}}` behind the word for more.
 */
export const numbers = ["one", "several"] as const;

const isAmong =
  <Name extends string>(names: ReadonlyArray<Name>) =>
  (name: string): name is Name =>
    Array.some(names, (one) => one === name);
const isCountable = isAmong(countable);
const isNumber = isAmong(numbers);
const isKeyed = isAmong(keyed);
const isKey = Schema.is(FieldKey);

/** The variable that a template names, whatever number stands in front of it and whatever field behind it. */
export const variableIn = (name: string): string => {
  const [first, second = first] = String.split(name, ".");
  return isNumber(first) ? second : first;
};

/**
 * Whether a template can name something: a variable, a field of one that has them, such as `fields.origin`, or one that is
 * only there in a number, such as `several.invoice`.
 */
export const isKnown = (name: string, variables: ReadonlyArray<string>): boolean => {
  const [first, second, ...rest] = String.split(name, ".");
  if (!Array.contains(variables, variableIn(name)) || Array.isReadonlyArrayNonEmpty(rest)) return false;
  if (second === undefined) return !isKeyed(first);
  return isNumber(first) ? isCountable(second) : isKeyed(first) && isKey(second);
};

/** The variables that are the address of a page. */
export const pages = ["change", "link", "opinion"] as const satisfies ReadonlyArray<Variable>;

/** The variables with which someone gets in somewhere. A mail shows them such that they are easy to copy. */
export const accesses = [
  "code",
  "ip",
  "license",
  "nameservers",
  "password",
  "server",
  "serviceFields",
  "username",
] as const satisfies ReadonlyArray<Variable>;

const ofService = [
  "product",
  "domain",
  "server",
  "ip",
  "nameservers",
  "username",
  "password",
  "license",
  "serviceFields",
  "renewsOn",
  "price",
  "link",
] as const;
const ofDomain = ["domain", "expiresOn", "link"] as const;
const ofInvoice = ["invoice", "items", "lines", "total", "balance", "dueOn", "link"] as const;

/** Where the money goes if whoever pays sends it from their bank. Without that, all of it is empty. */

/**
 * What the template of each message can say besides. What a message may lack,
 * such as the domain of a service, is empty then.
 */
const ofMessages = {
  Welcome: ["email", "link"],
  VerifyEmail: ["customer", "email", "until", "event", "link"],
  ResetPassword: ["email", "until", "device", "origin", "link"],
  SignInCode: ["code", "until", "device", "origin"],
  PasswordCode: ["code", "until", "device", "origin"],
  ConfirmationCode: ["code", "until", "device", "origin"],
  AccountCode: ["code", "email", "until", "device", "origin"],
  PhoneCode: ["code", "until"],
  MailCodesOff: ["device", "origin"],
  SignInServiceOff: ["signInService", "email", "link"],
  PasswordLocked: ["until", "device", "origin"],
  SecondStepLocked: ["until", "device", "origin", "link"],
  SecondStepsEnding: ["until", "link"],
  Invitation: ["email", "until", "link"],
  AccountInvitation: ["customer", "until", "link"],
  MemberInvited: ["customer", "invited", "permissions", "link"],
  InvitationDeclined: ["customer", "invited"],
  InvitationWanted: ["customer", "invited", "link"],
  PermissionsRequested: ["customer", "member", "permissions", "time", "reason", "link"],
  PermissionsGranted: ["customer", "permissions", "until", "link"],
  PermissionsDeclined: ["customer", "permissions"],
  EmailChanged: ["email"],
  EmailReplaced: ["email", "until", "link"],
  SignInChanged: ["change"],
  NewSignIn: ["at", "device", "origin", "link"],
  KeyEnding: ["customer", "description", "ending", "until", "at", "link"],
  AddressChanged: ["email"],
  OwnerChanged: ["customer", "owner"],
  AccountsMerged: ["customer", "other", "email"],
  AccountsSplit: ["customer", "other", "email"],
  AccountOffered: ["customer", "owner", "until", "link"],
  OfferDeclined: ["customer", "invited"],
  AccountCloses: ["customer", "day", "until", "link"],
  AccountStays: ["customer", "link"],
  AccountClosed: ["customer", "until"],
  DataLoaded: ["customer", "at", "link"],
  DataRequested: ["customer", "event", "dueOn", "link"],
  DataRequestWithdrawn: ["customer", "event", "link"],
  DataTold: ["customer", "message", "until", "link"],
  ErasureDeclined: ["customer", "reason", "message", "link"],
  DataRequestPostponed: ["customer", "event", "dueOn", "reason", "link"],
  ErasurePlanned: ["customer", "until"],
  SignatureWanted: ["file", "dueOn", "link"],
  OrderConfirmation: [
    "order",
    "items",
    "lines",
    "total",
    "balance",
    "dueOn",
    "transfer",
    "event",
    "unreserved",
    "todo",
    "startsOn",
    "link",
    "withdrawal",
  ],
  OrderCancelled: ["order", "message", "amount", "credited", "link"],
  ContractWithdrawn: ["order", "holdings", "customer", "email", "at", "amount", "until", "link"],
  InvoiceCreated: [...ofInvoice, "issuedOn", "chargeOn", "payMethod", "transfer"],
  InvoiceReminder: ["invoice", "balance", "dueOn", "chargeOn", "payMethod", "transfer", "link"],
  InvoiceOverdue: ["invoice", "balance", "dueOn", "daysLate", "notice", "holdings", "suspendOn", "transfer", "link"],
  SuspensionMoved: ["invoice", "balance", "dueOn", "holdings", "day", "suspendOn", "transfer", "link"],
  InvoiceHeld: ["invoice", "event", "balance", "dueOn", "awaitedUntil", "holdings", "suspendOn", "transfer", "link"],
  InvoicePaid: ["invoice", "items", "lines", "total", "paidOn", "payMethod", "startsOn", "link"],
  PaymentPending: ["invoice", "balance", "awaitedUntil", "collectOn", "payMethod", "mandate", "creditorId", "link"],
  PaymentFailed: [
    "invoice",
    "holdings",
    "balance",
    "dueOn",
    "payMethod",
    "at",
    "reason",
    "chargeOn",
    "suspendOn",
    "link",
  ],
  ChargeAhead: ["invoice", "balance", "day", "payMethod", "description", "link"],
  ChargeImpossible: ["invoice", "balance", "dueOn", "link"],
  PayMethodEnding: ["payMethod", "description", "validUntil", "link"],
  PayMethodWanted: ["payMethod", "link"],
  PaymentReminder: ["invoice", "balance", "dueOn", "daysLate", "awaitedUntil", "transfer", "link"],
  PaymentRequested: ["invoice", "balance", "dueOn", "transfer", "link"],
  PaymentShared: ["customer", "message", "invoice", "balance", "dueOn", "validUntil", "link"],
  PaymentReceipt: ["customer", "invoice", "total"],
  MethodRequested: ["customer", "invoice", "balance", "validUntil", "link"],
  PaymentRefunded: ["invoice", "amount", "payMethod", "link"],
  PaymentCredited: ["invoice", "amount", "credit", "link"],
  PaymentRecorded: ["amount", "day", "reference", "invoice", "balance", "credit", "link"],
  PayoutRecorded: ["amount", "day", "payMethod", "reference", "credit", "link"],
  CreditChanged: ["amount", "reason", "credit", "link"],
  CreditNoteIssued: ["note", "invoice", "reason", "total", "link"],
  DebitNoteIssued: ["note", "invoice", "reason", "total", "balance", "dueOn", "transfer", "link"],
  ServiceWelcome: ofService,
  ServicePassword: ["product", "domain", "until", "link"],
  ForwardRequested: ["mailbox", "customer", "validUntil", "link"],
  PassGiven: ["product", "domain", "customer", "validUntil", "link"],
  MailboxSettings: ["mailbox", "server"],
  ServiceSuspended: ["product", "domain", "reason", "resumesOn", "link"],
  SuspendedUnpaid: ["product", "domain", "invoice", "balance", "dueOn", "transfer", "event", "link"],
  ServiceUnsuspended: ["product", "domain", "link"],
  ServiceMoved: ["product", "domain", "server", "ip", "nameservers", "link"],
  ServiceChanged: ["product", "domain", "price", "cycle", "link"],
  ChangeDropped: ["product", "domain", "event", "link"],
  PricesChanged: ["day", "items", "lines", "reason", "event", "link"],
  DiscountChanged: ["items", "lines", "link"],
  CyclesChanged: ["cycle", "items", "lines", "link"],
  UsageWarning: ["product", "domain", "metric", "share", "used", "included", "link"],
  UsageLimitReached: ["product", "domain", "amount", "limit", "link"],
  CancellationReceived: ["product", "domain", "endsOn", "until", "link"],
  ServiceEnding: ["product", "domain", "endsOn", "until", "reason", "link"],
  ServiceKept: ["product", "domain", "renewsOn", "price", "link"],
  LastDayAhead: ["product", "domain", "endsOn", "until", "change", "link"],
  CertificateEnding: ["product", "domain", "validUntil", "link"],
  CertificateWanted: ["product", "domain", "link"],
  CertificateProof: ["product", "domain", "names", "link"],
  CertificateIssued: ["product", "domain", "names", "website", "link"],
  CertificateRefused: ["product", "domain", "names", "link"],
  ServiceEnded: ["product", "domain", "until"],
  DeletionAhead: ["product", "domain", "until", "invoice", "balance", "link"],
  ServiceDeletedSoon: ["product", "domain", "until", "link"],
  HoldingsGiven: ["holdings"],
  HoldingsTaken: ["holdings", "link"],
  DomainRegistered: ofDomain,
  TransferCodeMissing: ["domain", "link"],
  DomainTransferBegun: ["domain", "link"],
  DomainTransferred: ofDomain,
  DomainTransferFailed: ["domain", "reason", "link"],
  DomainTransferStopped: ["domain", "reason", "link"],
  DomainRenewed: ofDomain,
  DomainFree: ["domain", "link"],
  DomainOffered: ["domain", "customer", "expiresOn", "until", "link"],
  DomainOfferDeclined: ["domain", "invited"],
  TransferCodeSent: ["domain", "validUntil", "link"],
  DomainOrdered: ["todo", "items", "validUntil", "link"],
  DomainExpiring: ["domain", "expiresOn", "renewableUntil", "renewal", "invoice", "balance", "dueOn", "link"],
  DomainExpired: ["domain", "expiresOn", "renewableUntil", "renewal", "invoice", "balance", "link"],
  DomainEnded: ["domain", "expiresOn"],
  TicketOpened: ["ticket", "subject", "link"],
  TicketReplied: ["ticket", "subject", "actor", "at", "message", "link", "earlier"],
  TicketClosed: ["ticket", "subject", "link", "opinion"],
  TicketOpinion: ["ticket", "subject", "link"],
  TicketLink: ["ticket", "subject", "link", "validUntil"],
  TicketFee: ["ticket", "subject", "description", "total", "validUntil", "link"],
  MailRefused: ["subject", "reason"],
  VersionReleased: ["file", "version", "day", "message", "link"],
  IssueTold: ["subject", "status", "message", "until", "link"],
  WorkAhead: ["subject", "message", "at", "until", "link"],
  IssueSummary: ["subject", "message", "link"],
  StockWaitInvited: ["product", "validUntil", "link"],
  StockArrived: ["product", "until", "link"],
  FollowerInvited: ["validUntil", "link"],
  QuoteDelivered: ["quote", "subject", "items", "lines", "total", "validUntil", "link"],
  QuoteShared: ["customer", "message", "quote", "subject", "items", "lines", "total", "validUntil", "link"],
  QuoteEnding: ["quote", "subject", "items", "lines", "total", "validUntil", "link"],
  QuoteAccepted: ["quote", "subject", "items", "lines", "total", "deposit", "rest", "dueOn", "restOn", "link"],
  QuoteMessage: ["quote", "subject", "actor", "message", "link"],
  ProjectMessage: ["project", "actor", "message", "link"],
  TaskWaiting: ["project", "task", "dueOn", "link"],
  TaskAnswered: ["project", "task", "event", "details", "message", "link"],
  CommissionPaid: ["amount"],
  PayoutRequested: ["amount", "holder", "ending"],
  PayoutSent: ["amount", "holder", "ending", "reference"],
  PayoutDeclined: ["amount", "reason"],
  AffiliateTerms: ["startsOn", "commission", "commissionFor", "link"],
  AffiliateMonthly: ["period", "referred", "earned", "paidOut", "payable", "maturing", "link"],
  Statement: ["period", "closing", "link"],
  TaxIdUnknown: ["taxId", "link"],
  StaffNewOrder: ["order", "customer", "items", "lines", "total", "link"],
  StaffTicket: ["ticket", "customer", "subject", "message", "link"],
  StaffHeldMail: ["ticket", "customer", "subject", "message", "link"],
  StaffAssignment: ["actor", "details", "ticket", "customer", "subject", "message", "link"],
  StaffWork: ["actor", "task", "subject", "link"],
  StaffCancellation: ["customer", "product", "domain", "endsOn", "reason", "link"],
  StaffContractWithdrawn: ["customer", "order", "holdings", "at", "amount", "until", "link"],
  StaffQuoteAnswered: ["quote", "subject", "customer", "event", "total", "link"],
  StaffQuoteMessage: ["quote", "subject", "customer", "event", "details", "message", "link"],
  StaffProfileChanged: ["customer", "changes", "link"],
  StaffDataRequest: ["customer", "event", "dueOn", "message", "link"],
  StaffFileReceived: ["customer", "file", "link"],
  StaffReplyDue: ["dueBy", "ticket", "customer", "subject", "message", "link"],
  StaffAnswerUnsent: ["reason", "ticket", "customer", "subject", "message", "link"],
  StaffTicketRule: ["rule", "ticket", "customer", "subject", "message", "link"],
  StaffTicketPlan: ["ticket", "customer", "subject", "message", "link"],
  StaffTicketNews: ["actor", "event", "ticket", "subject", "message", "link"],
  StaffMention: ["actor", "ticket", "subject", "message", "link"],
  StaffProjectNews: ["actor", "event", "project", "link"],
  StaffProjectMention: ["actor", "project", "message", "link"],
  StaffNoteMention: ["actor", "customer", "message", "link"],
  StaffDigest: ["day", "entries"],
  StaffFailure: ["task", "subject", "reason", "link"],
  StaffTodo: ["todo", "details", "steps", "dueOn", "link"],
  StaffSetup: ["customer", "product", "domain", "link"],
  StaffView: ["view", "count", "details", "link"],
  StaffReports: ["period", "reports"],
  StaffSummary: ["day", "details", "failures", "heldBack", "link"],
  StaffEvent: ["event", "details", "link"],
  StaffDispute: ["customer", "amount", "payment", "provider", "reason", "dueBy", "link"],
  StaffDisputeDecided: ["customer", "amount", "payment", "provider", "event", "link"],
  StaffRefundFailed: ["customer", "event", "link"],
  StaffDelivery: ["customer", "event", "reason", "link"],
  StaffClearance: ["customer", "event", "reason", "dueBy", "link"],
  StaffSupplierInvoice: ["document", "supplier", "total", "issuedOn", "dueOn", "link"],
  StaffMailReturned: ["email", "customer", "reason", "link"],
  StaffCampaignHalted: ["event", "reason", "link"],
  StaffServer: ["event", "link"],
  StaffReported: ["event", "customer", "details", "link"],
  StaffVisitorBlocked: ["network", "email", "until", "link"],
  StaffEmergencySignIn: ["actor", "at", "device", "origin", "link"],
  StaffFilesHeld: ["file", "reason", "link"],
  StaffDomains: ["items", "link"],
  StaffKeyEnding: ["description", "ending", "until", "at", "link"],
  StaffInvitation: ["actor", "role", "email", "until", "link"],
} as const satisfies Record<WordedName, ReadonlyArray<Variable>>;

/**
 * The pages to which every mail leads at its end: where somebody ends news and offers or what they follow without an
 * account, where customers choose what they hear of the network and which mails they get, and how the network is.
 */
export const FootPage = Schema.Literals(["unsubscribe", "following", "mails", "network"]);
export type FootPage = typeof FootPage.Type;

/** A message that has a template. */
export const TemplateName = Schema.Literals(Struct.keys(ofMessages));
export type TemplateName = typeof TemplateName.Type;
const isMessage = Schema.is(TemplateName);

/** The messages that tell people if somebody else gets in as them. */
const warnings: ReadonlyArray<TemplateName> = [
  "AccountCloses",
  "AccountClosed",
  "AccountsMerged",
  "AccountsSplit",
  // The law wants its reader to have it.
  "ContractWithdrawn",
  "EmailChanged",
  "EmailReplaced",
  "NewSignIn",
  "OwnerChanged",
  "PasswordLocked",
  "SecondStepLocked",
  "SecondStepsEnding",
  "SignInChanged",
];

/**
 * What administrators need to change how a message is sent. Whoever writes the words around a link or a code that lets
 * people in could have it sent to them, and whoever switches off a warning would not be noticed.
 */
export const needOfTemplate = (template: string): Permission =>
  isMessage(template) && (letsIn(template) || Array.contains(warnings, template)) ? "all" : "settings.change";

/** What words can say besides, by what they are for. */
export const facts = {
  ...ofMessages,
  Customer: ["email", "unpaid", "invoices", "services", "domains", "link"],
  Service: ofService,
  Domain: ofDomain,
  Invoice: [...ofMessages.InvoiceCreated, "paidOn", "startsOn"],
  Project: ["project", "status", "dueOn", "link"],
  Cart: ["holdings", "link"],
} as const satisfies Record<Purpose, ReadonlyArray<Variable>>;

/** The variables that words for a purpose have besides the common ones. */
export type VariableOf<Name extends Purpose> = (typeof facts)[Name][number];

/** The words that can have a link. Those for the end of a service are a product's own, which have more to say. */
type Leading = "ServiceEnded" | { readonly [Name in Purpose]: "link" extends VariableOf<Name> ? Name : never }[Purpose];

/** What the reader does on the page to which each mail leads. The button that leads there says it. */
const actions = {
  Welcome: "sign_in",
  SignInServiceOff: "sign_in",
  VerifyEmail: "confirm_address",
  ResetPassword: "choose_password",
  Invitation: "choose_password",
  SecondStepsEnding: "keep_second_step",
  EmailReplaced: "take_back",
  NewSignIn: "see_sign_ins",
  KeyEnding: "replace_key",
  SecondStepLocked: "choose_password",
  AccountInvitation: "accept_invitation",
  MemberInvited: "see_members",
  InvitationWanted: "see_members",
  PermissionsRequested: "see_members",
  PermissionsGranted: "see_account",
  AccountOffered: "see_accounts",
  AccountCloses: "see_account",
  AccountStays: "see_account",
  DataLoaded: "see_sign_ins",
  DataRequested: "see_data",
  DataRequestWithdrawn: "see_data",
  DataTold: "see_data",
  ErasureDeclined: "see_data",
  DataRequestPostponed: "see_data",
  OrderConfirmation: "see_order",
  OrderCancelled: "see_order",
  ContractWithdrawn: "see_order",
  InvoiceCreated: "see_invoice",
  InvoiceReminder: "pay",
  InvoiceOverdue: "pay",
  SuspensionMoved: "pay",
  InvoiceHeld: "see_invoice",
  InvoicePaid: "see_invoice",
  PaymentPending: "see_invoice",
  PaymentFailed: "pay",
  ChargeAhead: "see_invoice",
  ChargeImpossible: "pay",
  PayMethodEnding: "see_pay_methods",
  PayMethodWanted: "add_pay_method",
  PaymentReminder: "pay",
  PaymentRequested: "pay",
  PaymentShared: "pay",
  MethodRequested: "add_pay_method",
  PaymentRefunded: "see_invoice",
  PaymentCredited: "see_invoice",
  PaymentRecorded: "see_statement",
  PayoutRecorded: "see_statement",
  CreditChanged: "see_credit",
  CreditNoteIssued: "see_invoice",
  DebitNoteIssued: "pay",
  ServiceWelcome: "see_service",
  ServicePassword: "see_password",
  ForwardRequested: "answer_request",
  PassGiven: "sign_in",
  ServiceSuspended: "see_service",
  SuspendedUnpaid: "pay",
  ServiceUnsuspended: "see_service",
  ServiceMoved: "see_service",
  ServiceChanged: "see_service",
  ChangeDropped: "see_service",
  ServiceEnding: "see_service",
  ServiceKept: "see_service",
  LastDayAhead: "see_service",
  CertificateEnding: "see_service",
  CertificateWanted: "see_service",
  CertificateProof: "see_service",
  CertificateIssued: "see_service",
  CertificateRefused: "see_service",
  ServiceEnded: "see_service",
  DeletionAhead: "pay",
  ServiceDeletedSoon: "see_service",
  HoldingsTaken: "see_products",
  PricesChanged: "see_products",
  DiscountChanged: "see_products",
  CyclesChanged: "see_products",
  UsageWarning: "see_service",
  UsageLimitReached: "see_service",
  CancellationReceived: "see_service",
  DomainRegistered: "see_domain",
  TransferCodeMissing: "see_domain",
  DomainTransferBegun: "see_domain",
  DomainTransferred: "see_domain",
  DomainTransferFailed: "see_domain",
  DomainTransferStopped: "see_domain",
  DomainRenewed: "see_domain",
  DomainFree: "order_domain",
  DomainOffered: "see_offer",
  TransferCodeSent: "show_code",
  DomainOrdered: "answer_request",
  DomainExpiring: "see_domain",
  DomainExpired: "see_domain",
  TicketOpened: "see_ticket",
  TicketReplied: "answer",
  TicketClosed: "see_ticket",
  TicketOpinion: "rate",
  TicketLink: "see_ticket",
  TicketFee: "see_ticket",
  VersionReleased: "see_download",
  IssueTold: "see_issue",
  WorkAhead: "see_issue",
  IssueSummary: "see_issue",
  StockWaitInvited: "confirm_address",
  StockArrived: "order_product",
  FollowerInvited: "confirm_address",
  QuoteDelivered: "see_quote",
  QuoteShared: "see_quote",
  QuoteEnding: "see_quote",
  QuoteAccepted: "see_invoice",
  QuoteMessage: "see_quote",
  ProjectMessage: "see_project",
  TaskWaiting: "see_project",
  TaskAnswered: "see_project",
  SignatureWanted: "see_files",
  AffiliateTerms: "see_commissions",
  AffiliateMonthly: "see_commissions",
  Statement: "see_statement",
  TaxIdUnknown: "check_details",
  Customer: "see_account",
  Service: "see_service",
  Domain: "see_domain",
  Invoice: "see_invoice",
  Project: "see_project",
  Cart: "see_cart",
  StaffNewOrder: "see_order",
  StaffTicket: "see_ticket",
  StaffHeldMail: "see_ticket",
  StaffAssignment: "see_ticket",
  StaffWork: "see_work",
  StaffCancellation: "see_service",
  StaffContractWithdrawn: "see_order",
  StaffQuoteAnswered: "see_quote",
  StaffQuoteMessage: "see_quote",
  StaffProfileChanged: "see_customer",
  StaffDataRequest: "answer_request",
  StaffFileReceived: "see_files",
  StaffReplyDue: "see_ticket",
  StaffAnswerUnsent: "see_ticket",
  StaffTicketRule: "see_ticket",
  StaffTicketPlan: "see_ticket",
  StaffTicketNews: "see_ticket",
  StaffMention: "see_ticket",
  StaffProjectNews: "see_project",
  StaffProjectMention: "see_project",
  StaffNoteMention: "see_notes",
  StaffFailure: "see_failures",
  StaffTodo: "see_todo",
  StaffSetup: "see_service",
  StaffView: "see_view",
  StaffSummary: "see_day",
  StaffEvent: "open",
  StaffDispute: "see_dispute",
  StaffDisputeDecided: "see_dispute",
  StaffRefundFailed: "see_payment",
  StaffDelivery: "see_invoice",
  StaffClearance: "see_invoice",
  StaffSupplierInvoice: "see_invoice",
  StaffMailReturned: "see_mail",
  StaffCampaignHalted: "see_campaign",
  StaffServer: "see_servers",
  StaffReported: "open",
  StaffVisitorBlocked: "see_blocks",
  StaffEmergencySignIn: "open",
  StaffFilesHeld: "open",
  StaffDomains: "see_differences",
  StaffKeyEnding: "replace_key",
  StaffInvitation: "accept_invitation",
} as const satisfies Record<Leading, string>;
export type MailAction = (typeof actions)[Leading];
const known: Readonly<Record<string, MailAction>> = actions;

export const actionOf = (purpose: Purpose): Option.Option<MailAction> => Record.get(known, purpose);

/** Everything that words for a purpose can refer to. What goes to customers has the custom fields of their account. */
export const variablesOf = (purpose: Purpose): ReadonlyArray<Variable> => [
  ...common,
  ...(kinds[purpose] === "staff" ? [] : (["fields"] as const)),
  ...facts[purpose],
];

const Addresses = Schema.Array(Email).check(Schema.isMaxLength(10), Schema.isUnique());

/** Who sends the mails of a template, and who gets them besides. */
export const Delivery = Schema.Struct({
  /** Otherwise it is the company. */
  senderName: Schema.NullOr(Line),
  /** Otherwise it is the address of the mail account. The mail server has to accept it. */
  senderAddress: Schema.NullOr(Email),
  /** Everyone who gets the mail sees these. */
  copies: Addresses,
  /** Nobody sees these. */
  blindCopies: Addresses,
});
export type Delivery = typeof Delivery.Type;

export const usualDelivery: Delivery = { senderName: null, senderAddress: null, copies: [], blindCopies: [] };

/** A file that goes along with every mail of a template. */
export const TemplateFile = Schema.Struct({ id: TemplateFileId, name: Schema.String, size: Schema.Int });
export type TemplateFile = typeof TemplateFile.Type;

/** The same in a form. Files that are to go along besides come with it. */
export const DeliveryInput = Schema.Struct({
  ...Delivery.fields,
  /** Those of the files that stay. */
  files: Schema.Array(TemplateFileId).check(Schema.isMaxLength(maxAttachments)),
});
export type DeliveryInput = typeof DeliveryInput.Type;

const equipment = { delivery: Delivery, files: Schema.Array(TemplateFile) };

/** A message of wsctl, or a template of the operator's own. */
export const TemplateKey = Schema.Union([TemplateName, TemplateId]);
export type TemplateKey = typeof TemplateKey.Type;

/** How many mails were sent with a template in the last 30 days, and when the last of them was. */
export const Lately = Schema.Struct({ sent: Schema.Int, lastAt: Schema.NullOr(Schema.DateTimeUtc) });
export type Lately = typeof Lately.Type;

/** For how many days they are counted. */
export const countedDays = 30;

/** A template in the list of them. */
export const TemplateEntry = Schema.Struct({
  message: TemplateName,
  kind: MailKind,
  /** The languages in which the operator replaced the words of wsctl. */
  replaced: Schema.Array(Language),
  /** Those of them in which wsctl has other words by now than when the operator last looked at them. */
  behind: Schema.Array(Language),
  /**
   * The languages of its readers in which it still has the words of wsctl, although the operator has replaced them in
   * another one. They are those that customers can choose, and for mails to staff those of the administrators.
   */
  missing: Schema.Array(Language),
  /** The message is not sent. */
  disabled: Schema.Boolean,
  lately: Lately,
});
export type TemplateEntry = typeof TemplateEntry.Type;

/** What a template says in a language. */
export const TemplateText = Schema.Struct({
  language: Language,
  draft: Draft,
  /** What wsctl itself says. */
  original: Draft,
  /** What the button says that leads to the page of the mail, if there is one. */
  button: Schema.NullOr(Schema.String),
});
export type TemplateText = typeof TemplateText.Type;

/** A template as it is used in each language. */
export const TemplateView = Schema.Struct({
  ...TemplateEntry.fields,
  variables: Schema.Array(Variable),
  /** One for each language that there is. */
  texts: Schema.NonEmptyArray(TemplateText),
  ...equipment,
});
export type TemplateView = typeof TemplateView.Type;

/** The words of a message of wsctl with which staff can begin a mail of their own. */
export const Beginning = Schema.Struct({ message: TemplateName, drafts: TranslatedDraft });
export type Beginning = typeof Beginning.Type;

/** What a template says in a language, or in English if it is asked for one that is not here. */
export const textIn = ({ texts }: Pick<TemplateView, "texts">, language: Language): TemplateText =>
  Option.getOrElse(
    Array.findFirst(texts, (text) => text.language === language),
    () => texts[0],
  );

/** The words that a template had in one language from a time on. */
export const TemplateVersion = Schema.Struct({
  id: TemplateVersionId,
  language: Language,
  draft: Draft,
  /** Who wrote them, unless they are no administrator any more. */
  admin: Schema.NullOr(Schema.String),
  createdAt: Schema.DateTimeUtc,
});
export type TemplateVersion = typeof TemplateVersion.Type;

/** What is done with several messages at once. */
export const TemplatesChange = Schema.Struct({
  messages: Schema.NonEmptyArray(TemplateName).check(Schema.isUnique()),
  /** They are sent, or not any more, or say in every language what wsctl says. */
  change: Schema.Literals(["on", "off", "restore"]),
});
export type TemplatesChange = typeof TemplatesChange.Type;

/** Words to look at before they are used, and what they are for. */
export const Attempt = Schema.Struct({
  purpose: Purpose,
  language: Language,
  draft: Draft,
  /** The mail whose facts they say: one of the log, or one that is still to be sent. Without it the facts are made up. */
  specimen: Schema.NullOr(Schema.Union([EmailLogId, Destination])),
});
export type Attempt = typeof Attempt.Type;

/** A mail that went out, with whose facts other words can be tried. */
export const Specimen = Schema.Struct({
  id: EmailLogId,
  /** The name of the customer who got it. */
  customer: Schema.String,
  subject: Schema.String,
});
export type Specimen = typeof Specimen.Type;

/** Something that a mail can say. */
export const Known = Schema.Struct({
  /**
   * As a template names it, such as `balance`, or `fields.origin` for a custom field of the customer. `one.invoice` is only
   * there if the mail is about one invoice, and `several.invoice` if it is about more.
   */
  name: Schema.String,
  /** What a custom field is called. */
  label: Schema.NullOr(TranslatedLine),
  /** What it is, which is blank if there is nothing to say. */
  value: Schema.String,
});
export type Known = typeof Known.Type;

/**
 * A template of the operator's own, for mails that staff write by hand. One
 * about a service can welcome the customers of a product as well.
 */
export const OwnTemplateInput = Schema.Struct({
  /** Only staff see it. */
  name: Line,
  topic: Topic,
  drafts: TranslatedDraft,
});
export type OwnTemplateInput = typeof OwnTemplateInput.Type;

/** What it is about stays, as its text depends on that. */
export const OwnTemplateEdit = OwnTemplateInput.mapFields(Struct.omit(["topic"]));
export type OwnTemplateEdit = typeof OwnTemplateEdit.Type;

export const OwnTemplateView = Schema.Struct({
  ...OwnTemplateInput.fields,
  id: TemplateId,
  ...equipment,
  lately: Lately,
  /** The languages that customers can choose and in which it says nothing. */
  missing: Schema.Array(Language),
  /** The products whose customers it welcomes, or takes leave of. */
  products: Schema.Array(
    Schema.Struct({ id: ProductId, name: TranslatedLine, use: Schema.Literals(["welcome", "farewell"]) }),
  ),
});
export type OwnTemplateView = typeof OwnTemplateView.Type;

/** A template of the operator's own by its name. */
export const OwnTemplateName = Schema.Struct({ id: TemplateId, name: OwnTemplateInput.fields.name });
export type OwnTemplateName = typeof OwnTemplateName.Type;

/** A mail as it arrives. The text and the HTML say the same. */
export const Rendition = Schema.Struct({
  subject: Schema.String,
  /** What a list of mails shows beside the subject. */
  preview: Schema.String,
  text: Schema.String,
  html: Schema.String,
});
export type Rendition = typeof Rendition.Type;
