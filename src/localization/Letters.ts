/**
 * What stands in each mail of wsctl, from top to bottom. A mail is a record:
 * its subject says what has happened, and below a greeting come the values with their names,
 * and at the end the page where the reader goes on. Sentences are only there
 * where a value is not enough, above all in what protects an account.
 *
 * That is the same in every language, so a catalog only has the subjects, the
 * names of the values, and the sentences. What comes of both are templates in
 * the form of Mustache: `{{name}}` stands for a fact, and what is between
 * `{{#name}}` and `{{/name}}` is only said if there is that fact.
 */
import { Array, Option, Predicate, Record } from "effect";

import { given } from "#domain/MailText";
import { type Draft, kinds, type WordedName } from "#domain/Message";
import { type Countable, numbers, type Variable } from "#domain/Templates";

/** What stands behind a name, for each that is not that of a fact by itself. */
const others = {
  account: "customer",
  answer: "event",
  answeredBy: "dueOn",
  atMost: "total",
  begin: "at",
  beginsOn: "startsOn",
  chargedNow: "invoice",
  changedBy: "amount",
  chargedOn: "day",
  closesOn: "day",
  dataUntil: "until",
  dated: "day",
  deletedOn: "until",
  // The same day for work and for signatures. In some languages the word for the day of a payment says that one owes money.
  doneBy: "dueOn",
  endsAt: "until",
  erasedOn: "until",
  expectedEnd: "until",
  firstDue: "dueOn",
  inviter: "actor",
  key: "description",
  keptUntil: "until",
  lastUsed: "at",
  formerDay: "day",
  forwarded: "mailbox",
  linkUntil: "validUntil",
  lockedUntil: "until",
  mailUser: "mailbox",
  newAddress: "email",
  openUntil: "until",
  orderNumber: "order",
  plans: "change",
  refund: "amount",
  refundedBy: "until",
  refundedVia: "payMethod",
  request: "event",
  sentAt: "at",
  soFar: "amount",
  takenBackUntil: "until",
  transaction: "reference",
  triedAs: "email",
  wanted: "event",
  withdrawnFrom: "holdings",
  work: "description",
} as const satisfies Record<string, Variable>;

/** The facts that stand in a line of their own by the name that they have. */
type Plain = Extract<
  Variable,
  | "actor"
  | "amount"
  | "at"
  | "awaitedUntil"
  | "balance"
  | "chargeOn"
  | "closing"
  | "credited"
  | "collectOn"
  | "commission"
  | "commissionFor"
  | "credit"
  | "creditorId"
  | "customer"
  | "daysLate"
  | "deposit"
  | "device"
  | "domain"
  | "dueBy"
  | "dueOn"
  | "earned"
  | "email"
  | "ending"
  | "endsOn"
  | "event"
  | "expiresOn"
  | "failures"
  | "file"
  | "holder"
  | "holdings"
  | "included"
  | "invited"
  | "invoice"
  | "ip"
  | "issuedOn"
  | "limit"
  | "mandate"
  | "maturing"
  | "member"
  | "metric"
  | "name"
  | "names"
  | "nameservers"
  | "network"
  | "note"
  | "opinion"
  | "origin"
  | "other"
  | "owner"
  | "paidOn"
  | "paidOut"
  | "payMethod"
  | "payable"
  | "payment"
  | "period"
  | "permissions"
  | "project"
  | "provider"
  | "reason"
  | "reference"
  | "referred"
  | "renewableUntil"
  | "renewal"
  | "resumesOn"
  | "rest"
  | "restOn"
  | "role"
  | "rule"
  | "server"
  | "startsOn"
  | "status"
  | "subject"
  | "supplier"
  | "suspendOn"
  | "task"
  | "taxId"
  | "time"
  | "total"
  | "until"
  | "used"
  | "username"
  | "license"
  | "validUntil"
  | "version"
  | "website"
>;

/** The values that are made of more than one fact. */
const joined = {
  price: { value: "{{price}} · {{cycle}}", needs: "price" },
  renewsOn: { value: "{{renewsOn}}{{#price}} · {{price}}{{/price}}", needs: "renewsOn" },
  service: { value: "{{product}}{{#domain}} · {{domain}}{{/domain}}", needs: "product" },
} as const satisfies Record<string, { readonly value: string; readonly needs: Variable }>;

