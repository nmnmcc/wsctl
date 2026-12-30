/** Who gets a message, and how they read. */
import { Array, Boolean, Effect, Option, Order, pipe, Predicate, Schema } from "effect";

import { mayHearOf } from "#domain/Access";
import { kindsOfAccount } from "#domain/Accounts";
import { isOver, mayRead } from "#domain/ContactRights";
import type { AdminId, ContactId, CustomerId, DispatchId, DomainId, OrderId, QuoteId } from "#domain/Ids";
import { Recipient } from "#domain/Job";
import type { Language } from "#domain/Language";
import { AccountMatter } from "#domain/Matter";
import { kinds, letsIn, type Message, needsConsent, needsOfMail, purposeOf } from "#domain/Message";
import { grants, includes, type Permission } from "#domain/Permission";
import { Person } from "#domain/Person";
import { nameOf } from "#domain/Registrant";
import { companyCountry, type Settings } from "#domain/Settings";
import type { Email } from "#domain/Text";
import { AccountMailKind, type StaffNotice } from "#domain/Vocabulary";
import { needsOfWaiting } from "#domain/Workbench";

import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import * as Dispatches from "../Dispatches.ts";
import { asked, type Customer, customerOf, Office, present } from "../Operation.ts";
import * as Reach from "../Reach.ts";
import type { Reads } from "../Wording.ts";
import { isAboutOwn, matterOf } from "./Matters.ts";
import type { Subject, Ticket } from "./Subjects.ts";

export interface Reader {
  readonly address: Email;
  /** Is missing if nobody has told it. */
  readonly name: string | null;
  readonly reads: Reads;
  /** The account that they belong to. */
  readonly customerId: CustomerId | null;
  /** Whether the account is theirs, so that they choose which of its mails they get. */
  readonly isOwner?: true;
  /** Whether they get into the services of the account, and so know the passwords of these. */
  readonly getsIn: boolean;
  /** The administrator who has this with the other mails of the day in one, and not by itself. */
  readonly gatheredFor?: AdminId;
}

type User = typeof tables.users.$inferSelect;
type Contact = typeof tables.contacts.$inferSelect;

type Reading = Pick<Customer, "address" | "language" | "timeZone">;

/** The accounts of somebody: those that they own, and those into which others let them. */
interface Accounts {
  readonly owned: ReadonlyArray<Pick<Customer, "address">>;
  readonly contacts: ReadonlyArray<{ readonly customer: Pick<Customer, "address"> }>;
}
const withAccounts = {
  owned: { columns: { address: true }, orderBy: { id: "asc" } },
  contacts: { columns: { id: true }, with: { customer: { columns: { address: true } } }, orderBy: { id: "asc" } },
} as const;

const customerReads = ({ address, language, timeZone }: Reading): Reads => ({
  language,
  region: address?.country ?? null,
  timeZone,
});

const ownerOf = (customer: Customer): Reader => ({
  address: customer.email,
  name: customer.name,
  reads: customerReads(customer),
  customerId: customer.id,
  isOwner: true,
  getsIn: true,
});

/** Contacts have a language of their own, and live where the customer does. */
const contactOf = ({ customerId, email, language, name, rights }: Contact, customer: Reading): Reader => ({
  address: email,
  name,
  reads: { ...customerReads(customer), language },
  customerId,
  // What somebody may do for a while does not count here, as a mail stays with them.
  getsIn: rights !== null && includes(rights.permissions, "services.access"),
});

/**
 * People read for themselves in their own language, and live where the first of their accounts is. Whoever has none, or
 * has said no address there, has no other conventions than the operator.
 */
const userOf = ({ contacts, email, language, name, owned }: User & Accounts, settings: Settings): Reader => ({
  address: email,
  name,
  reads: {
    language,
    region:
      pipe(
        [...owned, ...Array.map(contacts, ({ customer }) => customer)],
        Array.findFirst(({ address }) => address !== null),
        Option.flatMapNullishOr(({ address }) => address?.country),
        Option.getOrNull,
      ) ?? companyCountry(settings),
    timeZone: null,
  },
  customerId: null,
  getsIn: false,
});

