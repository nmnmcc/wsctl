/**
 * Writes the messages of wsctl in the language of whoever gets them, and sends
 * them. Everyone gets a mail of their own, and the log says at once who has
 * got theirs. If the mail server does not take all of them, only the others
 * are sent when the job is done again.
 */
import { eq } from "drizzle-orm";
import { Array, Context, DateTime, Effect, Layer, Option, pipe, Predicate, Result, Struct } from "effect";
import type { SecureRandom } from "effect/crypto";

import type { Refused } from "#domain/Errors";
import type { CustomerId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { Language } from "#domain/Language";
import type { MailPreview } from "#domain/Mailings";
import type { MailHead } from "#domain/MailLog";
import type { AccountMatter } from "#domain/Matter";
import {
  canWait,
  type Drafts,
  isAnswerable,
  isOpen,
  kinds,
  type Message,
  needsConsent,
  purposeOf,
} from "#domain/Message";
import type { Settings } from "#domain/Settings";
import { type Delivery, usualDelivery } from "#domain/Templates";
import type { Email } from "#domain/Text";
import { find, type Found } from "#domain/Translated";
import { mayRead } from "#domain/Vocabulary";

import { enclosed } from "./Attachments.ts";
import * as Clearances from "./Clearances.ts";
import * as CustomFields from "./CustomFields.ts";
import { atOnce, Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Digests from "./Digests.ts";
import * as JobStore from "./JobStore.ts";
import { exclusively } from "./Lease.ts";
import type { Reader } from "./mail/AccountReaders.ts";
import { type Enclosure, Enclosures, nothing } from "./mail/Enclosures.ts";
import { concealed, type Facts, isAddress } from "./mail/Facts.ts";
import { usualPages } from "./mail/Foot.ts";
import { compose } from "./mail/Letter.ts";
import { type Letter, Mailer } from "./mail/Mailer.ts";
import { matterOf } from "./mail/Matters.ts";
import * as Notices from "./mail/Notices.ts";
import { readByPeople, readersOf } from "./mail/Readers.ts";
import * as Returns from "./mail/Returns.ts";
import { type Subject, subjectOf, type Template } from "./mail/Subjects.ts";
import { tokenOf } from "./mail/Subscribers.ts";
import { inUse } from "./mail/Template.ts";
import * as MailSending from "./MailSending.ts";
import type { Http } from "./modules/Http.ts";
import { ModuleError } from "./modules/ModuleError.ts";
import { Occasion } from "./Occasion.ts";
import { asked, first, type Herald, type Inquirer, inquiry, Office, operation } from "./Operation.ts";
import type { BroughtReports } from "./plugins/Loader.ts";
import type { Registry } from "./plugins/Registry.ts";
import type { Vault } from "./security/Vault.ts";
import { followingPage, Site, unsubscribeCall, unsubscribePage, Within } from "./Site.ts";
import type { Storage } from "./stores/Storage.ts";
import type { Tallies } from "./Tallies.ts";
import * as Themes from "./Themes.ts";
import { catalogFor, type Wording, wordingFor } from "./Wording.ts";

/** A message and who is to get it. */
export type Mail = Pick<Extract<Job, { readonly _tag: "Mail" }>, "id" | "message" | "recipient">;
/** The same before anybody has ordered it. */
type Draft = Omit<Mail, "id">;

/** Who can end the mails to which a message belongs without signing in. */
const subscriberOf = ({ message, recipient }: Draft, { address, customerId }: Reader) => {
  if (message._tag === "Custom" && needsConsent(message.kind) && customerId !== null) {
    return { _tag: "Customer", id: customerId, email: address } as const;
  }
  return recipient._tag === "Follower" && message._tag !== "FollowerInvited" ? recipient : null;
};

/**
 * The pages below a mail, and where the programs of people end mails of a kind that nobody has to get. People do that
 * on one of the pages.
 */
const footOf = Effect.fnUntraced(function* (mail: Draft, reader: Reader) {
  const isCustomer = reader.customerId !== null;
  const usual = yield* usualPages({ isCustomer, isOwner: reader.isOwner ?? false });
  const subscriber = subscriberOf(mail, reader);
  if (subscriber !== null) {
    const token = yield* tokenOf(subscriber);
    const ending = { what: "unsubscribe", page: yield* unsubscribePage(token) } as const;
    return { pages: [ending, ...usual], unsubscribe: yield* unsubscribeCall(token) };
  }
  const { settings } = yield* Office;
  const chooses =
    kinds[purposeOf(mail.message)] === "network" && isCustomer && mayRead(settings.networkReaders, isCustomer);
  return {
    pages: chooses ? [{ what: "following", page: yield* followingPage } as const, ...usual] : usual,
    unsubscribe: null,
  };
});

/** The words for a reader. Those of an own template may not be there in their language. */
const draftFor = Effect.fnUntraced(function* ({ mail, subject, template }: Written, { reads }: Reader) {
  const { settings } = yield* Office;
  const { message } = mail;
  const { language } = reads;
  if (subject.template !== undefined) {
    const found = find(template.drafts, [language, ...Array.fromNullishOr(template.substitute), settings.language]);
    if (Predicate.isNotUndefined(found)) return found;
  }
  return message._tag === "Custom"
    ? yield* Effect.die("A message without words.")
    : ({
        language,
        text: inUse(message._tag, template.drafts, yield* catalogFor(language, settings.language)),
      } satisfies Found<unknown>);
});

/** Whether an answer by mail can get into the ticket. It goes to the address of the department. */
const reachesTicket = ({ message }: Draft, { ticket }: Subject): boolean =>
  ticket !== undefined && ticket.department.email !== null && isAnswerable(purposeOf(message));

/**
 * The ID of a mail, and the conversation that it belongs to. An answer of
 * staff is known by the ID, which is among the references as well: some mail
 * servers give a mail an ID of their own.
 */
const namesOf = Effect.fnUntraced(function* ({ mail, subject }: Work, address: Email, isCopy: boolean) {
  const { id, message } = mail;
  const { ticket } = subject;
  const usual = Returns.idOf(id, address);
  if (ticket === undefined) return { id: usual, references: [] };
  const thread = Notices.threadOf(ticket.id);
  if (isCopy || kinds[purposeOf(message)] !== "staff" || !reachesTicket(mail, subject)) {
    return { id: usual, references: [thread] };
  }
  const own = yield* Notices.idOf(ticket.id, id, address);
  return { id: own, references: [thread, `answer.${own}`] };
});

/**
 * The way that all mails take. It may be closed for now. This
 * is not about the mail, which goes once somebody has opened it again.
 */
const closed = (detail: string) => Effect.succeed(Result.fail(new ModuleError({ reason: "Unreachable", detail })));
const way = Effect.gen(function* () {
  const sending = yield* MailSending.sending;
  const route = yield* MailSending.routeOf(sending).pipe(
    Effect.map(Result.succeed),
    Effect.catchTags({
      ModuleError: ({ detail }) => closed(detail),
      Refused: () => closed("The consent for the mail account is being renewed."),
      NotFound: () => closed("The mail account has been removed."),
    }),
  );
  return { accountId: sending._tag === "Account" ? sending.account.id : null, route, from: yield* MailSending.sender };
});
type Way = Effect.Success<typeof way>;

/** What the log keeps of what stands above a letter, and of its files. What is for its reader alone is not among it. */
const headOf = ({ copies, enclosures, from, id, references, replyTo, to }: Letter, usual: Email | null): MailHead => ({
  from: { name: from.name, address: from.address ?? usual },
  to: Struct.pick(to, ["name", "address"]),
  copies,
  replyTo,
  id,
  references,
  files: Array.map(enclosures, ({ content, name }) => ({ name, size: content.byteLength })),
});

/** From what the mails about one message are written. */
interface Written {
  readonly mail: Draft;
  readonly subject: Subject;
  readonly template: Template;
}

/** What all mails about one message have in common. */
interface Work extends Written {
  readonly mail: Mail;
  /** Who gets a copy, and may be seen to get it. */
  readonly copies: ReadonlyArray<Email>;
  readonly enclosuresFor: (reader: Reader) => ReadonlyArray<Enclosure>;
  readonly matter: AccountMatter | null;
  readonly way: Way;
}

const senderOf = (
  { mail: { message }, subject: { speaker }, template }: Pick<Written, "mail" | "subject" | "template">,
  { companyName, staffSender }: Settings,
  { mail: { sender } }: Wording["messages"],
) => {
  const { senderAddress, senderName }: Delivery = template.delivery;
  const usual = kinds[purposeOf(message)] === "staff" && staffSender !== "" ? staffSender : companyName;
  return {
    name: senderName ?? (speaker === undefined ? usual : sender(speaker, companyName)),
    address: senderAddress,
  };
};

/**
 * Where the log keeps a mail: at the account, the ticket or the project that it is about. Any of them can go while the
 * mail server takes the mail, and a ticket can become part of another one. Once it is found, it stays until the log has
 * the mail. Nothing if it is gone, as everything that the log had of it is gone too.
 */
const placeOf = Effect.fnUntraced(function* (
  customerId: CustomerId | null,
  { matter, subject: { ticket } }: Pick<Work, "matter" | "subject">,
) {
  const writer = yield* Writer;
  const { customers, projects, ticketAliases, ticketReplies, tickets } = tables;
  const none = { projectId: null, ticketId: null, replyId: null };
  if (customerId !== null) {
    const isTheirs = eq(customers.id, customerId);
    yield* asked(first(writer.select({ id: customers.id }).from(customers).where(isTheirs).for("key share")));
  }
  if (matter?._tag === "Project") {
    const { id: projectId } = yield* asked(
      first(writer.select({ id: projects.id }).from(projects).where(eq(projects.id, matter.id)).for("key share")),
    );
    return { ...none, projectId };
  }
  if (ticket === undefined) return none;
  const { id, replyId } = ticket;
  if (replyId !== null) {
    const { ticketId } = yield* asked(
      first(
        writer
          .select({ ticketId: ticketReplies.ticketId })
          .from(ticketReplies)
          .where(eq(ticketReplies.id, replyId))
          .for("share"),
      ),
    );
    return { ...none, ticketId, replyId };
  }
  const own = yield* first(
    writer.select({ ticketId: tickets.id }).from(tickets).where(eq(tickets.id, id)).for("share"),
  );
  const { ticketId } =
    own ??
    (yield* asked(
      first(writer.select({ ticketId: ticketAliases.ticketId }).from(ticketAliases).where(eq(ticketAliases.id, id))),
    ));
  return { ...none, ticketId };
});

/** For whom a mail is written: for its reader, for somebody else who gets a copy, or for staff who only look at it. */
type Whose = "copy" | "look" | "reader";

/** What somebody gets to read. Whoever is not the reader does not learn what only that one may know or do. */
const written = Effect.fnUntraced(function* (work: Written, reader: Reader, whose: Whose) {
  const { settings } = yield* Office;
  const { url } = yield* Site;
  const { mail, subject } = work;
  const { language, text: draft } = yield* draftFor(work, reader);
  const wording = yield* wordingFor({ ...reader.reads, language }, settings);
  // A link to end some mails is for the reader alone.
  const { pages, unsubscribe } =
    whose === "reader"
      ? yield* footOf(mail, reader)
      : { pages: whose === "look" ? yield* usualPages({ isCustomer: true, isOwner: true }) : [], unsubscribe: null };
  const fields =
    reader.customerId === null
      ? {}
      : yield* CustomFields.textsOf({ _tag: "Customer", customerId: reader.customerId }, "customer");
  const facts: Facts = { ...subject.facts(wording, reader), fields };
  const composed = compose(
    {
      purpose: purposeOf(mail.message),
      action: subject.action,
      draft,
      facts: whose === "reader" ? facts : concealed(facts),
      reader: reader.name,
      ticket: subject.ticket?.number,
      isAnswerable: whose !== "copy" && reachesTicket(mail, subject),
      foot: pages,
    },
    wording,
    settings,
    url,
    yield* Themes.groundsOf(settings),
  );
  return { ...composed, language, messages: wording.messages, unsubscribe };
});

/**
 * Writes the mail of one reader and sends it, or a copy of it to somebody
 * else. The log has the mail before anything else can happen.
 */
const sendTo = Effect.fn("Postman.sendTo")(function* (work: Work, reader: Reader, address: Email) {
  const { transaction } = yield* Database;
  const { settings } = yield* Office;
  const mailer = yield* Mailer;
  const { copies, enclosuresFor, mail, matter, subject, template, way: taken } = work;
  const { id, message, recipient } = mail;
  const { ticket } = subject;
  const { delivery } = template;
  const isCopy = address !== reader.address;
  const { facts, language, messages, record, rendition, unsubscribe } = yield* written(
    work,
    reader,
    isCopy ? "copy" : "reader",
  );
  // What a copy says others read at once.
  if (reader.gatheredFor !== undefined && !isCopy && canWait(message._tag)) {
    const { link } = facts;
    yield* transaction(
      Digests.keep({
        adminId: reader.gatheredFor,
        mailId: id,
        subject: record.subject,
        link: Predicate.isString(link) && isAddress(link) ? link : null,
        names: yield* JobStore.namesOf({ _tag: "Mail", id, recipient, message }),
      }),
    );
    return Result.void;
  }
  const letter: Letter = {
    ...rendition,
    ...(yield* namesOf(work, address, isCopy)),
    from: senderOf(work, settings, messages),
    to: reader,
    copies,
    recipient: address,
    replyTo: ticket?.department.email ?? delivery.senderAddress ?? settings.companyEmail,
    language,
    unsubscribe,
    enclosures: enclosuresFor(reader),
  };
  const isHeldBack = !settings.sendMails;
  const result = isHeldBack
    ? Result.void
    : yield* Effect.result(Effect.flatMap(Effect.fromResult(taken.route), (route) => mailer.send(route, letter)));
  const outcome = {
    sentAt: isHeldBack || Result.isFailure(result) ? null : yield* DateTime.now,
    error: Result.isFailure(result) ? result.failure.detail : null,
  };
  const customerId = "customerId" in recipient ? recipient.customerId : reader.customerId;
  const { accountId, from } = taken;
  const entry = {
    accountId,
    language,
    subject: record.subject,
    body: record.text,
    html: record.html,
    head: headOf(letter, from),
    ...outcome,
  };
  const names = yield* JobStore.namesOf({ _tag: "Mail", id, recipient, message });
  const occasion = yield* Occasion;
  yield* transaction(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const place = yield* placeOf(customerId, work);
      yield* writer
        .insert(tables.emailLogs)
        .values({
          ...entry,
          ...place,
          customerId,
          isOwn: !isCopy && customerId !== null && reader.customerId === customerId,
          mailId: id,
          matter,
          message: message._tag,
          templateId: subject.template?.id ?? null,
          content: customerId === null ? null : keptOf(message, language),
          kind: kinds[purposeOf(message)],
          names,
          recipient: address,
          occasion,
        })
        .onConflictDoUpdate({ target: [tables.emailLogs.mailId, tables.emailLogs.recipient], set: entry });
    }),
  ).pipe(Effect.catchTag("NotFound", () => Effect.void));
  return Result.mapError(result, ({ reason, detail }) => ({ reason, detail: `${address}: ${detail}` }));
}, Effect.uninterruptible);