/** Names with which no fact stands: they are above other lines, or their value is the same for everybody. */
type Fixed = "heldBack" | "incoming" | "outgoing" | "password";

/** The names of values. */
export type Label = Plain | keyof typeof joined | keyof typeof others | Fixed;

type FactOf<Name extends Label> = Name extends keyof typeof others ? (typeof others)[Name] : Name;

/** The names in front of what can be several. */
type Numbered = { readonly [Name in Label]: FactOf<Name> extends Countable ? Name : never }[Label];

/** What one is called, and what several are called. */
type Forms = Readonly<Record<(typeof numbers)[number], string>>;

/** A name that is the same in front of one as in front of several. */
export const alike = (name: string): Forms => ({ one: name, several: name });

/** What only a sentence can say. */
export type Said =
  | "accept_apart"
  | "account_made"
  | "apart"
  | "approves"
  | "ask_code"
  | "beyond"
  | "books_stay"
  | "new_server"
  | "blocked"
  | "certificate_again"
  | "certificate_due"
  | "certificate_names"
  | "certificate_proof"
  | "closed"
  | "closes"
  | "change_again"
  | "code_by_mail"
  | "credit_back"
  | "domain_ended"
  | "emergency"
  | "files_held"
  | "domain_expired"
  | "draft_waits"
  | "first_come"
  | "follow"
  | "forward_consent"
  | "former_links"
  | "former_methods"
  | "goes_on"
  | "held"
  | "invitation_expired"
  | "invited"
  | "key_replaced"
  | "unexpected"
  | "locked_password"
  | "locked_step"
  | "mailbox_password"
  | "mails_elsewhere"
  | "merged"
  | "new_password"
  | "new_price"
  | "new_prices"
  | "next_in_line"
  | "no_more_billed"
  | "now_billed"
  | "old_address"
  | "open_ways"
  | "order_received"
  | "password_stays"
  | "phone_code"
  | "reviewed"
  | "refund_booked"
  | "reopen"
  | "returned"
  | "shared"
  | "sign_out"
  | "split"
  | "step_ending"
  | "take_back"
  | "taxed"
  | "transfer_again"
  | "transfer_stopped"
  | "transfer_code"
  | "code_shown"
  | "replaced"
  | "transfer_consent"
  | "unknown"
  | "unread"
  | "unseen"
  | "waiting"
  | "withdrawal_received";

/** The mails that stand in a conversation, which mail programs know by its subject. They have a title besides. */
export type Titled =
  | "StaffAnswerUnsent"
  | "StaffAssignment"
  | "StaffHeldMail"
  | "StaffMention"
  | "StaffReplyDue"
  | "StaffTicket"
  | "StaffTicketNews"
  | "StaffTicketPlan"
  | "StaffTicketRule"
  | "TicketClosed"
  | "TicketFee"
  | "TicketLink"
  | "TicketOpened"
  | "TicketReplied";

/** What a language says in the mails. */
export interface LetterWords {
  readonly subject: Readonly<Record<WordedName, string>>;
  readonly title: Readonly<Record<Titled, string>>;
  readonly label: Readonly<Record<Exclude<Label, Numbered>, string> & Record<Numbered, Forms>>;
  readonly said: Readonly<Record<Said, string>>;
  /** Puts a name in front of a value. */
  readonly item: (name: string, value: string) => string;
}

/** A part of a mail, which stands by itself between two empty lines. */
type Part = (words: LetterWords) => string;

const lines = (...texts: ReadonlyArray<string>): string => Array.join(texts, "\n");

const isJoined = (label: Label): label is keyof typeof joined => label in joined;
const isOther = (label: Label): label is keyof typeof others => label in others;

/** A line that is left out where its fact is missing. */
interface Maybe {
  readonly maybe: Exclude<Label, Fixed>;
}
const maybe = (label: Maybe["maybe"]): Maybe => ({ maybe: label });

/** A value behind its name, which is left out where its fact is missing if that can be. */
const lineOf = (label: Maybe["maybe"], isSure: boolean, { item, label: names }: LetterWords): string => {
  const name = names[label];
  const fact = isJoined(label) ? joined[label].needs : isOther(label) ? others[label] : label;
  const row = (called: string, needs: string, value: string) =>
    isSure ? item(called, value) : given(needs, item(called, value));
  if (Predicate.isString(name)) return row(name, fact, isJoined(label) ? joined[label].value : `{{${fact}}}`);
  if (name.one === name.several) return row(name.one, fact, `{{${fact}}}`);
  // Of these the mail has the one that is right for its fact.
  return lines(
    ...Array.map(numbers, (number) => {
      const some = `${number}.${fact}`;
      return given(some, item(name[number], `{{${some}}}`));
    }),
  );
};

