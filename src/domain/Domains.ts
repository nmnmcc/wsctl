/** The domains of customers: what is asked of them, and how customers and staff see them. */
import { Array, Schema, Struct } from "effect";

import { DomainAction } from "./Activity.ts";
import { orAllBut } from "./AllBut.ts";
import { Price } from "./Amount.ts";
import { addDays, addYears, CalendarDate, isBefore } from "./CalendarDate.ts";
import { Nameservers, Years } from "./Cart.ts";
import { CodeLink } from "./CodeLinks.ts";
import { waitsUntil } from "./ContractWithdrawals.ts";
import { Agreed } from "./Discount.ts";
import { Reason } from "./Errors.ts";
import { LateStage } from "./Extensions.ts";
import { DomainSight } from "./Hosted.ts";
import { CustomerId, DomainId, DomainNoticeId, OrderId, ServiceId } from "./Ids.ts";
import { Inclusion } from "./IncludedDomains.ts";
import { HandWork } from "./Job.ts";
import { ExpiryMessage } from "./Message.ts";
import { GatewayName, RegistrarName } from "./Modules.ts";
import { Money } from "./Money.ts";
import { inParts, ordering } from "./Page.ts";
import { PlannedPrice } from "./Prices.ts";
import { expects, fitting } from "./Problem.ts";
import { CustomerName, OrderName, ServiceName } from "./Reference.ts";
import { ContactsChange, Party, Registrant } from "./Registrant.ts";
import { FilledRegistryField } from "./RegistryFields.ts";
import { some } from "./Several.ts";
import { ofLate } from "./Since.ts";
import { Invoiced, ToldTotal } from "./Tax.ts";
import {
  CurrencyCode,
  Email,
  Extension,
  HostName,
  isGeneric,
  Line,
  NameLanguage,
  Notes,
  OptionalLine,
} from "./Text.ts";
import { type ContactPermission, DomainExtra, DomainKind, DomainStatus, ExtraStatus } from "./Vocabulary.ts";

/** The name servers that a domain is led to. Registries want at least two. */
export const Delegation = Nameservers.check(Schema.isMinLength(2));
export type Delegation = typeof Delegation.Type;

/** Where a domain is led from now on. */
export const DelegationInput = Schema.Struct({
  /** Nothing stands for the name servers of the registrar. */
  nameservers: Schema.NullOr(Delegation),
  /**
   * Whether records that they do not answer yet are copied there first. This works where the domain is hosted here, with
   * the name servers of that. If one of them cannot be copied, the domain stays where it is.
   */
  copiesMissing: Schema.Boolean,
});
export type DelegationInput = typeof DelegationInput.Type;

/** What can be done with many domains at once, at each as if it were alone. */
export const TogetherAction = DomainAction.pick(["nameservers", "lock", "unlock", "contacts"]);
export type TogetherAction = typeof TogetherAction.Type;

/** What someone in an account needs to have it done with a domain. Who looks after domains does not give them away. */
export const needOfDomainAction = (action: DomainAction): ContactPermission =>
  action === "authCode" || action === "contacts" || action === "release" || action === "removal"
    ? "domains.transfer"
    : "domains.change";

/** What is done with many domains at once. Without name servers each is led to those of its registrar. */
export const DomainsChange = Schema.Union([
  Schema.TaggedStruct("Nameservers", { nameservers: Schema.NullOr(Delegation) }),
  Schema.TaggedStruct("Lock", { isLocked: Schema.Boolean }),
  Schema.TaggedStruct("AutoRenew", { isAutomatic: Schema.Boolean }),
  Schema.TaggedStruct("Contacts", { contacts: ContactsChange }),
]);
export type DomainsChange = typeof DomainsChange.Type;

/** As many domains as somebody works on at once. */
export const ManyDomains = Schema.Array(DomainId).check(
  Schema.isMinLength(1),
  Schema.isMaxLength(100),
  Schema.makeFilter((ids) => new Set(ids).size === ids.length, expects("unique")),
);

/** How it went with one of many domains: done, or refused for a reason. */
export const DomainOutcome = Schema.Struct({ id: DomainId, name: HostName, refused: Schema.NullOr(Reason) });
export type DomainOutcome = typeof DomainOutcome.Type;

/** What a page of its own is about, of a domain at its registrar. */
export const DomainPart = DomainAction.pick(["records", "forwards", "contacts", "hosts"]);
export type DomainPart = typeof DomainPart.Type;

