/** The records of domains. The registrars are spoken to by jobs. */
import { and, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import { Array, BigDecimal, DateTime, Effect, Function, Option, Predicate, Schema, String, Struct } from "effect";

import { DomainAction } from "#domain/Activity";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Agreed } from "#domain/Discount";
import type { DomainFacts } from "#domain/DomainFindings";
import {
  comesBy,
  expiresThen,
  type DomainEdit,
  type DomainFilter,
  type DomainView,
  type StaffDomainEntry,
  type StaffDomainView,
  TogetherAction,
} from "#domain/Domains";
import { LateStage } from "#domain/Extensions";
import type { CustomerId, DomainId, ServiceId } from "#domain/Ids";
import { HandWork } from "#domain/Job";
import type { ExpiryMessage } from "#domain/Message";
import { Ability, type RegistrarName } from "#domain/Modules";
import type { Money } from "#domain/Money";
import { oneMore, pageOf } from "#domain/Page";
import { filledWith } from "#domain/RegistryFields";
import type { Settings } from "#domain/Settings";
import type { Taxable } from "#domain/Tax";
import { type HostName, isInternational, upwards } from "#domain/Text";
import {
  type DomainExtra,
  DomainField,
  isComingDomain,
  isLiveDomain,
  isOpenDomain,
  LiveDomainStatus,
  OpenDomainStatus,
} from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import * as Described from "./Described.ts";
import * as DomainWork from "./DomainWork.ts";
import { inclusionOf, nextPrice, withIncluded, withIncluding } from "./IncludedDomains.ts";
import * as Invoices from "./Invoices.ts";
import { mail, mailCustomer, registrar } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { Account, accountWording, asked, auditAccount, first, known, Office, withAccount } from "./Operation.ts";
import * as OwnNameservers from "./OwnNameservers.ts";
import { linesOf, verifyRegistrant } from "./Places.ts";
import { type Coming, follow, plannedView, withPlanned } from "./PlannedPrices.ts";
import { abilitiesOf } from "./plugins/Registry.ts";
import type * as Pricing from "./Pricing.ts";
import * as Reach from "./Reach.ts";
import { ofOrder, ofPayer, payerFrom } from "./Reference.ts";
import * as RegistryFields from "./RegistryFields.ts";
import * as Taxes from "./Taxes.ts";
import * as WithdrawalRights from "./WithdrawalRights.ts";

/** What a domain has beside its name. Those that have ended are left out. */
export type Extra = typeof tables.domainExtras.$inferSelect;
export type Domain = typeof tables.domains.$inferSelect & { readonly extras: ReadonlyArray<Extra> };

export const withExtras = { extras: { where: { status: { ne: "ended" } }, orderBy: { id: "asc" } } } as const;

/** The extras that are paid for again with their domain. */
export const renewedExtras = <One extends Pick<Extra, "endsOn" | "recurringAmount" | "status">>({
  extras,
}: {
  readonly extras: ReadonlyArray<One>;
}): ReadonlyArray<One> =>
  Array.filter(
    extras,
    ({ endsOn, recurringAmount, status }) => status === "active" && Predicate.isNull(endsOn) && recurringAmount > 0,
  );

/** What a renewal comes to for its customer: the name at some price, the extras that go on with it, and the taxes. */
const wholeRenewal =
  (
    { dueOf, total }: Pick<ReturnType<typeof payerFrom>, "dueOf" | "total">,
    what: Taxable,
    domain: Pick<Domain, "extras" | "years">,
  ) =>
  (agreed: Agreed): Money =>
    total([
      { amount: dueOf(agreed, what), ...what },
      ...Array.map(renewedExtras(domain), ({ recurringAmount }) => ({
        amount: Amount.times(dueOf(recurringAmount, what), domain.years),
        ...what,
      })),
    ]);

const find = (id: DomainId, among: (domain: typeof tables.domains) => SQL | undefined) =>
  Effect.gen(function* () {
    const { read } = yield* Database;
    const { customer } = yield* Account;
    return yield* read.query.domains.findFirst({
      where: { id, customerId: customer.id, RAW: (domain) => given(among(domain)) },
      with: withExtras,
    });
  });

/** A domain of the account that whoever acts names, if they get to it. */
export const domainOf = (id: DomainId) => Effect.flatMap(Reach.ofDomains, (isReached) => asked(find(id, isReached)));

/** A domain of the account that another record refers to. */
export const domainFrom = (id: DomainId) => known(find(id, Function.constUndefined));

/** A domain as the log refers to it. */
export const reference = ({ id, name }: Pick<Domain, "id" | "name">) => ({ domainId: id, domain: name });

