/**
 * The texts of wsctl in one language. Those that name a fact of the domain are
 * keyed by it, so that a language which lacks one of them does not compile.
 *
 * Whoever calls a message formats its numbers, amounts and dates beforehand.
 * A number that decides the form of a word is passed as a `Count`.
 */
import type { Activity, HandAction, RecordKind } from "#domain/Activity";
import type { CommissionColumn, CommissionState, TransferColumn } from "#domain/Affiliates";
import type { Scope } from "#domain/Applications";
import type { JournalColumn } from "#domain/Books";
import type { CalculationColumn } from "#domain/Calculation";
import type { CampaignStatus } from "#domain/Campaigns";
import type { CaptchaPlace } from "#domain/Captcha";
import type { ClearanceState } from "#domain/Clearances";
import type { OwnCorrectionColumn } from "#domain/Corrections";
import type { CreditCause, CreditKind, CreditReason } from "#domain/Credit";
import type { DataPart } from "#domain/CustomerData";
import type { Cycle } from "#domain/Cycle";
import type { ScheduledTask } from "#domain/DailySchedule";
import type { DailyTask } from "#domain/DailyWork";
import type { DataRequestKind, DataRequestState, ErasureGround } from "#domain/DataRequests";
import type { DisputeCause, DisputeOutcome, DisputeState } from "#domain/Disputes";
import type { InvoiceFormat } from "#domain/Documents";
import type { DomainFact } from "#domain/DomainFindings";
import type { Ideas } from "#domain/DomainIdeas";
import type { Format as EinvoiceFormat } from "#domain/Electronic";
import type { Obstacle, Rule, Stranger } from "#domain/Errors";
import type { ExportColumn, TakenList } from "#domain/Exports";
import type { ExtensionColumn } from "#domain/ExtensionPrices";
import type { LateStage } from "#domain/Extensions";
import type { FeeStanding } from "#domain/Fees";
import type { HoldKind, RespiteKind } from "#domain/Hold";
import type { CertificateState, Leading, Unread } from "#domain/Hosted";
import type { InclusionTerm } from "#domain/IncludedDomains";
import type { LeftWork, Task } from "#domain/Job";
import type { LicenseMark } from "#domain/Licenses";
import type { LoggedValue } from "#domain/Logged";
import type { Draft, MessageName } from "#domain/Message";
import type { Limit, MachineAction, MachineConnection } from "#domain/Modules";
import type { ObjectionKind } from "#domain/Objections";
import type { OrderColumn } from "#domain/Orders";
import type { Learnt } from "#domain/Others";
import type { OwnProductColumn } from "#domain/OwnProducts";
import type { PanelPage } from "#domain/PanelLinks";
import type { FailureCause } from "#domain/Payments";
import type { PayoutSource, PayoutState } from "#domain/Payouts";
import type { DeliveryState } from "#domain/Peppol";
import type { ProjectTerms } from "#domain/Projects";
import type { PursuitStep } from "#domain/Pursuit";
import type { QuoteWish } from "#domain/Quotes";
import type { Role } from "#domain/Registrant";
import type { Age, Awaited, ColumnName, Expiring, Movement, ReportName, Source } from "#domain/Reports";
import type { Audience } from "#domain/SecondSteps";
import type { Device } from "#domain/Sessions";
import type { Section } from "#domain/Settings";
import type { RuleName } from "#domain/SettingsVersions";
import type { SiteTool } from "#domain/SiteTools";
import type { Change } from "#domain/Statements";
import type { ClosedBy, FileKind } from "#domain/StoredFile";
import type { SubmissionState } from "#domain/Submissions";
import type { Rating, TicketTurn } from "#domain/Support";
import type { Suspension } from "#domain/Suspension";
import type { TaxIdState } from "#domain/TaxId";
import type { FootPage, MailAction, TemplateName } from "#domain/Templates";
import type { Term } from "#domain/Terms";
import type { Unanswered } from "#domain/Unanswered";
import type {
  ActorKind,
  Closers,
  ContactPermission,
  ContactState,
  CustomerStatus,
  DocumentKind,
  DomainExtra,
  DomainField,
  DomainKind,
  DomainStatus,
  EndCause,
  ExtensionLabel,
  ExtraStatus,
  FileStanding,
  Guessed,
  InvoiceStatus,
  IssueKind,
  IssueStanding,
  MailKind,
  Metric,
  NewsChoice,
  NewsPlace,
  OptionKind,
  OrderStatus,
  OutdatedText,
  OwnOrderStatus,
  PayType,
  PermissionArea,
  PermissionSet,
  PermissionTime,
  PlanState,
  PriceInvoicing,
  Priority,
  ProductKind,
  ProfilePart,
  ProjectField,
  ProjectMeaning,
  ProjectPart,
  ProviderKind,
  Quantities,
  QueueKind,
  QuoteStage,
  Readers,
  RefusalReason,
  RefusedMail,
  Restart,
  ServerPart,
  ServiceField,
  ServiceStatus,
  Setup,
  SignInChange,
  SignInNotice,
  SignInWay,
  Standing,
  TaskState,
  TicketField,
  TicketMeaning,
  TransactionKind,
  UsualProjectStatus,
  UsualTicketStatus,
  Withdrawable,
} from "#domain/Vocabulary";

