/** The pages for customers and visitors. Every link is printed from here, so that none leads to nowhere. */
import { Array, Option, Schema, Struct } from "effect";
import { Route } from "effect/ui";

import { Obstacle } from "#domain/Applications";
import { Quantity, Years } from "#domain/Cart";
import { AnnouncementFilter, FindingKind } from "#domain/Content";
import { OwnCorrectionFilter } from "#domain/Corrections";
import { SignInPart } from "#domain/Credentials";
import { OwnCreditFilter } from "#domain/Credit";
import { OwnFileFilter } from "#domain/CustomerFiles";
import { Given } from "#domain/CustomFields";
import { Cycle } from "#domain/Cycle";
import { DataRequestKind } from "#domain/DataRequests";
import { MemberDeeds } from "#domain/History";
import {
  ApiKeyId,
  AnnouncementId,
  CategoryId,
  CommissionId,
  ContactId,
  CorrectionId,
  CustomerFileId,
  CustomerId,
  DomainId,
  DownloadId,
  DownloadVersionId,
  EmailLogId,
  ErrandId,
  InvoiceId,
  JointPaymentId,
  NetworkIssueId,
  OrderId,
  PayMethodId,
  PayableId,
  PayoutId,
  ProjectId,
  ProjectTaskId,
  QuoteId,
  ServiceId,
  StockWaitId,
  TicketFeeId,
  TransactionId,
  HeldId,
} from "#domain/Ids";
import { OwnInvoiceFilter } from "#domain/Invoices";
import { KeyFilter } from "#domain/Keys";
import { Language } from "#domain/Language";
import { MailFilter } from "#domain/Mail";
import { GatewayName, ModuleName } from "#domain/Modules";
import { OrderFilter } from "#domain/Orders";
import { OwnDomainPart } from "#domain/OwnDomains";
import { OwnProductFilter } from "#domain/OwnProducts";
import { KeptOutcome, OwnChargeFilter, Unpaid } from "#domain/Payments";
import { inFrontOf, PluginPageName } from "#domain/PluginPages";
import { OwnProjectFilter } from "#domain/Projects";
import { PromotionCode } from "#domain/Promotions";
import { OwnQuoteFilter } from "#domain/Quotes";
import { letsIn, LinkSecret } from "#domain/SecretAddress";
import { ServicePart } from "#domain/Services";
import { SpanFilter } from "#domain/Spans";
import { DomainSource, DomainState, Narrowing } from "#domain/Store";
import { OwnTicketFilter, TicketNumber } from "#domain/Support";
import { HostName, NameLanguage, Line, OptionalLine, Slug } from "#domain/Text";
import { VersionInAddress } from "#domain/Versions";
import { DomainExtra } from "#domain/Vocabulary";
import { RecordKind, RecordUse } from "#domain/Zone";

const text = Schema.optional(Schema.String);
const New = Schema.Literal("new");

/** The parts of the page about signing in, each of which is changed in front of it. */
const SecurityPart = Schema.Literals([...SignInPart.literals, "email"]);
export type SecurityPart = typeof SecurityPart.Type;

/**
 * What came of the payment of an order: what a processor says to whoever comes back unpaid, or that it goes on with what
 * was chosen at the checkout, where they may have wanted what they pay with to be kept.
 */
export const OrderPayment = Schema.Literals([...Unpaid.literals, "begun", "begun_keeping"]);

/** The pages about a service beside its first one, some of which have a form in front of them. */
const servicePart = {
  form: Schema.optionalKey(
    Schema.Literals([
      "mailbox",
      "forward",
      "limit",
      "key",
      "wordpress",
      "database",
      "ftp",
      "task",
      "certificate",
      "place",
    ]),
  ),
  /** The mailbox, the forwarded name or the user that the form is about. Without one it is for a new one. */
  address: Schema.optionalKey(Schema.String),
  /** Which addresses are listed, if not all. */
  show: Schema.optionalKey(Schema.Literals(["mailbox", "forward"])),
  /** The backup that is gone back to, in front of the others. */
  backup: Schema.optionalKey(Schema.String),
};
export const ServicePartSearch = Schema.Struct(servicePart);