export type Values = Partial<typeof tables.domains.$inferInsert>;

export const update = (id: DomainId, values: Values) =>
  Writer.use((writer) => writer.update(tables.domains).set(values).where(eq(tables.domains.id, id)));

/**
 * For how many more years a domain is paid than its registrar knows of. The
 * two days they count from may differ a little, such as by a time zone.
 */
export const yearsOwed = (expiresOn: CalendarDate.CalendarDate, nextDue: CalendarDate.CalendarDate): number =>
  Math.round(CalendarDate.daysUntil(expiresOn, nextDue) / 365.25);

/** Whether years are paid for that the registrar has not been asked for yet. */
export const awaitsRenewal = ({ status, expiresOn, nextDue }: Pick<Domain, "expiresOn" | "nextDue" | "status">) =>
  (isLiveDomain(status) || status === "expired") && Predicate.isNotNull(expiresOn) && yearsOwed(expiresOn, nextDue) > 0;

/** Takes off the list of the staff what is not to be done about a domain any more. */
export const settle = Effect.fnUntraced(function* (id: DomainId) {
  const domain = yield* domainFrom(id);
  yield* DomainWork.finish(
    id,
    Array.filter(HandWork.literals, (work) => !isInState(work, domain)),
  );
});

/** Whether a domain has something beside its name that is paid for. */
export const has = (
  { extras }: { readonly extras: ReadonlyArray<Pick<Extra, "extra" | "status">> },
  wanted: DomainExtra,
) => Array.some(extras, ({ extra, status }) => extra === wanted && status === "active");

/** A domain and whose it is, for whoever knows only its ID. */
export const subjectOf = Effect.fn("Domains.subjectOf")((id: DomainId) =>
  Database.use(({ read }) =>
    asked(read.query.domains.findFirst({ where: { id }, columns: { id: true, customerId: true } })),
  ),
);

/** Domains by their IDs, in this order, with whose they are. One that is not there, or not of the customer, is not found. */
export const subjectsOf = Effect.fn("Domains.subjectsOf")(function* (
  ids: ReadonlyArray<DomainId>,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const isReached = yield* Reach.ofDomains;
  const found = yield* read.query.domains.findMany({
    where: { id: { in: [...ids] }, customerId: given(customerId), RAW: (domain) => given(isReached(domain)) },
    columns: { id: true, name: true, customerId: true },
  });
  return yield* Effect.forEach(ids, (id) =>
    asked(Effect.succeed(Option.getOrUndefined(Array.findFirst(found, (one) => one.id === id)))),
  );
});

/** The domains of the account that go on and use one of these name servers. */
export const ledTo = Effect.fn("Domains.ledTo")(function* (hosts: ReadonlyArray<HostName>) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read.query.domains.findMany({
    where: { customerId: customer.id, status: { in: [...LiveDomainStatus.literals] } },
    columns: { nameservers: true },
  });
  return Array.filter(found, ({ nameservers }) =>
    Array.isReadonlyArrayNonEmpty(Array.intersection(nameservers, hosts)),
  );
});

/** The domain that a name belongs to or that it is, among all that are there, or those of one customer. */
export const above = Effect.fn("Domains.above")(function* (
  name: string,
  whose: { readonly customerId?: CustomerId } = {},
) {
  const { read } = yield* Database;
  const found = yield* read.query.domains.findFirst({
    where: { ...whose, name: { in: [...upwards(name)] }, status: { in: [...LiveDomainStatus.literals] } },
    orderBy: (domain) => desc(sql`length(${domain.name})`),
  });
  return Option.fromUndefinedOr(found);
});

/** Runs an effect on the locked account of the customer whose domain it is. */
export const withOwnerOf =
  (id: DomainId) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.flatMap(subjectOf(id), ({ customerId }) => withAccount(customerId)(effect));

/** Whether a domain is ordered whose transfer has not begun. */
const isToCome = ({ kind, status }: Pick<Domain, "kind" | "status">): boolean =>
  status === "pending" && kind === "transfer";

/** Whether a domain cannot come from its registrar yet because nobody has said the code of its transfer. */
export const lacksCode = ({
  authCode,
  tld,
  ...domain
}: Pick<Domain, "authCode" | "kind" | "status"> & { readonly tld: { readonly authCodeRequired: boolean } }): boolean =>
  isToCome(domain) && tld.authCodeRequired && Predicate.isNull(authCode);

/** What the extension of a domain says of its transfer. */
export const termsOf = ({ extension: tld }: Pick<Domain, "extension">) =>
  Database.use(({ read }) => known(read.query.tlds.findFirst({ columns: { authCodeRequired: true }, where: { tld } })));