import type { Common } from "./catalogs/en/common.ts";
import type { Entrance } from "./catalogs/en/entrance.ts";
import type { MeteringWords } from "./catalogs/en/metering.ts";
import type { RegistryWords } from "./catalogs/en/registry.ts";
import type { Format } from "./Format.ts";
import type { Count } from "./Plural.ts";

/** A text for each case of a union, made from what the case holds. */
export type Cases<Union extends { readonly _tag: string }> = {
  readonly [Tag in Union["_tag"]]: (value: Extract<Union, { readonly _tag: Tag }>) => string;
};

/** The words on invoices. */
export interface InvoiceWords {
  /** What the payment of one or several invoices is called at the processor and on the statement of the customer. */
  readonly payment: (number: string, company: string, count: Count) => string;
  /** What a payment method that is kept without a payment is called at the processor. */
  readonly keeping: (company: string) => string;
  /** What a page says that hands the browser on to a payment processor, which it does by itself. */
  readonly onward: string;
  /** A service or add-on together with the domain it is for. */
  readonly named: (name: string, domain: string) => string;
  readonly during: (what: string, period: string) => string;
  /** Work that is paid by the hour. */
  readonly worked: (what: string, hours: string, rate: string) => string;
  /** Work of a day, or something else that was done on it. */
  readonly done: (day: string, what: string) => string;
  /** Work on a task of a project. */
  readonly projectTask: (project: string, task: string) => string;
  /** A configurable option and what was chosen. */
  readonly option: (name: string, choice: string) => string;
  readonly setupFee: (name: string) => string;
  /** The days of a plan that are paid back when it changes. */
  readonly unused: (name: string) => string;
  readonly promotion: (code: string, name: string) => string;
  /** What a bundle takes off one of its parts. */
  readonly bundle: (bundle: string, name: string) => string;
  /** What a plugin has added to a cart or taken off it, for one of the things in it. */
  readonly adjustment: (reason: string, name: string) => string;
  readonly registration: (domain: string, years: Count) => string;
  readonly transfer: (domain: string, years: Count) => string;
  readonly renewal: (domain: string, years: Count) => string;
  /** What costs nothing because of a product, below the thing itself. */
  readonly includedWith: (name: string) => string;
  /** The same below the name of the domain, before it is ordered. */
  readonly forYears: Readonly<Record<"register" | "transfer", (years: Count) => string>>;
  readonly change: (from: string, to: string) => string;
  readonly changedOptions: (name: string) => string;
  /** What each period costs after a change. */
  readonly priceThen: (price: string) => string;
  /** One period more of a service, and of a domain that stands beside it. */
  readonly serviceGoesOn: (name: string) => string;
  readonly domainGoesOn: string;
  /** Something that is measured, such as traffic, and of what. */
  readonly usage: (metric: string, what: string) => string;
  /**
   * How much was used, and how much of that costs nothing if it is anything: the average of the days of what is there
   * at a time, and the sum of what goes through.
   */
  readonly used: Readonly<Record<"average" | "sum", (used: string, included: string | null) => string>>;
  /** Units at a price, and what they cost. The part of the month is there if they are not paid for all of it. */
  readonly charged: (quantity: string, price: string, part: string | null, amount: string) => string;
  readonly quote: (number: string, subject: string) => string;
  /** The part of something that is due before the rest of it. */
  readonly deposit: (share: string, what: string) => string;
  readonly rest: (share: string, what: string) => string;
  readonly lateFee: string;
  /** The fee for a domain that is renewed after its expiry. */
  readonly late: Readonly<Record<LateStage, (domain: string) => string>>;
  readonly funds: string;
  /** Why a credit note or debit note was issued that nobody has written by hand. */
  readonly refunded: string;
  readonly withdrawn: string;
  readonly replaced: string;
  readonly taxIdConfirmed: string;
  readonly paidLate: string;
  readonly neverPaid: string;
  /** Why a small rest need not be paid. */
  readonly waived: string;
  readonly serviceEnds: string;
  readonly handedOver: string;
  /** What was billed for the time of a service that stands still now. */
  readonly paused: string;
  readonly notRenewed: string;
  readonly extraEnds: string;
  readonly changeWithdrawn: string;
  readonly orderWithdrawn: string;
  /** Why something is taken back from which a private customer has withdrawn. */
  readonly contractWithdrawn: string;
}

