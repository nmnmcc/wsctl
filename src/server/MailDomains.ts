/**
 * The domains from which mails come, and whether mail servers elsewhere can tell those mails from forged ones. What a
 * domain has in its DNS says how it is meant. Whether it works shows a mail that wsctl sends to a mailbox of its own, in
 * which the mail server there has noted what it thinks of it.
 */
import { and, eq, gt, inArray, notInArray } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, pipe, Schema, String, Struct } from "effect";

import { MailId } from "#domain/Ids";
import { type MailDomain, type MailTrial, patience } from "#domain/MailDomains";
import { type Email, mailDomainOf } from "#domain/Text";

import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { uuid } from "./mail/Notices.ts";
import { newId, tryAddress } from "./mail/Trial.ts";
import { isOpen } from "./MailAccounts.ts";
import * as MailSending from "./MailSending.ts";
import { asked, inquiry, Office, operation } from "./Operation.ts";
import { examinationIn } from "./SenderFindings.ts";
import * as SenderProofs from "./SenderProofs.ts";

const { mailAccounts, mailTrials } = tables;

/** The domains, each with an address: that from which mails come as a rule, or one that a mail template has. */
const senders = Effect.gen(function* () {
  const { read } = yield* Database;
  const way = yield* MailSending.way;
  const usual = yield* MailSending.sender;
  if (usual === null) return [];
  const templates = yield* read.query.mailTemplates.findMany({
    where: { disabled: false },
    columns: { delivery: true },
    orderBy: { id: "asc" },
  });
  const own = Array.flatMap(templates, ({ delivery }) => Array.fromNullishOr(delivery.senderAddress));
  const all = Array.map([usual, ...own], (address) => ({
    address,
    domain: mailDomainOf(address),
    service: way._tag === "Account" ? way.service : null,
  }));
  return Array.dedupeWith(all, (one, other) => one.domain === other.domain);
});

/** The names of the domains from which mails come. */
export const names = Effect.map(senders, Array.map(Struct.get("domain")));

/** The accounts whose mailboxes wsctl reads without trouble. */
const readers = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.mailAccounts.findMany({
    where: { departmentId: { isNotNull: true }, trouble: { isNull: true } },
    orderBy: { id: "asc" },
  });
  return Array.filter(found, isOpen);
});

type Trial = typeof mailTrials.$inferSelect;

/** So many days pass until wsctl tests a domain again by itself. */
const rhythm = 7;

/**
 * Where a test mail from a domain can go. A mail server looks closer at what comes from elsewhere, so that a mailbox of
 * another domain goes first. Without any there is still the address at which wsctl has got one before.
 */
const mailboxFor = (domain: string, addresses: ReadonlyArray<Email>, trial: Trial | undefined): Email | null =>
  pipe(
    Array.findFirst(addresses, (address) => mailDomainOf(address) !== domain),
    Option.orElse(() => Array.head(addresses)),
    Option.getOrElse(() => (trial?.isRead === true ? trial.recipient : null)),
  );

const trialOf = (trial: Trial | undefined, now: DateTime.Utc): MailTrial | null => {
  if (trial === undefined) return null;
  const { arrivedAt, examination, isRead, recipient, sentAt } = trial;
  const hasArrived = arrivedAt !== null && DateTime.isGreaterThan(arrivedAt, sentAt);
  const isLate = isRead && DateTime.isLessThan(DateTime.addDuration(sentAt, Duration.hours(patience)), now);
  return {
    recipient,
    sentAt,
    isRead,
    state: hasArrived ? "arrived" : isLate ? "late" : "waiting",
    found: arrivedAt === null || examination === null ? null : { ...examination, arrivedAt },
  };
};

/** Each of them with its last test mail, as far as the database knows it. */
export const tried = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const all = yield* read.query.mailTrials.findMany();
  return Array.map(yield* senders, ({ domain }) => ({
    domain,
    trial: trialOf(Array.findFirst(all, (one) => one.domain === domain).pipe(Option.getOrUndefined), now),
  }));
});

/** All of them, with what is known of each. */
export const list = Effect.gen(function* () {
  yield* beyond;
  const { read } = yield* Database;
  const { now } = yield* Office;
  const all = yield* read.query.mailTrials.findMany();
  const addresses = Array.map(yield* readers, Struct.get("address"));
  return yield* Effect.forEach(
    yield* senders,
    Effect.fnUntraced(function* ({ address, domain, service }) {
      const trial = Array.findFirst(all, (one) => one.domain === domain).pipe(Option.getOrUndefined);
      return {
        domain,
        address,
        service,
        records: yield* SenderProofs.of(address),
        trial: trialOf(trial, now),
        mailbox: mailboxFor(domain, addresses, trial),
      } satisfies MailDomain;
    }),
    { concurrency: 5 },
  );
}).pipe(Effect.withSpan("MailDomains.list"));

/** One of them, as long as mails come from there. */
export const of = (domain: string) =>
  Effect.map(list, (all) => Option.getOrNull(Array.findFirst(all, (one) => one.domain === domain)));

/** How long a mail takes as a rule. */
const delivery = Duration.seconds(30);

/** Notes the last test mail of its domain, in place of the one before. */
const note = (trial: Trial) =>
  Writer.use((writer) =>
    writer.insert(mailTrials).values(trial).onConflictDoUpdate({ target: mailTrials.domain, set: trial }),
  );

