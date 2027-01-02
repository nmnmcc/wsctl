/** What staff write to customers, and the log of everything that was sent. */
import { and, eq, inArray } from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, HashSet, Option, Schema, Struct } from "effect";
import { SecureRandom } from "effect/crypto";

import { sendsAfter } from "#domain/Drafts";
import { NotFound } from "#domain/Errors";
import { type CustomerFileId, type CustomerId, EmailLogId, MailId } from "#domain/Ids";
import { IssuedStatus } from "#domain/Invoices";
import type { Addressee } from "#domain/Job";
import type { Language } from "#domain/Language";
import type { TimelineFilter } from "#domain/Logs";
import {
  type Addressed,
  Audience,
  type Belongings,
  type Mailed,
  type MailAgain,
  type Mailing,
  type Meant,
  topicOf,
} from "#domain/Mailings";
import type { StaffMailEntry } from "#domain/MailLog";
import type { LogFilter } from "#domain/Matter";
import { Chosen, isOpen, kinds, purposeOf } from "#domain/Message";
import type { Subscription } from "#domain/News";
import { oneMore, pageOf } from "#domain/Page";
import { variablesOf } from "#domain/Templates";
import * as Translated from "#domain/Translated";
import { find } from "#domain/Translated";
import type { NewsChoice } from "#domain/Vocabulary";

import * as Accounts from "./Accounts.ts";
import type { StoredFile } from "./Attachments.ts";
import * as CustomerFiles from "./CustomerFiles.ts";
import { Database } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { given, searchable, since } from "./database/Search.ts";
import * as Following from "./Following.ts";
import * as Jobs from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import { inLog } from "./Logs.ts";
import { mayKnow } from "./mail/AccountReaders.ts";
import type { Enclosure } from "./mail/Enclosures.ts";
import { linesOf, type Past } from "./mail/Head.ts";
import { Mailer } from "./mail/Mailer.ts";
import { matterOf } from "./mail/Matters.ts";
import { subscriberOf } from "./mail/Subscribers.ts";
import { checkAll } from "./mail/Template.ts";
import * as Mergers from "./Mergers.ts";
import { admit, mayGet } from "./News.ts";
import { following } from "./Occasion.ts";
import { Account, asked, audit, Office, operation, present, withAccount } from "./Operation.ts";
import * as Postman from "./Postman.ts";
import * as Projects from "./Projects.ts";
import { ofName } from "./Reference.ts";
import * as Search from "./Search.ts";
import * as Senders from "./Senders.ts";
import * as Sight from "./Sight.ts";
import { ownTemplate } from "./Templates.ts";
import { languagesWritten } from "./Wording.ts";

const { customers, domains, emailLogs, invoices, orders, projects, services } = tables;

/** Whom something goes to that staff write. */
const readersOf = Effect.fnUntraced(function* ({ audience, kind }: Meant) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const isSeen = audience._tag === "Project" ? yield* Projects.isSeen : undefined;
  const isMeant = Audience.match(audience, {
    Customer: ({ id }) => eq(customers.id, id),
    Customers: ({ ids }) => inArray(customers.id, ids),
    Orders: ({ ids }) =>
      inArray(customers.id, read.select({ id: orders.customerId }).from(orders).where(inArray(orders.id, ids))),
    Service: ({ id }) =>
      inArray(customers.id, read.select({ id: services.customerId }).from(services).where(eq(services.id, id))),
    Domain: ({ id }) =>
      inArray(customers.id, read.select({ id: domains.customerId }).from(domains).where(eq(domains.id, id))),
    Invoice: ({ id }) =>
      inArray(
        customers.id,
        read
          .select({ id: invoices.customerId })
          .from(invoices)
          .where(and(eq(invoices.id, id), inArray(invoices.status, IssuedStatus.literals))),
      ),
    Project: ({ id }) =>
      inArray(
        customers.id,
        read
          .select({ id: projects.customerId })
          .from(projects)
          .where(and(eq(projects.id, id), isSeen)),
      ),
  });
  return yield* read
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(and(mayGet(kind, today), isMeant))
    .orderBy(customers.id);
});