/** What the log keeps of a message, from which it is written again. Of what staff have written, that is what they said here. */
const keptOf = (message: Message, language: Language) =>
  !isOpen(message)
    ? null
    : message._tag === "Custom"
      ? { ...message, draft: Struct.pick(message.draft, [language]) }
      : message;

/** Who gets a copy besides the readers. In a mailbox that wsctl empties, a copy would become a ticket. */
const copiesFor = Effect.fnUntraced(function* (wanted: ReadonlyArray<Email>, readers: ReadonlyArray<Reader>) {
  const others = Array.filter(
    Array.dedupe(wanted),
    (address) => !Array.some(readers, (one) => one.address === address),
  );
  return Array.filter(yield* Effect.forEach(others, readByPeople), Predicate.isNotNull);
});

const unchanged: Template = { delivery: usualDelivery, drafts: {}, files: [] };

/** From what the mails about a message are written, and for whom. There are none if the operator does without them. */
const begun = Effect.fnUntraced(function* <Meant extends Draft>(mail: Meant) {
  const { message, recipient } = mail;
  const { read } = yield* Database;
  const changed =
    message._tag === "Custom"
      ? undefined
      : yield* read.query.mailTemplates.findFirst({ where: { message: message._tag }, with: { files: true } });
  if (changed?.disabled === true) return Option.none();
  const account = "customerId" in recipient ? recipient.customerId : null;
  const subject: Subject = yield* Effect.provideService(subjectOf(message), Within, account);
  const template: Template = subject.template ?? changed ?? unchanged;
  return Option.some({ mail, subject, template, readers: yield* readersOf(recipient, message, subject) });
});

