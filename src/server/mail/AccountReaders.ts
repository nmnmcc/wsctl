/** Who of an account gets a message, and how they read. */
import { Array, Effect, Predicate, Schema } from "effect";

import { kindsOfAccount } from "#domain/Accounts";
import { isOver, mayRead } from "#domain/ContactRights";
import type { AdminId, ContactId, CustomerId, OrderId } from "#domain/Ids";
import { AccountMatter } from "#domain/Matter";
import { kinds, type Message, needsConsent, needsOfMail, purposeOf } from "#domain/Message";
import { includes } from "#domain/Permission";
import type { Email } from "#domain/Text";
import { AccountMailKind } from "#domain/Vocabulary";

import { Database } from "../database/Database.ts";
import type * as tables from "../database/schema/index.ts";
import { asked, type Customer, Office, present } from "../Operation.ts";
import * as Reach from "../Reach.ts";
import type { Reads } from "../Wording.ts";
import { matterOf } from "./Matters.ts";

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

type Contact = typeof tables.contacts.$inferSelect;

export type Reading = Pick<Customer, "address" | "language" | "timeZone">;

export const customerReads = ({ address, language, timeZone }: Reading): Reads => ({
  language,
  region: address?.country ?? null,
  timeZone,
});

export const ownerOf = (customer: Customer): Reader => ({
  address: customer.email,
  name: customer.name,
  reads: customerReads(customer),
  customerId: customer.id,
  isOwner: true,
  getsIn: true,
});

/** Contacts have a language of their own, and live where the customer does. */
export const contactOf = ({ customerId, email, language, name, rights }: Contact, customer: Reading): Reader => ({
  address: email,
  name,
  reads: { ...customerReads(customer), language },
  customerId,
  // What somebody may do for a while does not count here, as a mail stays with them.
  getsIn: rights !== null && includes(rights.permissions, "services.access"),
});

export const nobody: ReadonlyArray<Reader> = [];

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
export const accountOf = Effect.fnUntraced(function* (id: CustomerId) {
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
export const ofCustomer = Effect.fnUntraced(function* (id: CustomerId, message: Message) {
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

export const ofOwner = Effect.fnUntraced(function* (id: CustomerId) {
  const { read } = yield* Database;
  return [ownerOf(yield* present(yield* asked(read.query.customers.findFirst({ where: { id } }))))];
});

/** Those who read a message to a customer. */
export const ofAccount = (id: CustomerId, message: Message) =>
  message._tag === "InvoiceCreated" && message.confirmed !== undefined
    ? ofUntold(id, message, message.confirmed)
    : ofCustomer(id, message);

/** The addresses that such a message to a customer goes to. */
export const addressesOf = (id: CustomerId, message: Message) =>
  Effect.map(ofAccount(id, message), (readers) => Array.dedupe(Array.map(readers, ({ address }) => address)));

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

/** A contact who can still come into the account. */
export const ofContact = Effect.fnUntraced(function* (id: ContactId) {
  const { read } = yield* Database;
  const { customer, ...contact } = yield* asked(
    read.query.contacts.findFirst({
      where: { id, rights: { isNotNull: true }, customer: { status: { ne: "closed" } } },
      with: { customer: true },
    }),
  );
  return [contactOf(contact, customer)];
});