/** Sends a mail from a domain to an address. Whether it arrives, and what a mail server thinks of it, is seen there. */
export const test = Effect.fn("MailDomains.test")(function* (domain: string, recipient: Email) {
  const mailId = yield* newId;
  const { former, from, reader, route } = yield* inquiry(
    Effect.gen(function* () {
      const { read } = yield* Database;
      const found = Array.findFirst(yield* senders, (one) => one.domain === domain);
      const { address } = yield* asked(Effect.succeed(Option.getOrUndefined(found)));
      return {
        former: yield* read.query.mailTrials.findFirst({ where: { domain } }),
        from: address,
        reader: Array.findFirst(yield* readers, (one) => one.address === recipient),
        route: yield* MailSending.outgoing,
      };
    }),
  );
  // It is noted before it leaves, as a mail server can hand it to wsctl at once.
  yield* operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { now: sentAt } = yield* Office;
      const { arrivedAt = null, examination = null } = former ?? {};
      yield* note({ domain, mailId, recipient, sentAt, isRead: Option.isSome(reader), arrivedAt, examination });
      if (Option.isNone(reader)) return;
      // Whoever has sent it wants to know soon, however rarely the mailbox is read otherwise.
      const dueAt = DateTime.addDuration(sentAt, delivery);
      yield* writer
        .update(mailAccounts)
        .set({ dueAt })
        .where(and(eq(mailAccounts.id, reader.value.id), gt(mailAccounts.dueAt, dueAt)));
    }),
  );
  const takeBack = operation(
    former === undefined
      ? Writer.use((writer) => writer.delete(mailTrials).where(eq(mailTrials.mailId, mailId)))
      : note(former),
  );
  yield* inquiry(tryAddress(route, { id: mailId, from, to: recipient })).pipe(
    // Nobody waits for one that has not left.
    Effect.tapError(() => takeBack),
  );
});

const written = new RegExp(`<(${uuid})@`, "g");

/**
 * The mails of wsctl that a mail can be. A service that gives it another ID leaves the one in the other header. A mail
 * that answers another is none of them, whatever it names: the notice that nobody took a test mail would be judged in
 * its place, with what a mail server found out about that of another one.
 */
const idsOf = (headersOf: HeadersOf) =>
  pipe(
    Array.isReadonlyArrayEmpty(headersOf("in-reply-to")) ? Array.flatMap(["message-id", "references"], headersOf) : [],
    Array.flatMap((header) => Array.fromIterable(String.matchAll(written)(header))),
    Array.take(20),
    Array.flatMap(([, id]) => Option.toArray(Schema.decodeUnknownOption(MailId)(id))),
  );

/** What the headers of a mail with a name say, in small letters. */
type HeadersOf = (name: string) => ReadonlyArray<string>;

/**
 * Notes what mail servers have found out about a test mail, and answers whether it is one, and the last one of its
 * domain. Its ID is known to nobody but those who had the mail.
 */
const arrive = Effect.fnUntraced(function* (headersOf: HeadersOf, seen: Partial<Pick<Trial, "isRead">>) {
  const ids = idsOf(headersOf);
  if (!Array.isReadonlyArrayNonEmpty(ids)) return false;
  const writer = yield* Writer;
  const { now: arrivedAt } = yield* Office;
  const [trial] = yield* writer
    .select({ domain: mailTrials.domain })
    .from(mailTrials)
    .where(inArray(mailTrials.mailId, ids))
    .for("update");
  if (trial === undefined) return false;
  const examination = examinationIn(trial.domain, headersOf);
  yield* writer
    .update(mailTrials)
    .set({ arrivedAt, examination, ...seen })
    .where(eq(mailTrials.domain, trial.domain));
  return true;
});

/** Notes it of a mail that wsctl gets like all others, and answers whether it was a test mail. */
export const arrived = Effect.fn("MailDomains.arrived")((headersOf: HeadersOf) => arrive(headersOf, { isRead: true }));

/** Notes it of a mail that somebody else got, whose headers staff enter. */
export const arrivedElsewhere = Effect.fn("MailDomains.arrivedElsewhere")(function* (headersOf: HeadersOf) {
  return (yield* arrive(headersOf, {})) ? undefined : yield* refuse("trial_unknown");
});

/** Domains whose last test was a week ago, and the mailbox that is there for one. Nothing is sent while all mails are held back. */
const due = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings } = yield* Office;
  if (!settings.sendMails || !MailSending.isReady(yield* MailSending.way)) return [];
  const trials = yield* read.query.mailTrials.findMany();
  const addresses = Array.map(yield* readers, Struct.get("address"));
  return Array.flatMap(yield* senders, ({ domain }) => {
    const trial = Array.findFirst(trials, (one) => one.domain === domain).pipe(Option.getOrUndefined);
    const mailbox = mailboxFor(domain, addresses, trial);
    const isOver = trial === undefined || DateTime.isLessThan(trial.sentAt, DateTime.subtract(now, { days: rhythm }));
    return mailbox !== null && isOver ? [{ domain, mailbox }] : [];
  });
});

/** How many of them there are. */
export const testable = Effect.map(due, ({ length }) => length);

/** Tests each of them, and forgets those from which no mails come any more. Answers how many were tested. */
export const testAll = Effect.gen(function* () {
  const { found, used } = yield* inquiry(Effect.all({ found: due, used: senders }));
  yield* operation(
    Writer.use((writer) =>
      writer.delete(mailTrials).where(notInArray(mailTrials.domain, Array.map(used, Struct.get("domain")))),
    ),
  );
  yield* Effect.forEach(
    found,
    ({ domain, mailbox }) =>
      Effect.catchTag(test(domain, mailbox), "ModuleError", (error) =>
        Effect.logWarning(`No test mail could be sent from ${domain}`, error),
      ),
    { discard: true },
  );
  return found.length;
}).pipe(Effect.withSpan("MailDomains.testAll"));