const adminOf = (
  { email, name, language, timeZone }: typeof tables.admins.$inferSelect,
  settings: Settings,
): Reader => ({
  address: email,
  name,
  reads: { language, region: companyCountry(settings), timeZone },
  customerId: null,
  getsIn: false,
});

const nobody: ReadonlyArray<Reader> = [];

/** Whether a message is about the website that somebody is limited to, if they are. */
const isWithin = Effect.fnUntraced(function* (
  customerId: CustomerId,
  message: Message,
  limit: typeof Reach.OnlyWebsite.Service,
) {
  if (Predicate.isNull(limit)) return true;
  const matter = yield* matterOf(message);
  if (Predicate.isNull(matter)) return false;
  const { read } = yield* Database;
  const holds = AccountMatter.match(matter, {
    Service: (named) => Reach.holds(customerId, "service", named),
    Domain: (named) => Reach.holds(customerId, "domain", named),
    Project: (named) => Reach.holds(customerId, "project", named),
    Ticket: ({ id }) =>
      Effect.flatMap(read.query.tickets.findFirst({ where: { id }, columns: { number: true } }), (ticket) =>
        Reach.holds(customerId, "ticket", { number: ticket?.number }),
      ),
    Invoice: () => Effect.succeed(false),
    Order: () => Effect.succeed(false),
    Quote: () => Effect.succeed(false),
  });
  return yield* Effect.provideService(holds, Reach.OnlyWebsite, limit);
});

/** An account with all who belong to it. */
const accountOf = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  const { contacts, ...customer } = yield* asked(
    read.query.customers.findFirst({ where: { id }, with: { contacts: { orderBy: { id: "asc" } } } }),
  );
  return { contacts, customer: yield* present(customer) };
});

/** Whether a message gets to a contact at all: their time is not over, and it is about the website that they are limited to. */
const reaches = Effect.fnUntraced(function* ({ customerId, id, rights }: Contact, message: Message) {
  const { today } = yield* Office;
  return !isOver(rights, today) && (yield* isWithin(customerId, message, Reach.limitOf(id, rights)));
});

const hasCopies = ({ copies }: Pick<Contact, "copies">, message: Message) =>
  Array.some(copies, (kind) => kind === kinds[purposeOf(message)]);

/** The customer, and the contacts who get copies of such messages. News and offers are only for those who want them. */
const ofCustomer = Effect.fnUntraced(function* (id: CustomerId, message: Message) {
  const { contacts, customer } = yield* accountOf(id);
  if (message._tag === "Custom" && needsConsent(message.kind)) {
    return customer.marketing !== "none" && customer.status !== "closed" ? [ownerOf(customer)] : nobody;
  }
  const { settings } = yield* Office;
  const copied = yield* Effect.filter(
    Array.filter(contacts, (contact) => hasCopies(contact, message)),
    (contact) => reaches(contact, message),
  );
  const isWanted =
    !settings.chooseMails ||
    hasCopies({ copies: kindsOfAccount(customer.mailKinds, copied) }, message) ||
    // What staff write to somebody by hand is for them, whatever they have chosen.
    message._tag === "Custom";
  return [
    ...(isWanted ? [ownerOf(customer)] : nobody),
    ...Array.map(copied, (contact) => contactOf(contact, customer)),
  ];
});

/**
 * Those who get the mails about invoices, and not the one that confirms an order. That says the same, and has the invoice
 * with it. If the operator does without it, the mail about the invoice is for all.
 */
const ofUntold = Effect.fnUntraced(function* (id: CustomerId, message: Message, orderId: OrderId) {
  const { read } = yield* Database;
  const all = yield* ofCustomer(id, message);
  const template = yield* read.query.mailTemplates.findFirst({
    where: { message: "OrderConfirmation" },
    columns: { disabled: true },
  });
  if (template?.disabled === true) return all;
  const told = yield* ofCustomer(id, { _tag: "OrderConfirmation", orderId });
  return Array.filter(all, ({ address }) => !Array.some(told, (one) => one.address === address));
});