/** Something that a domain has beside its name. */
export const DomainExtraView = Schema.Struct({
  extra: DomainExtra,
  status: ExtraStatus,
  /** What a year of it costs. */
  yearly: Money,
  /** The day on which it ends, if it is not renewed with the domain. */
  endsOn: Schema.NullOr(CalendarDate),
});
export type DomainExtraView = typeof DomainExtraView.Type;

/** An extra that a domain can get, with what is to be paid until the domain is renewed, taxes included. */
export const ExtraOffer = Schema.Struct({ extra: DomainExtra, yearly: Money, due: Money });
export type ExtraOffer = typeof ExtraOffer.Type;

/** One of them that is ordered. */
export const ExtraOrder = Schema.Struct({ extra: DomainExtra, total: ToldTotal });
export type ExtraOrder = typeof ExtraOrder.Type;

/** A domain that its customer can renew at any time, or from a day on. */
export const Renewable = Schema.Struct({
  id: DomainId,
  name: HostName,
  status: DomainStatus,
  expiresOn: Schema.NullOr(CalendarDate),
  /** The day up to which it is paid. */
  nextDue: CalendarDate,
  /** The first day on which it can be renewed, unless that has come already. */
  from: Schema.NullOr(CalendarDate),
  /** For how many years it can be renewed today, and what that costs with its extras and the fee, taxes included. */
  offers: Schema.Array(Schema.Struct({ years: Years, price: Money })),
  /** The fee that is in each of these prices because the domain has expired. */
  fee: Money,
});
export type Renewable = typeof Renewable.Type;

/** Which of them: some that are named one by one, or those with a part of a name. */
export const RenewableFilter = Schema.Struct({
  domains: Schema.optionalKey(ManyDomains),
  search: Schema.optionalKey(OptionalLine),
  ...inParts(DomainId),
});
export type RenewableFilter = typeof RenewableFilter.Type;

