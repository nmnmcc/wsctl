/**
 * Reports and exports that go out by themselves as one mail again and again. Whoever says what goes to whom must be
 * allowed to see all of it, for they could have it sent to themselves, and the same is true of the colleagues who get
 * it: one who may not see all of it any more gets it no longer. What goes elsewhere stays here as soon as whoever said
 * so may not see all of it any more, for the address may be their own.
 */
import { and, eq, lt } from "drizzle-orm";
import {
  Array,
  ByteSize,
  Data,
  DateTime,
  Effect,
  Exit,
  Option,
  pipe,
  Redacted,
  Ref,
  Stream,
  String,
  Struct,
} from "effect";

import { addDays, type CalendarDate, ofInstant } from "#domain/CalendarDate";
import { type DispatchInput, type DispatchView, lastTime, needsOf, nextTime, spanFor } from "#domain/Dispatches";
import { daysOfLink, type InvoiceFormat, issuedIn, type MonthlyInvoices } from "#domain/Documents";
import type { DispatchId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import { covers, grants } from "#domain/Permission";
import { type AnyReport, isOwn } from "#domain/Reports";
import { companyCountry } from "#domain/Settings";

import { actingAdmin, Actor, system } from "./Actor.ts";
import { beyond } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as DeliveryServer from "./DeliveryServer.ts";
import * as InvoiceFiles from "./documents/InvoiceFiles.ts";
import * as Exports from "./Exports.ts";
import { deliverReports, mail } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import type { Enclosure } from "./mail/Enclosures.ts";
import { asked, audit, first, inquiry, known, Office, office, operation, unlessItFails } from "./Operation.ts";
import * as Reports from "./Reports.ts";
import * as Tokens from "./security/Tokens.ts";
import * as Site from "./Site.ts";
import { requireOwn, self } from "./Staff.ts";
import { type Reads, wordingFor } from "./Wording.ts";

const { dispatchAdmins, dispatches, dispatchExports, invoiceLinks } = tables;

/** What goes out with each, those of the staff who are to get it, and whoever has said so. */
const parts = {
  author: { with: { role: true } },
  exports: { orderBy: { name: "asc", id: "asc" } },
  admins: { with: { role: true }, orderBy: { name: "asc", id: "asc" } },
} as const;

const one = (id: DispatchId) =>
  asked(Database.use(({ read }) => read.query.dispatches.findFirst({ where: { id }, with: parts })));
type Stored = Effect.Success<ReturnType<typeof one>>;

/** Whether somebody gets it: they still work here and may see all of it. */
const isReached = (dispatch: Stored, { disabled, role }: Stored["admins"][number]): boolean =>
  !disabled && role !== null && covers(role.permissions, needsOf(dispatch));

/** Those of the staff who get it. */
export const colleaguesOf = (dispatch: Stored) => Array.filter(dispatch.admins, (admin) => isReached(dispatch, admin));

export const subscribersOf = Effect.fn("Dispatches.subscribersOf")((id: DispatchId) =>
  Effect.map(one(id), colleaguesOf),
);

/** Whether it was to go elsewhere, and does not as whoever has said so may not see all of it any more. */
const isHeldBack = (dispatch: Stored): boolean =>
  (dispatch.toServer || Array.isReadonlyArrayNonEmpty(dispatch.addresses)) &&
  (dispatch.author === null || !isReached(dispatch, dispatch.author));

const requireFree = Effect.fnUntraced(function* (dispatch: Stored) {
  return isHeldBack(dispatch) ? yield* refuse("permission_lost") : dispatch;
});

/** The addresses of others that a mail with it goes to. */
export const outsidersOf = Effect.fn("Dispatches.outsidersOf")(function* (id: DispatchId) {
  const { addresses } = yield* requireFree(yield* one(id));
  return addresses;
});

/** Whether invoices still go out with it to those who do not work here, who come back for them with a link. */
export const isGoingOut = Effect.fn("Dispatches.isGoingOut")(function* (id: DispatchId) {
  const dispatch = yield* one(id);
  return dispatch.invoices !== null && Array.isReadonlyArrayNonEmpty(dispatch.addresses) && !isHeldBack(dispatch);
});

const viewOf = (dispatch: Stored, here: DateTime.Zoned): DispatchView => ({
  ...Struct.pick(dispatch, [
    "id",
    "reports",
    "invoices",
    "rhythm",
    "hour",
    "period",
    "withFiles",
    "addresses",
    "toServer",
    "enabled",
    "sentAt",
  ]),
  exports: Array.map(dispatch.exports, Struct.pick(["id", "name", "kind"])),
  colleagues: Array.map(dispatch.admins, (admin) => ({
    id: admin.id,
    name: admin.name,
    isReached: isReached(dispatch, admin),
  })),
  isHeldBack: isHeldBack(dispatch),
  nextAt: dispatch.enabled ? Option.getOrNull(Option.map(nextTime(dispatch, here), DateTime.toUtc)) : null,
});

/** The hour of the operator. */
const here = Effect.map(Office, ({ now, settings }) => DateTime.setZone(now, settings.timeZone));

/** All of which the one who asks may see everything that goes out. */
export const list = Effect.gen(function* () {
  // The next time comes by itself.
  yield* beyond;
  const { read } = yield* Database;
  const { permissions } = yield* self;
  const now = yield* here;
  const found = yield* read.query.dispatches.findMany({ with: parts, orderBy: { id: "asc" } });
  return Array.flatMap(found, (dispatch) => (covers(permissions, needsOf(dispatch)) ? [viewOf(dispatch, now)] : []));
}).pipe(Effect.withSpan("Dispatches.list"));

/** Those of the staff who can get reports, as they may see any. */
export const recipients = Effect.gen(function* () {
  const { read } = yield* Database;
  const found = yield* read.query.admins.findMany({
    where: { disabled: false },
    columns: { id: true, name: true },
    with: { role: { columns: { permissions: true } } },
    orderBy: { name: "asc", id: "asc" },
  });
  return Array.flatMap(found, ({ role, ...colleague }) =>
    role !== null && grants(role.permissions, "reports") ? [colleague] : [],
  );
}).pipe(Effect.withSpan("Dispatches.recipients"));

/** What it is called in the log: what goes out, in the language of the operator. */
const titleOf = Effect.fnUntraced(function* ({
  exports,
  invoices,
  reports: names,
}: Pick<Stored, "exports" | "invoices" | "reports">) {
  const { settings } = yield* Office;
  const wording = yield* wordingFor(yield* readsOfOffice, settings);
  const described = yield* Reports.describedIn(wording);
  return wording.format.list([
    ...Array.map(names, (name) => described(name).title),
    ...Array.map(exports, ({ name }) => name),
    ...(invoices === null ? [] : [wording.messages.mail.reports.invoices]),
  ]);
});

/** Files are made once for all who get them, for the spreadsheets of the country and the language of the operator. */
const readsOfOffice = Effect.map(Office, ({ settings }): Reads => ({
  language: settings.language,
  region: companyCountry(settings),
  timeZone: null,
}));

/** Says what goes out with it, and to whom. An address of somebody who works here stands for them, wherever they read next. */
const fill = Effect.fnUntraced(function* (id: DispatchId, input: DispatchInput) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const theirs = yield* read.query.admins.findMany({
    where: { email: { in: [...input.addresses] } },
    columns: { id: true, email: true },
  });
  const colleagues = Array.union(input.colleagues, Array.map(theirs, Struct.get("id")));
  const addresses = Array.filter(input.addresses, (address) => !Array.some(theirs, ({ email }) => email === address));
  yield* writer
    .update(dispatches)
    .set({ addresses, authorId: yield* actingAdmin })
    .where(eq(dispatches.id, id));
  yield* writer.delete(dispatchExports).where(eq(dispatchExports.dispatchId, id));
  yield* writer.delete(dispatchAdmins).where(eq(dispatchAdmins.dispatchId, id));
  if (Array.isReadonlyArrayNonEmpty(input.exports)) {
    yield* known(
      writer.insert(dispatchExports).values(Array.map(input.exports, (exportId) => ({ dispatchId: id, exportId }))),
    );
  }
  if (Array.isReadonlyArrayNonEmpty(colleagues)) {
    yield* known(
      writer.insert(dispatchAdmins).values(Array.map(colleagues, (adminId) => ({ dispatchId: id, adminId }))),
    );
  }
  const dispatch = yield* one(id);
  yield* requireOwn(needsOf(dispatch));
  if (!Array.every(dispatch.admins, (admin) => isReached(dispatch, admin))) return yield* refuse("not_for_assignee");
  return yield* audit({ _tag: "RecordSaved", record: "dispatch", name: yield* titleOf(dispatch) });
});