/** The words that are printed on invoices and quotes around what they are about. */
export interface DocumentWords {
  readonly invoice: string;
  /** So many of them, in front of their numbers and as the name of their file. */
  readonly invoices: (count: Count) => string;
  readonly fileFormat: string;
  /** The forms in which many of them are one file. */
  readonly invoiceFiles: Names<InvoiceFormat>;
  readonly quote: string;
  /** What is an invoice once it is paid. */
  readonly proforma: string;
  /** What affiliates supply, on the invoice that is written for them. */
  readonly commission: string;
  /** Stands on such an invoice of whoever charges no taxes. */
  readonly untaxedSupply: string;
  /** What says that money has arrived. */
  readonly receipt: string;
  /** Stands above who gets it. */
  readonly billTo: string;
  readonly quoteFor: string;
  /** Adds what courtesy demands behind the name of the addressee. */
  readonly addressed: (name: string, kind: "company" | "person") => string;
  /** The number under which the tax authority knows someone: for VAT, as a registered issuer in Japan, or any other. */
  readonly taxId: Readonly<Record<"other" | "registration" | "vat", string>>;
  readonly invoicedOn: string;
  readonly dueOn: string;
  /** The days during which everything on an invoice is supplied. */
  readonly supplied: string;
  readonly currency: string;
  /** The administrator who answers questions about a quote. */
  readonly contact: string;
  /** The day until which staff gave more time. */
  readonly extendedTo: string;
  /** The day on which an unpaid invoice is charged by itself. */
  readonly chargeOn: string;
  /** The day of a credit note or debit note, and the invoice that it is for. */
  readonly issuedOn: string;
  readonly corrects: string;
  /** Why it was issued, and what the invoice comes to with everything that corrects it. */
  readonly reason: string;
  readonly corrected: string;
  /** The invoices whose place one took, and the one that took its place. */
  readonly replaces: string;
  readonly replacedBy: string;
  readonly paidOn: string;
  readonly quotedOn: string;
  /** In which steps the work of a quote is done, what each begins with, and how long it takes. */
  readonly steps: string;
  readonly step: string;
  readonly begins: string;
  readonly takes: string;
  /** The number of the customer's own order. */
  readonly purchaseOrder: string;
  readonly validUntil: string;
  /** What of a quote is paid when. */
  readonly schedule: string;
  /** Where somebody agrees to a quote: the page for it, and what is written on the lines for a pen. */
  readonly acceptOnline: string;
  readonly signedAt: string;
  readonly signature: string;
  readonly description: string;
  /** The time that a line covers. */
  readonly period: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discount: string;
  readonly amount: string;
  /** The sum before a tax that is added, the tax, and the sum with it. */
  readonly net: string;
  readonly tax: (name: string, rate: string, base: string) => string;
  readonly gross: string;
  /** The tax that the states of the European Union charge, as invoices name it. */
  readonly valueAddedTax: string;
  /** A tax of which only is known that it is one. */
  readonly anyTax: string;
  /** Before the code that authorities have for what a line sells. */
  readonly code: string;
  /** Where something counts as supplied, as a tax invoice of India names it: the state with its number. */
  readonly supplyPlace: string;
  /** Stands on an invoice that the operator issued before they had wsctl. */
  readonly past: string;
  /** What such an invoice was for, if nothing else is known of it. */
  readonly pastLine: string;
  /** A tax that the prices contain. */
  readonly taxIncluded: (name: string, rate: string, base: string) => string;
  /** The same two of a tax whose amount a service has said, without a rate. */
  readonly taxOn: (name: string, base: string) => string;
  readonly taxOnIncluded: (name: string, base: string) => string;
  /** Several of the same. The number stays in one line with its sign. */
  readonly times: (count: string, what: string) => string;
  /** The last of a list that names only its first ones: how many there are beside them. */
  readonly others: (count: Count) => string;
  /** What the law demands to be written if the buyer owes the tax. It stands where the name of a tax does. */
  readonly reverseCharge: string;
  /** Asks whether the customer owes the tax, and is answered with yes or no. */
  readonly onReverseCharge: string;
  /** On an invoice that charges the tax of another country, which its seller declares at the one-stop shop. */
  readonly throughShop: (country: string) => string;
  /** The sum where there is no tax. */
  readonly total: string;
  /** The part of a quote that is due when it is accepted, and what is due some days later. */
  readonly deposit: (share: string) => string;
  readonly rest: (days: Count) => string;
  /** The credit of the account, as a way to pay. */
  readonly credit: string;
  /** What the credit of the account paid, and what was paid in excess and is credit now. */
  readonly fromCredit: string;
  readonly toCredit: string;
  readonly refunded: string;
  readonly paid: string;
  readonly balance: string;
  readonly payments: string;
  readonly day: string;
  readonly method: string;
  /** How money moved, with what that was. */
  readonly moved: (kind: string, way: string) => string;
  /** The value of a custom field that is a box, if it is ticked. */
  readonly ticked: string;
  /** Something with its name, such as a custom field that is printed. */
  readonly field: (name: string, value: string) => string;
  readonly reference: string;
  readonly notes: string;
  /** The number of the seller in the trade register, which is no tax number. */
  readonly register: string;
  /** Stands above the account to which the money goes. */
  readonly payTo: string;
  /** What is written on a transfer. */
  readonly transfer: {
    readonly holder: string;
    readonly iban: string;
    /** The number of an account that is no IBAN. */
    readonly account: string;
    /** What a picture is for that a banking app reads, and nobody else. */
    readonly code: string;
    readonly bank: string;
    readonly reference: string;
  };
  /** What somebody agrees to who lets the operator take money from their bank account, in the words of the banks. */
  readonly mandate: {
    readonly title: string;
    readonly agreement: (creditor: string) => string;
    /** So many days before each debit they are told of it. */
    readonly notice: (days: Count) => string;
    /** What banks know the operator by, and what they know the mandate by. */
    readonly creditorId: string;
    readonly reference: string;
  };
  readonly page: (page: string, pages: string) => string;
  /** A ticket on paper, and the moments at which it was opened and closed. */
  readonly ticket: string;
  readonly openedAt: string;
  readonly closedAt: string;
  /** The names of the files that came with a message. */
  readonly files: (names: string, count: Count) => string;
  /** A document by its kind and number. */
  readonly numbered: (kind: string, number: string) => string;
  /** What a customer orders with a quote, as far as it is in none of its lines. */
  readonly ordered: {
    readonly title: string;
    /** The affiliate who has brought the customer. */
    readonly referrer: string;
    /** What the customer has to say to staff. */
    readonly notes: string;
    /** Beside a domain that moves here: whether its code is there already. */
    readonly transferCode: string;
    readonly given: string;
    readonly missing: string;
  };
  /** What tax authorities have said of the numbers of a customer, on the pages for staff and as evidence on paper. */
  readonly taxIds: {
    readonly title: string;
    readonly customer: string;
    readonly authority: string;
    /** Whose number it is. */
    readonly registered: string;
    /** What proves to the authority that it was asked. */
    readonly reference: string;
    readonly checkedAt: string;
    readonly result: string;
    /** What is known of a number, or that the authority did not answer. */
    readonly states: Readonly<Record<TaxIdState | "silent", string>>;
  };
  /** What is kept about a customer, for people to read. */
  readonly data: {
    readonly title: string;
    /** What it has, and where the rest is. */
    readonly about: string;
    /** How much there is of each part. */
    readonly records: string;
  };
  /** What private customers read of their right to withdraw from a contract, in its confirmation as before they order. */
  readonly withdrawal: {
    /**
     * With who the operator is, line by line, and the page on which they can withdraw. This text and what it is given have
     * the marks of Markdown. The address stands within `<` and `>`, as not every language has a space after it.
     */
    readonly instructions: (days: Count, company: string, page: string) => string;
    /** What somebody ticks who wants an order to begin at once. */
    readonly request: string;
    readonly confirmed: (request: string) => string;
    /** For whoever has not ticked it. */
    readonly waits: string;
    /** Behind that, with the names of the new domains that somebody else can still take. */
    readonly unreserved: (names: string) => string;
    /** Beside what they tick, and with it in the confirmation, if something has a fee for the setup. */
    readonly setup: string;
    /** From what they withdraw, and what goes back. */
    readonly subject: string;
    readonly refund: string;
    /** How it goes back. */
    readonly provider: string;
    readonly credit: string;
    /** What of that credit came by a transfer, for whoever may have it sent. */
    readonly toBank: string;
    readonly toBankLater: string;
    readonly ends: string;
  };
}