/**
 * Since when a domain is registered, and when it was ordered. The same day stands for both in its record: that of its order
 * until it is registered, as well as for what was registered elsewhere or never came.
 */
export const daysOf = (
  { endedOn, kind, registeredOn: day, status }: Pick<Domain, "endedOn" | "kind" | "registeredOn" | "status">,
  orderedOn: CalendarDate.CalendarDate | null,
) => {
  const isOnItsWay = status === "pending" || isComingDomain(status);
  // What was brought in without an order and is over was registered, even if nobody knows until when.
  const neverCame = isOnItsWay || (endedOn === null && !isOpenDomain(status) && orderedOn !== null);
  return kind === "register" && !neverCame ? { orderedOn, registeredOn: day } : { orderedOn: day, registeredOn: null };
};

/** The same day of its registration for a file that is made by the database. */
export const registrationDay = sql`case when ${tables.domains.kind} = 'register' and (
  ${inArray(tables.domains.status, LiveDomainStatus.literals)} or ${tables.domains.endedOn} is not null
  or (not ${inArray(tables.domains.status, OpenDomainStatus.literals)} and ${tables.domains.orderId} is null)
) then ${tables.domains.registeredOn} end`;

/** Whether the transfer of a domain begins with its code, as it is paid for or accepted, or began before. */
export const isTransferDue = ({ codeAskedAt, transferFailure }: Pick<Domain, "codeAskedAt" | "transferFailure">) =>
  Predicate.isNotNull(codeAskedAt) || Predicate.isNotNull(transferFailure);

/** Whether a domain comes from another registrar and is not here yet. What it is to have once it is here can be said already. */
export const isExpected = (domain: Pick<Domain, "kind" | "status">): boolean =>
  isToCome(domain) || domain.status === "pending_transfer";

/** Whether an action makes sense for a domain as it is now. */
export const isInState = (
  action: DomainAction,
  domain: Pick<Domain, "expiresOn" | "kind" | "name" | "nextDue" | "status">,
): boolean => {
  const { kind, name, status } = domain;
  const isLive = isLiveDomain(status);
  // In redemption the registry lets nobody change anything.
  const isOpen = isLive && status !== "redemption";
  const isSet = isOpen || isExpected(domain);
  return {
    register: status === "pending" && kind === "register",
    transfer: isToCome(domain),
    renew: awaitsRenewal(domain),
    sync: isLive || status === "expired" || isComingDomain(status),
    nameservers: isSet,
    lock: isSet,
    unlock: isSet,
    authCode: isOpen,
    contacts: isSet,
    verification: isOpen,
    records: isOpen,
    forwards: isOpen,
    idProtection: isOpen,
    hosts: isOpen,
    sign: isOpen,
    unsign: isOpen,
    recall: status === "pending_transfer",
    release: isOpen && String.endsWith(".uk")(name),
    removal: isOpen,
  }[action];
};

/** What customers do with their domains by themselves, as far as the operator lets them. */
export const forCustomers = ({ customersRelease, customersRemove }: Settings): ReadonlyArray<DomainAction> => [
  ...DomainAction.pick([
    "nameservers",
    "lock",
    "unlock",
    "authCode",
    "contacts",
    "verification",
    "records",
    "forwards",
    "hosts",
    "sign",
    "unsign",
  ]).literals,
  ...(customersRelease ? ["release" as const] : []),
  ...(customersRemove ? ["removal" as const] : []),
];

/** What can be changed of a domain without a registrar. Staff then do it by hand. */
const recorded: ReadonlyArray<DomainAction> = ["nameservers", "contacts"];

/** Records and forwards are only for domains that have them as an extra. */
export const isPaidFor = (action: DomainAction, domain: Parameters<typeof has>[0]): boolean =>
  !(action === "records" || action === "forwards") || has(domain, action);

/** What a registrar has to be able to do for an action. Nothing if all of them do it. */
const abilityFor = (action: DomainAction): Ability | null =>
  action === "sign" || action === "unsign" ? "signing" : Schema.is(Ability)(action) ? action : null;

/** Whether the registrar with a name does something at all. */
export const offeredAt = (at: RegistrarName | null) =>
  Effect.map(abilitiesOf(at), (abilities) => (action: DomainAction): boolean => {
    if (abilities === null) return Array.contains(recorded, action);
    const needed = abilityFor(action);
    return needed === null || Array.contains(abilities, needed);
  });

/** Whether the transfer of a domain is under way, and its registrar can stop it. */
export const isStoppable = ({ registrar: at, status }: Pick<Domain, "registrar" | "status">) =>
  Effect.map(offeredAt(at), (isOffered) => status === "pending_transfer" && isOffered("recall"));