/** What somebody would say to have it as it is. */
const inputOf = ({ admins, exports: others, ...dispatch }: Stored): DispatchInput => ({
  ...Struct.pick(dispatch, ["reports", "invoices", "rhythm", "hour", "period", "withFiles", "addresses", "toServer"]),
  exports: Array.map(others, Struct.get("id")),
  colleagues: Array.map(admins, Struct.get("id")),
});

/** What of an input stands in a row of its own. Until now nobody wanted anything to go out. */
const rowOf = Effect.fnUntraced(function* (input: DispatchInput) {
  const { now } = yield* Office;
  return {
    ...Struct.pick(input, ["reports", "invoices", "rhythm", "hour", "period", "withFiles", "addresses", "toServer"]),
    settledAt: now,
  };
});

export const add = Effect.fn("Dispatches.add")(function* (input: DispatchInput) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(dispatches)
        .values(yield* rowOf(input))
        .returning({ id: dispatches.id }),
    ),
  );
  yield* fill(id, input);
  return id;
});

/** One that the one who acts may handle, as they may see all that goes out with it. */
const handled = Effect.fnUntraced(function* (id: DispatchId) {
  const writer = yield* Writer;
  yield* asked(first(writer.select({ id: dispatches.id }).from(dispatches).where(eq(dispatches.id, id)).for("update")));
  const dispatch = yield* one(id);
  yield* requireOwn(needsOf(dispatch));
  return dispatch;
});

