/** The pages for staff. Every link is printed from here, so that none leads to nowhere. */
import { Array, Schema, Struct } from "effect";
import { Route } from "effect/ui";

import { CustomerFilter } from "#domain/Accounts";
import { AffiliateFilter } from "#domain/Affiliates";
import { BankEntryFilter } from "#domain/BankEntries";
import { BillableFilter, BillableShelf } from "#domain/Billables";
import { BooksEntryFilter, BooksYearFilter } from "#domain/Books";
import { BundleFilter } from "#domain/Bundles";
import { CalendarKind } from "#domain/Calendar";
import { CalendarDate, Month } from "#domain/CalendarDate";
import { MailingsFilter, MailState, ReaderKind } from "#domain/Campaigns";
import { ComparisonView } from "#domain/Comparison";
import { ConnectionKind, needOfAccount } from "#domain/Connections";
import { ArticleFilter, StaffAnnouncementFilter } from "#domain/Content";
import { StaffCorrectionFilter } from "#domain/Corrections";
import { Kind } from "#domain/Costs";
import { SignInPart } from "#domain/Credentials";
import { CreditFilter, CreditHoldingFilter, CreditMoveFilter } from "#domain/Credit";
import { DataQuery, DataWay } from "#domain/CustomerData";
import { CustomerProductFilter } from "#domain/CustomerProducts";
import { FieldKey } from "#domain/CustomFields";
import { Cycle } from "#domain/Cycle";
import { TaskTopic } from "#domain/DailyRules";
import { PostponableId, ScheduleFilter } from "#domain/DailySchedule";
import { DailyEntryFilter, DailyFilter, DailyTask } from "#domain/DailyWork";
import { DataRequestFilter } from "#domain/DataRequests";
import { DebitFilter } from "#domain/Debits";
import { DecisionFilter } from "#domain/Decisions";
import { DisputeFilter } from "#domain/Disputes";
import { DomainFindingFilter } from "#domain/DomainFindings";
import { StaffDomainFilter } from "#domain/Domains";
import { DownloadFilter } from "#domain/Downloads";
import { DuplicateFilter } from "#domain/Duplicates";
import { ExpenseFilter } from "#domain/Expenses";
import { ExportKind } from "#domain/Exports";
import { CostChangeFilter, ExtensionLook } from "#domain/ExtensionPrices";
import { FollowUpMailFilter, FollowUpState } from "#domain/FollowUps";
import { PagePart } from "#domain/Front";
import { RequiredStep } from "#domain/Health";
import { HoldingsDeed } from "#domain/Holdings";
import { EventArea } from "#domain/Hooks";
import { ProviderPeopleFilter } from "#domain/Identities";
import {
  ActivityId,
  AdminId,
  AffiliateId,
  AnnouncementId,
  ApiKeyId,
  ApplicationId,
  ArticleId,
  BackupRunId,
  BillableId,
  BlockId,
  IpAssignmentId,
  IpRangeId,
  BundleId,
  CalendarEventId,
  CampaignId,
  CannedReplyId,
  CategoryId,
  ClearanceId,
  CommissionId,
  ContactId,
  CustomerFileId,
  CustomerGroupId,
  CustomerId,
  CustomerNoteId,
  DailyRunId,
  DataRequestId,
  DebitFileId,
  DebitId,
  DepartmentId,
  DispatchId,
  DisputeId,
  DomainId,
  DownloadId,
  DownloadVersionId,
  EmailLogId,
  ExportId,
  ExtensionCategoryId,
  FailureId,
  FieldId,
  FormerAddressId,
  FollowUpId,
  HookDeliveryId,
  HookId,
  IdentityProviderId,
  IncomingMailId,
  InvoiceId,
  MailAccountId,
  NetworkIssueId,
  OptionGroupId,
  OrderId,
  OwnPageId,
  OwnProjectStatusId,
  OwnTicketStatusId,
  PayMethodId,
  PayoutId,
  PayoutRequestId,
  PictureId,
  PriceChangeId,
  ProductGroupId,
  PriceSpanId,
  ProductId,
  ProjectId,
  ProjectTaskId,
  PromotionId,
  QuoteId,
  ReferralId,
  RepricedItemId,
  RoleId,
  SavedViewId,
  ServerId,
  ServiceId,
  StaffNoteId,
  StaffNoteVersionId,
  StoreId,
  ExpenseId,
  SupplierInvoiceId,
  TaskListId,
  TaxReturnId,
  TaxClassId,
  TaxRuleId,
  TemplateId,
  TemplateVersionId,
  TicketId,
  TrackingLinkId,
  TicketReplyId,
  TicketRuleId,
  TimeEntryId,
  TodoId,
  TransactionId,
  TransitionId,
  TrialId,
  UserId,
} from "#domain/Ids";
import { ImportFile } from "#domain/Imports";
import { StaffInvoiceFilter } from "#domain/Invoices";
import { NetworkIssueFilter } from "#domain/IssueRecords";
import { KeyFilter } from "#domain/Keys";
import { Language } from "#domain/Language";
import { HistoryFilter, TimelineFilter } from "#domain/Logs";
import { RecordId, RelatedKind } from "#domain/Matter";
import { PanelName, AccountKind, GatewayName, ModuleName, RegistrarName } from "#domain/Modules";
import { StaffNoteFilter } from "#domain/Notes";
import { StaffOrderFilter } from "#domain/Orders";
import { TextArea, TextView } from "#domain/OwnWords";
import { PaymentSought } from "#domain/PaymentLookup";
import { KeptOutcome, TransactionFilter } from "#domain/Payments";
import { type Need, neededTo, OwnPermission, type Permission, PermissionArea } from "#domain/Permission";
import { PictureFilter } from "#domain/Pictures";
import { inFrontOf, PluginPageName } from "#domain/PluginPages";
import { BroughtKind } from "#domain/Plugins";
import { GuaranteedPriceFilter, PriceChangeFilter, RepricedState } from "#domain/PriceChanges";
import { ProductFilter } from "#domain/Products";
import { ProjectFilter, ProjectStatusId, ProjectTaskFilter, TimeState } from "#domain/Projects";
import { PromotionFilter } from "#domain/Promotions";
import { StaffQuoteFilter } from "#domain/Quotes";
import { Rate } from "#domain/Rate";
import { ReceiptFilter } from "#domain/Receipts";
import { AnyReport, ReportFilter } from "#domain/Reports";
import { HitKind, SearchFilter } from "#domain/Search";
import { LinkSecret } from "#domain/SecretAddress";
import { StaffServiceFilter } from "#domain/Services";
import { isGuarded, Renewed, RulesPage } from "#domain/Settings";
import { SpanFilter } from "#domain/Spans";
import { SupplierInvoiceFilter } from "#domain/SupplierInvoices";
import { TicketFilter } from "#domain/Support";
import { TaxIdCheckFilter } from "#domain/TaxId";
import { needOfTemplate, TemplateName } from "#domain/Templates";
import { CountryCode, CurrencyCode, Extension, HostName, Line, OptionalLine, Slug } from "#domain/Text";
import { TicketStatusId } from "#domain/TicketStatus";
import { TodoFilter } from "#domain/Todos";
import { TrackingLinkFilter } from "#domain/TrackingLinks";
import { TransitionFilter } from "#domain/Transitions";
import { UserFilter } from "#domain/Users";
import { VersionInAddress } from "#domain/Versions";
import { DocumentKind, MailKind, ProductStatus, ProviderKind, StaffSource } from "#domain/Vocabulary";
import { WhoseWork } from "#domain/WhoseWork";
import { WidgetKind } from "#domain/Widgets";
import { DoneFilter, ListedKind, QueueFilter } from "#domain/Workbench";

const text = Schema.optional(Schema.String);

const New = Schema.Literal("new");

/** Which extensions are shown instead of those that are on sale. */
export const ExtensionsShown = Schema.Literals(["unpriced", "changed", "byStaff", "off", "unsold"]);

/** Whether it is asked for whom something new in a list is. */
const asked = Schema.optionalKey(New);

/** Short lists have the form for one of their entries, or for a new one, on the same page. */
const editing = <Id extends Schema.Codec<string, string>>(id: Id) => Schema.optionalKey(Schema.Union([New, id]));

/** The form for something new to do in front of a list, perhaps about a record from whose page somebody comes. */
export const ofNewTodo = {
  edit: asked,
  of: Schema.optionalKey(RelatedKind),
  about: Schema.optionalKey(RecordId),
  title: Schema.optionalKey(Line),
};

/** The form in front of a list that keeps what it is narrowed down to: under a new name, or in place of what a view had. */
const saving = editing(SavedViewId);
/** Whether a mail is about to go out once more. */
const resending = { do: Schema.optionalKey(Schema.Literal("resend")) };

/** Whether the report or export of the page is about to go out regularly. */
const dispatching = { do: Schema.optionalKey(Schema.Literal("send")) };

/** How much the calendar shows at once. */
export const CalendarView = Schema.Literals(["month", "week"]);
export type CalendarView = typeof CalendarView.Type;

/** The forms that can be in front of a ticket. */
export const TicketForm = Schema.Literals(["description", "fields", "hand", "people", "plan", "bill", "merge"]);
export type TicketForm = typeof TicketForm.Type;

/** The forms that can be in front of a project. */
export const ProjectForm = Schema.Literals(["edit", "costs", "price", "bill", "keep", "list", "link", "files"]);
export type ProjectForm = typeof ProjectForm.Type;