/**
 * The days of a domain whose registrar says when it expires. That day counts
 * for the customer too, unless other years are paid for, or invoiced, than
 * the registrar knows of.
 */
export const expiring = (
  { nextDue, nextInvoice }: Pick<Domain, "nextDue" | "nextInvoice">,
  expiresOn: CalendarDate.CalendarDate,
) =>
  nextInvoice === nextDue && yearsOwed(expiresOn, nextDue) === 0
    ? { expiresOn, nextDue: expiresOn, nextInvoice: expiresOn }
    : { expiresOn };

/**
 * The same for one that has just come from another registrar. What was paid there still counts, and the registry adds the
 * years of the order to it, so that nothing is due here before all of that is over.
 */
export const arriving = (domain: Pick<Domain, "nextDue" | "nextInvoice">, expiresOn: CalendarDate.CalendarDate) =>
  domain.nextInvoice === domain.nextDue && expiresOn > domain.nextDue
    ? { expiresOn, nextDue: expiresOn, nextInvoice: expiresOn }
    : expiring(domain, expiresOn);

/** Whether a new domain has to wait for staff to accept its order. */
const awaitsStaff = Effect.fnUntraced(function* (id: DomainId) {
  const { read } = yield* Database;
  const waiting = yield* read.query.domains.findFirst({
    columns: { id: true },
    where: { id, tld: { acceptanceRequired: true }, order: { status: "pending" } },
  });
  return Predicate.isNotUndefined(waiting);
});

/** Has the registrar get a domain that was ordered, or asks its customer for the code without which it cannot. */
export const bring = Effect.fn("Domains.bring")(function* (id: DomainId) {
  const { now } = yield* Office;
  const { customer } = yield* Account;
  const domain = yield* domainFrom(id);
  if (!lacksCode({ ...domain, tld: yield* termsOf(domain) })) return yield* registrar(id, domain.kind);
  if (Predicate.isNotNull(domain.codeAskedAt)) return undefined;
  yield* update(id, { codeAskedAt: now });
  return yield* mailCustomer(customer.id, { _tag: "TransferCodeMissing", domainId: id });
});

/** Has a new domain brought that is paid for, unless its order still waits for more than that. */
export const beginPaid = Effect.fn("Domains.beginPaid")(function* (id: DomainId) {
  const { orderId, status } = yield* domainFrom(id);
  if (status === "pending" && !(yield* awaitsStaff(id)) && !(yield* WithdrawalRights.isWaiting(orderId))) {
    yield* bring(id);
  }
});

/** Whether nobody has paid yet for the first years of a domain, which its invoice counts from the day of the order. */
const isUnpaidYet = ({ nextDue, registeredOn }: Pick<Domain, "nextDue" | "registeredOn">): boolean =>
  nextDue === registeredOn;

/**
 * Has the years of a domain begin so many days later, or earlier again, as its order waits. As long as nobody has paid for
 * them, the day up to which it is paid for stays what its invoice begins with.
 */
export const delay = Effect.fn("Domains.delay")(function* (id: DomainId, days: number) {
  const domain = yield* domainFrom(id);
  yield* update(id, {
    nextInvoice: CalendarDate.addDays(domain.nextInvoice, days),
    ...(isUnpaidYet(domain) ? {} : { nextDue: CalendarDate.addDays(domain.nextDue, days) }),
  });
});

/** Gives a domain the time that is paid for, and has its registrar do the same. */
export const paid = Effect.fn("Domains.paid")(function* (id: DomainId) {
  const { read } = yield* Database;
  const domain = yield* domainFrom(id);
  const lines = yield* read.query.invoiceItems.findMany({ where: { domainId: id, ...Invoices.settled } });
  const waited = isUnpaidYet(domain) ? yield* WithdrawalRights.waitedOf(domain.orderId) : 0;
  const days = Invoices.advanceLate(domain, lines, waited);
  yield* update(id, days);
  yield* beginPaid(id);
  if (awaitsRenewal({ ...domain, ...days })) yield* registrar(id, "renew");
});

/** Takes back the time that lines were to pay for. */
export const retract = Effect.fn("Domains.retract")(function* (id: DomainId, lines: ReadonlyArray<Invoices.Item>) {
  const { nextDue } = yield* domainFrom(id);
  yield* update(id, { nextDue: Invoices.resumeAt(nextDue, lines) });
});

/** Has a domain billed again from the first day of the lines that were withdrawn. */
export const rebill = ({ id, nextInvoice }: Pick<Domain, "id" | "nextInvoice">, lines: ReadonlyArray<Invoices.Item>) =>
  update(id, { nextInvoice: Invoices.resumeAt(nextInvoice, lines) });