/** Whether anybody would get a message if it was sent now. What is gone, or is not so any more, tells nobody anything. */
export const wouldReach = Effect.fn("Postman.wouldReach")((mail: Draft) =>
  Effect.map(
    begun(mail),
    Option.exists(({ readers }) => Array.isReadonlyArrayNonEmpty(readers)),
  ).pipe(Effect.catchTag("NotFound", () => Effect.succeed(false))),
);

/** What the files say that go along with a message. An invoice is for those who get the mails about invoices. */
const enclosuresOf = Effect.fnUntraced(function* (
  { message, recipient }: Draft,
  subject: Subject,
  { files }: Template,
) {
  const read = yield* Enclosures;
  const { enclosures = [], files: kept = [], invoiceId } = subject;
  const all = { enclosures, own: yield* read(message), files: [...kept, ...files] };
  if (invoiceId === undefined) return { ...all, invoice: nothing, payers: [] };
  const aboutInvoice = { _tag: "InvoiceCreated", invoiceId } as const;
  const invoice = yield* read(aboutInvoice);
  const payers = Array.map(yield* readersOf(recipient, aboutInvoice, subject), Struct.get("address"));
  return { ...all, invoice, payers };
});

/** Makes the files from what was read: those for everybody, and those for whoever may have the invoice as well. */
const madeFrom = Effect.fnUntraced(function* ({
  enclosures,
  files,
  invoice,
  own,
  payers,
}: Effect.Success<ReturnType<typeof enclosuresOf>>) {
  const all = [...enclosures, ...(yield* own.make), ...Array.getSomes(yield* Effect.forEach(files, enclosed))];
  return { all, withInvoice: [...(yield* invoice.make), ...all], payers };
});
const filesFor =
  ({ all, payers, withInvoice }: Effect.Success<ReturnType<typeof madeFrom>>) =>
  ({ address }: Reader) =>
    Array.contains(payers, address) ? withInvoice : all;