/** What stands in front of the page of a machine: how it is made anew, or the name to which one of its addresses leads back. */
const serviceDeeds = {
  ...inFrontOf,
  do: Schema.optionalKey(Schema.Literal("reinstall")),
  reverse: Schema.optionalKey(Schema.String),
  /** What only its panel does with it. */
  deed: Schema.optionalKey(ModuleName),
};
export const ServiceDeeds = Schema.Struct(serviceDeeds);

/** The pages about a domain beside its first one. */
const domainPart = {
  /** What is entered in front of the page. */
  form: Schema.optionalKey(Schema.Literals(["new", "import", "mail", "web", "site"])),
  /** The record or the forward that is changed there. */
  record: Schema.optionalKey(Schema.String),
  /** What narrows the records down. */
  search: Schema.optionalKey(OptionalLine),
  kind: Schema.optionalKey(RecordKind),
  use: Schema.optionalKey(RecordUse),
};

/** What a list of products shows of its part, and the form for those that are ticked, which stands in front of it. */
const productSearch = {
  ...Struct.omit(OwnProductFilter.fields, ["part"]),
  form: Schema.optionalKey(Schema.Literal("domains")),
};

/** What every link into the store can bring along: the code of a promotion, which comes into the cart. */
const linked = { promotion: Schema.optionalKey(PromotionCode) };

/**
 * What a link chooses of a product, so that a website, a mail or an advertisement leads to just what it speaks of. What
 * is offered no longer is left out and said on the page, so an ID may be one that nothing has.
 */
export const ProductWish = Schema.Struct({
  cycle: Schema.optionalKey(Cycle),
  quantity: Schema.optionalKey(Schema.FiniteFromString.pipe(Schema.decodeTo(Quantity))),
  /** Values of its options, each as `id`, or as `id:3` for so many of it. */
  choice: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Its add-ons in the same way. */
  addon: Schema.optionalKey(Schema.Array(Schema.String)),
  /** How one wants to come by the domain for it. */
  domain: Schema.optionalKey(DomainSource),
  /** What that domain is called, or the server. */
  name: text,
  /** What that domain has besides. */
  extra: Schema.optionalKey(Schema.Array(DomainExtra)),
});
export type ProductWish = typeof ProductWish.Type;