const ofOwner = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  return [ownerOf(yield* present(yield* asked(read.query.customers.findFirst({ where: { id } }))))];
});

/** The addresses that such a message to a customer goes to. */
export const addressesOf = (id: CustomerId, message: Message) =>
  Effect.map(ofCustomer(id, message), (readers) => Array.dedupe(Array.map(readers, ({ address }) => address)));

/** Those of an account to whom staff write. News and offers go only to an owner who wants them, as without a choice. */
const ofChosen = Effect.fnUntraced(function* (
  { customerId: id, to }: Extract<Recipient, { readonly _tag: "Chosen" }>,
  message: Message,
) {
  const { contacts, customer } = yield* accountOf(id);
  const isForThoseWhoAgreed = message._tag === "Custom" && needsConsent(message.kind);
  const isOwner =
    Array.some(to, ({ _tag }) => _tag === "Owner") && (!isForThoseWhoAgreed || customer.marketing !== "none");
  const chosen = Array.filter(
    contacts,
    (contact) => !isForThoseWhoAgreed && Array.some(to, (one) => one._tag === "Contact" && one.id === contact.id),
  );
  return [...(isOwner ? [ownerOf(customer)] : nobody), ...Array.map(chosen, (contact) => contactOf(contact, customer))];
});

const isOfAccount = Schema.is(AccountMailKind);

/** Whether a contact gets such messages, or could read on the pages what this one tells. */
export const mayKnow = Effect.fnUntraced(function* (contact: Contact, message: Message) {
  const purpose = purposeOf(message);
  const kind = kinds[purpose];
  const permissions = contact.rights?.permissions ?? [];
  const isTheirs =
    hasCopies(contact, message) ||
    // Mails about projects are among the general ones, and yet not for everybody who may see the profile.
    (needsOfMail[purpose] === "projects"
      ? Array.contains(permissions, "mails") || Array.contains(permissions, "projects")
      : isOfAccount(kind) && mayRead(permissions, kind));
  return isTheirs && (yield* reaches(contact, message));
});

/** Whoever has a mail once more. A contact who may not read what it tells does not get it. */
const ofAgain = Effect.fnUntraced(function* (
  { customerId, language, to }: Extract<Recipient, { readonly _tag: "Again" }>,
  message: Message,
) {
  const { contacts } = yield* accountOf(customerId);
  const barred = yield* Effect.filter(
    Array.filter(contacts, ({ id }) => to._tag === "Contact" && to.id === id),
    (contact) => Effect.map(mayKnow(contact, message), Boolean.not),
  );
  if (Array.isReadonlyArrayNonEmpty(barred)) return nobody;
  const readers = yield* ofChosen({ _tag: "Chosen", customerId, to: [to] }, message);
  return Array.map(readers, ({ reads, ...reader }): Reader => ({ ...reader, reads: { ...reads, language } }));
});

/** Those who get mails about the domains of a customer, and whoever a domain is registered for. */
const ofRegistrant = Effect.fnUntraced(function* (customerId: CustomerId, id: DomainId, message: Message) {
  const { read } = yield* Database;
  const { customer, registrant } = yield* asked(
    read.query.domains.findFirst({ where: { id, customerId }, with: { customer: true } }),
  );
  const own = yield* ofCustomer(customerId, message);
  return [
    ...own,
    {
      address: registrant.email,
      name: nameOf(registrant),
      reads: customerReads(customer),
      customerId: null,
      getsIn: false,
    },
  ] satisfies ReadonlyArray<Reader>;
});

/** One person alone, unless they cannot sign in any more. */
const ofPerson = Person.match({
  Admin: Effect.fnUntraced(function* ({ id }) {
    const { read } = yield* Database;
    const { settings } = yield* Office;
    return [adminOf(yield* asked(read.query.admins.findFirst({ where: { id, disabled: false } })), settings)];
  }),
  User: Effect.fnUntraced(function* ({ id }) {
    const { read } = yield* Database;
    const { settings } = yield* Office;
    return [userOf(yield* asked(read.query.users.findFirst({ where: { id }, with: withAccounts })), settings)];
  }),
});