/** The lines about a domain that are not paid yet, also on a draft. */
export const openLines = Effect.fn("Domains.openLines")(function* (id: DomainId) {
  const { read } = yield* Database;
  return yield* read.query.invoiceItems.findMany({ where: { domainId: id, ...Invoices.open } });
});

/** Whether a renewal was billed by itself, or ordered by the customer. */
type Origin = "any" | "automatic";

/** The lines of invoices for renewals that are not paid yet: the domain, its extras, and the fee for being late. */
export const unpaidRenewals = Effect.fnUntraced(function* ({ id }: Pick<Domain, "id">, origin: Origin) {
  const { read } = yield* Database;
  return yield* read.query.invoiceItems.findMany({
    where: {
      ...Invoices.open,
      // A renewal that the customer ordered stays when the automatic one is switched off.
      ...(origin === "automatic" ? { invoice: { ...Invoices.open.invoice, orders: false } } : {}),
      OR: [
        { domainId: id, kind: { in: ["domain_renew", "domain_late"] } },
        { domainExtra: { domainId: id, status: "active" } },
      ],
    },
  });
});

/** Takes the unpaid renewals of a domain off their invoices. */
export const unbill = Effect.fnUntraced(function* (domain: Domain, origin: Origin) {
  const lines = yield* unpaidRenewals(domain, origin);
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(lines, messages.invoice.notRenewed);
  yield* rebill(
    domain,
    Array.filter(lines, ({ domainId }) => domainId === domain.id),
  );
});

/** What a domain goes through once it has expired, with the fees before any discount. */
export const lateTerms = (
  { registrar: at }: Pick<Domain, "registrar">,
  { late }: Pick<Pricing.OfferedExtension, "late">,
) =>
  Effect.map(abilitiesOf(at), (abilities) =>
    Array.filter(late, ({ stage }) => stage === "grace" || abilities === null || Array.contains(abilities, "restore")),
  );

/** Adds an extra to a domain, which waits for its payment unless it is given away. */
export const addExtra = Effect.fnUntraced(function* (
  domainId: DomainId,
  { extra, recurringAmount }: Pick<Extra, "extra" | "recurringAmount">,
  status: "active" | "pending" = "pending",
) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(tables.domainExtras)
        .values({ domainId, extra, recurringAmount, status })
        .returning({ id: tables.domainExtras.id }),
    ),
  );
  return id;
});

/** Ends all extras of a domain that is not here any more. */
export const endExtras = Effect.fnUntraced(function* (id: DomainId) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  const { domainExtras } = tables;
  const lines = yield* read.query.invoiceItems.findMany({
    where: { ...Invoices.open, domainExtra: { domainId: id } },
  });
  const { messages } = yield* accountWording;
  yield* Invoices.unbill(lines, messages.invoice.extraEnds);
  yield* writer
    .update(domainExtras)
    .set({ status: "ended" })
    .where(and(eq(domainExtras.domainId, id), ne(domainExtras.status, "ended")));
});

/**
 * Tells everyone concerned of the expiry of a domain, and writes down that
 * they were told: registries demand it, and may ask for the proof.
 */
export const notify = Effect.fn("Domains.notify")(function* (
  { id: domainId, customerId }: Pick<Domain, "customerId" | "id">,
  message: ExpiryMessage,
  expiresOn: CalendarDate.CalendarDate,
  days: number,
) {
  const writer = yield* Writer;
  const { read } = yield* Database;
  // What staff do not want to be sent is not written down as sent.
  if (yield* read.query.mailTemplates.findFirst({ where: { message, disabled: true } })) return;
  const mailId = yield* mail({ _tag: "Registrant", customerId, domainId }, { _tag: message, domainId });
  yield* writer.insert(tables.domainNotices).values({ domainId, mailId, message, expiresOn, days });
});

/** Has the record of a domain that is here say what its registrar knows. */
export const followRegistrar = Effect.fn("Domains.followRegistrar")(function* (
  domain: Domain,
  { expiresOn, nameservers, status }: DomainFacts,
) {
  yield* update(domain.id, { ...(Predicate.isNull(expiresOn) ? {} : expiring(domain, expiresOn)), nameservers });
  if (status === domain.status) return;
  if (status === "cancelled" || status === "transferred_away") yield* ended(domain, status);
  else yield* update(domain.id, { status });
});