/** The change of prices with which a form begins: another one like it is planned, or it is edited itself. */
export const PlannedBefore = Schema.Struct({
  like: Schema.optionalKey(PriceChangeId),
  edit: Schema.optionalKey(PriceChangeId),
});
export type PlannedBefore = typeof PlannedBefore.Type;

/** What can be in front of a campaign: whom it is for, what is asked before it is sent, and how it goes on after a pause. */
export const CampaignForm = Schema.Literals(["readers", "send", "files", "resume"]);
export type CampaignForm = typeof CampaignForm.Type;

/** The ways to correct an invoice that was issued. */
export const CorrectionKind = Schema.Literals(["credit", "debit", "replace", "cancel"]);
export type CorrectionKind = typeof CorrectionKind.Type;

/** What is made for somebody who may not have an account yet. */
export const ForNew = Schema.Literals(["NewDomain", "NewOrder", "NewService"]);

/** The forms that can be in front of an order. */
export const OrderForm = Schema.Literals(["accept", "refuse", "withdrawal", "label", "affiliate"]);
export type OrderForm = typeof OrderForm.Type;

/** The forms in front of the list of orders: those of the one that is open, the labels, and those for all that are chosen. */
const OrdersForm = Schema.Literals([...OrderForm.literals, "labels", "labellings", "refusals"]);

/** The forms that can be in front of the queue, for what is chosen there. */
export const QueueForm = Schema.Literals(["assign", "plan"]);
export type QueueForm = typeof QueueForm.Type;

/** Whose work is listed. Without a choice it is what the one who looks has, and what nobody has. */
const whoseWork = Schema.optionalKey(Schema.Union([Schema.Literal("all"), WhoseWork]));

/** How it stands with the account of an administrator. */
export const AdminState = Schema.Literals(["active", "invited", "leaving", "shut"]);
export type AdminState = typeof AdminState.Type;

/** What a list of mail templates can be narrowed down to. */
export const TemplateStanding = Schema.Literals(["on", "off", "changed", "behind", "incomplete"]);
export type TemplateStanding = typeof TemplateStanding.Type;

/** What the page of a template shows: a language, and what stands in front of it or takes its place. */
const ofTemplate = {
  language: Schema.optionalKey(Language),
  form: Schema.optionalKey(Schema.Literals(["delivery", "compare"])),
  /** The earlier words that it is compared with. Without them those are the ones of wsctl. */
  version: Schema.optionalKey(TemplateVersionId),
};

/** What a page of its own is about, of a domain at its registrar. */
export const StaffDomainPart = Schema.Literals(["records", "servers", "contacts", "leaving"]);
export type StaffDomainPart = typeof StaffDomainPart.Type;