export const CustomerRoute = Route.union({
  Home: Route.make("/"),

  Store: Route.make("/store", { search: { name: text, ...linked } }),
  ProductGroup: Route.make("/store/:group", {
    params: { group: Slug },
    /** How often one wants to pay. */
    search: { cycle: Schema.optionalKey(Cycle), ...linked },
  }),
  Product: Route.make("/store/:group/:product", {
    params: { group: Slug, product: Slug },
    search: {
      ...ProductWish.fields,
      ...linked,
      /** Whoever comes goes straight on to order what the link has chosen, if there is nothing left to say. */
      to: Schema.optionalKey(Schema.Literal("checkout")),
      /** What was kept of it for whoever has waited for it. */
      kept: Schema.optionalKey(StockWaitId),
      /** What is in the cart of it already and is changed. */
      item: Schema.optionalKey(Schema.String),
      /** The costs of the first year stand in front of it. */
      price: Schema.optionalKey(Schema.Literal("year")),
    },
  }),
  /** Products and domains that are sold together. */
  Bundle: Route.make("/bundles/:bundle", {
    params: { bundle: Slug },
    search: {
      ...linked,
      /** What the parts share that are in the cart already and are changed. */
      set: Schema.optionalKey(Schema.String),
    },
  }),
  /** Where a link from a mail leads with which somebody shows that an address is theirs that is to hear of a product. */
  ConfirmWait: Route.make("/waiting/:token", { params: { token: Schema.String } }),
  /** Whoever has a domain elsewhere can bring it here. */
  DomainSearch: Route.make("/domain-search", {
    search: {
      name: text,
      ...linked,
      ...Narrowing.fields,
      /** Only names in it are shown. */
      state: Schema.optionalKey(DomainState),
      /** A whole list of names, one in each line, of which those without an extension get the one that is looked for. */
      names: Schema.optionalKey(Schema.String),
      /** For how long the domains of a list shall be had. */
      years: Schema.optionalKey(Schema.FiniteFromString.pipe(Schema.decodeTo(Years))),
      /** The language of a name in other letters than a to z, if it is not the one that is likely. */
      nameLanguage: Schema.optionalKey(NameLanguage),
      /** What stands in front of the search. */
      form: Schema.optionalKey(Schema.Literals(["transfer", "record"])),
      /** The domain that is to come here, also in front of it. */
      transfer: Schema.optionalKey(HostName),
    },
  }),
  /** What the registry says of a name, such as who has it. */
  Whois: Route.make("/domain-search/:name", { params: { name: HostName } }),
  /** The link of an affiliate, which leads on to a page of the store with all that its address chooses, or to the first. */
  Referral: Route.make("/a/:code", { params: { code: Line }, search: { to: text } }),
  /** A link that counts who follows it, and leads on to any page. */
  TrackingLink: Route.make("/l/:slug", { params: { slug: Slug } }),
  Checkout: Route.make("/checkout", {
    search: {
      ...linked,
      /** What stands in front of the order. */
      form: Schema.optionalKey(Schema.Literals(["signIn", "registrant", "handOn"])),
      /** The domain of which there is more to choose, also in front of it. */
      domain: Schema.optionalKey(HostName),
      /** Whoever comes back from another service makes their account with it. */
      with: Schema.optionalKey(Schema.Literal("elsewhere")),
      /** Whoever comes to the cart that is kept with them has to be signed in. */
      own: Schema.optionalKey(Schema.Literal("yes")),
    },
  }),

  /** `over` is there if somebody was signed in until now. */
  SignIn: Route.make("/login", { search: { next: text, over: Schema.optionalKey(Schema.Literal("yes")) } }),
  /** Whoever has forgotten the password, or signs in without it, goes on there with a code from a mail. */
  SignInCode: Route.make("/login/code", {
    search: { next: text, for: Schema.optionalKey(Schema.Literal("password")) },
  }),
  /** What helps whoever has lost the second step. Another device of theirs is first, as it takes no longer than a minute. */
  Recover: Route.make("/login/recover", {
    search: { next: text, way: Schema.optionalKey(Schema.Literals(["code", "staff"])) },
  }),
  /** Where somebody keeps the second step that staff were asked to take away. */
  KeepSecondStep: Route.make("/login/keep/:token", { params: { token: LinkSecret } }),
  RestoreEmail: Route.make("/login/restore/:token", { params: { token: LinkSecret } }),
  /** Whoever comes back from another service with which they sign in may make an account with it. */
  Register: Route.make("/register", {
    search: {
      next: text,
      /** Values of custom fields that a link gives, as `key:value`. */
      field: Schema.optionalKey(Schema.Array(Given)),
    },
  }),
  /** Where another service sends back whoever signs in there. */
  SignInWith: Route.make("/login/with/:slug", {
    params: { slug: Slug },
    search: {
      code: text,
      state: text,
      error: text,
      /**
       * Whether they become somebody new here instead of connecting it with who they are, or go there to show again that it
       * is them.
       */
      do: Schema.optionalKey(Schema.Literals(["register", "confirm"])),
    },
  }),
  /** Where a service sends back whoever shows a second step on its pages. What it says stands in the address as well. */
  SecondStepAt: Route.make("/login/step/:service", {
    params: { service: ModuleName },
    search: {
      state: text,
      /** Whether they go there to show again that it is them. */
      do: Schema.optionalKey(Schema.Literal("confirm")),
    },
  }),
  ChoosePassword: Route.make("/password/:token", { params: { token: LinkSecret } }),
  /** Where a mail leads that has a link to the new password of a service. */
  ServicePassword: Route.make("/service-password/:token", { params: { token: LinkSecret } }),
  /** Where somebody says whether mail of a customer may be forwarded to them. */
  ForwardConsent: Route.make("/forward/:token", { params: { token: LinkSecret } }),
  /** Where somebody gets into the control panel of a website of a customer who has sent them a link. */
  GuestPanel: Route.make("/access/:token", { params: { token: LinkSecret } }),
  VerifyEmail: Route.make("/verify/:token", { params: { token: LinkSecret } }),
  /** Where the invitation into the account of somebody else leads. */
  Invitation: Route.make("/invitation/:token", {
    params: { token: LinkSecret },
    /** Whoever is new can sign in with another address than the one to which the invitation went. */
    search: { do: Schema.optionalKey(Schema.Literal("address")) },
  }),
  /** Where a link leads with which a program of the operator signs someone in. */
  Enter: Route.make("/enter/:token", { params: { token: LinkSecret }, search: { next: text } }),
  Unsubscribe: Route.make("/unsubscribe/:token", { params: { token: Schema.String } }),

  /** The accounts that someone gets into. Whoever was on the way to somewhere goes on there. */
  Accounts: Route.make("/accounts", {
    search: {
      next: text,
      do: Schema.optionalKey(Schema.Literal("new")),
      /** Whoever has just closed their account comes here, where it is no more. */
      closed: Schema.optionalKey(Schema.Literal("yes")),
      /** The account that somebody is about to leave. */
      leave: Schema.optionalKey(CustomerId),
    },
  }),
  /** With `edit` there is in front of it how the account gets another owner, or is closed. */
  Account: Route.make("/account", {
    search: { edit: Schema.optionalKey(Schema.Literals(["owner", "closing"])), ...inFrontOf },
  }),
  /** What is kept about the customer. With `ask` there is in front of it what they ask staff to do with that. */
  OwnData: Route.make("/account/data", { search: { ask: Schema.optionalKey(DataRequestKind) } }),
  Security: Route.make("/account/security", {
    search: {
      edit: Schema.optionalKey(SecurityPart),
      /** The service at which they set up a second step. */
      step: Schema.optionalKey(ModuleName),
    },
  }),
  /** Where someone allows another program of the operator to learn who they are. */
  Consent: Route.make("/consent", { search: { request: Schema.String } }),
  /** Where they read why that cannot be. */
  ConsentStopped: Route.make("/consent/stopped", { search: { why: Obstacle } }),
  /** Where somebody signs out because another program of the operator asks for it. */
  Parting: Route.make("/sign-out", { search: { request: Schema.String } }),
  Members: Route.make("/account/members", {
    search: {
      do: Schema.optionalKey(Schema.Literal("invite")),
      /** Where a part of the list of staff who were in the account begins. */
      before: Schema.optionalKey(ErrandId),
    },
  }),
  Member: Route.make("/account/members/:id", { params: { id: ContactId }, search: MemberDeeds.fields }),
  OwnKeys: Route.make("/account/keys", { search: { state: Schema.optionalKey(KeyFilter) } }),
  NewKey: Route.make("/account/keys/new"),
  OwnKey: Route.make("/account/keys/:id", {
    params: { id: ApiKeyId },
    search: { form: Schema.optionalKey(Schema.Literal("replace")) },
  }),
  Contacts: Route.make("/account/contacts", { search: { edit: Schema.optionalKey(Schema.Union([New, ContactId])) } }),
  /** With `edit` there is in front of it how a file is sent: a new one, or this one with a signature. */
  Files: Route.make("/account/files", {
    search: { ...OwnFileFilter.fields, edit: Schema.optionalKey(Schema.Union([New, CustomerFileId])) },
  }),
  /** A mail that is open stands beside the others. */
  Mails: Route.make("/account/mails", { search: { ...MailFilter.fields, open: Schema.optionalKey(EmailLogId) } }),
  /** What stands in front of it: the form that adds one, one that is changed, or one that is to be deleted. */
  PayMethods: Route.make("/account/payment-methods", {
    search: {
      form: Schema.optionalKey(Schema.Literal("add")),
      edit: Schema.optionalKey(PayMethodId),
      remove: Schema.optionalKey(PayMethodId),
      kept: Schema.optionalKey(KeptOutcome),
      ...OwnChargeFilter.fields,
    },
  }),
  Affiliate: Route.make("/account/affiliate", {
    search: {
      commissions: Schema.optionalKey(CommissionId),
      payouts: Schema.optionalKey(PayoutId),
      /** The product to which the link leads that is given to others. */
      to: text,
      /** What stands in front of the page. */
      form: Schema.optionalKey(Schema.Literals(["payout", "qr", "billing"])),
    },
  }),

  /** All that someone has and had. Each part of it that goes on has a page of its own. */
  Products: Route.make("/products", {
    search: { part: Schema.optionalKey(Schema.Literal("ended")), ...productSearch },
  }),
  Sites: Route.make("/sites", { search: productSearch }),
  Services: Route.make("/services", { search: productSearch }),
  /** A website is found by its domain, and also by its ID, as any other service is. */
  Site: Route.make("/sites/:domain", { params: { domain: HostName }, search: serviceDeeds }),
  SitePart: Route.make("/sites/:domain/:part", {
    params: { domain: HostName, part: ServicePart },
    search: servicePart,
  }),
  /** Another domain for a website, beginning with the name that somebody looks for. */
  NewSiteDomain: Route.make("/sites/:domain/domains/new", {
    params: { domain: HostName },
    search: { name: Schema.optionalKey(Schema.String) },
  }),
  Service: Route.make("/services/:id", { params: { id: ServiceId }, search: serviceDeeds }),
  ServicePart: Route.make("/services/:id/:part", {
    params: { id: ServiceId, part: ServicePart },
    search: servicePart,
  }),
  /** All that is paid for again and again. The form is open for those that the address names. */
  Renewals: Route.make("/renewals", {
    search: { renew: Schema.optionalKey(Schema.Array(HeldId)) },
  }),
  Domains: Route.make("/domains", {
    search: {
      ...productSearch,
      /** The domain of another customer that somebody can take over, in front of the list. */
      offer: Schema.optionalKey(DomainId),
      /** The domains that somebody renews by their names, whoever has them. */
      renew: Schema.optionalKey(Schema.Array(HostName)),
    },
  }),
  /** A domain is found by its name. */
  Domain: Route.make("/domains/:name", { params: { name: HostName }, search: inFrontOf }),
  DomainPart: Route.make("/domains/:name/:part", {
    params: { name: HostName, part: OwnDomainPart },
    search: domainPart,
  }),
  DomainServers: Route.make("/domains/:name/dns/servers", { params: { name: HostName } }),
  DomainHosts: Route.make("/domains/:name/dns/hosts", { params: { name: HostName } }),
  Projects: Route.make("/projects", { search: OwnProjectFilter.fields }),
  Project: Route.make("/projects/:id", {
    params: { id: ProjectId },
    search: {
      do: Schema.optionalKey(Schema.Literals(["accept", "upload"])),
      /** The task that is confirmed or given back. */
      task: Schema.optionalKey(ProjectTaskId),
    },
  }),
  Orders: Route.make("/orders", { search: OrderFilter.fields }),
  Order: Route.make("/orders/:id", {
    params: { id: OrderId },
    search: {
      edit: Schema.optionalKey(Schema.Literals(["notes", "share", "way"])),
      payment: Schema.optional(OrderPayment),
    },
  }),

  /** Where private customers read of their right to withdraw from a contract, and what they can withdraw from. */
  Withdrawals: Route.make("/withdrawals"),
  Withdrawal: Route.make("/orders/:id/withdrawal", { params: { id: OrderId } }),

  Invoices: Route.make("/invoices", { search: OwnInvoiceFilter.fields }),
  /** Whoever comes back from a payment processor and has not paid learns why. */
  Invoice: Route.make("/invoices/:id", {
    params: { id: InvoiceId },
    search: {
      payment: Schema.optional(Unpaid),
      form: Schema.optionalKey(Schema.Literals(["pay", "later", "objection", "share"])),
      /** How its amounts come about, instead of the invoice itself. */
      view: Schema.optionalKey(Schema.Literal("amounts")),
      ...inFrontOf,
    },
  }),
  JointPayment: Route.make("/joint-payments/:id", {
    params: { id: JointPaymentId },
    search: { payment: Schema.optional(Unpaid), form: Schema.optionalKey(Schema.Literal("share")) },
  }),
  /** Where to send the money, for whoever pays by themselves. */
  BankTransfer: Route.make("/transfers/:id/:gateway", { params: { id: PayableId, gateway: GatewayName } }),
  /** The invoices of a month as a file, for whoever has got a link to it from the operator. */
  SharedInvoices: Route.make("/invoice-files/:token", { params: { token: Schema.String } }),
  /** A quote for somebody without an account, who has a link to it. */
  SharedQuote: Route.make("/quotes/:id/:token", {
    params: { id: QuoteId, token: Schema.String },
    search: { form: Schema.optionalKey(Schema.Literal("accept")) },
  }),
  /** Where somebody else pays for a customer who has sent them a link. */
  SharedPayment: Route.make("/pay/:token", {
    params: { token: Schema.String },
    search: { payment: Schema.optional(Unpaid) },
  }),
  /** Where somebody leaves a payment method for a customer, as staff have asked them for with a link. */
  Mandate: Route.make("/mandate/:token", { params: { token: Schema.String } }),
  MethodLink: Route.make("/payment-method/:token", {
    params: { token: Schema.String },
    search: { kept: Schema.optional(KeptOutcome) },
  }),
  /** Where somebody reads the transfer code of a domain, which staff have sent them as a link. */
  CodeLink: Route.make("/transfer-code/:token", { params: { token: Schema.String } }),
  /** Where somebody outside carries out the order of a domain, which they have got by mail. */
  DomainOrder: Route.make("/domain-order/:token", { params: { token: Schema.String } }),
  SharedTransfer: Route.make("/pay/:token/transfer/:gateway", {
    params: { token: Schema.String, gateway: GatewayName },
  }),
  Corrections: Route.make("/corrections", { search: OwnCorrectionFilter.fields }),
  Correction: Route.make("/corrections/:id", { params: { id: CorrectionId } }),
  /** Money that moved. What an invoice is paid with stands in front of the invoice. */
  PaymentMade: Route.make("/payments/:id", { params: { id: TransactionId } }),
  Credit: Route.make("/credit", {
    search: { ...OwnCreditFilter.fields, form: Schema.optionalKey(Schema.Literals(["add", "payout"])) },
  }),
  /** With `form` there is in front of it whether and how often it is sent by itself. */
  Statement: Route.make("/statement", {
    search: { ...SpanFilter.fields, form: Schema.optionalKey(Schema.Literal("sending")) },
  }),
  Quotes: Route.make("/quotes", { search: OwnQuoteFilter.fields }),
  /** With `form` there is in front of it what the customer accepts, or what they want to have changed. */
  Quote: Route.make("/quotes/:id", {
    params: { id: QuoteId },
    search: { form: Schema.optionalKey(Schema.Literals(["accept", "change"])) },
  }),

  Tickets: Route.make("/tickets", { search: OwnTicketFilter.fields }),
  /** What the message is about, if a page leads here that is about it. */
  NewTicket: Route.make("/tickets/new", {
    search: {
      service: Schema.optionalKey(ServiceId),
      subject: Schema.optionalKey(Line),
      /** A domain that shall go to another provider. The page writes itself what is asked for then. */
      leaving: Schema.optionalKey(HostName),
    },
  }),
  /** Whoever has written without an account and has lost the link gets another one there. */
  LostTicket: Route.make("/tickets/link"),
  /**
   * Guests have the key of their ticket in the link. In front of it there is the form that changes a part with `edit`, and
   * paid work that staff have proposed with `fee`.
   */
  Ticket: Route.make("/tickets/:number", {
    params: { number: TicketNumber },
    search: {
      key: Schema.optionalKey(LinkSecret),
      edit: Schema.optionalKey(Schema.Literals(["fields", "copies"])),
      fee: Schema.optionalKey(TicketFeeId),
      ...inFrontOf,
    },
  }),
  Help: Route.make("/help", { search: { search: text, kind: Schema.optionalKey(FindingKind) } }),
  HelpCategory: Route.make("/help/categories/:id", { params: { id: CategoryId } }),
  /** A file with its versions, the latest first. */
  Download: Route.make("/help/files/:id", {
    params: { id: DownloadId },
    search: { before: Schema.optionalKey(DownloadVersionId) },
  }),
  Article: Route.make("/help/:slug", { params: { slug: Slug } }),
  /** A page that the operator has written. */
  OwnPage: Route.make("/pages/:slug", {
    params: { slug: Slug },
    search: {
      /** As it was then, if it is one of those that can still be read. */
      version: Schema.optionalKey(VersionInAddress),
      /** In this language, whatever the one of the pages is, as somebody has accepted it in it. */
      in: Schema.optionalKey(Language),
    },
  }),
  /** A page that a plugin brings. */
  PluginPage: Route.make("/plugin-pages/:name", { params: { name: PluginPageName }, search: inFrontOf }),
  News: Route.make("/news", { search: AnnouncementFilter.fields }),
  Announcement: Route.make("/news/:id", { params: { id: AnnouncementId } }),
  Status: Route.make("/status", {
    search: { before: Schema.optionalKey(NetworkIssueId), do: Schema.optionalKey(Schema.Literal("follow")) },
  }),
  /** Where a link from a mail leads with which somebody without an account shows that an address is theirs. */
  ConfirmFollowing: Route.make("/status/follow/:token", { params: { token: Schema.String } }),
  NetworkIssue: Route.make("/status/:id", { params: { id: NetworkIssueId } }),

  NotFound: Route.make("/*"),
});
export type CustomerRoute = typeof CustomerRoute.Type;
type Name = CustomerRoute["_tag"];