/** Records that a domain cannot be renewed here any more. Nothing more is billed for it. */
export const ended = Effect.fn("Domains.ended")(function* (
  domain: Domain,
  status: "cancelled" | "expired" | "transferred_away",
) {
  const { today } = yield* Office;
  yield* unbill(domain, "any");
  yield* endExtras(domain.id);
  yield* update(domain.id, { status, endedOn: today });
  if (status === "expired" && Predicate.isNotNull(domain.expiresOn)) {
    const days = CalendarDate.daysUntil(domain.expiresOn, today);
    yield* notify(domain, "DomainEnded", domain.expiresOn, days);
  }
});

/** Deletes the record of a domain that is not here any more. The database keeps what it needs for its books. */
export const remove = Effect.fn("Domains.remove")(function* (id: DomainId) {
  const writer = yield* Writer;
  const { name } = yield* domainOf(id);
  yield* writer.delete(tables.domains).where(eq(tables.domains.id, id));
  yield* auditAccount({ _tag: "RecordDeleted", record: "domain", name });
});

/** Turns the renewal of a domain on or off. One that is billed but not paid yet is withdrawn, unless it was ordered. */
export const setAutoRenew = Effect.fn("Domains.setAutoRenew")(function* (id: DomainId, on: boolean) {
  const domain = yield* domainOf(id);
  if (domain.autoRenew === on) return;
  yield* update(id, { autoRenew: on });
  if (!on) yield* unbill(domain, "automatic");
  yield* auditAccount({ _tag: "AutoRenewChanged", ...reference(domain), on });
});

/** The terms of a domain that nobody was invoiced for yet. */
export const comingOf = ({ nextInvoice, years }: Pick<Domain, "nextInvoice" | "years">): Coming => ({
  start: nextInvoice,
  next: (start) => Option.some(CalendarDate.addYears(start, years)),
  limits: [],
});

/** Changes the record of a domain because staff want that, and nothing at its registrar. */
export const revise = Effect.fn("Domains.revise")(function* (domain: Domain, values: Values) {
  const before = yield* Described.domain(domain);
  yield* update(domain.id, values);
  const revised = yield* domainFrom(domain.id);
  yield* follow({ domainId: domain.id }, revised, comingOf(revised));
  yield* settle(domain.id);
  const changes = Described.differing(
    DomainField.literals,
    before,
    yield* Described.domain(yield* domainFrom(domain.id)),
  );
  if (Array.isReadonlyArrayNonEmpty(changes)) {
    yield* auditAccount({ _tag: "DomainEdited", ...reference(domain), changes });
  }
});

/** Has domains cost nothing for as long as a service runs, or what others pay if there is none. */
export const include = (which: ReadonlyArray<Pick<Domain, "id">>, includedIn: ServiceId | null) =>
  Effect.forEach(which, ({ id }) => Effect.flatMap(domainFrom(id), (domain) => revise(domain, { includedIn })), {
    discard: true,
  });

/** How the record of a domain says from which day on it is to be paid. */
export const dueOn = (day: CalendarDate.CalendarDate) => ({ nextDue: day, nextInvoice: day });

/** Makes sure that a service that is to include a domain is its customer's as well, and no add-on. */
const expectOwnService = Effect.fnUntraced(function* (id: ServiceId) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  yield* asked(
    read.query.services.findFirst({
      where: { id, customerId: customer.id, parentId: { isNull: true } },
      columns: { id: true },
    }),
  );
});

export const edit = Effect.fn("Domains.edit")(function* (id: DomainId, input: DomainEdit) {
  const { agreed, agreedExtras: _, nextDue, premiumRenewal, ...values } = input;
  const domain = yield* domainOf(id);
  const { premium } = domain;
  yield* Predicate.isNotNull(premium) && input.years > 1 ? refuse("premium_yearly") : Effect.void;
  yield* Predicate.isNotNull(input.language) && !isInternational(domain.name) ? refuse("domain_language") : Effect.void;
  if (input.includedIn !== null) yield* expectOwnService(input.includedIn);
  yield* revise(domain, {
    ...values,
    registrant: yield* verifyRegistrant(values.registrant),
    recurringAmount: agreed,
    // Nobody there is asked about a registrant that another registrar was told.
    ...(input.registrar === domain.registrar ? {} : { registrantChange: null }),
    ...(Predicate.isNull(premium) || premiumRenewal === undefined
      ? {}
      : {
          premium: {
            ...premium,
            renew: { ...premium.renew, amount: BigDecimal.fromNumberUnsafe(premiumRenewal) },
          },
        }),
    ...(nextDue === undefined ? {} : dueOn(nextDue)),
  });
});

/** What is lost before a day unless someone does something: it has expired, or it is not renewed. */
const endingBefore = (day: CalendarDate.CalendarDate) => ({
  OR: [
    { status: { in: [...LateStage.literals] } },
    { status: "active", autoRenew: false, expiresOn: { lt: day } } as const,
  ],
});