export const edit = Effect.fn("Dispatches.edit")(function* (id: DispatchId, input: DispatchInput) {
  const writer = yield* Writer;
  const { addresses } = yield* handled(id);
  yield* writer
    .update(dispatches)
    .set(yield* rowOf(input))
    .where(eq(dispatches.id, id));
  yield* fill(id, input);
  // Who does not get it any more has a link to what they have got until now.
  if (Array.isReadonlyArrayNonEmpty(Array.difference(addresses, input.addresses))) {
    yield* writer.delete(invoiceLinks).where(eq(invoiceLinks.dispatchId, id));
  }
});

/** Pauses it, or has it go on. What would have gone out meanwhile does not. */
export const turn = Effect.fn("Dispatches.turn")(function* (id: DispatchId, enabled: boolean) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const dispatch = yield* handled(id);
  yield* writer.update(dispatches).set({ enabled, settledAt: now }).where(eq(dispatches.id, id));
  yield* audit({ _tag: "RecordSaved", record: "dispatch", name: yield* titleOf(dispatch) });
});

export const remove = Effect.fn("Dispatches.remove")(function* (id: DispatchId) {
  const writer = yield* Writer;
  const dispatch = yield* handled(id);
  yield* writer.delete(dispatches).where(eq(dispatches.id, id));
  yield* audit({ _tag: "RecordDeleted", record: "dispatch", name: yield* titleOf(dispatch) });
});

/** The invoices that go out by themselves, and to whom. Nobody has more than one such mail, unless they made it themselves. */
const invoicing = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read.query.dispatches.findFirst({
    where: { invoices: { isNotNull: true } },
    with: parts,
    orderBy: { id: "asc" },
  });
});

/** The invoices of each month that go out by themselves, if any do. */
export const monthly = Effect.map(invoicing, (dispatch) =>
  dispatch === undefined || dispatch.invoices === null
    ? null
    : {
        invoices: dispatch.invoices,
        recipients: [...dispatch.addresses, ...Array.map(dispatch.admins, Struct.get("email"))],
      },
).pipe(Effect.withSpan("Dispatches.monthly"));