/** The words of a statement of account, on paper and on the pages. */
export interface StatementWords {
  readonly title: string;
  readonly period: string;
  /** Above what each line is about: an invoice, a payment or something else that nobody buys. */
  readonly what: string;
  /** What was owed before the period, and at its end. */
  readonly opening: string;
  readonly closing: string;
  /** The columns of what adds to what is owed, of what takes from it, and of what is owed after each line. */
  readonly debit: string;
  readonly credit: string;
  readonly balance: string;
  /** Says what a negative balance means. */
  readonly inFavour: string;
  readonly change: (format: Format) => Cases<Change>;
  /** What a payment provider kept of a payment. */
  readonly fee: (payment: string) => string;
  /** What the operator has paid to somebody, in the journal. */
  readonly spent: (supplier: string, description: string) => string;
}

/** A name for each of the words that records use for their kinds and states. */
type Names<Word extends string> = Readonly<Record<Word, string>>;

export interface Vocabulary {
  readonly answer: Names<"no" | "yes">;
  readonly cycle: Names<Cycle>;
  /** What is paid each time, together with how often: for a cycle, and for some years at once. */
  readonly price: Readonly<Record<Cycle, (price: string) => string>>;
  readonly priceOfYears: (price: string, years: string) => string;
  readonly dataPart: Names<DataPart>;
  readonly takenList: Names<TakenList>;
  /** One of what a website is made of. */
  readonly siteTool: Names<SiteTool>;
  readonly dataRequestKind: Names<DataRequestKind>;
  readonly dataRequestState: Names<DataRequestState>;
  readonly erasureGround: Names<ErasureGround>;
  readonly customerStatus: Names<CustomerStatus>;
  readonly term: Names<Term>;
  readonly contactState: Names<ContactState>;
  readonly providerKind: Names<ProviderKind>;
  readonly captchaPlace: Names<CaptchaPlace>;
  readonly scope: Names<Scope>;
  readonly panelPage: Names<PanelPage>;
  readonly contactPermission: Names<ContactPermission>;
  /** The same in a row that begins with what they are about. */
  readonly permissionInArea: Names<ContactPermission>;
  /** The parts of an account, above the permissions for each. */
  readonly permissionArea: Names<PermissionArea>;
  readonly permissionTime: Names<PermissionTime>;
  readonly permissionSet: Names<PermissionSet>;
  readonly productKind: Names<ProductKind>;
  readonly payType: Names<PayType>;
  readonly quantities: Names<Quantities>;
  readonly setup: Names<Setup>;
  /** What is measured, and what packages limit. */
  readonly metric: Names<Metric>;
  /** Said of something that a package does not limit. */
  readonly unlimited: string;
  /** So many of a unit, such as 50 GB. */
  readonly measured: (quantity: string, unit: string) => string;
  readonly optionKind: Names<OptionKind>;
  readonly invoiceStatus: Names<InvoiceStatus>;
  readonly objectionKind: Names<ObjectionKind>;
  readonly pursuitStep: Names<PursuitStep>;
  readonly creditCause: Names<CreditCause>;
  readonly creditKind: Names<CreditKind>;
  readonly documentKind: Names<DocumentKind>;
  readonly transactionKind: Names<TransactionKind>;
  readonly standing: Names<Standing>;
  readonly hold: Names<HoldKind>;
  readonly respite: Names<RespiteKind>;
  readonly commissionState: Names<CommissionState>;
  /** The payments of a service that earn commission. */
  readonly commissionFor: Names<"every" | "first">;
  readonly quoteWish: Names<QuoteWish["_tag"]>;
  readonly payoutSource: Names<PayoutSource>;
  readonly payoutState: Names<PayoutState>;
  readonly feeStanding: Names<FeeStanding>;
  readonly fileStanding: Names<FileStanding>;
  readonly fileScan: Names<ClosedBy>;
  readonly newsChoice: Names<NewsChoice>;
  readonly disputeState: Names<DisputeState>;
  readonly disputeCause: Names<DisputeCause>;
  readonly restart: Names<Restart>;
  readonly quoteStage: Names<QuoteStage>;
  readonly orderStatus: Names<OrderStatus>;
  /** The same for whoever placed it. */
  readonly ownOrderStatus: Names<OwnOrderStatus>;
  /** Why a payment did not go through, for whoever has paid. */
  readonly failureCause: Names<FailureCause>;
  readonly serviceStatus: Names<ServiceStatus>;
  readonly refusalReason: Names<RefusalReason>;
  readonly endCause: Names<EndCause>;
  readonly withdrawable: Names<Withdrawable>;
  readonly queueKind: Names<QueueKind>;
  readonly domainKind: Names<DomainKind>;
  readonly campaignStatus: Names<CampaignStatus>;
  readonly domainStatus: Names<DomainStatus>;
  readonly inclusionTerm: Names<InclusionTerm>;
  /** Whom a registry knows with a domain. */
  readonly contactRole: Names<Role>;
  /** What is ordered for a domain from somebody outside, beside what has a name already. */
  readonly domainOrder: Names<"ascii" | "domain" | "everyRole" | "expiresThen" | "years">;
  readonly domainExtra: Names<DomainExtra>;
  /** What is known of a domain here and at its registrar. */
  readonly domainFact: Names<DomainFact>;
  readonly extensionLabel: Names<ExtensionLabel>;
  readonly extraStatus: Names<ExtraStatus>;
  readonly ticketStatus: Names<UsualTicketStatus>;
  readonly ticketMeaning: Names<TicketMeaning>;
  readonly projectStatus: Names<UsualProjectStatus>;
  readonly projectMeaning: Names<ProjectMeaning>;
  /** What customers can see of their projects. */
  readonly projectPart: Names<ProjectPart>;
  /** What staff can change about a project. */
  readonly taskState: Names<TaskState>;
  /** How a customer answers a task of theirs, and when they would like it to happen. */
  readonly taskAnswer: Names<"confirmed" | "returned" | "wishedFor">;
  readonly projectField: Names<ProjectField>;
  readonly projectTerms: Names<ProjectTerms["_tag"]>;
  readonly invoicing: Names<PriceInvoicing>;
  readonly planState: Names<PlanState>;
  /** Who may close a ticket. */
  readonly closers: Names<Closers>;
  /** What staff can change about a ticket. */
  /** What a ticket is to whoever asked. */
  readonly ticketTurn: Names<TicketTurn>;
  /** How good the help was. */
  readonly rating: Readonly<Record<Rating, string>>;
  readonly serviceField: Names<ServiceField>;
  readonly domainField: Names<DomainField>;
  readonly ticketField: Names<TicketField>;
  readonly priority: Names<Priority>;
  /** Who sees something that the operator publishes. */
  readonly readers: Names<Readers>;
  /** What readers get while the original says something else than its translation. */
  readonly newsPlace: Names<NewsPlace>;
  readonly outdatedText: Names<OutdatedText>;
  readonly serverPart: Names<ServerPart>;
  readonly issueKind: Names<IssueKind>;
  readonly issueStatus: Names<IssueStanding>;
  readonly mailKind: Names<MailKind>;
  readonly actorKind: Names<ActorKind>;
  readonly dailyTask: Names<DailyTask>;
  /** Each of what is done for one record, as it stands in a plan. */
  readonly scheduledTask: Names<ScheduledTask>;
  readonly profileField: Names<ProfilePart>;
  readonly task: Names<Task>;
  /** What wsctl leaves to the staff about a domain. */
  readonly leftWork: Readonly<Record<HandAction | LeftWork, (name: string) => string>>;
  readonly machineAction: Names<MachineAction>;
  /** What is said when it has been done. */
  readonly machineActed: Names<MachineAction>;
  readonly machineConnection: Names<MachineConnection>;
  readonly fileKind: Names<FileKind>;
  readonly leading: Names<Leading>;
  readonly certificateState: Names<CertificateState>;
  readonly unread: Names<Unread>;
  /** What a customer receives of a document. */
  readonly einvoiceFormat: Names<EinvoiceFormat>;
  readonly deliveryState: Names<DeliveryState>;
  readonly clearanceState: Names<ClearanceState>;
  readonly submissionState: Names<SubmissionState>;
  /** Who can set up a second step at a service, for whoever connects that. */
  readonly stepAudience: { readonly label: string; readonly choices: Names<Audience> };
  /** With what people sign in. */
  readonly signInWay: Names<SignInWay>;
  /** What was wrong when somebody could not. */
  readonly guessed: Names<Guessed>;
  readonly signInNotice: Names<SignInNotice>;
}