interface Wanted extends DomainFilter {
  readonly customerId?: CustomerId;
  /** Only these, whichever part of the list they are in. */
  readonly ids?: ReadonlyArray<DomainId>;
}

const select = Effect.fnUntraced(function* ({ before, customerId, endsBefore, ids, limit, search, status }: Wanted) {
  const { read } = yield* Database;
  const isReached = yield* Reach.ofDomains;
  return yield* read.query.domains.findMany({
    where: {
      id: ids === undefined ? after(before) : { in: [...ids] },
      customerId: given(customerId),
      status: given(status),
      ...(endsBefore === undefined ? {} : endingBefore(endsBefore)),
      RAW: (domain) => given(and(isReached(domain), matching(search, searchable.domain(domain)))),
    },
    columns: {
      id: true,
      name: true,
      kind: true,
      status: true,
      expiresOn: true,
      nextDue: true,
      nextInvoice: true,
      autoRenew: true,
      years: true,
      recurringAmount: true,
      registrar: true,
      gateway: true,
    },
    extras: withIncluded,
    with: { ...withExtras, ...withIncluding, customer: ofPayer, order: WithdrawalRights.ofWait },
    orderBy: { id: "desc" },
    limit: oneMore({ limit }),
  });
});

type Found = Effect.Success<ReturnType<typeof select>>[number];

/** Entries of the list, with what whoever may do these actions can have done with each together with other domains. */
const entriesOf = Effect.fnUntraced(function* (
  found: ReadonlyArray<Found>,
  allowed: ReadonlyArray<DomainAction>,
  reader: "customer" | "staff",
) {
  const { settings } = yield* Office;
  const taxation = yield* Taxes.now;
  const taxedAs = yield* Taxes.ofDomains;
  return yield* Effect.forEach(found, (one) => {
    const { customer: payer, kind, recurringAmount } = one;
    const what = taxedAs(one.name);
    const domain = Struct.omit(one, [
      "customer",
      "extras",
      "includedUntil",
      "including",
      "kind",
      "nextInvoice",
      "order",
      "recurringAmount",
    ]);
    return Effect.map(offeredAt(domain.registrar), (isOffered): StaffDomainEntry => {
      const { customer, due, ...paying } = payerFrom(payer, taxation);
      const costs = reader === "customer" ? wholeRenewal(paying, what, one) : (agreed: Agreed) => due(agreed, what);
      const together = Array.filter(
        TogetherAction.literals,
        (action) => Array.contains(allowed, action) && isOffered(action) && isInState(action, { ...domain, kind }),
      );
      return {
        ...domain,
        waitsUntil: WithdrawalRights.waitsUntil(one, settings),
        recurring: costs(nextPrice(one)),
        inclusion: inclusionOf(one, costs(recurringAmount)),
        customer,
        together,
      };
    });
  });
});

/** Some domains as staff see them. */
export const staffThose = Effect.fn("Domains.staffThose")(function* (ids: ReadonlyArray<DomainId>) {
  return Array.isReadonlyArrayEmpty(ids)
    ? []
    : yield* entriesOf(yield* select({ ids, limit: ids.length }), DomainAction.literals, "staff");
});

const ownEntries = Effect.fnUntraced(function* (wanted: Wanted) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  const found = yield* select({ ...wanted, customerId: customer.id });
  const entries = yield* entriesOf(found, forCustomers(settings), "customer");
  return Array.map(entries, Struct.omit(["customer", "registrar", "gateway"]));
});

/** The domains of the account, the newest first. */
export const list = (filter: DomainFilter) => Effect.map(ownEntries(filter), (found) => pageOf(found, filter));

/** Some domains of the account. */
export const those = Effect.fn("Domains.those")(function* (ids: ReadonlyArray<DomainId>) {
  return Array.isReadonlyArrayEmpty(ids) ? [] : yield* ownEntries({ ids, limit: ids.length });
});