/** Has the invoices of the month before go out on the first day of each month, or none any more. */
export const setMonthly = Effect.fn("Dispatches.setMonthly")(function* (wanted: MonthlyInvoices | null) {
  const found = yield* invoicing;
  if (wanted === null) {
    if (found === undefined) return;
    const { exports: others, reports } = found;
    const isAlone = Array.isReadonlyArrayEmpty(others) && Array.isReadonlyArrayEmpty(reports);
    yield* isAlone ? remove(found.id) : edit(found.id, { ...inputOf(found), invoices: null });
    return;
  }
  const monthlyOnes = {
    rhythm: { _tag: "Monthly", day: 1 },
    period: "last_month",
    invoices: wanted.invoices,
    colleagues: [],
    addresses: wanted.recipients,
  } as const;
  yield* found === undefined
    ? add({ ...monthlyOnes, reports: [], exports: [], hour: 8, withFiles: false, toServer: false })
    : edit(found.id, { ...inputOf(found), ...monthlyOnes });
});

/** The link to its invoices for those who do not work here. Those that are over make room. */
const linkFor = Effect.fnUntraced(function* ({ id: dispatchId, invoices, period }: Stored, day: CalendarDate) {
  if (invoices === null) return null;
  const writer = yield* Writer;
  const { today } = yield* Office;
  const { digest, token } = yield* Tokens.make;
  yield* writer
    .delete(invoiceLinks)
    .where(and(eq(invoiceLinks.dispatchId, dispatchId), lt(invoiceLinks.goodUntil, today)));
  yield* writer
    .insert(invoiceLinks)
    .values({ dispatchId, digest, invoices, ...spanFor(period, day), goodUntil: addDays(today, daysOfLink) });
  const { href } = yield* Site.sharedInvoicesPage(token);
  return Redacted.make(href);
});

/** Has it go out with the time counted from a day: as a mail to those who read it, and as files to the server. */
const sentOut = Effect.fnUntraced(function* (dispatch: Stored, day: CalendarDate) {
  const { addresses, admins, id: dispatchId, toServer } = dispatch;
  const message = { _tag: "StaffReports", dispatchId, day, invoices: null } as const;
  if (Array.isReadonlyArrayNonEmpty(admins)) yield* mail({ _tag: "Subscribers", dispatchId }, message);
  if (Array.isReadonlyArrayNonEmpty(addresses)) {
    yield* mail({ _tag: "Outsiders", dispatchId }, { ...message, invoices: yield* linkFor(dispatch, day) });
  }
  if (toServer) yield* deliverReports({ dispatchId, day });
  yield* audit({ _tag: "ReportsSent", reports: yield* titleOf(dispatch) });
});

/** Sends it now to all who get it. The next time stays as it is. */
export const send = Effect.fn("Dispatches.send")(function* (id: DispatchId) {
  const writer = yield* Writer;
  const { now, today } = yield* Office;
  const dispatch = yield* requireFree(yield* handled(id));
  yield* writer.update(dispatches).set({ sentAt: now }).where(eq(dispatches.id, id));
  yield* sentOut(dispatch, today);
});

/** Sends all whose time has come. What was to go out several times while wsctl did not run goes out once. */
export const order = Effect.gen(function* () {
  const { read } = yield* Database;
  const { now, settings } = yield* office;
  const zoned = DateTime.setZone(now, settings.timeZone);
  const found = yield* read.query.dispatches.findMany({ where: { enabled: true } });
  const due = Array.flatMap(found, (dispatch) =>
    pipe(
      lastTime(dispatch, zoned),
      Option.filter(DateTime.isGreaterThan(dispatch.settledAt)),
      Option.match({ onNone: () => [], onSome: (time) => [{ id: dispatch.id, time }] }),
    ),
  );
  yield* Effect.forEach(due, ({ id, time }) =>
    operation(
      Effect.gen(function* () {
        const writer = yield* Writer;
        const settledAt = DateTime.toUtc(time);
        const left = yield* writer
          .update(dispatches)
          .set({ settledAt, sentAt: now })
          .where(and(eq(dispatches.id, id), eq(dispatches.enabled, true), lt(dispatches.settledAt, settledAt)))
          .returning({ id: dispatches.id });
        if (Array.isReadonlyArrayNonEmpty(left)) yield* sentOut(yield* one(id), ofInstant(time));
      }),
    ),
  );
}).pipe(Effect.provideService(Actor, system), Effect.withSpan("Dispatches.order"));

