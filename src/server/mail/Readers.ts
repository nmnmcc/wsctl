/** Who gets a message, and how they read. */
import { Array, Boolean, Effect, Option, Order, Predicate } from "effect";

import { mayHearOf } from "#domain/Access";
import type { AdminId, CustomerId, DispatchId, DomainId, QuoteId } from "#domain/Ids";
import { Recipient } from "#domain/Job";
import type { Language } from "#domain/Language";
import { kinds, letsIn, type Message, needsConsent, needsOfMail, purposeOf } from "#domain/Message";
import { grants, type Permission } from "#domain/Permission";
import { Person } from "#domain/Person";
import { nameOf } from "#domain/Registrant";
import { companyCountry, type Settings } from "#domain/Settings";
import type { Email } from "#domain/Text";
import type { StaffNotice } from "#domain/Vocabulary";
import { needsOfWaiting } from "#domain/Workbench";

import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import * as Dispatches from "../Dispatches.ts";
import { asked, customerOf, Office } from "../Operation.ts";
import type { Reads } from "../Wording.ts";
import {
  accountOf,
  contactOf,
  customerReads,
  mayKnow,
  nobody,
  ofContact,
  ofCustomer,
  ofOwner,
  ofUntold,
  ownerOf,
  type Reader,
  type Reading,
} from "./AccountReaders.ts";
import { isAboutOwn } from "./Matters.ts";
import type { Subject, Ticket } from "./Subjects.ts";

type User = typeof tables.users.$inferSelect;

/** Of somebody without an account it is not known where they are, so nothing takes them to be where the operator is. */
const readsAnywhere = (
  language: Language,
  { region = null, timeZone = null }: Partial<Pick<Reads, "region" | "timeZone">> = {},
): Reads => ({ language, region, timeZone });

/** People read for themselves in their own language, and live where the account does that they have or are a contact of. */
const userOf = ({ email, language, name }: User, account: Reading | undefined): Reader => ({
  address: email,
  name,
  reads: account === undefined ? readsAnywhere(language) : { ...customerReads(account), language },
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
    const { contacts, owned, ...user } = yield* asked(
      read.query.users.findFirst({
        where: { id },
        with: {
          owned: { orderBy: { id: "asc" }, limit: 1 },
          contacts: { orderBy: { id: "asc" }, limit: 1, with: { customer: true } },
        },
      }),
    );
    const accounts = [...owned, ...Array.map(contacts, ({ customer }) => customer)];
    return [userOf(user, accounts[0])];
  }),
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
  const reads: Reads = account === undefined ? readsAnywhere(language ?? settings.language) : customerReads(account);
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
  browser: Partial<Pick<Reads, "region" | "timeZone">> = {},
): ReadonlyArray<Reader> => [
  { address, name: null, reads: readsAnywhere(language, browser), customerId: null, getsIn: false },
];

/** Whoever follows the network without an account, and an address that is asked whether somebody there wants to. */
const ofFollower = Effect.fnUntraced(function* (address: Email, message: Message) {
  const { read } = yield* Database;
  const { language } =
    message._tag === "FollowerInvited"
      ? message
      : yield* asked(read.query.followers.findFirst({ where: { email: address } }));
  return ofStranger(address, language);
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