/** The words of mails, and of the pages on which operators change them. */
export interface MailWords {
  /** What a message is called. */
  readonly title: Names<MessageName>;
  /** What a message says, in the same form in which an operator writes it. */
  readonly draft: Readonly<Record<TemplateName, Draft>>;
  /** What the button says that leads to a page, in two or three words. */
  readonly action: Names<MailAction>;
  /** Without a name if it is not known. */
  readonly greeting: (name: string | null) => string;
  readonly signature: (company: string) => string;
  /** Begins mails about tickets. Nobody sees what people write below it, so it is short and says what to do. */
  readonly border: string;
  /** By whose name a mail comes in which a colleague speaks. */
  readonly sender: (colleague: string, company: string) => string;
  /** Why a message to a department is not accepted, for whoever sent it. */
  readonly refusal: Names<RefusedMail>;
  /** Goes through a mail account to see whether it works. */
  readonly trial: Draft;
  /** Something that costs an amount, such as a line of an invoice. */
  readonly item: (description: string, amount: string) => string;
  /** What something was and what it is now. */
  readonly changed: (before: string, after: string) => string;
  /** A price, and whether the taxes are in it. */
  readonly taxes: Readonly<Record<"in" | "out", (price: string) => string>>;
  /** What a price becomes. */
  readonly repriced: (price: { readonly now: string; readonly next: string }) => string;
  /** What a price becomes in another cycle, and the day from which that is so, if there is one yet. */
  readonly anotherCycle: (price: {
    readonly now: string;
    readonly next: string;
    readonly begins: string | null;
  }) => string;
  /** What becomes of a domain that expires if nobody does anything. */
  readonly renewal: {
    readonly automatic: (price: string) => string;
    readonly paid: string;
    readonly off: string;
  };
  /** What registrars know differently, in two lists. */
  readonly findings: Names<"more" | "open" | "taken">;
  /** Why work failed because of a defect, without its possibly secret cause. */
  readonly fault: string;
  /** How many of so many mails did not arrive. */
  readonly undelivered: (failed: string, of: string) => string;
  /** The pages below a mail, by what is done there. */
  readonly foot: Names<FootPage>;
  /** What a mail with reports says of each: how many entries it has, and why its file is missing. */
  readonly reports: Names<"entries" | "invoices" | "gone" | "faulty" | "tooLarge">;
  readonly signInChange: Names<SignInChange>;
  /** What comes next of an order that is not paid yet. */
  readonly onceArrived: string;
  /** What only whoever has a domain can do before it moves here. */
  readonly beforeTransfer: Readonly<Record<"lock" | "code", (domains: string) => string>>;
  /** What comes of paying for something that is suspended. */
  readonly runsOncePaid: string;
  /** What somebody can do who does not want a new price. */
  readonly leavesBefore: string;
  /** How staff leave an invoice alone. It stands behind its number. */
  readonly respite: Readonly<Record<RespiteKind, (day: string) => string>>;
  /** How whoever has made an account without a password signs in. */
  readonly withoutPassword: string;
  /** What a dispute that is over means for the payment. */
  readonly disputeOutcome: Names<DisputeOutcome>;
  /** Made-up words for a look at a template. */
  readonly sample: Names<
    "customer" | "event" | "message" | "name" | "product" | "project" | "reason" | "rule" | "status" | "subject"
  >;
}