/** The pages that strangers see. All others send them to sign in. */
const open: ReadonlyArray<Name> = [
  "Home",
  "Store",
  "ProductGroup",
  "Product",
  "Bundle",
  "DomainSearch",
  "Whois",
  // Whoever has no account renews domains there.
  "Domains",
  "Referral",
  "TrackingLink",
  "Checkout",
  "Withdrawals",
  "SignIn",
  "Register",
  "SignInWith",
  "SecondStepAt",
  "SignInCode",
  "Recover",
  "KeepSecondStep",
  "RestoreEmail",
  "ChoosePassword",
  "ServicePassword",
  "ForwardConsent",
  "ConsentStopped",
  "Parting",
  "GuestPanel",
  "VerifyEmail",
  "Invitation",
  "Enter",
  "Unsubscribe",
  "SharedInvoices",
  "SharedQuote",
  "SharedPayment",
  "SharedTransfer",
  "Mandate",
  "MethodLink",
  "CodeLink",
  "DomainOrder",
  "NewTicket",
  "LostTicket",
  "Ticket",
  "Help",
  "HelpCategory",
  "Download",
  "Article",
  "OwnPage",
  "News",
  "Announcement",
  "Status",
  "ConfirmFollowing",
  "ConfirmWait",
  "NetworkIssue",
  "NotFound",
];
/** Whether a page is there for visitors. */
export const isOpen = (route: CustomerRoute): boolean =>
  Array.contains(open, route._tag) && !(route._tag === "Checkout" && route.search.own !== undefined);