/**
 * All that the mails about a message say, and their files with them, as it is at one moment: no mail says half of what
 * somebody changes just then, or something else than its file. Reports ask while they are read, and no other file says
 * the same as they do.
 */
const gathered = <Meant extends Draft>(mail: Meant) => {
  const reading = Effect.gen(function* () {
    const found = yield* begun(mail);
    if (Option.isNone(found)) return Option.none();
    const { subject, template } = found.value;
    return Option.some({ ...found.value, files: yield* enclosuresOf(mail, subject, template) });
  });
  return mail.message._tag === "StaffReports" ? reading : atOnce(reading);
};

/** What the first who gets a message would read if it was sent now, without what is secret in it. */
export const preview = Effect.fn("Postman.preview")(function* (mail: Draft) {
  const found = yield* gathered(mail);
  if (Option.isNone(found)) return Option.none();
  const { files, readers, ...work } = found.value;
  const [reader] = readers;
  if (reader === undefined) return Option.none();
  const { language, record } = yield* written(work, reader, "reader");
  const made = yield* madeFrom(files);
  return Option.some<MailPreview>({
    recipient: reader.address,
    language,
    subject: record.subject,
    body: record.text,
    files: Array.map(filesFor(made)(reader), ({ name }) => name),
  });
});

/** All files that go with a message, made of what they are made of now. */
export const filesOf = Effect.fn("Postman.filesOf")(function* (mail: Draft) {
  const found = yield* gathered(mail);
  return Option.isNone(found) ? [] : (yield* madeFrom(found.value.files)).withInvoice;
});