/** What it is called where a job that is about it has failed. */
export const nameOf = Effect.fn("Dispatches.nameOf")(function* (id: DispatchId) {
  return yield* titleOf(yield* one(id));
});

/** What is known of a report, unless it is one of a plugin that is off or gone. */
const layoutIfThere = (name: AnyReport) =>
  Reports.layoutOf(name).pipe(
    Effect.asSome,
    Effect.catchTag("NotFound", () => Effect.succeedNone),
  );

/** A file as a whole, as the server for reports gets it, for which the database does not wait. */
const whole = <E, R, EC>(file: Effect.Effect<{ readonly content: Stream.Stream<Uint8Array, EC> }, E, R>) =>
  Effect.exit(inquiry(Effect.flatMap(file, ({ content }) => Stream.mkUint8Array(content))));

/** What the names of files end with. */
const endings: Readonly<Record<InvoiceFormat, string>> = { pdf: "pdf", pdfs: "zip", electronic: "zip", csv: "csv" };

/** What a file of an export is called on the server. Whatever is no letter and no number is a hyphen, so that no name leads elsewhere. */
const plainly = (name: string): string =>
  pipe(name, String.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-"), String.replace(/^-|-$/gu, ""));

/** Names that are all different, also for a server to which small letters are the same as large ones. */
const numbered = (names: ReadonlyArray<string>): ReadonlyArray<string> =>
  Array.map(names, (name, index) => {
    const before = Array.filter(
      Array.take(names, index),
      (other) => String.toLowerCase(other) === String.toLowerCase(name),
    ).length;
    return before === 0 ? name : `${name}-${before + 1}`;
  });

/**
 * Puts all that goes out with it on the server, each report and each export as a file with the day in its name. What is
 * there already under such a name is replaced, so that nothing is there twice once it is tried again. If a file cannot be
 * made, the others are there all the same, and then the work has failed.
 */
export const deliver = Effect.fn("Dispatches.deliver")(function* ({
  day,
  dispatchId,
}: Extract<Job, { readonly _tag: "DeliverReports" }>) {
  const place = yield* DeliveryServer.place;
  const {
    exports: sent,
    invoices,
    names,
    period,
  } = yield* inquiry(
    Effect.gen(function* () {
      const dispatch = yield* requireFree(yield* one(dispatchId));
      const there = yield* Effect.filter(dispatch.reports, (name) => Effect.map(layoutIfThere(name), Option.isSome));
      return { ...dispatch, names: there };
    }),
  );
  const span = spanFor(period, day);
  const issued = invoices === null ? null : issuedIn(invoices, span);
  // A month without invoices has no file of them.
  const hasInvoices = issued !== null && (yield* inquiry(InvoiceFiles.count(issued, "staff"))) > 0;
  const files = [
    ...Array.map(names, (name) => ({
      name: Reports.fileNameOf(name),
      ending: "csv",
      made: whole(Effect.flatMap(readsOfOffice, (reads) => Reports.file(name, span, reads))),
    })),
    ...Array.map(sent, ({ id, name }) => ({
      name: plainly(name),
      ending: "csv",
      made: whole(Effect.flatMap(readsOfOffice, (reads) => Exports.file(id, reads))),
    })),
    ...(hasInvoices
      ? [
          {
            name: "invoices",
            ending: endings[issued.format ?? "pdf"],
            made: whole(Effect.flatMap(readsOfOffice, (reads) => InvoiceFiles.file(issued, "staff", reads))),
          },
        ]
      : []),
  ];
  const tried = yield* Effect.forEach(
    Array.zip(files, numbered(Array.map(files, Struct.get("name")))),
    ([{ ending, made }, name]) =>
      Effect.gen(function* () {
        const file = yield* made;
        if (Exit.isSuccess(file)) yield* place.write(`${name}-${day}.${ending}`, Stream.succeed(file.value));
        return file;
      }),
  );
  yield* Exit.asVoidAll(tried);
});

/** So much goes along with one mail at most, as many mailboxes take no more. */
const mostBytes = 10 * 1024 * 1024;

class TooLarge extends Data.TaggedError("TooLarge") {}

/** Why something is missing: the plugin of a report is off, it has a fault, or a mail has no room for the file any more. */
type Lack = "gone" | "faulty" | "tooLarge";

/** What a report comes to, or an export, and its file. */
interface Content {
  readonly sums: ReadonlyArray<Reports.Sum>;
  readonly file: Enclosure | null;
  readonly lack: Lack | null;
}

const without = (lack: Lack): Content => ({ sums: [], file: null, lack });

/** What is made of a report. Whoever has written a plugin finds its fault in the log, and all the rest goes out without it. */
const spared = <E, R>(name: AnyReport, content: Effect.Effect<Content, E, R>) =>
  isOwn(name)
    ? content
    : Effect.map(
        unlessItFails(content, `A regular mail goes out without the report ${name}`),
        Option.getOrElse(() => without("faulty")),
      );

/**
 * What goes out with it when its time is counted from a day: each report and each export with what it comes to, and its
 * file unless there is no room for that any more.
 */
export const contentOf = Effect.fn("Dispatches.contentOf")(function* (id: DispatchId, day: CalendarDate) {
  const dispatch = yield* one(id);
  const reads = yield* readsOfOffice;
  const span = spanFor(dispatch.period, day);
  const room = yield* Ref.make(mostBytes);
  const enclosed = Effect.fnUntraced(function* <E, R>(
    file: Omit<Enclosure, "content"> & { readonly content: Stream.Stream<Uint8Array, E, R> },
  ) {
    const left = yield* Ref.get(room);
    const limited = Stream.limitBytes<E | TooLarge, R>(file.content, ByteSize.bytes(left), () =>
      Stream.fail(new TooLarge()),
    );
    const content = yield* Stream.mkUint8Array(limited).pipe(
      Effect.asSome,
      Effect.catchTag("TooLarge", () => Effect.succeedNone),
    );
    if (Option.isNone(content)) return { file: null, lack: "tooLarge" } as const;
    yield* Ref.set(room, left - content.value.length);
    return { file: { ...file, content: content.value }, lack: null };
  });
  const ofReports = yield* Effect.forEach(
    dispatch.reports,
    Effect.fnUntraced(function* (name) {
      const about = { _tag: "Report", name } as const;
      const layout = yield* layoutIfThere(name);
      if (Option.isNone(layout)) return { name: about, isAboutDays: false, link: null, ...without("gone") };
      const isAboutDays = layout.value.span !== null;
      const content = Effect.gen(function* () {
        const sums = yield* Reports.totalsOf(name, span);
        if (!dispatch.withFiles) return { sums, file: null, lack: null };
        return { sums, ...(yield* enclosed(yield* Reports.file(name, span, reads))) };
      });
      return {
        name: about,
        isAboutDays,
        link: yield* Site.staffReportPage(name, isAboutDays ? span : null),
        ...(yield* spared(name, content)),
      };
    }),
  );
  const ofExports = yield* Effect.forEach(
    dispatch.exports,
    Effect.fnUntraced(function* ({ id: exportId, name }) {
      const count = yield* Exports.count(exportId);
      return {
        name: { _tag: "Export", name } as const,
        sums: [Reports.sumIn(null, [{ _tag: "Count", value: count }])],
        ...(yield* enclosed(yield* Exports.file(exportId, reads))),
        link: yield* Site.staffExportPage(exportId),
      };
    }),
  );
  const ofInvoices = yield* Effect.forEach(
    dispatch.invoices === null ? [] : [dispatch.invoices],
    Effect.fnUntraced(function* (selection) {
      const documents = yield* InvoiceFiles.count(issuedIn(selection, span), "staff");
      return {
        name: { _tag: "Invoices" } as const,
        sums: [Reports.sumIn(null, [{ _tag: "Count", value: documents }])],
        file: null,
        lack: null,
        link: documents === 0 ? null : yield* Site.staffInvoicesFilePage(span),
      };
    }),
  );
  return {
    /** None of what goes out is about some days if there are none. */
    span: dispatch.invoices !== null || Array.some(ofReports, ({ isAboutDays }) => isAboutDays) ? span : null,
    parts: [...ofReports, ...ofExports, ...ofInvoices],
    /** Whoever does not work here comes to no page of the staff. */
    comeIn: Array.map(colleaguesOf(dispatch), ({ email }) => email),
  };
});