/** What staff change in the records of a domain. */
export const DomainEdit = Schema.Struct({
  /** The registrar that manages it; staff do if there is none. */
  registrar: Schema.NullOr(RegistrarName),
  status: DomainStatus,
  years: Years,
  /** What each renewal costs before the discount of the customer's group. */
  agreed: Agreed,
  /** No term that begins up to this day costs more than that because prices change. */
  priceGuaranteedUntil: Schema.NullOr(CalendarDate),
  /** The service of its customer with which each renewal costs nothing instead, as long as that service runs. */
  includedIn: Schema.NullOr(ServiceId),
  /** What the registrar asks for a renewal, in its own currency, if the registry wants more for this name. Left out if it shall stay. */
  premiumRenewal: Schema.optionalKey(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  expiresOn: Schema.NullOr(CalendarDate),
  /** Left out if it shall stay. */
  nextDue: Schema.optionalKey(CalendarDate),
  registrant: Registrant,
  /** The language of a name in other letters than a to z, as its registry is told. Other names have none. */
  language: Schema.NullOr(NameLanguage),
  /** The extras that it shall have from now on, with what a year of each costs before that discount. */
  agreedExtras: Schema.Array(Schema.Struct({ extra: DomainExtra, agreed: Agreed })).check(
    Schema.makeFilter(
      (extras) => new Set(Array.map(extras, ({ extra }) => extra)).size === extras.length,
      expects("unique"),
    ),
  ),
  /** How its customer likes to pay for it. Each invoice still leaves the choice. */
  gateway: Schema.NullOr(GatewayName),
  notes: Notes,
});
export type DomainEdit = typeof DomainEdit.Type;

/** Enters a domain that the customer has already. The registrar is told nothing. */
export const NewDomain = Schema.Struct({
  ...DomainEdit.fields,
  name: HostName,
  nextDue: CalendarDate,
  nameservers: Nameservers,
  registeredOn: CalendarDate,
  /** What it costs until it is due. */
  firstAmount: Price,
  /** Whether that is invoiced now. If not, it counts as paid. */
  isInvoiced: Schema.Boolean,
}).check(
  fitting(
    "registeredOn",
    "end_after_start",
    ({ isInvoiced, nextDue, registeredOn }) => !isInvoiced || isBefore(registeredOn, nextDue),
  ),
);
export type NewDomain = typeof NewDomain.Type;

/**
 * What the transfer of a domain waits for: checks by the registrar that gets it, the consent of whoever has it, or that its
 * present registrar lets it go.
 */
export const TransferStep = Schema.Literals(["checks", "consent", "release"]);
export type TransferStep = typeof TransferStep.Type;

/** How far a transfer is, as the registrar tells that gets the domain. */
export const TransferProgress = Schema.Struct({
  step: TransferStep,
  /** The day on which it came to that. Nothing if the registrar does not tell. */
  since: Schema.NullOr(CalendarDate),
});
export type TransferProgress = typeof TransferProgress.Type;

/** A transfer that has begun. */
export const TransferCourse = Schema.Struct({
  /** The registrar that has the domain, by the name that the registry has for it. Nothing if that does not tell. */
  from: Schema.NullOr(Schema.String),
  begunAt: Schema.DateTimeUtc,
  progress: Schema.NullOr(TransferProgress),
});
export type TransferCourse = typeof TransferCourse.Type;

/** What a domain that is on its way is to have once it is here, beside what is on record of it. */
export const Arrival = Schema.Struct({
  /** Where somebody has led it since it was ordered, and none for the name servers of its registrar. */
  nameservers: Schema.NullOr(Schema.Array(HostName)),
  /** Whether it has another registrant than its registrar was told. */
  hasNewRegistrant: Schema.Boolean,
  /** Whether it is locked against transfers then. Nothing leaves that to the registrar. */
  isLocked: Schema.NullOr(Schema.Boolean),
});
export type Arrival = typeof Arrival.Type;
export const asOrdered: Arrival = { nameservers: null, hasNewRegistrant: false, isLocked: null };

/** A registry has to give a domain away so many days after it was asked, unless the present registrar objects. */
const daysToObject = 5;

/** The last day on which a domain comes, once only its present registrar can still object. */
export const comesBy = (name: HostName, progress: TransferProgress | null): CalendarDate | null =>
  progress?.step === "release" && progress.since !== null && isGeneric(name)
    ? addDays(progress.since, daysToObject)
    : null;

/** The day on which a domain expires once it is here. A transfer adds a year to what was paid for before. */
export const expiresThen = (name: HostName, expiresOn: CalendarDate | null): CalendarDate | null =>
  expiresOn === null || !isGeneric(name) ? null : addYears(expiresOn, 1);

/** What the registrar knows of a domain. A registration or transfer that came to nothing is `cancelled`. */
export const Information = Schema.Struct({
  status: DomainStatus.pick([
    "active",
    "cancelled",
    "expired",
    "pending_registration",
    "pending_transfer",
    "transferred_away",
  ]),
  expiresOn: Schema.NullOr(CalendarDate),
  nameservers: Schema.Array(HostName),
  /** Whether it is locked against transfers; nothing if the registrar does not tell. */
  isLocked: Schema.NullOr(Schema.Boolean),
  /** Why it came to nothing, in the words of the registrar. */
  reason: Schema.optionalKey(Schema.String),
  /** How far its transfer to here is, if it is on its way and the registrar tells that. */
  progress: Schema.optionalKey(TransferProgress),
});
export type Information = typeof Information.Type;

/** What the registrant of a domain still has to confirm, and who has to agree to a new one. */
export const Verification = Schema.Struct({
  /** Whether they have proven that they read their mail. Nothing if the registry does not ask for it. */
  isVerified: Schema.NullOr(Schema.Boolean),
  /** Another registrant that somebody still has to agree to. Nothing if there is none. */
  change: Schema.NullOr(
    Schema.Struct({
      /** When it comes to nothing unless they do. Nothing if the registrar does not tell. */
      until: Schema.NullOr(Schema.DateTimeUtc),
      /** Who has not agreed yet, with the address that the registrar has written to, as far as it is known. */
      waitsFor: Schema.Array(Schema.Struct({ party: Party, email: Schema.NullOr(Schema.String) })),
    }),
  ),
});
export type Verification = typeof Verification.Type;

/** A line in the list of a customer's domains. */
export const DomainEntry = Schema.Struct({
  id: DomainId,
  name: HostName,
  status: DomainStatus,
  waitsUntil,
  expiresOn: Schema.NullOr(CalendarDate),
  /** The first day that is not paid for. */
  nextDue: CalendarDate,
  autoRenew: Schema.Boolean,
  /** For how many years it is renewed. */
  years: Years,
  /** What that costs: its customer reads what is paid with its extras and the taxes, and staff what was agreed for the name. */
  recurring: Money,
  /** The service with which its next renewal costs nothing, if there is one. */
  inclusion: Schema.NullOr(Inclusion),
  /** What the reader can have done with it together with other domains, as it is now. */
  together: Schema.Array(DomainAction),
});
export type DomainEntry = typeof DomainEntry.Type;

/** A domain that comes from another registrar, as long as its transfer has not begun. */
export const PlannedTransfer = Schema.Struct({
  /** Whether its registry wants a code that its present registrar gives. */
  needsCode: Schema.Boolean,
  /** Whether the transfer waits for somebody to say it. */
  lacksCode: Schema.Boolean,
  /** Whether it begins as soon as that is said. Before, its order still has to be paid or accepted. */
  isDue: Schema.Boolean,
  /** Why it came to nothing before, in the words of the registrar, which may have none, or of staff who stopped it. */
  failure: Schema.NullOr(Schema.String),
});
export type PlannedTransfer = typeof PlannedTransfer.Type;

/** Why staff stop a transfer. The customer reads it. */
export const TransferStop = Schema.Struct({ reason: Line });
export type TransferStop = typeof TransferStop.Type;

/** A transfer that goes on, with the days that follow from it. */
export const TransferUnderWay = Schema.Struct({
  ...TransferCourse.fields,
  /** The last day on which it comes, if nobody objects. Nothing as long as that is not known. */
  comesBy: Schema.NullOr(CalendarDate),
  /** The day on which it expires then. */
  expiresThen: Schema.NullOr(CalendarDate),
});
export type TransferUnderWay = typeof TransferUnderWay.Type;

/** What the present registrar of a domain gives, so that it can leave. It is also called auth code or EPP code. */
export const TransferCode = Schema.Struct({ authCode: Schema.NullOr(Schema.Redacted(Line)) });

/** A domain as its customer sees it. */
export const DomainView = Schema.Struct({
  ...Struct.omit(DomainEntry.fields, ["together"]),
  kind: DomainKind,
  order: Schema.NullOr(OrderName),
  /** The day on which it was ordered. Nothing if it was registered here without an order, or if nobody knows any more. */
  orderedOn: Schema.NullOr(CalendarDate),
  /** The day on which it was registered here. Nothing if it was not yet or never, or if it came from another registrar. */
  registeredOn: Schema.NullOr(CalendarDate),
  registrant: Registrant,
  /** The address of the registrant, line by line as it is written there, without the country. */
  postal: Schema.Array(Schema.String),
  nameservers: Nameservers,
  /** The name servers that it needs for a website that is here: those of the server of its hosting service, or the usual ones. */
  hostNameservers: Nameservers,
  /** What its registry asks beside the registrant, with what it was told. */
  registryFields: Schema.Array(FilledRegistryField),
  extras: Schema.Array(DomainExtraView),
  /** No term that begins up to this day costs more than now because prices change. */
  priceGuaranteedUntil: Schema.NullOr(CalendarDate),
  /** What its renewal costs later, if a change of its price is planned. */
  planned: Schema.NullOr(PlannedPrice),
  /** Whether the registry wants more for this name than for others. It is renewed year by year. */
  isPremium: Schema.Boolean,
  /** What the reader can have done at its registrar as it is now. */
  actions: Schema.Array(DomainAction),
  /** Nothing once it is on its way or here, or if it is new. */
  transfer: Schema.NullOr(PlannedTransfer),
  /** How it comes from its present registrar. Nothing if it is not on its way, or if that is all that is known. */
  underWay: Schema.NullOr(TransferUnderWay),
  /** Whether it will be locked against transfers once it has come from another registrar. Nothing if that is up to the new one. */
  locksThen: Schema.NullOr(Schema.Boolean),
  /**
   * The first day on which another registrar can get it: generic domains stay where they are for 60 days after they were
   * registered, came from another registrar or got another registrant. Nothing once it has come, or if nothing keeps the domain.
   */
  movableFrom: Schema.NullOr(CalendarDate),
});
export type DomainView = typeof DomainView.Type;

/** A line in the list of domains that staff see. */
export const StaffDomainEntry = Schema.Struct({
  ...DomainEntry.fields,
  customer: CustomerName,
  registrar: Schema.NullOr(RegistrarName),
  gateway: Schema.NullOr(GatewayName),
});
export type StaffDomainEntry = typeof StaffDomainEntry.Type;

/** A name in the list of all customers, with what somebody may have to do something about. */
export const ListedName = Schema.TaggedUnion({
  /** One that is registered here, or was. */
  Domain: {
    ...StaffDomainEntry.fields,
    /** Whether its registrar says something else of it than wsctl, and nobody has decided yet. */
    isDiffering: Schema.Boolean,
    /** What was seen of it when it was looked at last. Nothing before the first look, and once it has ended. */
    sight: Schema.NullOr(DomainSight),
  },
  /** One that somebody has registered elsewhere, with the newest hosting service that its customer has for it here. */
  External: { id: ServiceId, name: HostName, customer: CustomerName, sight: Schema.NullOr(DomainSight) },
});
export type ListedName = typeof ListedName.Type;

/** A notice about the expiry of a domain, as it can be shown to whoever asks whether it was sent. */
export const DomainNotice = Schema.Struct({
  id: DomainNoticeId,
  message: ExpiryMessage,
  /** The expiry that it told of, and how many days after that it was sent; before it the number is negative. */
  expiresOn: CalendarDate,
  days: Schema.Int,
  createdAt: Schema.DateTimeUtc,
  /** Who got it when, or why not. What a mail server gave back later says so in `returned`. */
  mails: Schema.Array(
    Schema.Struct({
      recipient: Schema.String,
      sentAt: Schema.NullOr(Schema.DateTimeUtc),
      error: Schema.NullOr(Schema.String),
      returned: Schema.NullOr(Schema.String),
    }),
  ),
});
export type DomainNotice = typeof DomainNotice.Type;

/** What a domain goes through after its expiry, as long as it can be renewed, with what that costs then, taxes included. */
export const LatePhase = Schema.Struct({
  stage: LateStage,
  from: CalendarDate,
  /** The last day of it. */
  until: CalendarDate,
  /** The usual price of a renewal with the extras of the domain. */
  renewal: Money,
  /** What is charged beside that because it is late. */
  fee: Money,
  total: Money,
});
export type LatePhase = typeof LatePhase.Type;

/** A domain as staff see it. */
export const StaffDomainView = Schema.Struct({
  ...DomainView.fields,
  customer: CustomerName,
  registrar: Schema.NullOr(RegistrarName),
  /** What the first years cost. */
  first: Money,
  /** What each renewal costs before the discount of the customer's group, and what a year of each extra does. */
  agreed: Agreed,
  agreedExtras: DomainEdit.fields.agreedExtras,
  language: DomainEdit.fields.language,
  includedIn: DomainEdit.fields.includedIn,
  /** What the registrar asks for a renewal, if the registry wants more for this name than for others. */
  premium: Schema.NullOr(Schema.Struct({ renewal: Schema.Finite, currency: CurrencyCode })),
  /** When its records were last brought up to date with the registrar. */
  syncedAt: Schema.NullOr(Schema.DateTimeUtc),
  gateway: Schema.NullOr(GatewayName),
  notes: Schema.String,
  /** The latest first. */
  notices: Schema.Array(DomainNotice),
  /** What wsctl left to the staff to do by hand, if they have not recorded it as done yet. */
  left: Schema.NullOr(HandWork),
  /** Who outside was asked to do that, when they got the mail with the order, and whether its link still works. */
  ordered: Schema.NullOr(Schema.Struct({ recipient: Email, sentAt: Schema.DateTimeUtc, isOpen: Schema.Boolean })),
  /** The link with which somebody reads its transfer code, as long as it is good. */
  codeLink: Schema.NullOr(CodeLink),
  /** What comes after the day on which it expires, the first before the others, unless it is renewed. */
  late: Schema.Array(LatePhase),
  /** Whether it can be renewed today for longer than it is paid. */
  isRenewable: Schema.Boolean,
  /** What else can be had beside its name now, with what a year of each costs. */
  extrasLeft: Schema.Array(Schema.Struct({ extra: DomainExtra, yearly: Money })),
  /** What the invoice for its next renewal comes to, as far as that is known today. */
  renewal: Invoiced,
  /** What its customer is still told of its expiry unless it is renewed, the first before the others. */
  noticesAhead: Schema.Array(Schema.Struct({ message: ExpiryMessage, on: CalendarDate })),
  /** The next invoice for it that comes by itself, with its taxes. */
  coming: Schema.NullOr(Schema.Struct({ on: CalendarDate, amount: Money })),
  /** The hosting service that its customer has for it. */
  website: Schema.NullOr(ServiceName),
  /** The server on which that service is, whose mailboxes can take its mail: what staff call it, and its name on the internet. */
  mailServer: Schema.NullOr(Schema.Struct({ name: Schema.String, hostname: HostName })),
});
export type StaffDomainView = typeof StaffDomainView.Type;

/** What staff have done about a domain by hand, and the day on which it expires now, as its registrar says. */
export const WorkDone = Schema.Struct({ work: HandWork, expiresOn: CalendarDate });
export type WorkDone = typeof WorkDone.Type;

export const DomainFilter = Schema.Struct({
  /** Part of a name, in any script. */
  search: Schema.optionalKey(OptionalLine),
  status: Schema.optionalKey(DomainStatus),
  /** Lost before this day unless someone does something: it has expired, or it is not renewed. */
  endsBefore: Schema.optionalKey(CalendarDate),
  ...inParts(DomainId),
});
export type DomainFilter = typeof DomainFilter.Type;

/** So many days before it expires a domain is among those that do so soon. */
export const soonDays = 30;

/** Where a domain stands, as staff look for it: its status, or what somebody may have to do something about. */
export const DomainStanding = Schema.Literals([
  ...DomainStatus.literals,
  /** It runs, and expires within 30 days. */
  "expiring",
  /** It has expired, and can still be renewed. */
  "late",
  /** Its registrar says something else of it than wsctl, and nobody has decided yet. */
  "differing",
  /** Its name leads to another server than that of its hosting service or, without such a service, to none from here. */
  "elsewhere",
  /** The website of its hosting service has a certificate that browsers do not trust or that ends soon, or none. */
  "unsafe",
  /** It is registered elsewhere, and has only a hosting service here. */
  "external",
]);
export type DomainStanding = typeof DomainStanding.Type;

export const DomainSequence = ordering({
  traits: { added: "age", name: "text", customer: "text", expiresOn: "number" },
  usual: { by: "added", isDescending: true },
});

/** Which domains are counted. */
export const DomainCountsFilter = Schema.Struct({
  /** Part of a name, in any script, or of what customers are found by. */
  search: Schema.optionalKey(OptionalLine),
  registrar: Schema.optionalKey(orAllBut(RegistrarName)),
  extension: Schema.optionalKey(orAllBut(Extension)),
  /** Those that use this name server, as far as it is recorded here. */
  nameserver: Schema.optionalKey(HostName),
  /** Whether they are renewed by themselves. */
  renewal: Schema.optionalKey(orAllBut(Schema.Literals(["automatic", "manual"]))),
  /** Lost before this day unless someone does something: it has expired, or it is not renewed. */
  endsBefore: Schema.optionalKey(CalendarDate),
  customerId: Schema.optionalKey(CustomerId),
  orderId: Schema.optionalKey(OrderId),
});
export type DomainCountsFilter = typeof DomainCountsFilter.Type;

export const StaffDomainFilter = Schema.Struct({
  ...DomainCountsFilter.fields,
  status: Schema.optionalKey(orAllBut(DomainStanding)),
  ...DomainSequence.fields,
});
export type StaffDomainFilter = typeof StaffDomainFilter.Type;

/** Which domains a program wants, that may know the others. */
export const DomainsWanted = Schema.Struct({ ...StaffDomainFilter.fields, ...ofLate });
export type DomainsWanted = typeof DomainsWanted.Type;

/** How many names match in each part of the list, whichever of them is shown. */
export const DomainCounts = Schema.Struct({
  all: Schema.Int,
  active: Schema.Int,
  expiring: Schema.Int,
  late: Schema.Int,
  differing: Schema.Int,
  elsewhere: Schema.Int,
  /** The extensions of those that match whichever extension is asked for. */
  extensions: Schema.Array(Extension),
});
export type DomainCounts = typeof DomainCounts.Type;

/** Which domains a file is about: those that staff have chosen, or all that match. */
export const DomainsInFile = Schema.Struct({
  ...Struct.omit(StaffDomainFilter.fields, ["before", "limit", "order"]),
  domains: Schema.optionalKey(some(DomainId)),
});
export type DomainsInFile = typeof DomainsInFile.Type;