export const StaffRoute = Route.union({
  Queue: Route.make("/admin", {
    search: {
      ...QueueFilter.fields,
      assignee: whoseWork,
      kind: Schema.optionalKey(ListedKind),
      form: Schema.optionalKey(QueueForm),
      /** The entry that stands beside the list. */
      open: Schema.optionalKey(RecordId),
      saving,
      ...ofNewTodo,
    },
  }),
  Done: Route.make("/admin/done", { search: { ...DoneFilter.fields, ...ofNewTodo } }),

  Search: Route.make("/admin/search", {
    search: {
      ...SearchFilter.fields,
      q: text,
      /** The pages of the staff are found as well, though no server is asked for them. */
      kind: Schema.optionalKey(Schema.Literals([...HitKind.literals, "Page"])),
    },
  }),

  SignIn: Route.make("/admin/login", { search: { next: text } }),
  /** Where the service of the company sends back whoever signs in there. */
  SignInWith: Route.make("/admin/login/with/:slug", {
    params: { slug: Slug },
    search: {
      code: text,
      state: text,
      error: text,
      /** Whether they go there to show again that it is them. */
      do: Schema.optionalKey(Schema.Literal("confirm")),
    },
  }),
  /** Where a service sends back whoever shows a second step on its pages. What it says stands in the address as well. */
  SecondStepAt: Route.make("/admin/login/step/:service", {
    params: { service: ModuleName },
    search: {
      state: text,
      /** Whether they go there to show again that it is them. */
      do: Schema.optionalKey(Schema.Literal("confirm")),
    },
  }),
  /** For whoever cannot sign in: a colleague lets them in, or they choose another password. */
  Recover: Route.make("/admin/password", {
    search: { next: text, way: Schema.optionalKey(Schema.Literals(["link", "code"])) },
  }),
  /** Where the link from a mail leads with which one of the staff accepts their account, or chooses a new password. */
  ChoosePassword: Route.make("/admin/password/:token", { params: { token: LinkSecret } }),
  Installation: Route.make("/admin/installation/:token", { params: { token: LinkSecret } }),

  /** With a picture for others to know them by in front of it. */
  Profile: Route.make("/admin/profile", { search: { form: Schema.optionalKey(Schema.Literal("picture")) } }),
  Security: Route.make("/admin/profile/security", {
    search: {
      edit: Schema.optionalKey(SignInPart),
      /** The service at which they set up a second step. */
      step: Schema.optionalKey(ModuleName),
    },
  }),
  OwnKeys: Route.make("/admin/profile/keys", { search: { state: Schema.optionalKey(KeyFilter) } }),
  NewKey: Route.make("/admin/profile/keys/new"),
  OwnKey: Route.make("/admin/profile/keys/:id", {
    params: { id: ApiKeyId },
    search: { form: Schema.optionalKey(Schema.Literal("replace")) },
  }),

  Customers: Route.make("/admin/customers", {
    search: {
      ...CustomerFilter.fields,
      /** Those who are there now, or those who may be there twice, in place of the list. */
      view: Schema.optionalKey(Schema.Literals(["online", "double"])),
      /** Which of the duplicates, and where their part of the list begins. */
      trait: DuplicateFilter.fields.trait,
      state: DuplicateFilter.fields.state,
      past: DuplicateFilter.fields.before,
      /** The form about those that are chosen, which is open in front of the list. */
      form: Schema.optionalKey(Schema.Literal("group")),
      saving,
    },
  }),
  /**
   * With the address or the name of whoever staff have looked for in vain, and with what they go on for them: something
   * that is made, and the name of a domain that it is about.
   */
  NewCustomer: Route.make("/admin/customers/new", {
    search: {
      email: text,
      name: text,
      next: Schema.optionalKey(ForNew),
      domain: Schema.optionalKey(HostName),
    },
  }),
  Customer: Route.make("/admin/customers/:id", {
    params: { id: CustomerId },
    search: {
      /**
       * With `look` and `act` there is how staff get into the account, to see it or to change something. With `erase` the
       * customer is erased, and with `erasing` that gets a day.
       */
      form: Schema.optionalKey(Schema.Literals(["due", "call", "erase", "erasing", "look", "act"])),
      /** The member as whom they do. */
      as: Schema.optionalKey(ContactId),
      ...inFrontOf,
    },
  }),
  MergeCustomers: Route.make("/admin/customers/:id/merge", {
    params: { id: CustomerId },
    /** The other one, if it is known already. */
    search: { other: Schema.optionalKey(CustomerId) },
  }),
  /** On which day the account closes, and what is still open in it. */
  EndCustomer: Route.make("/admin/customers/:id/end", { params: { id: CustomerId } }),
  /** The people of the account, and all that is written down about it. */
  CustomerProfile: Route.make("/admin/customers/:id/profile", {
    params: { id: CustomerId },
    search: {
      ...TaxIdCheckFilter.fields,
      ...DataQuery.fields,
      /** How a copy of the data leaves. */
      way: Schema.optionalKey(DataWay),
      /**
       * What is in front of the page: a new contact or one that is there, another address for the mails, what authorities have
       * said of the tax number, or a copy of the data.
       */
      form: Schema.optionalKey(Schema.Union([Schema.Literals(["contact", "email", "tax", "data"]), ContactId])),
    },
  }),
  /** The statement for some days, the payment methods, the credit with its changes, and what is agreed. */
  CustomerBilling: Route.make("/admin/customers/:id/billing", {
    params: { id: CustomerId },
    search: {
      ...SpanFilter.fields,
      ...CreditFilter.fields,
      /** What is written in front of the page: a change of the credit, a new payment method, or one that is there. */
      form: Schema.optionalKey(Schema.Union([Schema.Literals(["credit", "method"]), PayMethodId])),
      /** What came of a payment method that was given to a provider. */
      kept: Schema.optionalKey(KeptOutcome),
    },
  }),
  CustomerProducts: Route.make("/admin/customers/:id/products", {
    params: { id: CustomerId },
    search: {
      ...CustomerProductFilter.fields,
      /** What is asked about what staff have chosen, before it is done. */
      form: Schema.optionalKey(HoldingsDeed),
    },
  }),
  /** What happened, all of it or one part. */
  CustomerHistory: Route.make("/admin/customers/:id/history", {
    params: { id: CustomerId },
    search: Struct.omit(HistoryFilter.fields, ["only"]),
  }),
  CustomerNotes: Route.make("/admin/customers/:id/notes", {
    params: { id: CustomerId },
    search: { edit: editing(CustomerNoteId) },
  }),
  CustomerFiles: Route.make("/admin/customers/:id/files", {
    params: { id: CustomerId },
    search: { edit: editing(CustomerFileId) },
  }),
  DataRequests: Route.make("/admin/data-requests", { search: DataRequestFilter.fields }),
  DataRequest: Route.make("/admin/data-requests/:id", {
    params: { id: DataRequestId },
    search: { form: Schema.optionalKey(Schema.Literals(["tell", "decline", "postpone"])) },
  }),
  CustomerMails: Route.make("/admin/customers/:id/mails", {
    params: { id: CustomerId },
    search: { before: Schema.optionalKey(EmailLogId) },
  }),
  CustomerMail: Route.make("/admin/customers/:id/mails/:mail", {
    params: { id: CustomerId, mail: EmailLogId },
    search: resending,
  }),
  CustomerGroups: Route.make("/admin/customer-groups", { search: { form: Schema.optionalKey(Schema.Literal("new")) } }),
  /** With the form that puts a customer into it in front, or without. */
  CustomerGroup: Route.make("/admin/customer-groups/:id", {
    params: { id: CustomerGroupId },
    search: { form: Schema.optionalKey(Schema.Literal("join")) },
  }),
  /** The people who sign in, apart from the accounts that they get into. */
  Users: Route.make("/admin/users", { search: { ...UserFilter.fields, saving } }),
  User: Route.make("/admin/users/:id", {
    params: { id: UserId },
    search: { form: Schema.optionalKey(Schema.Literal("steps")) },
  }),
  /** The mails to many: campaigns, and those that go out by themselves. */
  Mailings: Route.make("/admin/mailing", {
    search: {
      ...MailingsFilter.fields,
      before: Schema.optionalKey(CampaignId),
      saving,
    },
  }),
  /** A mail to one customer, to that of a record which the mail is about, or to some at once. */
  NewMail: Route.make("/admin/mailing/write", {
    search: {
      customer: Schema.optionalKey(CustomerId),
      service: Schema.optionalKey(ServiceId),
      domain: Schema.optionalKey(DomainId),
      invoice: Schema.optionalKey(InvoiceId),
      customers: Schema.optionalKey(Schema.Array(CustomerId)),
      orders: Schema.optionalKey(Schema.Array(OrderId)),
      project: Schema.optionalKey(ProjectId),
    },
  }),
  NewCampaign: Route.make("/admin/mailing/new"),
  /** Until it is sent, its page is the form, before which stand its readers and what is asked before it goes out. */
  Campaign: Route.make("/admin/mailing/:id", {
    params: { id: CampaignId },
    search: {
      ...ReceiptFilter.fields,
      form: Schema.optionalKey(CampaignForm),
      kind: Schema.optionalKey(ReaderKind),
      search: Schema.optionalKey(Schema.String),
    },
  }),
  NewFollowUp: Route.make("/admin/mailing/follow-ups/new"),
  /** Who gets it next, and what became of those that went out. */
  FollowUp: Route.make("/admin/mailing/follow-ups/:id", {
    params: { id: FollowUpId },
    search: {
      ...FollowUpMailFilter.fields,
      state: Schema.optionalKey(Schema.Literals(["planned", ...FollowUpState.literals])),
    },
  }),
  EditFollowUp: Route.make("/admin/mailing/follow-ups/:id/edit", { params: { id: FollowUpId } }),

  /** Those that wait are worked off one after the other: the one that is open, and what is asked about it in front of it. */
  Orders: Route.make("/admin/orders", {
    search: {
      ...StaffOrderFilter.fields,
      status: Schema.optionalKey(Schema.Union([Schema.Literal("any"), StaffOrderFilter.fields.status.schema])),
      open: Schema.optionalKey(OrderId),
      form: Schema.optionalKey(OrdersForm),
      saving,
    },
  }),
  /** What a customer asked for in a ticket is ordered from there. */
  NewOrder: Route.make("/admin/orders/new", {
    search: {
      customer: Schema.optionalKey(CustomerId),
      ticket: Schema.optionalKey(TicketId),
      /** A name that was found to be free. */
      domain: Schema.optionalKey(HostName),
    },
  }),
  Order: Route.make("/admin/orders/:id", {
    params: { id: OrderId },
    search: { form: Schema.optionalKey(OrderForm) },
  }),
  Services: Route.make("/admin/services", {
    search: { ...StaffServiceFilter.fields, edit: asked, form: Schema.optionalKey(HoldingsDeed), saving },
  }),
  /** One that the customer has already, below another one if that is named. */
  NewService: Route.make("/admin/customers/:id/new-service", {
    params: { id: CustomerId },
    search: { parent: Schema.optionalKey(ServiceId) },
  }),
  EnterHoldings: Route.make("/admin/services/enter"),
  Service: Route.make("/admin/services/:id", {
    params: { id: ServiceId },
    search: {
      form: Schema.optionalKey(
        Schema.Literals([
          "fields",
          "handover",
          "suspend",
          "password",
          "end",
          "keep",
          "hand",
          "server",
          "address",
          "reading",
          "limit",
          "license",
        ]),
      ),
      /** What only its panel does with it, and is about to be done. */
      deed: Schema.optionalKey(ModuleName),
      ...inFrontOf,
    },
  }),
  EditService: Route.make("/admin/services/:id/edit", { params: { id: ServiceId } }),
  ServiceChange: Route.make("/admin/services/:id/change", {
    params: { id: ServiceId },
    /** Its plan if nothing else is said. */
    search: { kind: Schema.optionalKey(Schema.Literals(["day"])) },
  }),
  /** With the prices that are guaranteed below them, which have pages of their own, and the form that guarantees another one. */
  PriceChanges: Route.make("/admin/price-changes", {
    search: {
      ...PriceChangeFilter.fields,
      guaranteed: GuaranteedPriceFilter.fields.before,
      form: Schema.optionalKey(Schema.Literal("guarantee")),
      saving,
    },
  }),
  /** With one that was withdrawn, as which the form begins, or with extensions whose domains are to cost what the store asks. */
  NewPriceChange: Route.make("/admin/price-changes/new", {
    search: { ...PlannedBefore.fields, extensions: Schema.optionalKey(Schema.Array(Extension)) },
  }),
  PriceChange: Route.make("/admin/price-changes/:id", {
    params: { id: PriceChangeId },
    search: {
      state: Schema.optionalKey(RepricedState),
      mail: Schema.optionalKey(MailState),
      before: Schema.optionalKey(RepricedItemId),
    },
  }),
  ProductPrice: Route.make("/admin/products/:id/reprice", { params: { id: ProductId }, search: PlannedBefore.fields }),
  Changes: Route.make("/admin/changes", {
    search: {
      ...TransitionFilter.fields,
      open: Schema.optionalKey(TransitionId),
      /** The form in front of the one that is open. */
      form: Schema.optionalKey(Schema.Literal("keep")),
      saving,
    },
  }),
  Domains: Route.make("/admin/domains", {
    search: { ...StaffDomainFilter.fields, edit: asked, form: Schema.optionalKey(HoldingsDeed), saving },
  }),
  NewDomain: Route.make("/admin/customers/:id/new-domain", { params: { id: CustomerId } }),
  Domain: Route.make("/admin/domains/:id", {
    params: { id: DomainId },
    search: {
      form: Schema.optionalKey(Schema.Literals(["done", "handover", "recall", "registry", "renew"])),
      ...inFrontOf,
    },
  }),
  EditDomain: Route.make("/admin/domains/:id/edit", { params: { id: DomainId } }),
  DomainFindings: Route.make("/admin/domain-findings", { search: DomainFindingFilter.fields }),
  /** What the registry says of any name. */
  Whois: Route.make("/admin/whois", {
    search: {
      /** One name or more, with commas between them. */
      name: Schema.optionalKey(Schema.String),
      extensions: Schema.optionalKey(Schema.String),
      /** Of which of them it is said what its registry knows. */
      record: Schema.optionalKey(HostName),
    },
  }),
  DomainPart: Route.make("/admin/domains/:id/:part", {
    params: { id: DomainId, part: StaffDomainPart },
    search: { form: Schema.optionalKey(Schema.Literal("import")) },
  }),

  Invoices: Route.make("/admin/invoices", {
    search: {
      ...StaffInvoiceFilter.fields,
      /** Those that are overdue stand below their customers. */
      group: Schema.optionalKey(Schema.Literal("customer")),
      /** The form about those that are chosen, which is open in front of the list. */
      form: Schema.optionalKey(Schema.Literals(["export", "remind", "hold", "assign", "cancel"])),
      saving,
    },
  }),
  NewInvoice: Route.make("/admin/invoices/new", { search: { customer: Schema.optionalKey(CustomerId) } }),
  Billables: Route.make("/admin/billables", {
    search: {
      ...BillableFilter.fields,
      /** Without one it has what is not invoiced yet. */
      state: Schema.optionalKey(Schema.Union([Schema.Literal("any"), BillableShelf])),
      saving,
      /** What is made for a customer who is still to be chosen: one item, or several for the hours of some days. */
      edit: Schema.optionalKey(Schema.Literals(["new", "work"])),
      /** What is said of those that were chosen. */
      form: Schema.optionalKey(Schema.Literal("day")),
    },
  }),
  NewBillable: Route.make("/admin/customers/:id/new-billable", { params: { id: CustomerId } }),
  NewWork: Route.make("/admin/customers/:id/new-work", { params: { id: CustomerId } }),
  Billable: Route.make("/admin/billables/:id", {
    params: { id: BillableId },
    search: { form: Schema.optionalKey(Schema.Literal("edit")) },
  }),
  GatherInvoices: Route.make("/admin/customers/:id/joint-payments", {
    params: { id: CustomerId },
    search: {
      /** Without any, all of them are chosen at first. */
      chosen: Schema.optionalKey(Schema.Array(InvoiceId)),
      /** Whether one invoice shall take the place of all of them. */
      way: Schema.optionalKey(Schema.Literal("merge")),
    },
  }),
  Invoice: Route.make("/admin/invoices/:id", {
    params: { id: InvoiceId },
    search: {
      form: Schema.optionalKey(
        Schema.Literals([
          "edit",
          "collect",
          "payment",
          "defer",
          "hold",
          "way",
          "remind",
          ...CorrectionKind.literals,
          "split",
        ]),
      ),
      /** The payment that is paid back. */
      refund: Schema.optionalKey(TransactionId),
      /** What a national system for invoices was told, and has taken by another way. */
      cleared: Schema.optionalKey(ClearanceId),
      ...inFrontOf,
    },
  }),
  Corrections: Route.make("/admin/corrections", { search: { ...StaffCorrectionFilter.fields, saving } }),
  SupplierInvoices: Route.make("/admin/supplier-invoices", {
    search: {
      ...Struct.omit(SupplierInvoiceFilter.fields, ["limit"]),
      /** The one that is sent on. */
      forward: Schema.optionalKey(SupplierInvoiceId),
    },
  }),
  Expenses: Route.make("/admin/expenses", { search: Struct.omit(ExpenseFilter.fields, ["limit"]) }),
  NewExpense: Route.make("/admin/expenses/new", {
    search: {
      /** One before of which it says the same. */
      like: Schema.optionalKey(ExpenseId),
      /** The invoice of a supplier that it pays. */
      invoice: Schema.optionalKey(SupplierInvoiceId),
    },
  }),
  Expense: Route.make("/admin/expenses/:id", {
    params: { id: ExpenseId },
    search: { form: Schema.optionalKey(Schema.Literals(["edit", "files"])) },
  }),
  Transactions: Route.make("/admin/transactions", { search: { ...TransactionFilter.fields, edit: asked, saving } }),
  BankEntries: Route.make("/admin/transactions/bank", {
    search: {
      ...BankEntryFilter.fields,
      /** What somebody looks for among that for which the money can be. */
      find: Schema.optionalKey(OptionalLine),
      do: Schema.optionalKey(Schema.Literal("upload")),
    },
  }),
  PaymentLookup: Route.make("/admin/transactions/lookup", {
    search: { gateway: Schema.optionalKey(GatewayName), reference: Schema.optionalKey(PaymentSought.fields.reference) },
  }),
  Debits: Route.make("/admin/debits", {
    search: {
      state: DebitFilter.fields.state,
      before: DebitFilter.fields.before,
      /** The files before this one. */
      files: Schema.optionalKey(DebitFileId),
      /** The one of which somebody notes that it came back. */
      returned: Schema.optionalKey(DebitId),
    },
  }),
  DebitFile: Route.make("/admin/debits/files/:id", {
    params: { id: DebitFileId },
    search: { before: DebitFilter.fields.before, returned: Schema.optionalKey(DebitId) },
  }),
  NewTransaction: Route.make("/admin/customers/:id/new-transaction", {
    params: { id: CustomerId },
    search: {
      kind: Schema.optionalKey(Schema.Literal("payout")),
      /** What the money is for, if somebody knows that already. */
      invoice: Schema.optionalKey(InvoiceId),
    },
  }),
  Transaction: Route.make("/admin/transactions/:id", {
    params: { id: TransactionId },
    search: { form: Schema.optionalKey(Schema.Literals(["edit", "refund"])) },
  }),
  Disputes: Route.make("/admin/disputes", { search: { ...DisputeFilter.fields, saving } }),
  Credits: Route.make("/admin/balances", {
    /** `edit` asks whose credit is to be adjusted, and `changesBefore` is where the changes below the list go on. */
    search: { ...CreditHoldingFilter.fields, changesBefore: CreditMoveFilter.fields.before, edit: asked },
  }),
  Balances: Route.make("/admin/balances/providers"),
  Dispute: Route.make("/admin/disputes/:id", {
    params: { id: DisputeId },
    search: { form: Schema.optionalKey(Schema.Literals(["file", "accept"])) },
  }),
  PayoutRequest: Route.make("/admin/payout-requests/:id", {
    params: { id: PayoutRequestId },
    search: { form: Schema.optionalKey(Schema.Literals(["pay", "decline"])) },
  }),
  Quotes: Route.make("/admin/quotes", { search: { ...StaffQuoteFilter.fields, saving } }),
  NewQuote: Route.make("/admin/quotes/new", { search: { customer: Schema.optionalKey(CustomerId) } }),
  Quote: Route.make("/admin/quotes/:id", {
    params: { id: QuoteId },
    search: { form: Schema.optionalKey(Schema.Literals(["accept", "close", "edit", "note"])) },
  }),
  Affiliates: Route.make("/admin/affiliates", {
    search: {
      ...AffiliateFilter.fields,
      /** `pay` is about those that are chosen in the list, `all` about all of them, and `rules` about the programme. */
      form: Schema.optionalKey(Schema.Literals(["new", "pay", "all", "rules"])),
    },
  }),
  Affiliate: Route.make("/admin/affiliates/:id", {
    params: { id: AffiliateId },
    search: {
      form: Schema.optionalKey(Schema.Literals(["edit", "pay"])),
      brought: Schema.optionalKey(ReferralId),
      commissions: Schema.optionalKey(CommissionId),
      payouts: Schema.optionalKey(PayoutId),
    },
  }),

  Tickets: Route.make("/admin/tickets", {
    search: {
      ...TicketFilter.fields,
      /** Without one, those are shown that wait for staff, unless something is looked for. `any` shows them all. */
      status: Schema.optionalKey(Schema.Union([Schema.Literal("any"), TicketFilter.fields.status.schema])),
      /** Without one, the list has the ticket that is open beside it. */
      as: Schema.optionalKey(Schema.Literal("table")),
      open: Schema.optionalKey(TicketId),
      /** What is done with those that are chosen. */
      form: Schema.optionalKey(Schema.Literals(["answer", "hand", "remove", "status", "tags"])),
      saving,
    },
  }),
  NewTicket: Route.make("/admin/tickets/new", {
    search: {
      customer: Schema.optionalKey(CustomerId),
      /** The invoice of theirs that it is about. */
      invoice: Schema.optionalKey(InvoiceId),
      source: Schema.optionalKey(StaffSource),
    },
  }),
  Ticket: Route.make("/admin/tickets/:id", {
    params: { id: TicketId },
    search: {
      form: Schema.optionalKey(TicketForm),
      /** The message in which words are selected to be blacked out. */
      reply: Schema.optionalKey(TicketReplyId),
      ...inFrontOf,
    },
  }),
  SplitTicket: Route.make("/admin/tickets/:id/split", {
    params: { id: TicketId },
    // The message from which somebody came, which is chosen already.
    search: { reply: Schema.optionalKey(TicketReplyId) },
  }),
  Projects: Route.make("/admin/projects", {
    search: {
      ...ProjectFilter.fields,
      /** Without one it has those that go on. */
      state: Schema.optionalKey(Schema.Union([Schema.Literal("any"), ProjectFilter.fields.state.schema])),
      saving,
    },
  }),
  Tasks: Route.make("/admin/projects/tasks", { search: { ...ProjectTaskFilter.fields, saving } }),
  NewProject: Route.make("/admin/projects/new", {
    search: {
      customer: Schema.optionalKey(CustomerId),
      ticket: Schema.optionalKey(TicketId),
      /** The invoice of the customer that it shows. */
      invoice: Schema.optionalKey(InvoiceId),
    },
  }),
  Project: Route.make("/admin/projects/:id", {
    params: { id: ProjectId },
    search: {
      form: Schema.optionalKey(ProjectForm),
      /** The task that is added or changed. */
      edit: editing(ProjectTaskId),
    },
  }),
  ProjectTime: Route.make("/admin/projects/:id/time", {
    params: { id: ProjectId },
    search: {
      /** Part of a task or of what was done. */
      search: Schema.optionalKey(OptionalLine),
      person: Schema.optionalKey(AdminId),
      task: Schema.optionalKey(Schema.Union([Schema.Literal("none"), ProjectTaskId])),
      state: Schema.optionalKey(TimeState),
      /** The time that is entered or changed. */
      edit: editing(TimeEntryId),
      /** What is ticked is billed, or all that can be. */
      form: Schema.optionalKey(Schema.Literal("bill")),
    },
  }),
  ProjectLog: Route.make("/admin/projects/:id/log", {
    params: { id: ProjectId },
    search: {
      /** Where the log goes on. */
      before: Schema.optionalKey(ActivityId),
    },
  }),
  /** `language` is the one of the text that is open, and `ticket` the one whose facts the preview has. */
  CannedReplies: Route.make("/admin/canned-replies", {
    search: {
      edit: editing(CannedReplyId),
      language: Schema.optionalKey(Language),
      ticket: Schema.optionalKey(TicketId),
      search: Schema.optionalKey(OptionalLine),
      category: Schema.optionalKey(Schema.String),
      /** Only those that have a text in this language. */
      written: Schema.optionalKey(Language),
      order: Schema.optionalKey(Schema.Literal("name")),
    },
  }),
  Website: Route.make("/admin/website", {
    search: {
      widget: Schema.optionalKey(WidgetKind),
      edit: Schema.optionalKey(Schema.Literal("websites")),
    },
  }),
  SiteClosing: Route.make("/admin/maintenance"),
  OwnWords: Route.make("/admin/texts", {
    search: {
      /** The one beside that of the house. */
      language: Schema.optionalKey(Language),
      view: Schema.optionalKey(TextView),
      area: Schema.optionalKey(TextArea),
      search: Schema.optionalKey(Schema.String),
      edit: Schema.optionalKey(Schema.String),
    },
  }),
  MailFilters: Route.make("/admin/mail-filters", {
    /** `before` is where the mails below the filters go on that they have kept out. */
    search: { edit: Schema.optionalKey(New), before: Schema.optionalKey(IncomingMailId) },
  }),
  /** All of them, those of one kind of owner, or those of the department that the address names. */
  CustomFields: Route.make("/admin/custom-fields", {
    search: {
      of: Schema.optionalKey(Schema.Literals(["Customers", "Department", "Product"])),
      edit: editing(FieldId),
      /** In which language the texts of a choice are. */
      language: Schema.optionalKey(Language),
    },
  }),
  Departments: Route.make("/admin/departments"),
  NewDepartment: Route.make("/admin/departments/new"),
  Department: Route.make("/admin/departments/:id", {
    params: { id: DepartmentId },
    search: {
      form: Schema.optionalKey(Schema.Literal("remove")),
      /** One of its custom fields, with its form in front of the page. */
      field: editing(FieldId),
      /** In which language the texts of a choice are. */
      language: Schema.optionalKey(Language),
    },
  }),
  /** Each kind of status has its own list there, with a form in front of the page. */
  Statuses: Route.make("/admin/statuses", {
    search: {
      ticket: editing(TicketStatusId),
      project: editing(ProjectStatusId),
      removeTicket: Schema.optionalKey(OwnTicketStatusId),
      removeProject: Schema.optionalKey(OwnProjectStatusId),
    },
  }),
  ReplyTimes: Route.make("/admin/reply-times"),
  TicketRules: Route.make("/admin/ticket-rules"),
  NewTicketRule: Route.make("/admin/ticket-rules/new"),
  TicketRule: Route.make("/admin/ticket-rules/:id", { params: { id: TicketRuleId } }),
  TaskLists: Route.make("/admin/task-lists", { search: { edit: editing(TaskListId) } }),

  Announcements: Route.make("/admin/announcements", { search: { ...StaffAnnouncementFilter.fields, saving } }),
  /** With what it shall tell of, if it is begun there. */
  NewAnnouncement: Route.make("/admin/announcements/new", {
    search: {
      language: Schema.optionalKey(Language),
      product: Schema.optionalKey(ProductId),
      priceChange: Schema.optionalKey(PriceChangeId),
      networkIssue: Schema.optionalKey(NetworkIssueId),
    },
  }),
  Announcement: Route.make("/admin/announcements/:id", {
    params: { id: AnnouncementId },
    search: { language: Schema.optionalKey(Language) },
  }),
  OwnPages: Route.make("/admin/pages", { search: { edit: Schema.optionalKey(Schema.Literal("new")) } }),
  /** With the form for where it is and for whom in front of it. */
  OwnPage: Route.make("/admin/pages/:id", {
    params: { id: OwnPageId },
    search: { language: Schema.optionalKey(Language), edit: Schema.optionalKey(Schema.Literal("place")) },
  }),
  /** With the form for one of the sections of the help in front of it, or the question of what becomes of what is in it. */
  Articles: Route.make("/admin/articles", {
    search: { ...ArticleFilter.fields, edit: editing(CategoryId), remove: Schema.optionalKey(CategoryId), saving },
  }),
  /** With the last answer of a ticket in it, if it is about one. */
  NewArticle: Route.make("/admin/articles/new", { search: { ticket: Schema.optionalKey(TicketId) } }),
  /** One of its languages at a time, at first the original. */
  Article: Route.make("/admin/articles/:id", {
    params: { id: ArticleId },
    search: { language: Schema.optionalKey(Language) },
  }),
  /** With the form for a new one in front of them. */
  Downloads: Route.make("/admin/downloads", {
    search: { ...DownloadFilter.fields, edit: Schema.optionalKey(Schema.Literal("new")) },
  }),
  /** A file with its versions. In front of it there is the form for what is said of it, or for one of its versions or a new one. */
  Download: Route.make("/admin/downloads/:id", {
    params: { id: DownloadId },
    search: {
      before: Schema.optionalKey(DownloadVersionId),
      edit: Schema.optionalKey(Schema.Literal("file")),
      version: editing(DownloadVersionId),
    },
  }),
  /** With the form for new pictures in front of them, or the one that gives a picture another name or another file. */
  Pictures: Route.make("/admin/pictures", {
    search: {
      ...PictureFilter.fields,
      edit: Schema.optionalKey(Schema.Union([Schema.Literal("new"), PictureId])),
      /** Of the picture, its file and not its name. */
      part: Schema.optionalKey(Schema.Literal("file")),
    },
  }),
  NetworkIssues: Route.make("/admin/network-issues", { search: { ...NetworkIssueFilter.fields, saving } }),
  /** Filled in with what does not answer at a server, if that is named. */
  NewNetworkIssue: Route.make("/admin/network-issues/new", { search: { server: Schema.optionalKey(ServerId) } }),
  /** With what staff do with it in front of it. */
  NetworkIssue: Route.make("/admin/network-issues/:id", {
    params: { id: NetworkIssueId },
    search: { do: Schema.optionalKey(Schema.Literals(["close", "credit", "edit", "summary", "tell"])) },
  }),

  Products: Route.make("/admin/products", {
    search: {
      /** What is added in front of the list. */
      edit: Schema.optionalKey(Schema.Literals(["new", "group"])),
      ...ProductFilter.fields,
      /** In which the prices are shown, if not in the default one. */
      currency: Schema.optionalKey(CurrencyCode),
      saving,
    },
  }),
  ImportPackages: Route.make("/admin/products/import", { search: { server: Schema.optionalKey(ServerId) } }),
  Product: Route.make("/admin/products/:id", {
    params: { id: ProductId },
    search: {
      /** Whether it was just made as a copy. It looks like its original, so that has to be said. */
      copied: Schema.optionalKey(Schema.Literal("yes")),
      /** What is in front of the page: what waits, to be published, or the end of the sale. */
      do: Schema.optionalKey(Schema.Literals(["publish", "retire"])),
    },
  }),
  ProductContent: Route.make("/admin/products/:id/content", {
    params: { id: ProductId },
    /** In which language the texts are, and in which currency the preview is. */
    search: { language: Schema.optionalKey(Language), currency: Schema.optionalKey(CurrencyCode) },
  }),
  ProductPrices: Route.make("/admin/products/:id/prices", {
    params: { id: ProductId },
    /** For which cycle and in which currency it is shown what customers pay. */
    search: {
      cycle: Schema.optionalKey(Cycle),
      currency: Schema.optionalKey(CurrencyCode),
      /** After which entry the history of prices goes on. */
      before: Schema.optionalKey(PriceSpanId),
    },
  }),
  ProductDelivery: Route.make("/admin/products/:id/delivery", {
    params: { id: ProductId },
    search: { do: Schema.optionalKey(Schema.Literals(["try", "stock"])) },
  }),
  ProductTrial: Route.make("/admin/products/:id/trials/:trial", {
    params: { id: ProductId, trial: TrialId },
    search: { do: Schema.optionalKey(Schema.Literal("try")) },
  }),
  ProductMatch: Route.make("/admin/products/:id/match", { params: { id: ProductId } }),
  ProductFields: Route.make("/admin/products/:id/fields", {
    params: { id: ProductId },
    search: {
      /** The field that is open beside the list. */
      field: Schema.optionalKey(FieldId),
      edit: Schema.optionalKey(New),
      /** In which language the texts of a choice are. */
      language: Schema.optionalKey(Language),
    },
  }),
  ProductGroup: Route.make("/admin/products/groups/:id", {
    params: { id: ProductGroupId },
    /** In which language its table is. */
    search: { language: Schema.optionalKey(Language) },
  }),
  /** What goes with products: add-ons, which are services of their own, and options, which belong to a product. */
  Extras: Route.make("/admin/extras", {
    search: {
      /** What is added in front of the lists. */
      edit: Schema.optionalKey(Schema.Literals(["addon", "options"])),
      search: Schema.optionalKey(Schema.String),
      productId: Schema.optionalKey(ProductId),
      /** What sets an add-on up: staff, a change of the account of its service, or a panel by its name. */
      delivery: Schema.optionalKey(
        Schema.Union([Schema.Literals(["Staff", "Nothing", "License", "Feature"]), PanelName]),
      ),
      status: Schema.optionalKey(ProductStatus),
    },
  }),
  OptionGroup: Route.make("/admin/extras/options/:id", {
    params: { id: OptionGroupId },
    /** In which language the names of the values are, and which of their prices. */
    search: {
      language: Schema.optionalKey(Language),
      currency: Schema.optionalKey(CurrencyCode),
      shows: Schema.optionalKey(Schema.Literal("setupFee")),
    },
  }),
  Promotions: Route.make("/admin/promotions", { search: { ...PromotionFilter.fields, saving } }),
  NewPromotion: Route.make("/admin/promotions/new", {
    search: {
      /** The one that it begins as a copy of. */
      from: Schema.optionalKey(PromotionId),
      /** Whether several codes are made at once. */
      codes: Schema.optionalKey(Schema.Literal("several")),
    },
  }),
  Promotion: Route.make("/admin/promotions/:id", { params: { id: PromotionId } }),
  EditPromotion: Route.make("/admin/promotions/:id/edit", { params: { id: PromotionId } }),
  Bundles: Route.make("/admin/bundles", { search: BundleFilter.fields }),
  NewBundle: Route.make("/admin/bundles/new", {
    /** The one that it is a copy of. */
    search: { from: Schema.optionalKey(BundleId) },
  }),
  Bundle: Route.make("/admin/bundles/:id", { params: { id: BundleId } }),
  EditBundle: Route.make("/admin/bundles/:id/edit", { params: { id: BundleId } }),
  /** Links that count who follows them, with the form for a new one in front of them. */
  TrackingLinks: Route.make("/admin/tracking-links", {
    search: { ...TrackingLinkFilter.fields, edit: Schema.optionalKey(Schema.Literal("new")) },
  }),
  TrackingLink: Route.make("/admin/tracking-links/:id", {
    params: { id: TrackingLinkId },
    search: { edit: Schema.optionalKey(Schema.Literal("link")) },
  }),
  Extensions: Route.make("/admin/extensions", {
    search: {
      show: Schema.optionalKey(ExtensionsShown),
      search: Schema.optionalKey(Schema.String),
      registrar: Schema.optionalKey(RegistrarName),
      category: Schema.optionalKey(ExtensionCategoryId),
      /** In which currency the amounts are, and for how many years at once. */
      ...ExtensionLook.fields,
      /** What is open in front of the list: further extensions, or the change of several. */
      edit: Schema.optionalKey(Schema.Literal("new")),
      several: Schema.optionalKey(Schema.Array(Extension)),
    },
  }),
  /** What registrars have changed of what they ask. */
  ExtensionCosts: Route.make("/admin/extensions/costs", { search: CostChangeFilter.fields }),
  /** The rule by which prices are made from costs, for the extensions that were chosen in a list. */
  ExtensionPrices: Route.make("/admin/extensions/prices", {
    search: {
      extensions: Schema.optionalKey(Schema.Array(Extension)),
      /** Where those are registered that are not sold here yet. */
      registrar: Schema.optionalKey(RegistrarName),
      /** Which prices are shown instead of those of registrations. */
      kind: Schema.optionalKey(Kind),
    },
  }),
  ExtensionCategories: Route.make("/admin/extensions/categories", { search: { edit: editing(ExtensionCategoryId) } }),
  Extension: Route.make("/admin/extensions/:extension", { params: { extension: Extension } }),
  ExtensionQuestions: Route.make("/admin/extensions/:extension/questions", {
    params: { extension: Extension },
    search: {
      form: asked,
      /** One of the questions of the operator, with its form in front of the page. */
      question: Schema.optionalKey(FieldKey),
      /** In which language the texts of a choice are. */
      language: Schema.optionalKey(Language),
    },
  }),

  Setup: Route.make("/admin/setup", { search: { find: text } }),
  Settings: Route.make("/admin/setup/:section", { params: { section: RulesPage } }),
  Servers: Route.make("/admin/servers"),
  NewServer: Route.make("/admin/servers/new"),
  Server: Route.make("/admin/servers/:id", {
    params: { id: ServerId },
    search: { form: Schema.optionalKey(Schema.Literal("edit")) },
  }),
  IpRanges: Route.make("/admin/ip-ranges", {
    search: {
      edit: Schema.optionalKey(New),
      /** The address of which somebody wants to know which service has or had it. */
      ip: text,
      before: Schema.optionalKey(IpAssignmentId),
    },
  }),
  IpRange: Route.make("/admin/ip-ranges/:id", {
    params: { id: IpRangeId },
    search: { form: Schema.optionalKey(Schema.Literal("edit")), before: Schema.optionalKey(IpAssignmentId) },
  }),
  ServerAccounts: Route.make("/admin/servers/:id/accounts", {
    params: { id: ServerId },
    search: {
      show: Schema.optional(ComparisonView),
      /** The account whose takeover is open. */
      take: Schema.optional(Schema.String),
    },
  }),
  ServerMoves: Route.make("/admin/servers/:id/moves", {
    params: { id: ServerId },
    /** The server that is asked for the accounts. */
    search: { to: Schema.optionalKey(ServerId) },
  }),
  NewMailAccount: Route.make("/admin/mail-accounts/new"),
  MailAccount: Route.make("/admin/mail-accounts/:id", {
    params: { id: MailAccountId },
    /** The form in front of it: how it is set up, or another password. */
    search: { do: Schema.optionalKey(Schema.Literals(["edit", "secret"])) },
  }),
  Connections: Route.make("/admin/connections", {
    search: {
      /** Only those that need somebody, or that are off. */
      only: Schema.optionalKey(Schema.Literals(["problems", "off"])),
      kind: Schema.optionalKey(ConnectionKind),
      find: Schema.optionalKey(Schema.String),
    },
  }),
  NewConnection: Route.make("/admin/connections/new", {
    search: { kind: Schema.optionalKey(ConnectionKind), find: Schema.optionalKey(Schema.String) },
  }),
  Connection: Route.make("/admin/connections/:kind/:name", {
    params: { kind: AccountKind, name: ModuleName },
    search: {
      edit: Schema.optionalKey(Schema.Literal("yes")),
      /** Whether earlier documents are to be sent there. */
      earlier: Schema.optionalKey(Schema.Literal("yes")),
      /** Whether another payment provider is to take its place. */
      replace: Schema.optionalKey(Schema.Literal("yes")),
      /** The setting of which the secret is replaced. */
      secret: Schema.optionalKey(Schema.String),
    },
  }),
  /** With the customer for whom the ways to pay are tried. */
  Ways: Route.make("/admin/payment-methods", {
    search: { edit: Schema.optionalKey(GatewayName), customer: Schema.optionalKey(CustomerId) },
  }),
  Files: Route.make("/admin/files", { search: { edit: editing(StoreId), before: Schema.optionalKey(RecordId) } }),
  /** With the settings in front of the list, or the key for which backups are sealed. */
  Backups: Route.make("/admin/backups", {
    search: {
      before: Schema.optionalKey(BackupRunId),
      do: Schema.optionalKey(Schema.Literals(["settings", "encryption"])),
    },
  }),
  Imports: Route.make("/admin/imports"),
  FormerAddresses: Route.make("/admin/imports/addresses", { search: { edit: editing(FormerAddressId) } }),
  NewImport: Route.make("/admin/imports/new", {
    search: {
      /** The system that is read, if a plugin reads it. */
      system: Schema.optionalKey(ModuleName),
      /** The file of which it is told what it can have. */
      columns: Schema.optionalKey(ImportFile),
    },
  }),
  Currencies: Route.make("/admin/currencies", {
    search: {
      edit: Schema.optionalKey(Schema.Union([New, CurrencyCode])),
      /** The currency that is to be the default one. */
      standard: Schema.optionalKey(CurrencyCode),
    },
  }),
  Numbers: Route.make("/admin/numbers", { search: { edit: Schema.optionalKey(DocumentKind) } }),
  TaxRules: Route.make("/admin/tax-rules", {
    search: {
      edit: editing(TaxRuleId),
      /** The form for a tax class. */
      class: editing(TaxClassId),
      /** The form that adds the rules of the European Union. */
      union: Schema.optionalKey(New),
      /** Whether the states of the European Union in which nobody is have a row each. */
      states: Schema.optionalKey(Schema.Literal("all")),
      /** For what and for whom the taxes are tried. */
      product: Schema.optionalKey(ProductId),
      country: Schema.optionalKey(CountryCode),
    },
  }),
  Blocks: Route.make("/admin/block-list", {
    search: {
      of: Schema.optionalKey(Schema.Literals(["Network", "MailDomain"])),
      /** The form in front of the page: for a rule, or for a network that is never kept out. */
      edit: Schema.optionalKey(Schema.Union([New, Schema.Literal("trust"), BlockId])),
      /** What somebody wants to know about: an address or a network, or a mail address. */
      address: text,
    },
  }),
  Captcha: Route.make("/admin/captcha"),
  NewIdentityProvider: Route.make("/admin/sign-in-services/new/:kind", { params: { kind: ProviderKind } }),
  IdentityProvider: Route.make("/admin/sign-in-services/:id", {
    params: { id: IdentityProviderId },
    search: {
      ...ProviderPeopleFilter.fields,
      /** The form in front of it: how it is set up, another secret, or that it is not offered any more. */
      do: Schema.optionalKey(Schema.Literals(["edit", "secret", "off"])),
    },
  }),
  NewApplication: Route.make("/admin/applications/new"),
  Application: Route.make("/admin/applications/:id", {
    params: { id: ApplicationId },
    /** The form in front of it: its details, or another secret. */
    search: { do: Schema.optionalKey(Schema.Literals(["edit", "secret"])) },
  }),
  /** Which plugins decide what, and what they have decided. */
  Decisions: Route.make("/admin/decisions", { search: DecisionFilter.fields }),
  Plugins: Route.make("/admin/plugins", {
    search: {
      /** Only those that do not come with wsctl, that are on, or of which a newer version is out. */
      only: Schema.optionalKey(Schema.Literals(["added", "on", "behind"])),
      find: Schema.optionalKey(Schema.String),
      kind: Schema.optionalKey(BroughtKind),
      /** The one that the page tells more about. */
      open: Schema.optionalKey(ModuleName),
    },
  }),
  MailDomains: Route.make("/admin/mail-domains", {
    search: {
      /** The domain from which a test mail is about to be sent. */
      test: Schema.optionalKey(Schema.String),
      /** Whether the headers of one are entered that somebody else has. */
      do: Schema.optionalKey(Schema.Literal("headers")),
    },
  }),
  MailTemplates: Route.make("/admin/mail-templates", {
    search: {
      /** Without one they stand along what happens. */
      view: Schema.optionalKey(Schema.Literals(["all", "own", "staff"])),
      search: text,
      kind: Schema.optionalKey(MailKind),
      state: Schema.optionalKey(TemplateStanding),
      form: Schema.optionalKey(Schema.Literal("new")),
    },
  }),
  MailTemplate: Route.make("/admin/mail-templates/:message", {
    params: { message: TemplateName },
    search: ofTemplate,
  }),
  Notifications: Route.make("/admin/notifications", {
    search: {
      /** Without it only what somebody should hear of nearly everywhere. */
      view: Schema.optionalKey(Schema.Literal("all")),
      find: Schema.optionalKey(Schema.String),
      area: Schema.optionalKey(EventArea),
      /** Only the column of this hook or administrator. */
      to: Schema.optionalKey(Schema.String),
    },
  }),
  NewHook: Route.make("/admin/hooks/new"),
  Hook: Route.make("/admin/hooks/:id", {
    params: { id: HookId },
    search: {
      /** Whether what has arrived is listed too. */
      of: Schema.optionalKey(Schema.Literal("all")),
      before: Schema.optionalKey(HookDeliveryId),
      /** Whether it was just made as a copy. */
      copied: Schema.optionalKey(Schema.Literal("yes")),
      /** The form in front of it: its events and conditions, where it leads, or another secret. */
      do: Schema.optionalKey(Schema.Literals(["edit", "redirect", "secret"])),
    },
  }),
  HookDelivery: Route.make("/admin/hook-deliveries/:id", { params: { id: HookDeliveryId } }),
  OwnTemplate: Route.make("/admin/mail-templates/own/:id", {
    params: { id: TemplateId },
    search: ofTemplate,
  }),
  Admins: Route.make("/admin/admins", {
    search: {
      search: text,
      role: Schema.optionalKey(RoleId),
      state: Schema.optionalKey(AdminState),
      form: Schema.optionalKey(Schema.Literal("invite")),
    },
  }),
  Admin: Route.make("/admin/admins/:id", {
    params: { id: AdminId },
    search: { form: Schema.optionalKey(Schema.Literals(["edit", "leave"])) },
  }),
  /** The browser of a colleague that waits to be let in without the second step. */
  LettingIn: Route.make("/admin/admins/:id/recovery", { params: { id: AdminId } }),
  FlowSimulation: Route.make("/admin/setup/flow/simulation", {
    search: {
      invoice: Schema.optionalKey(InvoiceId),
      /** No invoice of a customer, but any for a renewal that is due on a day. */
      by: Schema.optionalKey(Schema.Literal("day")),
      what: Schema.optionalKey(Renewed),
      due: Schema.optionalKey(CalendarDate),
      /** Whether the first charge is successful. Otherwise all are declined. */
      paid: Schema.optionalKey(Schema.Literal("yes")),
    },
  }),
  /** What is on the pages for customers, with the part that is worked on. */
  SitePages: Route.make("/admin/setup/pages", {
    search: {
      part: Schema.optionalKey(PagePart),
      /** Whether a text of wsctl is chosen in the preview, which one is, and the language of the preview then. */
      edit: Schema.optionalKey(Schema.Literal("text")),
      text: Schema.optionalKey(Schema.String),
      language: Schema.optionalKey(Language),
    },
  }),
  SettingsDraft: Route.make("/admin/setup/draft", {
    search: { view: Schema.optionalKey(Schema.Literals(["errors", "reserved", "valid"])) },
  }),
  SettingsVersions: Route.make("/admin/setup/versions", {
    search: {
      number: Schema.optionalKey(VersionInAddress),
      before: Schema.optionalKey(VersionInAddress),
      do: Schema.optionalKey(Schema.Literal("restore")),
    },
  }),
  Roles: Route.make("/admin/roles", {
    search: {
      search: Schema.optionalKey(Schema.String),
      role: Schema.optionalKey(RoleId),
      area: Schema.optionalKey(PermissionArea),
    },
  }),
  NewRole: Route.make("/admin/roles/new"),
  Role: Route.make("/admin/roles/:id", { params: { id: RoleId } }),
  ApiKeys: Route.make("/admin/keys", { search: { state: Schema.optionalKey(KeyFilter) } }),
  ApiKey: Route.make("/admin/keys/:id", { params: { id: ApiKeyId } }),

  Reports: Route.make("/admin/reports", { search: { form: editing(DispatchId) } }),
  Report: Route.make("/admin/reports/:name", {
    params: { name: AnyReport },
    search: { ...ReportFilter.fields, ...dispatching },
  }),
  Exports: Route.make("/admin/exports", {
    search: {
      /** Part of a name. */
      search: Schema.optionalKey(OptionalLine),
      kind: Schema.optionalKey(ExportKind),
      /** Whether it goes out by itself again and again. */
      sent: Schema.optionalKey(Schema.Literals(["regularly", "never"])),
      do: Schema.optionalKey(Schema.Literal("server")),
    },
  }),
  Books: Route.make("/admin/books", {
    search: {
      /** Those of any days, for whoever needs others than whole months. */
      ...SpanFilter.fields,
      ...BooksYearFilter.fields,
      ...BooksEntryFilter.fields,
      month: Schema.optionalKey(Month),
      do: Schema.optionalKey(Schema.Literals(["days", "account"])),
      /** The revenue that gets an account: at this rate, from buyers in this country. */
      rate: Schema.optionalKey(Schema.FiniteFromString.pipe(Schema.decodeTo(Rate))),
      country: Schema.optionalKey(CountryCode),
    },
  }),
  /** One of them, and one of its periods, stand beside the list. */
  TaxReturns: Route.make("/admin/tax-returns", {
    search: {
      open: Schema.optionalKey(TaxReturnId),
      from: Schema.optionalKey(CalendarDate),
      form: editing(TaxReturnId),
    },
  }),
  NewExport: Route.make("/admin/exports/new"),
  Export: Route.make("/admin/exports/:id", { params: { id: ExportId }, search: dispatching }),

  /** The pages that plugins bring. */
  PluginPages: Route.make("/admin/plugin-pages"),
  PluginPage: Route.make("/admin/plugin-pages/:name", { params: { name: PluginPageName }, search: inFrontOf }),

  /** All logs in one list. */
  Log: Route.make("/admin/records", { search: TimelineFilter.fields }),
  LogEntry: Route.make("/admin/records/:id", { params: { id: RecordId }, search: resending }),
  Calendar: Route.make("/admin/calendar", {
    search: {
      view: Schema.optionalKey(CalendarView),
      /** The day whose month or week it is, and that stands beside the month. */
      day: Schema.optionalKey(CalendarDate),
      kinds: Schema.optionalKey(Schema.Array(CalendarKind)),
      edit: editing(CalendarEventId),
    },
  }),
  Todos: Route.make("/admin/todos", {
    search: {
      ...Struct.omit(TodoFilter.fields, ["about"]),
      assignee: whoseWork,
      saving,
      ...ofNewTodo,
    },
  }),
  Todo: Route.make("/admin/todos/:id", {
    params: { id: TodoId },
    search: { form: Schema.optionalKey(Schema.Literal("edit")), log: Schema.optionalKey(ActivityId) },
  }),
  Notes: Route.make("/admin/notes", {
    search: {
      ...StaffNoteFilter.fields,
      /** The form for a new one, perhaps about a record from whose page somebody comes. */
      edit: asked,
      of: Schema.optionalKey(RelatedKind),
    },
  }),
  /** With what a version changed in front of it, or the form, perhaps with what a version said. */
  Note: Route.make("/admin/notes/:id", {
    params: { id: StaffNoteId },
    search: {
      form: Schema.optionalKey(Schema.Literal("edit")),
      from: Schema.optionalKey(StaffNoteVersionId),
      version: Schema.optionalKey(StaffNoteVersionId),
    },
  }),
  /** With the work that failed before the one that is named. */
  Health: Route.make("/admin/health", { search: { before: Schema.optionalKey(FailureId) } }),
  FirstSteps: Route.make("/admin/first-steps"),
  FirstStep: Route.make("/admin/first-steps/:step", { params: { step: RequiredStep } }),
  /** With the form in front of it by which a service is set up again, or done without. */
  Failure: Route.make("/admin/health/failures/:id", {
    params: { id: FailureId },
    search: { do: Schema.optionalKey(Schema.Literals(["retry", "dismiss"])) },
  }),
  /** What the daily work will do, with what is put off in front of it: what is chosen in the list, or one thing. */
  Automation: Route.make("/admin/automation", {
    search: {
      ...ScheduleFilter.fields,
      postpone: Schema.optionalKey(Schema.Union([Schema.Literal("chosen"), PostponableId])),
    },
  }),
  DailyWork: Route.make("/admin/automation/runs", { search: DailyFilter.fields }),
  DailyRun: Route.make("/admin/automation/runs/:id", {
    params: { id: DailyRunId },
    search: DailyEntryFilter.fields,
  }),
  DailyTasks: Route.make("/admin/automation/tasks", { search: { topic: Schema.optionalKey(TaskTopic) } }),
  DailyTask: Route.make("/admin/automation/tasks/:task", { params: { task: DailyTask } }),

  NotFound: Route.make("/admin/*"),
});
export type StaffRoute = typeof StaffRoute.Type;
type Tag = StaffRoute["_tag"];