/** There is a password, which no mail has unless the operator has written one that does. */
const passwordApart: Part = ({ item, label, said }) => given("password", item(label.password, said.apart));

/** Whoever reads a quote that is for somebody else can open no page, and it is accepted in another way. */
const accepting: Part = ({ said }) => lines("{{link}}", `{{^link}}${said.accept_apart}{{/link}}`);

/** Values below each other, each with its name in front. */
const rows =
  (...entries: ReadonlyArray<Maybe | Maybe["maybe"] | Part>): Part =>
  (words) =>
    lines(
      ...Array.map(entries, (entry) => {
        if (Predicate.isString(entry)) return lineOf(entry, true, words);
        return Predicate.isFunction(entry) ? entry(words) : lineOf(entry.maybe, false, words);
      }),
    );

const say =
  (key: Said): Part =>
  ({ said }) =>
    said[key];

const plain =
  (text: string): Part =>
  () =>
    text;

const link = plain("{{link}}");
const code = plain("{{code}}");
const message = plain("{{message}}");
const details = plain(given("details", "{{details}}"));
/** Of what it consists, and who does what of it. */
const steps = plain("{{#steps}}\n{{step}}{{#assignee}} · {{assignee}}{{/assignee}}\n\n{{/steps}}");
const event = plain(given("event", "{{event}}"));
/** Where the money goes, for whoever sends it themselves. */
const transfer = plain(given("transfer", "{{transfer}}"));

/** What something costs, line by line, and below that all of it. */
const cost: Part = (words) => lines("{{items}}", lineOf("total", true, words));

/** What a person wrote, below their name. */
const saidBy = (who: "actor" | "customer"): Part => plain(`{{${who}}}{{#at}} · {{at}}{{/at}}\n{{message}}`);
/** What was written before that, the latest first. */
const earlier = plain("{{#earlier}}\n{{actor}} · {{at}}\n{{message}}\n\n{{/earlier}}");
const by = (who: "actor" | "customer"): Part => plain(`{{${who}}}\n{{message}}`);

/** With what a mail program gets to a mailbox. The two lines are the same everywhere, as no server has others. */
const mailServers: Part = (words) =>
  lines(
    rows("mailUser", maybe("server"))(words),
    words.item(words.label.incoming, "IMAP, 993, SSL/TLS"),
    words.item(words.label.outgoing, "SMTP, 465, SSL/TLS"),
  );