/** A contact who can still come into the account. */
const ofContact = Effect.fnUntraced(function* (id: ContactId) {
  const { read } = yield* Database;
  const { customer, ...contact } = yield* asked(
    read.query.contacts.findFirst({
      where: { id, rights: { isNotNull: true }, customer: { status: { ne: "closed" } } },
      with: { customer: true },
    }),
  );
  return [contactOf(contact, customer)];
});

/**
 * Whoever is behind some addresses. Those that nobody is known by are written to
 * as the ticket or the account reads.
 */
const ofAddresses = Effect.fnUntraced(function* (
  to: ReadonlyArray<Email>,
  customerId: CustomerId | null,
  { language, ticket }: Subject,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const address = { in: [...to] };
  // One address may stand in several accounts. The one that the message is about counts first.
  const own = Order.mapInput(Order.Boolean, (reader: Reader) => reader.customerId !== customerId);
  const owners = yield* read.query.customers.findMany({ where: { email: address }, orderBy: { id: "asc" } });
  const contacts = yield* read.query.contacts.findMany({
    where: { email: address },
    orderBy: { id: "asc" },
    with: { customer: true },
  });
  const account = Predicate.isNull(customerId)
    ? undefined
    : yield* read.query.customers.findFirst({ where: { id: customerId } });
  const known = Array.sort(
    [
      ...Array.flatMap(owners, (owner) => Array.map(Array.fromNullishOr(customerOf(owner)), ownerOf)),
      ...Array.map(contacts, ({ customer, ...contact }) => contactOf(contact, customer)),
    ],
    own,
  );
  const reads: Reads =
    account === undefined
      ? { language: language ?? settings.language, region: companyCountry(settings), timeZone: null }
      : customerReads(account);
  const guest = ticket?.guest;
  return Array.map(to, (one) =>
    Option.getOrElse(
      Array.findFirst(known, (reader) => reader.address === one),
      (): Reader => ({
        address: one,
        name: guest?.email === one ? guest.name : null,
        reads,
        customerId: null,
        getsIn: false,
      }),
    ),
  );
});

/** Whoever a quote is for, as long as they have no account. */
const ofProspect = Effect.fnUntraced(function* (id: QuoteId) {
  const { read } = yield* Database;
  const { prospect } = yield* asked(read.query.quotes.findFirst({ where: { id }, columns: { prospect: true } }));
  if (Predicate.isNull(prospect)) return nobody;
  const { address, email, language, name } = prospect;
  return [
    {
      address: email,
      name,
      reads: { language, region: address?.country ?? null, timeZone: null },
      customerId: null,
      getsIn: false,
    },
  ] satisfies ReadonlyArray<Reader>;
});

/** Whoever makes an account at an address, or pays for a customer, of whom nothing else is known. */
const ofStranger = (
  address: Email,
  language: Language,
  { region = null, timeZone = null }: Partial<Pick<Reads, "region" | "timeZone">> = {},
): ReadonlyArray<Reader> => [
  { address, name: null, reads: { language, region, timeZone }, customerId: null, getsIn: false },
];

/** Whoever follows the network without an account, and an address that is asked whether somebody there wants to. */
const ofFollower = Effect.fnUntraced(function* (address: Email, message: Message) {
  const { read } = yield* Database;
  const { language } =
    message._tag === "FollowerInvited"
      ? message
      : yield* asked(read.query.followers.findFirst({ where: { email: address } }));
  return [
    { address, name: null, reads: { language, region: null, timeZone: null }, customerId: null, getsIn: false },
  ] satisfies ReadonlyArray<Reader>;
});

const staffWithTheirWork = Database.use(({ read }) =>
  read.query.admins.findMany({
    where: { disabled: false },
    orderBy: { id: "asc" },
    with: { role: { columns: { permissions: true } }, departments: { columns: { id: true } } },
  }),
);
type Colleague = Effect.Success<typeof staffWithTheirWork>[number];

/** What says whose matter a ticket is. */
type Whereabouts = Pick<Ticket, "assigneeId" | "department">;