/** What an administrator needs to see a page. The API asks for the same once more. */
export const needs: Readonly<Record<Tag, Need | ReadonlyArray<Permission> | "any" | "self">> = {
  Queue: "any",
  Done: "any",
  SignIn: "any",
  SignInWith: "self",
  SecondStepAt: "self",
  Recover: "any",
  ChoosePassword: "any",
  Installation: "any",
  Search: "any",
  Profile: "any",
  Security: "self",
  OwnKeys: "any",
  NewKey: "any",
  OwnKey: "any",
  Customers: "customers",
  NewCustomer: "customers.change",
  Customer: "customers",
  MergeCustomers: ["customers.delete", "customers.access"],
  EndCustomer: ["customers", "customers.close"],
  CustomerProfile: "customers",
  CustomerBilling: ["customers", "billing"],
  CustomerProducts: "services",
  CustomerHistory: "customers",
  CustomerNotes: "customers",
  CustomerFiles: "customers",
  DataRequests: "customers.close",
  DataRequest: "customers.close",
  CustomerMails: "customers",
  CustomerMail: "customers",
  CustomerGroups: "customers",
  CustomerGroup: "customers",
  Users: "customers",
  User: "customers",
  Mailings: "customers",
  NewMail: "customers.change",
  NewCampaign: "customers.change",
  Campaign: "customers",
  NewFollowUp: "customers.change",
  FollowUp: "customers",
  EditFollowUp: "customers.change",
  Orders: "orders",
  NewOrder: "orders.change",
  Order: "orders",
  Services: "services",
  NewService: "services.change",
  EnterHoldings: "services.change",
  Service: "services",
  EditService: "services.change",
  ServiceChange: "services",
  PriceChanges: "services",
  NewPriceChange: "services.change",
  PriceChange: "services",
  ProductPrice: "services.change",
  Changes: "services",
  Domains: "services",
  NewDomain: "services.change",
  Domain: "services",
  EditDomain: "services.change",
  DomainFindings: "services",
  Whois: "services",
  DomainPart: "services",
  Invoices: "billing",
  NewInvoice: "billing.change",
  Billables: "billing",
  NewBillable: "billing.change",
  NewWork: "billing.change",
  Billable: "billing",
  GatherInvoices: "billing.change",
  Invoice: "billing",
  Corrections: "billing",
  SupplierInvoices: "billing",
  Expenses: "billing",
  NewExpense: "billing.change",
  Expense: "billing",
  Transactions: "billing",
  BankEntries: "billing",
  Debits: "billing",
  DebitFile: "billing",
  NewTransaction: "billing",
  Transaction: "billing",
  Disputes: "billing.disputes",
  Dispute: "billing.disputes",
  Credits: "billing",
  Balances: "billing.balances",
  PaymentLookup: "billing.change",
  PayoutRequest: "billing",
  Quotes: "billing",
  NewQuote: "billing.change",
  Quote: "billing",
  Affiliates: "billing",
  Affiliate: "billing",
  Tickets: "support",
  NewTicket: "support.change",
  Ticket: "support",
  SplitTicket: "support",
  Projects: "projects",
  Tasks: "projects",
  NewProject: "projects.create",
  Project: "projects",
  ProjectTime: "projects",
  ProjectLog: "projects",
  TaskLists: "projects.edit",
  CannedReplies: "support",
  SiteClosing: "settings",
  OwnWords: "settings",
  Website: "settings",
  MailFilters: "support",
  Departments: "settings",
  NewDepartment: "settings.change",
  Department: "settings",
  CustomFields: "settings",
  Statuses: "settings",
  ReplyTimes: "settings",
  TicketRules: "settings",
  NewTicketRule: "settings.change",
  TicketRule: "settings",
  Announcements: "content",
  NewAnnouncement: "content.change",
  Announcement: "content",
  OwnPages: "content",
  OwnPage: "content",
  Articles: "content",
  NewArticle: "content.change",
  Article: "content",
  Downloads: "content",
  Download: "content",
  Pictures: "content",
  NetworkIssues: "content",
  NewNetworkIssue: "content.change",
  NetworkIssue: "content",
  Products: "catalog",
  ImportPackages: "catalog.change",
  Product: "catalog",
  ProductContent: "catalog",
  ProductPrices: "catalog",
  ProductDelivery: "catalog",
  ProductTrial: "catalog",
  ProductMatch: "catalog",
  ProductFields: "catalog",
  ProductGroup: "catalog",
  Extras: "catalog",
  OptionGroup: "catalog",
  Promotions: "catalog",
  NewPromotion: "catalog.change",
  Promotion: "catalog",
  EditPromotion: "catalog.change",
  Bundles: "catalog",
  NewBundle: "catalog.change",
  Bundle: "catalog",
  EditBundle: "catalog.change",
  TrackingLinks: "catalog",
  TrackingLink: "catalog",
  Extensions: "catalog",
  ExtensionCosts: "catalog",
  ExtensionPrices: "catalog.change",
  ExtensionCategories: "catalog",
  Extension: "catalog",
  ExtensionQuestions: "catalog",
  // This and the reports have the places that somebody may get to, and no others.
  Setup: "any",
  Settings: "settings",
  Servers: "settings",
  NewServer: "settings.change",
  Server: "settings",
  IpRanges: "settings",
  IpRange: "settings",
  ServerAccounts: "services",
  ServerMoves: "services",
  NewMailAccount: "all",
  MailAccount: "settings",
  Connections: "settings",
  NewConnection: "settings.change",
  Connection: "settings",
  Ways: "settings",
  Currencies: "settings",
  Files: "settings",
  // A copy holds everything, so only who may do everything gets to it.
  Backups: "all",
  // What comes brings passwords and money, so only who may do everything takes it over.
  Imports: "all",
  FormerAddresses: "all",
  NewImport: "all",
  Numbers: "settings",
  TaxRules: "settings",
  Blocks: "settings",
  Captcha: "settings",
  NewIdentityProvider: "settings.change",
  IdentityProvider: "settings",
  NewApplication: "settings.change",
  Application: "settings",
  Decisions: "settings",
  Plugins: "settings",

  MailDomains: "settings",
  MailTemplates: "settings",
  MailTemplate: "settings",
  Notifications: "settings",
  NewHook: "settings.change",
  Hook: "settings",
  HookDelivery: "settings",
  OwnTemplate: "settings",
  Admins: "admins",
  Admin: "admins",
  LettingIn: "admins.change",
  FlowSimulation: "settings",
  SitePages: "settings",
  SettingsDraft: "settings",
  SettingsVersions: "settings",
  Roles: "admins",
  NewRole: "admins.change",
  Role: "admins",
  ApiKeys: "admins",
  ApiKey: "admins",
  // Each of them says itself who may see it.
  PluginPages: "any",
  PluginPage: "any",
  Reports: "any",
  Report: "reports",
  Exports: "reports",
  Books: "billing",
  TaxReturns: "billing",
  NewExport: "reports",
  Export: "reports",
  Log: "logs",
  LogEntry: "logs",
  Calendar: "any",
  Todos: "any",
  Todo: "any",
  Notes: "any",
  Note: "any",
  Health: "logs",
  FirstSteps: "settings",
  FirstStep: "settings",
  Failure: "logs",
  Automation: "logs",
  DailyWork: "logs",
  DailyRun: "logs",
  DailyTasks: "logs",
  DailyTask: "logs",
  NotFound: "any",
};