/** A rule of the operator in a form, with its format, unit or range where the label does not show them. */
interface Explained {
  readonly label: string;
  readonly help?: string;
}

/** What wsctl itself says of what options do at panels. Everything else about a module is said by its plugin. */
export interface ModuleWords {
  /** What options can limit at panels, with the unit in which they tell it. */
  readonly limit: Names<Limit>;
  /** Options whose name at the panel begins with this give a subscription add-on plans. */
  readonly addons: string;
}

/** The names by which people know what they follow in a feed reader. */
interface FeedWords {
  readonly news: (company: string) => string;
  readonly network: (company: string) => string;
  /** The planned work, in a calendar. */
  readonly maintenance: (company: string) => string;
  /** The calendar of an administrator, and what somebody has to do by a day there, such as to answer a ticket. */
  readonly calendar: (company: string) => string;
  readonly due: (what: string, name: string) => string;
  /** An entry about the network, with how far it is. */
  readonly issue: (title: string, status: string) => string;
  /** The versions of a file, and one of them with its number. */
  readonly versions: (file: string) => string;
  readonly version: (file: string, number: string) => string;
  /** What an outage is called that wsctl has found itself, until staff call it something else. */
  readonly outage: (parts: string) => string;
  /** When planned work begins. */
  readonly begins: (moment: string) => string;
}

