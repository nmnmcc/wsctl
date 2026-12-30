/**
 * Takes in what has arrived in the mailboxes of the departments. A mail is
 * deleted there once the database has it, and not before. If wsctl ends in
 * between, the next round only deletes it.
 *
 * What cannot be taken in is the trouble of one mail, not of its mailbox. A
 * job of its own goes on with it, and the rounds pass it over. This is so as
 * well if a round came to no end while it read a mail, whatever the reason.
 */
import { and, eq, sql } from "drizzle-orm";
import { Array, DateTime, Duration, Effect, Option, Predicate } from "effect";

import { NotFound } from "#domain/Errors";
import type { DepartmentId, MailAccountId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Inbound from "./Inbound.ts";
import { Jobs, readMailbox } from "./Jobs.ts";
import { exclusively } from "./Lease.ts";
import { type Mailbox, Mailboxes, type Waiting } from "./mail/Mailboxes.ts";
import { type Account, isOpen, mailboxOf } from "./MailAccounts.ts";
import { refused, unreachable } from "./modules/ModuleError.ts";
import { begun } from "./Occasion.ts";
import { asked, first, inquiry, known, Office, operation } from "./Operation.ts";

const { mailAccountDays, mailAccounts, takenMails } = tables;

/** After a failure wsctl waits longer each time before it looks into a mailbox again, but never longer than this. */
const longestPause = Duration.hours(1);
/** After so many failures in a row the staff are told. */
const worthTelling = 5;
/** So many mails are deleted in one round, and no more are tried if the server deletes none. */
const mostDeleted = 100;

/** An account whose mailbox is read for a department. */
type Reading = Account & { readonly departmentId: DepartmentId };

type Known = typeof takenMails.$inferSelect;
/** Which mail it is, for as long as the numbers of its mailbox mean the same. */
type Key = Pick<Known, "accountId" | "uid" | "validity">;

/** The mails that wsctl has begun to take in. */
const knownOf = ({ id: accountId }: Account) =>
  inquiry(Database.use(({ read }) => read.query.takenMails.findMany({ where: { accountId } })));

const isThis = ({ accountId, uid, validity }: Key) =>
  and(eq(takenMails.accountId, accountId), eq(takenMails.validity, validity), eq(takenMails.uid, uid));

const forget = (mail: Key) => operation(Writer.use((writer) => writer.delete(takenMails).where(isThis(mail))));

const isWhole = ({ size }: Pick<Known, "size">): boolean => size <= Inbound.largestMessage;

const contentOf = (mailbox: Mailbox, mail: Known) =>
  mailbox.read(mail.uid, isWhole(mail) ? Inbound.largestMessage : Inbound.beginning);

const isIn =
  (intake: Known["intake"]) =>
  (mail: Known): boolean =>
    mail.intake === intake;

/** Files a mail, and notes in the same transaction that the database has it. */
const enter = (account: Reading, mail: Known, bytes: Uint8Array) => {
  const { address, departmentId, id: accountId } = account;
  const alongside = Writer.use((writer) => writer.update(takenMails).set({ intake: "filed" }).where(isThis(mail)));
  const from = { accountId, departmentId, address, alongside };
  return Inbound.takeFrom(from, bytes, isWhole(mail));
};

/** Takes in a mail if it is still there. */
const takeOut = Effect.fnUntraced(function* (account: Reading, mailbox: Mailbox, mail: Known) {
  yield* Option.match(yield* contentOf(mailbox, mail), {
    onNone: () => forget(mail),
    onSome: (bytes) => enter(account, mail, bytes),
  });
});

/** Has a job go on with a mail, unless it was filed before something else went wrong. */
const leave = Effect.fnUntraced(function* (mail: Known) {
  const { accountId, uid, validity } = mail;
  const writer = yield* Writer;
  const isBegun = and(isThis(mail), eq(takenMails.intake, "begun"));
  const left = yield* writer.update(takenMails).set({ intake: "left" }).where(isBegun).returning();
  if (Array.isArrayEmpty(left)) return;
  yield* Jobs.use((jobs) =>
    jobs.offer({ _tag: "File", accountId, validity, uid }, { id: `file:${accountId}:${validity}:${uid}` }),
  );
}, operation);

const begin = Effect.fnUntraced(function* ({ id: accountId }: Account, { validity }: Mailbox, { size, uid }: Waiting) {
  const writer = yield* Writer;
  return yield* known(first(writer.insert(takenMails).values({ accountId, validity, uid, size }).returning()));
}, operation);

/** Takes in a mail that has arrived. What comes of it has nothing to do with the others. */
const takeIn = Effect.fnUntraced(function* (account: Reading, mailbox: Mailbox, waiting: Waiting) {
  const mail = yield* begin(account, mailbox, waiting);
  yield* Effect.catchCause(
    takeOut(account, mailbox, mail),
    Effect.fnUntraced(function* (cause) {
      yield* Effect.logWarning("A mail could not be taken in, and is tried again by itself", cause);
      yield* leave(mail);
      // The server may hang up because of this very mail, so that the next round has to begin behind it.
      if (!(yield* mailbox.isOpen)) return yield* unreachable("The connection broke while a mail was read.");
      return undefined;
    }),
  );
}, begun);

/** Deletes in the mailbox what the database has. Answers why, if the server does not delete all of it. */
const clear = Effect.fnUntraced(function* (mailbox: Mailbox, filed: ReadonlyArray<Known>) {
  const [deleted, [trouble]] = yield* Effect.partition(filed, (mail) => Effect.as(mailbox.remove(mail.uid), mail));
  yield* Effect.forEach(deleted, forget, { discard: true });
  if (trouble === undefined) return null;
  return (yield* mailbox.isOpen) ? trouble.detail : yield* trouble;
});

/** Empties a mailbox as far as that goes in one round. */
const empty = Effect.fn("Collecting.empty")(function* (account: Reading) {
  const mailboxes = yield* Mailboxes;
  const mailbox = yield* mailboxes.open(yield* mailboxOf(account));
  const isOfNow = ({ validity }: Known) => validity === mailbox.validity;
  const noted = yield* knownOf(account);
  const { gone, isMore, mails } = yield* mailbox.besides(Array.map(Array.filter(noted, isOfNow), ({ uid }) => uid));
  const isThere = (mail: Known) => isOfNow(mail) && !Array.contains(gone, mail.uid);
  yield* Effect.forEach(Array.filter(noted, Predicate.not(isThere)), forget, { discard: true });
  // Nobody else is in the mailbox, so the round that has begun with these is over, maybe because of one of them.
  yield* Effect.forEach(Array.filter(noted, Predicate.and(isThere, isIn("begun"))), leave, { discard: true });
  yield* Effect.forEach(mails, (mail) => takeIn(account, mailbox, mail), { discard: true });
  const filed = Array.filter(yield* knownOf(account), isIn("filed"));
  return { isMore, trouble: yield* clear(mailbox, Array.take(filed, mostDeleted)) };
}, Effect.scoped);

/** Notes how a round went, and counts it among those of today. The account may have been removed in the meantime. */
const finish = Effect.fnUntraced(function* (
  accountId: MailAccountId,
  isRead: boolean,
  values: Partial<typeof mailAccounts.$inferInsert>,
) {
  const writer = yield* Writer;
  const { today: day } = yield* Office;
  const kept = yield* writer
    .update(mailAccounts)
    .set(values)
    .where(eq(mailAccounts.id, accountId))
    .returning({ id: mailAccounts.id });
  if (Array.isArrayEmpty(kept)) return;
  const { failed, worked } = mailAccountDays;
  yield* writer
    .insert(mailAccountDays)
    .values({ accountId, day, worked: isRead ? 1 : 0, failed: isRead ? 0 : 1 })
    .onConflictDoUpdate({
      target: [mailAccountDays.accountId, mailAccountDays.day],
      set: isRead ? { worked: sql`${worked} + 1` } : { failed: sql`${failed} + 1` },
    });
}, operation);

const find = Effect.fnUntraced(function* (id: MailAccountId) {
  const account = yield* Database.use(({ read }) => asked(read.query.mailAccounts.findFirst({ where: { id } })));
  const { departmentId } = account;
  return Predicate.isNull(departmentId) ? yield* new NotFound() : ({ ...account, departmentId } satisfies Reading);
}, inquiry);

/** Nobody else opens the mailbox in the meantime. */
const alone = (id: MailAccountId) => exclusively(`mailbox:${id}`);

/** Reads the mailbox of an account, and says when that is to be done again. */
export const collect = Effect.fn("Collecting.collect")(function* (id: MailAccountId) {
  const account = yield* find(id);
  const pause = Duration.minutes(account.readEvery);
  yield* empty(account).pipe(
    alone(id),
    // That something cannot be deleted there is no reason to look there less often.
    Effect.map(({ isMore, trouble }) => ({
      isRead: true,
      failures: 0,
      trouble,
      wait: isMore ? Duration.zero : pause,
      isNews: trouble !== account.trouble,
    })),
    Effect.catchTag("ModuleError", ({ detail }) => {
      const failures = account.failures + 1;
      return Effect.succeed({
        isRead: false,
        failures,
        trouble: detail,
        wait: Duration.min(Duration.times(pause, 2 ** Math.min(failures, 10)), longestPause),
        isNews: failures === worthTelling,
      });
    }),
    Effect.flatMap(
      Effect.fnUntraced(function* ({ failures, isNews, isRead, trouble, wait }) {
        const now = yield* DateTime.now;
        const read = isRead ? { readAt: now } : {};
        yield* finish(id, isRead, { ...read, dueAt: DateTime.addDuration(now, wait), trouble, failures });
        // The job itself is done in any case, as the next one is ordered by the time that stands at the account.
        return yield* isNews && trouble !== null ? refused(trouble) : Effect.void;
      }),
    ),
  );
});

/** Goes on with a mail that could not be taken in. The next round deletes it. */
export const file = Effect.fn("Collecting.file")(function* ({ accountId, uid, validity }: Key) {
  const account = yield* find(accountId);
  yield* Effect.gen(function* () {
    const mailboxes = yield* Mailboxes;
    const mailbox = yield* mailboxes.open(yield* mailboxOf(account));
    // Its number may mean another mail by now, or the job was interrupted after it was filed.
    if (mailbox.validity !== validity) return;
    const left = Array.filter(yield* knownOf(account), isIn("left"));
    const mail = Array.findFirst(left, (each) => each.validity === validity && each.uid === uid);
    if (Option.isSome(mail)) yield* takeOut(account, mailbox, mail.value);
  }).pipe(Effect.scoped, alone(accountId));
});

/** Orders the reading of every mailbox whose time has come, if wsctl is let in. */
export const order = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const due = yield* read.query.mailAccounts.findMany({
    columns: { id: true, service: true, grant: true },
    where: { departmentId: { isNotNull: true }, dueAt: { lte: now } },
  });
  yield* Effect.forEach(Array.filter(due, isOpen), ({ id }) => readMailbox(id), { discard: true });
}).pipe(inquiry, Effect.withSpan("Collecting.order"));