/** So many are named to whoever is about to write to them. */
const named = 3;

/** Who would get what staff write. */
export const count = Effect.fn("Mails.count")(function* (meant: Meant) {
  const readers = yield* readersOf(meant);
  return { customers: readers.length, names: Array.map(Array.take(readers, named), ({ name }) => name) };
});

const isAbout = Schema.is(Chosen);

/** Makes sure that the people and the files chosen for a mail belong to its account. */
const belong = Effect.fnUntraced(function* (
  customerId: CustomerId,
  to: ReadonlyArray<Addressee>,
  files: ReadonlyArray<CustomerFileId>,
) {
  const { read } = yield* Database;
  const contactIds = Array.flatMap(to, (one) => (one._tag === "Contact" ? [one.id] : []));
  const contacts = Array.isReadonlyArrayEmpty(contactIds)
    ? []
    : yield* read.query.contacts.findMany({ columns: { id: true }, where: { id: { in: contactIds }, customerId } });
  const found = Array.isReadonlyArrayEmpty(files)
    ? []
    : yield* read.query.customerFiles.findMany({
        columns: { id: true },
        where: { id: { in: [...files] }, customerId },
      });
  yield* contacts.length < contactIds.length || found.length < files.length ? new NotFound() : Effect.void;
});

/** Sends what staff have written to one customer, unless they take it back in time. */
const sendLater = Effect.fnUntraced(function* (
  customerId: CustomerId,
  { files: chosen = [], to, ...about }: Extract<Audience, Chosen>,
  written: Omit<Mailing, "audience">,
  added: ReadonlyArray<StoredFile>,
) {
  const { now } = yield* Office;
  const random = yield* SecureRandom.SecureRandom;
  const id = MailId.make(yield* random.uuidV7());
  yield* belong(customerId, to ?? [], chosen);
  const enclosed = yield* withAccount(customerId)(Effect.forEach(added, (file) => CustomerFiles.enclose(file, id)));
  yield* Jobs.mailLater(
    id,
    to === undefined ? { _tag: "Customer", id: customerId } : { _tag: "Chosen", customerId, to },
    { _tag: "Custom", about, ...written, files: [...chosen, ...enclosed] },
    sendsAfter,
  );
  return { id, sendsAt: DateTime.addDuration(now, sendsAfter) };
});

/** What the log calls a mail that staff have written. */
const subjectIn = Effect.fnUntraced(function* (draft: Mailing["draft"]) {
  const { settings } = yield* Office;
  return find(draft, [settings.language])?.text.subject ?? "";
});

/** What it is about besides the customer. */
const matterIn = (about: Chosen) => (about._tag === "Customer" ? null : about);

/** Sends what staff have written to everyone whom it is for. Answers how many that are. */
export const send = Effect.fn("Mails.send")(function* (mailing: Mailing, added: ReadonlyArray<StoredFile> = []) {
  const { audience, ...written } = mailing;
  const topic = topicOf(audience._tag);
  yield* checkAll(written.draft, variablesOf(topic));
  if (written.templateId !== null) yield* ownTemplate(written.templateId, topic);
  if (written.sender !== undefined) yield* Senders.check(written.sender);
  const meant = yield* readersOf(mailing);
  const admitted = yield* admit(Array.map(meant, Struct.get("id")), mailing.kind);
  const readers = Array.filter(meant, ({ id }) => HashSet.has(admitted, id));
  const one = isAbout(audience) ? audience : undefined;
  if (one === undefined && Array.isReadonlyArrayNonEmpty(added)) return yield* refuse("files_for_one_customer");
  if (!Array.isArrayNonEmpty(readers)) return { customers: 0, waiting: null } satisfies Mailed;
  const [{ id: first }] = readers;
  const waiting = one === undefined ? null : yield* sendLater(first, one, written, added);
  if (one === undefined) {
    yield* Effect.forEach(
      readers,
      ({ id }) => Jobs.mailCustomer(id, { _tag: "Custom", about: { _tag: "Customer", id }, ...written }),
      { discard: true },
    );
  }
  yield* audit(
    {
      _tag: "MessageSent",
      subject: yield* subjectIn(written.draft),
      purpose: topic,
      matter: one === undefined ? null : matterIn(one),
      customers: readers.length,
    },
    one === undefined ? null : first,
  );
  return { customers: readers.length, waiting } satisfies Mailed;
});