/** The words of reports, which only staff read. */
export interface ReportWords {
  readonly report: Readonly<Record<ReportName, { readonly title: string; readonly about: string }>>;
  /** The title of a column of times. A file says in which zone they are, as nobody sees where it was made. */
  readonly inZone: (column: string, zone: string) => string;
  /** The titles of the columns of reports and exports. */
  readonly column: Names<
    | ColumnName
    | ExportColumn
    | JournalColumn
    | OrderColumn
    | CalculationColumn
    | CommissionColumn
    | TransferColumn
    | ExtensionColumn
    | OwnCorrectionColumn
    | OwnProductColumn
    | Metric
    | "isEstimate"
  >;
  readonly age: Names<Age>;
  readonly source: Names<Source>;
  readonly expiring: Names<Expiring>;
  readonly movement: Names<Movement>;
  readonly awaited: Names<Awaited>;
  /** What a customer is counted as who did not say where they found the operator. */
  readonly unanswered: string;
  /** How often a domain is billed that is registered for some years at a time. */
  readonly everyYears: (years: Count) => string;
  /** Stands under a table with amounts. */
  readonly perCurrency: string;
}

export interface Messages {
  readonly vocabulary: Vocabulary;
  /** Words from which names are made for whoever finds the one that they wanted taken. */
  readonly ideas: Ideas;
  readonly mail: MailWords;
  readonly invoice: InvoiceWords;
  readonly document: DocumentWords;
  readonly statement: StatementWords;
  readonly feed: FeedWords;
  readonly report: ReportWords;
  /** The names of what a new installation begins with: the role that may do everything, two departments, and two statuses of tickets. */
  readonly installation: {
    readonly full: string;
    readonly support: string;
    readonly billing: string;
    readonly onHold: string;
    readonly inProgress: string;
    /** What visitors read until somebody has set it up, who is most likely among them. */
    readonly notSetUp: string;
  };
  /** What a product of servers asks when it is ordered, from the start: its custom fields, which staff can change. */
  readonly serverFields: {
    readonly firstPrefix: string;
    readonly secondPrefix: string;
    readonly prefixHint: string;
  };
  /** The rules of the operator. */
  readonly settings: {
    readonly section: Names<Section>;
    readonly setting: Readonly<Record<RuleName, Explained>>;

    /** What the log calls the hours of the staff and the times within which they answer. */
    readonly replyTimes: string;
  };
  readonly modules: ModuleWords;
  /** Why credit changed. */
  readonly credit: (format: Format) => Cases<CreditReason>;
  /** What the log says. */
  /** `said` tells what a field of a record said before, or says now. */
  readonly activity: (format: Format, said: (value: LoggedValue) => string) => Cases<Activity>;
  /** What one of the things that staff keep in lists is called within a sentence. */
  readonly records: Readonly<Record<RecordKind, string>>;
  /** Who did something, if it was a program of theirs, with what its key is called. */
  readonly byProgram: (name: string, key: string) => string;
  /** With what somebody came. */
  readonly device: (device: Device) => string;
  /** What those are told besides who have hooks lead to a channel or a mail address. */
  readonly event: {
    readonly customer: string;
    readonly subject: string;
    readonly department: string;
    readonly assignee: string;
    readonly products: (count: Count) => string;
    readonly domain: string;
    readonly total: string;
    readonly status: string;
    readonly open: string;
  };
  /** Why a service is suspended. */
  readonly suspension: Cases<Suspension>;
  /** The ticket in which a customer says what is wrong with an invoice. */
  readonly objection: {
    readonly subject: (invoice: string) => string;
    /** One of the lines before what they have written. */
    readonly fact: (name: string, value: string) => string;
    /** What is wrong: the amount, the contents, and so on. */
    readonly kind: string;
    /** What the customer says it should come to. */
    readonly expected: string;
  };
  /** The ticket that tells staff what to do by hand for a service without a panel. */
  readonly handWork: {
    /** A note that only staff see. */
    readonly note: string;
  };
  /** Why something was not done. */
  readonly rule: Readonly<Record<Rule, string>>;
  /** The same where it is not a rule that forbids it. */
  readonly denial: {
    readonly missing: string;
    /** Only those who write programs read it. */
    readonly reused: string;
    readonly outdated: string;
    readonly unauthorized: Readonly<Record<Stranger, string>>;
    readonly forbidden: Readonly<Record<Obstacle, string>>;
    /** When there is another try. */
    readonly tooMany: (time: string) => string;
    /** The same for a password. Other ways in stay open. */
    readonly locked: (time: string) => string;
    /** What was wrong, and how often it can be tried again. */
    readonly triesLeft: (what: string, left: Count) => string;
    readonly unproven: string;
    readonly unconfirmed: string;
    /** Something went wrong within wsctl. The log has it under the code. */
    readonly broken: (code: string) => string;
    /** The rules by which another system did not do something, once it is known which one that was. */
    readonly elsewhere: Readonly<
      Record<"module_refused" | "module_unavailable" | "module_unreachable", (system: string) => string>
    >;
    /** Why a company in a country cannot use wsctl, and the address at which the manual says more. */
    readonly companyCountry: (country: string, manual: string) => string;
    /** What wsctl says by itself of another system that does not answer as it should, with the same places as in English. */
    readonly unanswered: Readonly<Record<Unanswered, string>>;
    /** Nothing can be shown or done before the database is back. */
    readonly unavailable: string;
    /** Where whoever runs wsctl finds out why. */
    readonly unavailableHere: string;
  };
}