/** A ticket is the matter of whoever it is given to, or else of all who work for its department. */
const handles = ({ departments, id }: Colleague, { assigneeId, department }: Whereabouts) =>
  Predicate.isNotNull(assigneeId)
    ? id === assigneeId
    : Array.isReadonlyArrayEmpty(departments) || Array.some(departments, (own) => own.id === department.id);

/** An address, if people read what arrives there. From a mailbox that wsctl empties, a notice would come back to it. */
export const readByPeople = Effect.fnUntraced(function* (address: Email | null) {
  if (Predicate.isNull(address)) return null;
  const { read } = yield* Database;
  const account = yield* read.query.mailAccounts.findFirst({
    columns: { id: true },
    where: { address, departmentId: { isNotNull: true } },
  });
  return account === undefined ? address : null;
});

/** An administrator, as they want to be told of something. */
const toldOf = (
  notice: StaffNotice,
  admin: Pick<typeof tables.admins.$inferSelect, "id" | "notices"> & Parameters<typeof adminOf>[0],
  settings: Settings,
): Reader => ({
  ...adminOf(admin, settings),
  ...(admin.notices[notice] === "digest" ? { gatheredFor: admin.id } : {}),
});

/** What somebody has to be allowed to see before they are told this. Whoever is to do something reads of it if they see such work. */
const neededFor = (notice: StaffNotice, message: Message): Permission | "any" =>
  notice === "assigned" && message._tag === "StaffTodo"
    ? needsOfWaiting.Todo
    : message._tag === "StaffWork"
      ? needsOfWaiting[message.kind]
      : needsOfMail[purposeOf(message)];

/** Whether an administrator wants to be told of such things, and may see them and what this message tells. */
const isFor = (notice: StaffNotice, message: Message, { notices, role }: Pick<Colleague, "notices" | "role">) => {
  const may = (needed: Permission) => grants(role.permissions, needed);
  const needed = neededFor(notice, message);
  return notices[notice] !== undefined && mayHearOf(notice, may) && (needed === "any" || may(needed));
};

/** An administrator, if they want to be told of such things and may see them. */
const ofColleague = Effect.fnUntraced(function* (id: AdminId, notice: StaffNotice, message: Message) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const admin = yield* asked(
    read.query.admins.findFirst({
      where: { id, disabled: false },
      with: { role: { columns: { permissions: true } } },
    }),
  );
  return isFor(notice, message, admin) ? [toldOf(notice, admin, settings)] : nobody;
});

/**
 * The administrators who want to be told, may see it and have to do with it,
 * and the department if it has an address. What nobody would get otherwise
 * goes to the company.
 */
export const ofStaff = Effect.fnUntraced(function* (
  notice: StaffNotice,
  message: Message,
  ticket: Whereabouts | undefined,
  also: ReadonlyArray<AdminId>,
) {
  const { settings } = yield* Office;
  const told = Array.filter(
    yield* staffWithTheirWork,
    (admin) =>
      Array.contains(also, admin.id) ||
      (isFor(notice, message, admin) && (ticket === undefined || handles(admin, ticket))),
  );
  const office =
    (yield* readByPeople(ticket?.department.email ?? null)) ??
    (Array.isReadonlyArrayEmpty(told) ? yield* readByPeople(settings.companyEmail) : null);
  const reads = { language: settings.language, region: companyCountry(settings), timeZone: null };
  return [
    // Whoever has to be told in any case is not told tomorrow.
    ...Array.map(told, (admin) =>
      Array.contains(also, admin.id) ? adminOf(admin, settings) : toldOf(notice, admin, settings),
    ),
    ...Array.map(Array.fromNullishOr(office), (address): Reader => ({
      address,
      name: null,
      reads,
      customerId: null,
      getsIn: false,
    })),
  ];
});

const ofSubscribers = Effect.fnUntraced(function* (id: DispatchId) {
  const { settings } = yield* Office;
  return Array.map(yield* Dispatches.subscribersOf(id), (admin) => adminOf(admin, settings));
});