/** The same as a list, to be told. */
export const needsOf = (tag: Tag): ReadonlyArray<Need> => {
  const needed = needs[tag];
  return needed === "any" || needed === "self" ? [] : Array.ensure(needed);
};

/** Through what these pages set up go all files, and the links that let people in. */
const guarded: ReadonlyArray<Tag> = ["Files", "MailAccount"];

/** What the forms and buttons of a page need, unless they say something else: to change what the page is about. */
export const usualOn = (route: StaffRoute): Need | null => {
  if (route._tag === "MailTemplate") return needOfTemplate(route.params.message);
  if (route._tag === "Connection") return needOfAccount(route.params.kind);
  if (Array.contains(guarded, route._tag) || (route._tag === "Settings" && isGuarded(route.params.section))) {
    return "all";
  }
  const needed = needs[route._tag];
  if (needed === "any" || needed === "self") return null;
  return Array.reduce<Need, Need | null>(Array.ensure(needed), null, (_, area) =>
    neededTo<Need>(OwnPermission.literals, "POST", area),
  );
};

/** The customer whose page is open, or a page about something of theirs that is below it. */
const isOfCustomer = Schema.is(
  StaffRoute.subset([
    "Customer",
    "MergeCustomers",
    "EndCustomer",
    "CustomerProfile",
    "CustomerBilling",
    "CustomerProducts",
    "CustomerHistory",
    "CustomerNotes",
    "CustomerFiles",
    "CustomerMails",
    "CustomerMail",
  ]),
);
export const customerOn = (route: StaffRoute): CustomerId | null => (isOfCustomer(route) ? route.params.id : null);

const entrances: ReadonlyArray<Tag> = ["SignIn", "Recover", "ChoosePassword", "Installation"];
export const isEntrance = ({ _tag }: StaffRoute): boolean => Array.contains(entrances, _tag);
/** The pages to which services lead back. Whoever is signed in gets there as well, with an account there or a second step. */
export const isReturn = ({ _tag }: StaffRoute): boolean => _tag === "SignInWith" || _tag === "SecondStepAt";

export const isOpen = (route: StaffRoute): boolean => isEntrance(route) || isReturn(route);