/** Takes back a mail to one customer that has not gone out yet, and its files with it. */
export const takeBack = Effect.fn("Mails.takeBack")(function* (id: MailId) {
  const job = Option.getOrUndefined(yield* Jobs.recallMail(id));
  if (job?._tag !== "Mail" || job.message._tag !== "Custom") return yield* refuse("mail_gone_out");
  const { about, draft } = job.message;
  const { recipient } = job;
  if (!isAbout(about) || !(recipient._tag === "Customer" || recipient._tag === "Chosen")) {
    return yield* new NotFound();
  }
  const customerId = recipient._tag === "Customer" ? recipient.id : recipient.customerId;
  yield* withAccount(customerId)(CustomerFiles.removeWith(id));
  const told = { subject: yield* subjectIn(draft), purpose: about._tag, matter: matterIn(about) };
  return yield* audit({ _tag: "MessageTakenBack", ...told }, customerId);
});

/** Whose account something belongs to that a mail is about. */
export const accountOf = Effect.fnUntraced(function* (about: Chosen) {
  const [reader] = yield* readersOf({ audience: about, kind: "notice" });
  return reader === undefined ? yield* new NotFound() : reader.id;
});

const words = {
  language: true,
  body: true,
  html: true,
  content: true,
  head: true,
  matter: true,
  returnedAt: true,
} as const;

type Kept = Pick<
  typeof emailLogs.$inferSelect,
  "body" | "createdAt" | "head" | "html" | "language" | "recipient" | "sentAt" | "subject"
>;

/** A mail of the log as the letter that it was, with those of its files that are there. */
const pastOf = (
  { body, createdAt, head, html, language, recipient, sentAt, subject }: Kept,
  enclosures: ReadonlyArray<Enclosure>,
): Past => ({
  at: sentAt ?? createdAt,
  letter: {
    ...Struct.omit(head, ["files"]),
    recipient,
    subject,
    text: body,
    html,
    preview: "",
    language,
    unsubscribe: null,
    enclosures,
  },
});

/** The languages in which staff may send it once more. */
const languagesOf = (
  { content }: Pick<typeof emailLogs.$inferSelect, "content">,
  here: ReadonlyArray<Language>,
): ReadonlyArray<Language> =>
  content === null ? [] : content._tag === "Custom" ? Translated.languagesOf(content.draft) : here;
const staffEntry = {
  returned: true,
  id: true,
  mailId: true,
  recipient: true,
  subject: true,
  createdAt: true,
  message: true,
  sentAt: true,
  error: true,
} as const;
const ofCustomer = { customer: ofName } as const;