const ofOutsiders = Effect.fnUntraced(function* (id: DispatchId) {
  const { settings } = yield* Office;
  const reads = { language: settings.language, region: companyCountry(settings), timeZone: null };
  return Array.map(yield* Dispatches.outsidersOf(id), (address): Reader => ({
    address,
    name: null,
    reads,
    customerId: null,
    getsIn: false,
  }));
});

/** Those among whom nobody gets a mail that is meant for somebody else. */
const alone: ReadonlyArray<Recipient["_tag"]> = ["Contact", "Follower", "Newcomer", "Owner", "Payer", "PersonAt"];

/** The account to whose people something goes, if it is one. */
const accountIn = (recipient: Recipient) =>
  recipient._tag === "Customer" ? recipient.id : "customerId" in recipient ? recipient.customerId : null;

/** Has a mail tell times by the clocks of the browser with which somebody signs in, where their account names none. */
const onTheirClocks = Effect.fnUntraced(function* (readers: ReadonlyArray<Reader>) {
  const { read } = yield* Database;
  const known = yield* read.query.users.findMany({
    where: { email: { in: Array.map(readers, ({ address }) => address) }, timeZone: { isNotNull: true } },
    columns: { email: true, timeZone: true },
  });
  return Array.map(readers, ({ reads, ...reader }): Reader => {
    const clocks = Array.findFirst(known, ({ email }) => email === reader.address);
    return {
      ...reader,
      reads: { ...reads, timeZone: reads.timeZone ?? Option.getOrNull(Option.map(clocks, ({ timeZone }) => timeZone)) },
    };
  });
});

/** Those who get a message, each of them once. */
export const readersOf = Effect.fn("Mail.readersOf")(function* (
  recipient: Recipient,
  message: Message,
  subject: Subject,
) {
  // Whoever has such a link or code gets in or pays with it, so a copy would be a way for somebody else. By the time that
  // it is sent, a person may sign in with another address, at which somebody else reads the mails.
  if (letsIn(message._tag) && !Array.contains(alone, recipient._tag)) {
    return yield* Effect.die(`${message._tag} is for one person alone.`);
  }
  // A mail is written from what is there now. What has gone to another account since tells the former one nothing, such as
  // the password that a service has with its new customer.
  const account = accountIn(recipient);
  if (account !== null && !(yield* isAboutOwn(message, account))) return nobody;
  const readers: ReadonlyArray<Reader> = yield* Recipient.match(recipient, {
    Customer: ({ id }) =>
      message._tag === "InvoiceCreated" && message.confirmed !== undefined
        ? ofUntold(id, message, message.confirmed)
        : ofCustomer(id, message),
    Owner: ({ customerId }) => ofOwner(customerId),
    Chosen: (chosen) => ofChosen(chosen, message),
    Again: (again) => ofAgain(again, message),
    Registrant: ({ customerId, domainId }) => ofRegistrant(customerId, domainId, message),
    Person: ({ person }) => ofPerson(person),
    PersonAt: ({ address, person }) =>
      Effect.map(
        ofPerson(person),
        Array.map((reader) => ({ ...reader, address })),
      ),
    Newcomer: ({ email, language, ...browser }) => Effect.succeed(ofStranger(email, language, browser)),
    Contact: ({ id }) => ofContact(id),
    Addresses: ({ customerId, to }) => ofAddresses(to, customerId, subject),
    Payer: ({ language, to }) => Effect.succeed(ofStranger(to, language)),
    Prospect: ({ quoteId }) => ofProspect(quoteId),
    Follower: ({ email }) => ofFollower(email, message),
    Subscribers: ({ dispatchId }) => ofSubscribers(dispatchId),
    Outsiders: ({ dispatchId }) => ofOutsiders(dispatchId),
    Colleague: ({ id, notice }) => ofColleague(id, notice, message),
    Staff: ({ also = [], notice }) => ofStaff(notice, message, subject.ticket, also),
  });
  const once = Array.dedupeWith(readers, (one, other) => one.address === other.address);
  // Staff are where the operator is unless they say something else.
  return kinds[purposeOf(message)] === "staff" ? once : yield* onTheirClocks(once);
});