/** What the first who gets a message would read if it was said in other words, without what is secret in it. */
export const inOtherWords = Effect.fn("Postman.inOtherWords")(function* (mail: Draft, drafts: Drafts) {
  const { message, recipient } = mail;
  const account = "customerId" in recipient ? recipient.customerId : null;
  const subject: Subject = yield* Effect.provideService(subjectOf(message), Within, account);
  const template: Template = { ...unchanged, drafts };
  const [reader] = yield* readersOf(recipient, message, subject);
  return reader === undefined
    ? Option.none()
    : Option.some(yield* written({ mail, subject: { ...subject, template }, template }, reader, "look"));
});

/**
 * What a mail says, unless a national system for invoices is still to take a document that it brings: then it is kept,
 * and goes with what that system wants on the document.
 */
const free = Effect.fnUntraced(function* (mail: Mail) {
  const found = yield* gathered(mail);
  const awaited = Option.match(found, {
    onNone: () => [],
    onSome: ({ files: { invoice, own } }) => [...own.awaits, ...invoice.awaits],
  });
  if (!Array.isReadonlyArrayNonEmpty(awaited)) return found;
  return (yield* operation(Clearances.hold(awaited, { _tag: "Mail", ...mail })))
    ? Option.none()
    : yield* gathered(mail);
});