/** The page for customers that has an address, if it is one of the installation at a place. */
export const pageAt = (address: string, place: URL): Option.Option<CustomerRoute> => {
  const found = URL.parse(address, place);
  return found?.origin === place.origin
    ? Option.filter(CustomerRoute.parse(`${found.pathname}${found.search}`), ({ _tag }) => _tag !== "NotFound")
    : Option.none();
};

/** Whether somebody comes to a ticket with its key from a mail. Without it, a visitor is asked where to send another one. */
const hasKey = (route: CustomerRoute): boolean => route._tag === "Ticket" && route.search.key !== undefined;

/** The page to which another one leads on, such as the sign-in. */
export const nextOf = ({ search }: CustomerRoute): Option.Option<CustomerRoute> =>
  "next" in search && search.next !== undefined ? pageAt(search.next, new URL("https://here.invalid")) : Option.none();

/**
 * Whether whoever has the address of a page gets in with it, as with what another service says of who comes back. Nobody
 * else learns of it, such as a script that counts visits.
 */
export const isSecret = (route: CustomerRoute): boolean =>
  letsIn(route.params) ||
  hasKey(route) ||
  route._tag === "SignInWith" ||
  route._tag === "SecondStepAt" ||
  Option.exists(nextOf(route), isSecret);

/** The code of a promotion that a link to the page has brought along. */
export const codeIn = ({ search }: CustomerRoute): PromotionCode | null =>
  "promotion" in search ? (search.promotion ?? null) : null;

/** The pages for who is signed in, whether or not they have chosen an account. */
const personal: ReadonlyArray<Name> = ["Accounts", "Security", "Consent"];
export const isPersonal = ({ _tag }: CustomerRoute): boolean => Array.contains(personal, _tag);

/** Whether a page only leads to one of them, such as the sign-in for whoever is to say who they are. */
export const leadsToPersonal = (route: CustomerRoute): boolean => Option.exists(nextOf(route), isPersonal);

/** The pages for strangers that are about an account for everyone else. Who has chosen none is asked to. */
const either: ReadonlyArray<Name> = ["Home", "Checkout", "Domains", "Ticket"];
export const needsChoice = (route: CustomerRoute): boolean =>
  !hasKey(route) && (Array.contains(either, route._tag) || !(isOpen(route) || isPersonal(route)));

/** The pages that make no sense to someone who is signed in. */
const entrances: ReadonlyArray<Name> = ["SignIn", "SignInCode", "Recover", "Register"];
export const isEntrance = ({ _tag }: CustomerRoute): boolean => Array.contains(entrances, _tag);