const parts: Readonly<Record<WordedName, ReadonlyArray<Part>>> = {
  Welcome: [say("account_made"), rows(maybe("name"), "email"), link],
  VerifyEmail: [
    // Whoever has just made an account hears of both at once.
    ({ said }) => given("customer", said.account_made),
    rows(maybe("account"), "email", "until"),
    event,
    link,
  ],
  ResetPassword: [rows("email", maybe("device"), maybe("origin"), "until"), say("password_stays"), link],
  SignInCode: [code, rows("until", "device", maybe("origin")), say("ask_code")],
  PasswordCode: [code, rows("until", "device", maybe("origin")), say("ask_code")],
  ConfirmationCode: [say("approves"), code, rows("until", "device", maybe("origin")), say("ask_code")],
  AccountCode: [code, rows("email", "until", "device", maybe("origin")), say("ask_code")],
  PhoneCode: [code, rows("until"), say("phone_code")],
  MailCodesOff: [rows("device", maybe("origin")), say("open_ways")],
  SignInServiceOff: [rows("email"), say("code_by_mail"), link],
  PasswordLocked: [rows("lockedUntil", "device", maybe("origin")), say("locked_password")],
  SecondStepLocked: [rows("lockedUntil", "device", maybe("origin")), say("locked_step"), link],
  SecondStepsEnding: [rows("endsAt"), say("step_ending"), link],
  Invitation: [say("account_made"), rows("email", "until"), link],
  AccountInvitation: [say("invited"), rows("account", "until"), link],
  MemberInvited: [rows("invited", "account", "permissions"), say("unknown"), link],
  InvitationDeclined: [rows("invited", "account")],
  InvitationWanted: [rows("invited", "account"), say("invitation_expired"), link],
  PermissionsRequested: [rows("member", "account", "permissions", "time", maybe("reason")), link],
  PermissionsGranted: [rows("account", "permissions", maybe("until")), link],
  PermissionsDeclined: [rows("account", "permissions")],
  EmailChanged: [rows("newAddress"), say("old_address"), say("unknown")],
  EmailReplaced: [rows("newAddress", "takenBackUntil"), say("take_back"), link],
  SignInChanged: [say("new_password")],
  NewSignIn: [rows("at", "device", maybe("origin")), say("sign_out"), link],
  KeyEnding: [rows("account", "key", "ending", "endsAt", maybe("lastUsed")), say("key_replaced"), link],
  AddressChanged: [rows("newAddress"), say("mails_elsewhere"), say("unknown")],
  OwnerChanged: [rows("account", "owner"), say("former_methods"), say("unknown")],
  AccountsMerged: [rows("account", "other", "email"), say("merged"), say("unknown")],
  AccountsSplit: [rows("account", "other", "email"), say("split"), say("unknown")],
  AccountOffered: [rows("account", "owner", "openUntil"), link],
  OfferDeclined: [rows("invited", "account")],
  AccountCloses: [rows("account", "closesOn", maybe("erasedOn")), say("closes"), say("unknown"), link],
  AccountStays: [rows("account"), link],
  AccountClosed: [rows("account", maybe("erasedOn")), say("closed"), say("unknown")],
  DataLoaded: [rows("account", "at"), say("sign_out"), link],
  DataRequested: [rows("account", "request", "answeredBy"), link],
  DataRequestWithdrawn: [rows("account", "request"), say("unknown"), link],
  DataTold: [message, rows("account", maybe("dataUntil")), link],
  ErasureDeclined: [rows("account", "reason"), message, say("reviewed"), link],
  DataRequestPostponed: [rows("account", "request", "answeredBy", "reason"), link],
  ErasurePlanned: [rows("account", "erasedOn"), say("books_stay"), say("unknown")],
  SignatureWanted: [rows("file", maybe("doneBy")), link],
  OrderConfirmation: [
    say("order_received"),
    cost,
    rows(maybe("balance"), maybe("dueOn"), maybe("beginsOn")),
    transfer,
    event,
    plain(given("unreserved", "{{unreserved}}")),
    plain(given("todo", "{{todo}}")),
    link,
    plain(given("withdrawal", "{{withdrawal}}")),
  ],
  OrderCancelled: [message, rows(maybe("refund"), maybe("credited")), link],
  ContractWithdrawn: [
    say("withdrawal_received"),
    rows("customer", "email", "orderNumber", "withdrawnFrom", "sentAt", maybe("refund"), maybe("refundedBy")),
    link,
  ],
  InvoiceCreated: [cost, rows("issuedOn", "dueOn", "balance", maybe("chargeOn"), maybe("payMethod")), transfer, link],
  InvoiceReminder: [rows("balance", "dueOn", maybe("chargeOn"), maybe("payMethod")), transfer, link],
  InvoiceOverdue: [rows("balance", "dueOn", maybe("holdings"), maybe("suspendOn")), transfer, link],
  SuspensionMoved: [rows("balance", "dueOn", maybe("holdings"), maybe("formerDay"), "suspendOn"), transfer, link],
  InvoiceHeld: [rows("balance", "dueOn", maybe("awaitedUntil"), maybe("holdings"), maybe("suspendOn")), transfer, link],
  InvoicePaid: [cost, rows("paidOn", maybe("payMethod"), maybe("beginsOn")), link],
  PaymentPending: [
    rows(
      "invoice",
      "balance",
      maybe("collectOn"),
      maybe("payMethod"),
      maybe("mandate"),
      maybe("creditorId"),
      maybe("awaitedUntil"),
    ),
    link,
  ],
  PaymentFailed: [
    rows(
      maybe("holdings"),
      "balance",
      "dueOn",
      maybe("payMethod"),
      maybe("at"),
      maybe("reason"),
      maybe("chargeOn"),
      maybe("suspendOn"),
    ),
    link,
  ],
  ChargeAhead: [rows("balance", "chargedOn", "payMethod"), link],
  ChargeImpossible: [rows("balance", "dueOn"), link],
  PayMethodEnding: [rows("payMethod", "validUntil"), link],
  PayMethodWanted: [say("replaced"), rows("payMethod"), link],
  PaymentReminder: [rows("invoice", "balance", "dueOn", maybe("daysLate"), maybe("awaitedUntil")), transfer, link],
  PaymentRequested: [rows("invoice", "balance", "firstDue"), transfer, link],
  PaymentShared: [say("shared"), message, rows("invoice", "balance", "dueOn", "linkUntil"), link],
  PaymentReceipt: [rows("customer", "invoice", "total")],
  MethodRequested: [rows("account", maybe("chargedNow"), maybe("balance"), "linkUntil"), say("unseen"), link],
  PaymentRefunded: [rows("amount", "refundedVia", "invoice"), link],
  PaymentCredited: [rows("amount", "invoice", "credit"), link],
  PaymentRecorded: [
    rows("amount", "dated", maybe("transaction"), maybe("invoice"), maybe("balance"), maybe("credit")),
    link,
  ],
  PayoutRecorded: [rows("amount", "dated", "payMethod", maybe("transaction"), maybe("credit")), link],
  CreditChanged: [rows("changedBy", "reason", "credit"), link],
  CreditNoteIssued: [rows("note", "invoice", "total", "reason"), link],
  DebitNoteIssued: [rows("note", "invoice", "total", "reason", "balance", "dueOn"), transfer, link],
  ServiceWelcome: [
    rows(
      maybe("domain"),
      maybe("server"),
      maybe("ip"),
      maybe("nameservers"),
      maybe("username"),
      passwordApart,
      maybe("license"),
      maybe("renewsOn"),
    ),
    link,
  ],
  ServicePassword: [rows("service", "until"), link],
  ForwardRequested: [rows("customer", "forwarded", "linkUntil"), say("forward_consent"), link],
  PassGiven: [rows("service", "customer", "linkUntil"), link],
  MailboxSettings: [mailServers, say("mailbox_password")],
  ServiceSuspended: [rows("service", "reason", maybe("resumesOn")), link],
  SuspendedUnpaid: [rows("service", "invoice", "balance", "dueOn"), event, transfer, link],
  ServiceUnsuspended: [rows("service"), link],
  ServiceMoved: [rows("service", maybe("server"), maybe("ip"), maybe("nameservers")), say("new_server"), link],
  ServiceChanged: [rows("service", maybe("price")), link],
  ChangeDropped: [rows("service", "wanted"), say("change_again"), link],
  PricesChanged: [plain("{{items}}"), rows(maybe("reason")), say("new_price"), event, link],
  DiscountChanged: [plain("{{items}}"), say("new_prices"), link],
  CyclesChanged: [plain("{{items}}"), link],
  UsageWarning: [rows("service", "metric", "used", "included"), say("beyond"), link],
  UsageLimitReached: [rows("service", "soFar", "limit"), say("goes_on"), link],
  CancellationReceived: [rows("service", maybe("endsOn"), maybe("deletedOn")), link],
  ServiceEnding: [rows("service", "endsOn", maybe("deletedOn"), maybe("reason")), link],
  ServiceKept: [rows("service", maybe("renewsOn")), link],
  LastDayAhead: [rows("service", "endsOn", maybe("deletedOn"), maybe("plans")), link],
  CertificateEnding: [rows("service", "validUntil"), say("certificate_due"), link],
  CertificateWanted: [say("certificate_names"), rows("service"), link],
  CertificateProof: [say("certificate_proof"), rows("service", "names"), link],
  CertificateIssued: [rows("service", "names", maybe("website")), link],
  CertificateRefused: [say("certificate_again"), rows("service", "names"), link],
  ServiceEnded: [rows("service", maybe("deletedOn"))],
  DeletionAhead: [rows("service", "deletedOn", "invoice", "balance"), link],
  ServiceDeletedSoon: [rows("service", "deletedOn"), link],
  HoldingsGiven: [rows("holdings"), say("no_more_billed"), say("unknown")],
  HoldingsTaken: [rows("holdings"), say("now_billed"), link],
  DomainRegistered: [rows("domain", maybe("expiresOn")), link],
  TransferCodeMissing: [rows("domain"), say("transfer_code"), link],
  DomainTransferBegun: [rows("domain"), say("transfer_consent"), link],
  DomainTransferred: [rows("domain", maybe("expiresOn")), link],
  DomainTransferFailed: [rows("domain", maybe("reason")), say("transfer_again"), link],
  DomainTransferStopped: [rows("domain", "reason"), say("transfer_stopped"), link],
  DomainRenewed: [rows("domain", maybe("expiresOn")), link],
  DomainFree: [rows("domain"), say("first_come"), link],
  DomainOffered: [rows("domain", maybe("expiresOn"), "openUntil"), link],
  DomainOfferDeclined: [rows("invited", "domain")],
  TransferCodeSent: [rows("domain", "linkUntil"), say("code_shown"), link],
  DomainOrdered: [plain("{{items}}"), rows("linkUntil"), link],
  DomainExpiring: [
    rows("domain", "expiresOn", "renewal", maybe("invoice"), maybe("balance"), maybe("dueOn"), "renewableUntil"),
    link,
  ],
  DomainExpired: [
    rows("domain", "expiresOn", "renewableUntil", "renewal", maybe("invoice"), maybe("balance")),
    say("domain_expired"),
    link,
  ],
  DomainEnded: [rows("domain", "expiresOn"), say("domain_ended")],
  TicketOpened: [rows("subject"), link],
  TicketReplied: [saidBy("actor"), link, earlier],
  TicketLink: [rows("subject", "validUntil"), say("former_links"), link],
  TicketFee: [rows("work", "atMost", "validUntil"), link],
  TicketClosed: [rows("subject", maybe("opinion")), say("reopen"), link],
  TicketOpinion: [rows("subject"), link],
  MailRefused: [rows(maybe("subject"), "reason"), say("unread")],
  VersionReleased: [rows(maybe("version"), "dated"), plain(given("message", "{{message}}")), link],
  IssueTold: [message, rows("status", maybe("expectedEnd")), link],
  WorkAhead: [rows("begin", maybe("expectedEnd")), message, link],
  IssueSummary: [message, link],
  StockWaitInvited: [say("waiting"), rows("validUntil"), link],
  StockArrived: [rows("keptUntil"), say("next_in_line"), link],
  FollowerInvited: [say("follow"), rows("validUntil"), link],
  QuoteDelivered: [rows("subject"), cost, rows("validUntil"), accepting],
  QuoteShared: [rows("customer", "subject"), plain(given("message", "{{message}}")), cost, rows("validUntil"), link],
  QuoteEnding: [rows("subject"), cost, rows("validUntil"), accepting],
  QuoteAccepted: [rows("subject"), cost, rows(maybe("deposit"), "dueOn", maybe("rest"), maybe("restOn")), link],
  QuoteMessage: [rows("subject"), by("actor"), link],
  ProjectMessage: [by("actor"), link],
  TaskWaiting: [rows("project", "task", maybe("doneBy")), link],
  TaskAnswered: [rows("project", "task", "answer"), details, message, link],
  CommissionPaid: [rows("amount")],
  PayoutRequested: [rows("amount", "holder", "ending"), say("unknown")],
  PayoutSent: [rows("amount", maybe("holder"), maybe("ending"), "reference")],
  PayoutDeclined: [rows("amount", "reason"), say("credit_back")],
  AffiliateTerms: [rows("commission", "commissionFor", "startsOn"), link],
  AffiliateMonthly: [rows("referred", "earned", "paidOut"), rows("payable", "maturing"), link],
  Statement: [rows("period", "closing"), link],
  TaxIdUnknown: [rows("taxId"), say("taxed"), link],
  StaffNewOrder: [rows("customer"), cost, link],
  StaffTicket: [by("customer"), link],
  StaffHeldMail: [say("held"), by("customer"), link],
  // What a colleague has to know comes before what the customer has asked.
  StaffAssignment: [details, by("customer"), link],
  StaffWork: [rows("task", maybe("subject"), "actor"), link],
  StaffCancellation: [rows("customer", "service", "endsOn", maybe("reason")), link],
  StaffContractWithdrawn: [
    rows("customer", "orderNumber", "withdrawnFrom", "sentAt", maybe("refund"), maybe("refundedBy")),
    link,
  ],
  StaffQuoteAnswered: [rows("customer", "subject", "answer", "total"), link],
  StaffQuoteMessage: [rows("customer", "subject", maybe("event")), details, message, link],
  StaffProfileChanged: [plain("{{changes}}"), link],
  StaffDataRequest: [rows("customer", "request", "answeredBy"), message, link],
  StaffFileReceived: [rows("customer", "file"), link],
  StaffReplyDue: [rows("dueBy"), by("customer"), link],
  StaffAnswerUnsent: [rows("reason"), say("draft_waits"), by("customer"), link],
  StaffTicketRule: [rows("rule"), by("customer"), link],
  StaffTicketPlan: [by("customer"), link],
  StaffTicketNews: [rows("actor", "event"), message, link],
  StaffMention: [by("actor"), link],
  StaffProjectNews: [rows("actor", "event"), link],
  StaffProjectMention: [by("actor"), link],
  StaffNoteMention: [by("actor"), link],
  StaffDigest: [plain("{{#entries}}\n{{at}} · {{subject}}\n{{link}}\n\n{{/entries}}")],
  StaffFailure: [rows("task", maybe("subject"), "reason"), link],
  StaffTodo: [rows(maybe("doneBy")), details, steps, link],
  StaffSetup: [rows("customer", "service"), link],
  StaffView: [details, link],
  StaffReports: [
    rows("period"),
    plain(
      "{{#reports}}\n{{report}}\n{{details}}\n{{#reason}}\n{{reason}}\n{{/reason}}\n{{#link}}\n{{link}}\n{{/link}}\n\n{{/reports}}",
    ),
  ],
  StaffSummary: [
    plain("{{details}}"),
    rows(maybe("failures")),
    ({ label }) => given("heldBack", lines(label.heldBack, "{{heldBack}}")),
    link,
  ],
  StaffEvent: [plain("{{details}}"), link],
  StaffDispute: [rows("customer", "amount", "payment", "provider", "reason", maybe("dueBy")), link],
  StaffDisputeDecided: [rows("customer", "amount", "payment", "provider"), plain("{{event}}"), link],
  StaffRefundFailed: [rows("customer"), plain("{{event}}"), say("refund_booked"), link],
  StaffDelivery: [rows("customer", maybe("reason")), link],
  StaffClearance: [rows("customer", maybe("reason"), maybe("dueBy")), link],
  StaffSupplierInvoice: [rows("supplier", "total", "issuedOn", maybe("dueOn")), link],
  StaffMailReturned: [rows("email", maybe("customer"), "reason"), say("returned"), link],
  StaffCampaignHalted: [rows("reason"), link],
  StaffServer: [link],
  StaffReported: [rows(maybe("customer")), details, link],
  StaffVisitorBlocked: [rows("network", "triedAs", "lockedUntil"), say("blocked"), link],
  StaffEmergencySignIn: [rows("at", "device", maybe("origin")), say("emergency"), link],
  StaffFilesHeld: [rows("file", maybe("reason")), say("files_held"), link],
  StaffDomains: [plain("{{items}}"), link],
  StaffKeyEnding: [rows("key", "ending", "endsAt", maybe("lastUsed")), say("key_replaced"), link],
  StaffInvitation: [rows(maybe("inviter"), "role", "email", "until"), say("unexpected"), link],
};

/** Whoever reads a mail is called by their name, as far as it is known. */
const greeting = "{{greeting}}";

/** The mails with what one of the staff has written, which begins with their own greeting. */
export const written: ReadonlyArray<WordedName> = ["TicketReplied", "QuoteMessage", "ProjectMessage"];

/** What begins the first line of a text that has its own title. */
const heading = "# ";

/** The templates of all mails in the words of a language. */
export const draftsOf = (words: LetterWords): Readonly<Record<WordedName, Draft>> => {
  const titles: Readonly<Record<string, string>> = words.title;
  return Record.map(parts, (of, name) => ({
    subject: words.subject[name],
    body: Array.join(
      [
        ...Option.match(Record.get(titles, name), { onNone: () => [], onSome: (title) => [`${heading}${title}`] }),
        // Staff get many of them, and want to see what it is about at once.
        ...(kinds[name] === "staff" || Array.contains(written, name) ? [] : [greeting]),
        ...Array.map(of, (part) => part(words)),
      ],
      "\n\n",
    ),
  }));
};