/** What the pages for customers and those for staff have in common. */
export interface SharedMessages extends Pick<
  Messages,
  | "activity"
  | "byProgram"
  | "credit"
  | "denial"
  | "device"
  | "document"
  | "invoice"
  | "objection"
  | "records"
  | "rule"
  | "statement"
  | "suspension"
  | "vocabulary"
> {
  readonly common: Common;
  readonly entrance: Entrance;
  /** What visitors are asked about scripts of other makers. */
  readonly others: {
    readonly title: string;
    readonly provider: string;
    readonly data: string;
    readonly learnt: Readonly<Record<Learnt, string>>;
    readonly allow: string;
    readonly decline: string;
  };
  /** While the pages for customers are closed, and before that. */
  readonly siteClosing: {
    readonly title: string;
    /** Instead of it before the operator has opened the pages for the first time. */
    readonly unopened: string;
    readonly start: string;
    readonly end: string;
    readonly planned: (when: string) => string;
    /** For one whose end nobody knows. */
    readonly from: (moment: string) => string;
  };
  /** The terms of service that somebody has accepted. */
  readonly terms: {
    readonly title: string;
    /** The version that was published on this day. */
    readonly version: (day: string) => string;
    /** Instead of it where the operator has them on another website. */
    readonly elsewhere: string;
    readonly accepted: (moment: string) => string;
  };
  /** The key of a service that is software. */
  readonly license: {
    readonly title: string;
    readonly key: string;
    /** Where its program runs. */
    readonly place: string;
    readonly unused: string;
    /** In the place of that, if its product does not say where it may run. */
    readonly anywhere: string;
    readonly since: string;
    readonly checkedAt: string;
    readonly movesLeft: string;
    readonly release: string;
    readonly released: string;
    readonly releaseQuestion: string;
    readonly releaseConsequence: string;
    readonly mark: Names<LicenseMark>;
  };
  /** What can be done to a virtual machine. */
  readonly machine: {
    readonly title: string;
    readonly on: string;
    readonly off: string;
    readonly processors: string;
    readonly memory: string;
    readonly disk: string;
    /** The operating system. */
    readonly system: string;
    readonly reinstallQuestion: (name: string) => string;
    readonly reinstallConsequence: string;
    /** The public key that gets into it. */
    readonly sshKey: string;
    readonly network: string;
    /** What is said of connections that get through, and of those that are stopped. */
    readonly allowed: string;
    readonly blocked: string;
    /** Instead of a choice, while there is nothing that could be chosen. */
    readonly nothingToChoose: string;
  };
  /** What stands on pages and in sections that plugins bring, beside their own words. */
  readonly pluginPages: {
    readonly empty: string;
    /** Under a table that has more rows than are shown. */
    readonly first: (rows: string) => string;
  };
  readonly metering: MeteringWords;
  /** How the servers were in the last days. */
  readonly network: {
    readonly availability: string;
    /** What is said of a day without an outage. */
    readonly fine: string;
    /** What there was, and on which days. */
    readonly on: (state: string, days: string) => string;
  };
  readonly registry: RegistryWords;
  /** The keys with which programs use the API. */
  readonly keys: {
    readonly manual: string;
    readonly openapi: string;
    readonly add: string;
    readonly description: string;
    readonly days: string;
    readonly forDays: (days: string) => string;
    readonly networks: string;
    readonly networksHint: string;
    readonly permissions: string;
    readonly create: string;
    readonly fresh: string;
    readonly freshHint: string;
    readonly trial: string;
    readonly kept: string;
    readonly anywhere: string;
    readonly createdAt: string;
    readonly expiresAt: string;
    readonly endless: string;
    readonly ending: string;
    readonly ended: string;
    readonly lastUsedAt: string;
    readonly never: string;
    readonly question: (name: string) => string;
    readonly consequence: string;
    readonly none: string;
    /** Which of the keys are shown. */
    readonly all: string;
    readonly endingSoon: string;
    readonly unused: string;
    readonly calls: string;
    readonly callsFor: string;
    readonly today: string;
    readonly refused: string;
    readonly took: string;
    readonly lastCall: string;
    readonly from: string;
    readonly result: string;
    readonly time: string;
    readonly firstCall: string;
    readonly waiting: string;
    readonly replace: string;
    readonly replacing: (name: string) => string;
    /** What becomes of a key that is replaced. */
    readonly former: string;
    readonly atOnce: string;
    readonly lasts: (days: string, day: string) => string;
    readonly replaced: string;
    /** Of a key whose maker does not get in themselves. */
    readonly resting: string;
    readonly valid: string;
    readonly maker: string;
    /** Whether a program only reads with a key of a customer. */
    readonly access: string;
    readonly readOnly: string;
    readonly mayChange: string;
  };
  /** What somebody may do in an account that is not theirs, and what limits them. */
  readonly rights: {
    readonly role: string;
    readonly permissions: string;
    readonly scope: string;
    /** The scope of whoever gets to all of the account. */
    readonly whole: string;
    readonly until: string;
    /** The same in a line with other limits. */
    readonly untilDay: (day: string) => string;
    /** Some of the permissions for a part of the account, or that there are none. */
    readonly inArea: (area: string, permissions: string) => string;
    /** That somebody may do nothing in a part of the account. */
    readonly noAccess: string;
    readonly needsSecondStep: string;
    readonly twoStep: string;
    readonly on: string;
    readonly off: string;
    /** The role of whoever has the account. */
    readonly owner: string;
  };
}