const deliver = Effect.fn("Postman.deliver")(function* (mail: Mail) {
  const { id, message } = mail;
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const found = yield* free(mail);
  if (Option.isNone(found)) return undefined;
  const { files, readers, ...common } = found.value;
  const { delivery } = common.template;
  const copies = yield* copiesFor(delivery.copies, readers);
  const blind = yield* copiesFor([...delivery.blindCopies, ...Array.fromNullishOr(settings.copyOfAll)], readers);
  const done = yield* read.query.emailLogs.findMany({
    columns: { recipient: true },
    where: { mailId: id, error: { isNull: true } },
  });
  const work: Work = {
    ...common,
    copies,
    matter: yield* matterOf(message),
    enclosuresFor: filesFor(yield* madeFrom(files)),
    way: yield* way,
  };
  const all = [
    ...Array.map(readers, (reader) => ({ reader, address: reader.address })),
    // Everybody reads the same. What the first of them got stands for all.
    ...Array.flatMap(Array.take(readers, 1), (reader) =>
      Array.map(Array.union(copies, blind), (address) => ({ reader, address })),
    ),
  ];
  const results = yield* Effect.forEach(
    Array.filter(all, ({ address }) => !Array.some(done, (sent) => sent.recipient === address)),
    ({ address, reader }) => sendTo(work, reader, address),
  );
  const failures = Array.getFailures(results);
  if (Array.isArrayEmpty(failures)) return undefined;
  return yield* new ModuleError({
    // Whoever was refused is asked again with the others, which does no harm.
    reason: Array.some(failures, ({ reason }) => reason === "Unreachable") ? "Unreachable" : "Refused",
    detail: pipe(
      failures,
      Array.map(({ detail }) => detail),
      Array.join("\n"),
    ),
  });
});

export class Postman extends Context.Service<
  Postman,
  { readonly deliver: (mail: Mail) => Effect.Effect<void, ModuleError | Refused> }
>()("wsctl/server/Postman") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const context = yield* Effect.context<
        | BroughtReports
        | Database
        | Herald
        | Http
        | Inquirer
        | Mailer
        | Registry
        | SecureRandom.SecureRandom
        | Site
        | Storage
        | Tallies
        | Vault
      >();
      return Postman.of({
        deliver: (mail) =>
          inquiry(deliver(mail)).pipe(
            // What the message is about does not exist any more, or nobody who could read it.
            Effect.catchTag("NotFound", () => Effect.void),
            exclusively(`mail:${mail.id}`),
            Effect.provideContext(context),
          ),
      });
    }),
  );
}