const details = Effect.fnUntraced(function* (
  id: DomainId,
  actions: ReadonlyArray<DomainAction>,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const domain = yield* asked(
    read.query.domains.findFirst({
      where: { id, customerId: given(customerId) },
      columns: { customerId: false, orderId: false },
      extras: withIncluded,
      with: {
        tld: { columns: { authCodeRequired: true } },
        ...withExtras,
        ...withPlanned,
        ...withIncluding,
        customer: ofPayer,
        order: { columns: { ...ofOrder.columns, ...WithdrawalRights.ofWait.columns, createdAt: true } },
        notices: {
          columns: { domainId: false, mailId: false },
          with: {
            mails: { columns: { recipient: true, sentAt: true, error: true, returned: true }, orderBy: { id: "asc" } },
          },
          orderBy: { id: "desc" },
        },
      },
    }),
  );
  const { customer, due: agreedNow, money, whole, ...paying } = payerFrom(domain.customer, yield* Taxes.now);
  const what = (yield* Taxes.ofDomains)(domain.name);
  // Customers read what they pay in the end, and staff what was agreed.
  const due = customerId === undefined ? agreedNow : whole.due;
  const renewalFor =
    customerId === undefined ? (agreed: Agreed) => agreedNow(agreed, what) : wholeRenewal(paying, what, domain);
  const { settings, today } = yield* Office;
  const placedOn =
    domain.order === null ? null : CalendarDate.ofInstant(DateTime.setZone(domain.order.createdAt, settings.timeZone));
  const isOffered = yield* offeredAt(domain.registrar);
  const inclusion = inclusionOf(domain, renewalFor(domain.recurringAmount));
  const own: DomainView = {
    ...Struct.pick(domain, [
      "id",
      "name",
      "status",
      "expiresOn",
      "nextDue",
      "autoRenew",
      "years",
      "kind",
      "registrant",
      "priceGuaranteedUntil",
    ]),
    ...daysOf(domain, placedOn),
    order: domain.order === null ? null : Struct.pick(domain.order, ["id", "number"]),
    waitsUntil: WithdrawalRights.waitsUntil(domain, settings),
    nameservers: (isExpected(domain) ? domain.arrival.nameservers : null) ?? domain.nameservers,
    hostNameservers: yield* OwnNameservers.ofDomain({ ...domain, customerId: customer.id }),
    registryFields: filledWith(
      yield* RegistryFields.askedAt(yield* RegistryFields.placeOf(domain)),
      domain.registryValues,
    ),
    extras: Array.map(domain.extras, ({ endsOn, extra, recurringAmount, status }) => ({
      extra,
      status,
      yearly: due(recurringAmount, what),
      endsOn,
    })),
    isPremium: Predicate.isNotNull(domain.premium),
    postal: linesOf(domain.registrant.address),
    recurring: renewalFor(nextPrice(domain)),
    inclusion,
    // Nobody pays a new price for what costs nothing.
    planned: inclusion === null ? plannedView(domain.planned, renewalFor) : null,
    actions: Array.filter(
      actions,
      (action) => isOffered(action) && isInState(action, domain) && isPaidFor(action, domain),
    ),
    transfer: isToCome(domain)
      ? {
          needsCode: domain.tld.authCodeRequired,
          lacksCode: lacksCode(domain),
          isDue: isTransferDue(domain),
          failure: domain.transferFailure,
        }
      : null,
    underWay:
      domain.status === "pending_transfer" && domain.course !== null
        ? {
            ...domain.course,
            comesBy: comesBy(domain.name, domain.course.progress),
            expiresThen: expiresThen(domain.name, domain.expiresOn),
          }
        : null,
    locksThen: isExpected(domain) ? domain.arrival.isLocked : null,
    movableFrom:
      domain.movableFrom !== null && isLiveDomain(domain.status) && domain.movableFrom > today
        ? domain.movableFrom
        : null,
  };
  return { own, domain, customer, first: money(domain.firstAmount) };
});

/** A domain of the account as its customer sees it. */
export const view = Effect.fn("Domains.view")(function* (id: DomainId) {
  const { customer } = yield* Account;
  const { settings } = yield* Office;
  return (yield* details(id, forCustomers(settings), customer.id)).own;
});

/** A domain as staff see it, apart from what a renewal would cost after its expiry. */
export const staffView = Effect.fn("Domains.staffView")(function* (id: DomainId) {
  const { own, domain, customer, first: begun } = yield* details(id, DomainAction.literals);
  return {
    ...own,
    ...Struct.pick(domain, ["registrar", "syncedAt", "gateway", "notes", "notices", "language", "includedIn"]),
    customer,
    first: begun,
    agreed: domain.recurringAmount,
    agreedExtras: Array.map(domain.extras, ({ extra, recurringAmount }) => ({ extra, agreed: recurringAmount })),
    premium: Predicate.isNull(domain.premium)
      ? null
      : {
          renewal: BigDecimal.toNumberUnsafe(domain.premium.renew.amount),
          currency: domain.premium.renew.currency,
        },
    left: yield* DomainWork.leftOf(id),
    ordered: yield* DomainWork.orderedFor(id),
  } satisfies Omit<
    StaffDomainView,
    | "codeLink"
    | "coming"
    | "extrasLeft"
    | "isRenewable"
    | "late"
    | "mailServer"
    | "noticesAhead"
    | "renewal"
    | "website"
  >;
});