/** All mails, or those about one customer, also if they could not be sent. */
export const log = Effect.fn("Mails.log")(function* (
  filter: LogFilter & Pick<TimelineFilter, "before" | "limit" | "mailAccountId" | "only">,
  customerId?: CustomerId,
) {
  const { read } = yield* Database;
  const { before, mailAccountId, only } = filter;
  const isMeant = yield* inLog(filter);
  const isTheirs = yield* Sight.ofMails;
  const found: ReadonlyArray<StaffMailEntry> = yield* read.query.emailLogs.findMany({
    columns: staffEntry,
    with: ofCustomer,
    where: {
      id: since(EmailLogId, before),
      customerId: given(customerId),
      accountId: given(mailAccountId),
      ...(only === undefined ? {} : { OR: [{ error: { isNotNull: true } }, { returned: { isNotNull: true } }] }),
      RAW: (kept) => given(and(isMeant(kept, searchable.mail(kept)), isTheirs(kept))),
    },
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  return pageOf(found, filter);
});

/** One mail as the log keeps it, for those who may read it: any, or one about a customer. */
const entryOf = Effect.fnUntraced(function* (id: EmailLogId, customerId?: CustomerId) {
  const { read } = yield* Database;
  const isTheirs = yield* Sight.ofMails;
  return yield* asked(
    read.query.emailLogs.findFirst({
      columns: { ...staffEntry, ...words, occasion: true },
      with: {
        ...ofCustomer,
        template: { columns: { id: true, name: true } },
        account: { columns: { id: true, address: true } },
      },
      where: { id, customerId: given(customerId), RAW: (kept) => given(isTheirs(kept)) },
    }),
  );
});

/** What staff read of a mail, and what led to it. */
export const logged = Effect.fn("Mails.logged")(function* (id: EmailLogId, customerId?: CustomerId) {
  const { content, head, matter, occasion, template, ...found } = yield* entryOf(id, customerId);
  const hits = yield* Search.shownAll(Array.fromNullishOr(matter));
  const { settings } = yield* Office;
  return {
    occasion,
    entry: {
      ...found,
      languages: languagesOf({ content }, yield* languagesWritten(settings)),
      headers: linesOf(pastOf({ ...found, head }, [])),
      files: head.files,
      template: template === null || template.name === null ? null : { id: template.id, name: template.name },
      about: matter === null ? null : Option.getOrNull(HashMap.get(hits, matter.id)),
    },
  };
});

/** The same without what led to it. */
export const mail = Effect.fn("Mails.mail")((id: EmailLogId, customerId?: CustomerId) =>
  Effect.map(logged(id, customerId), ({ entry }) => entry),
);

/** The files that went with a mail of the log, as far as they are there yet. */
const enclosedIn = ({ content, customer, head, language }: Effect.Success<ReturnType<typeof entryOf>>) =>
  content === null || customer === null || Array.isReadonlyArrayEmpty(head.files)
    ? Effect.succeed([])
    : Effect.map(
        Postman.filesOf({
          recipient: { _tag: "Again", customerId: customer.id, to: { _tag: "Owner" }, language },
          message: content,
        }),
        Array.filter(({ name }) => Array.some(head.files, (file) => file.name === name)),
      );

/** A mail of the log with its files, as mail programs open it. */
export const file = Effect.fn("Mails.file")(function* (id: EmailLogId) {
  const mailer = yield* Mailer;
  const found = yield* entryOf(id);
  return {
    name: `${found.subject}.eml`,
    type: "message/rfc822",
    content: yield* mailer.file(pastOf(found, yield* enclosedIn(found))),
  } satisfies Enclosure;
});

/** One of these files. */
export const fileIn = Effect.fn("Mails.fileIn")(function* (id: EmailLogId, name: string) {
  const files = yield* enclosedIn(yield* entryOf(id));
  return yield* asked(Effect.succeed(Option.getOrUndefined(Array.findFirst(files, (one) => one.name === name))));
});

/** Whom of an account a mail about something can go to, and what of it can go along. */
export const belongings = Effect.fn("Mails.belongings")(function* (about: Chosen) {
  const { read } = yield* Database;
  const { contacts, ...stored } = yield* asked(
    read.query.customers.findFirst({
      where: { id: yield* accountOf(about) },
      with: { contacts: { orderBy: { id: "asc" } } },
    }),
  );
  const customer = yield* present(stored);
  const kind = kinds[about._tag];
  const message = { _tag: "Custom", about, draft: {}, templateId: null, kind: "notice" } as const;
  const others = yield* Effect.forEach(contacts, (contact) =>
    Effect.map(mayKnow(contact, message), (isKnown): Addressed => ({
      addressee: { _tag: "Contact", id: contact.id },
      name: contact.name,
      email: contact.email,
      language: contact.language,
      isUsual: Array.contains(contact.copies, kind),
      mayKnow: isKnown,
    })),
  );
  return {
    customerId: customer.id,
    people: [
      {
        addressee: { _tag: "Owner" },
        ...Struct.pick(customer, ["name", "email", "language"]),
        isUsual: true,
        mayKnow: true,
      },
      ...others,
    ],
    files: yield* CustomerFiles.list(customer.id),
  } satisfies Belongings;
});

/** A mail of the log as it would go out now, and what led to the one that went out. */
const repeated = Effect.fnUntraced(function* (customerId: CustomerId, id: EmailLogId, { language, to }: MailAgain) {
  const { content, occasion } = yield* entryOf(id, customerId);
  if (content === null || !isOpen(content)) return yield* refuse("mail_for_one_person");
  const next = { recipient: { _tag: "Again", customerId, to, language }, message: content } as const;
  const preview = yield* Postman.preview(next);
  if (Option.isNone(preview)) return yield* refuse("mail_without_reader");
  return { ...next, occasion, preview: preview.value };
});

/** What somebody would read if a mail of the log went to them now. */
export const previewAgain = Effect.fn("Mails.previewAgain")(
  (customerId: CustomerId, id: EmailLogId, again: MailAgain) =>
    Effect.map(repeated(customerId, id, again), Struct.get("preview")),
);

/**
 * Sends a mail of the log once more, to anybody of the account who may read what it tells. What led to the first one has
 * led to this one too.
 */
export const again = Effect.fn("Mails.again")(function* (customerId: CustomerId, id: EmailLogId, input: MailAgain) {
  const { message, occasion, preview, recipient } = yield* repeated(customerId, id, input);
  yield* withAccount(customerId)(
    Effect.gen(function* () {
      yield* Jobs.mail(recipient, message);
      const [purpose, matter] = [purposeOf(message), yield* matterOf(message)];
      yield* audit({ _tag: "MessageSent", subject: preview.subject, purpose, matter, customers: 1 }, customerId);
    }),
  ).pipe(following(occasion));
});

/** Whom the link of a mail was made for. It follows an account that has become part of another one since. */
const holderOf = Effect.fnUntraced(function* (token: string) {
  const subscriber = Option.getOrNull(yield* subscriberOf(token));
  return subscriber?._tag === "Customer"
    ? { ...subscriber, id: yield* Mergers.remainingOf(subscriber.id) }
    : subscriber;
});
const readerOf = Effect.fnUntraced(function* (token: string) {
  return (yield* holderOf(token)) ?? (yield* refuse("link_expired"));
});

/** Ends the mails to which the link belongs that somebody has from one of them. */
export const unsubscribe = Effect.fn("Mails.unsubscribe")(function* (token: string) {
  return yield* operation(
    Effect.flatMap(readerOf(token), (reader) =>
      reader._tag === "Follower" ? Following.leave(reader.email) : withAccount(reader.id)(Accounts.chooseNews("none")),
    ),
  );
});

/** What somebody gets at the address to which the mail with their link went, if there is still such a reader. */
export const subscription = Effect.fn("Mails.subscription")(function* (token: string) {
  const { read } = yield* Database;
  const subscriber = yield* holderOf(token);
  if (subscriber === null) return null;
  const { email } = subscriber;
  if (subscriber._tag === "Follower") {
    return { _tag: "Network", email, isFollowed: yield* Following.isFollower(email) } satisfies Subscription;
  }
  const found = yield* read.query.customers.findFirst({ where: { id: subscriber.id }, columns: { marketing: true } });
  return found === undefined ? null : ({ _tag: "News", email, choice: found.marketing } satisfies Subscription);
});

/**
 * Chooses how many mails with news go to an account, with the link from one of them. Whoever reads an address that the
 * account has no more can end them, and nothing else.
 */
export const chooseNews = Effect.fn("Mails.chooseNews")(function* (token: string, choice: NewsChoice) {
  return yield* operation(
    Effect.gen(function* () {
      const reader = yield* readerOf(token);
      if (reader._tag === "Follower") return yield* new NotFound();
      return yield* withAccount(reader.id)(
        Effect.gen(function* () {
          const { customer } = yield* Account;
          if (choice !== "none" && customer.email !== reader.email) return yield* refuse("link_expired");
          return yield* Accounts.chooseNews(choice);
        }),
      );
    }),
  );
});
