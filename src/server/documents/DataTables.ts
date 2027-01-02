/**
 * What is kept about a customer, as people read it: the main facts of each record in tables, and what was said in
 * tickets and projects. Which rows are the customer's, and which of them are with what staff noted, is said where the
 * file for programs is made, so that both tell the same.
 */
import { asc, eq, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Match, Order, Predicate, String } from "effect";

import type { DataPart } from "#domain/CustomerData";
import type { ExportColumn, ExportKind } from "#domain/Exports";
import type { Cell } from "#domain/Reports";
import { activityText } from "#localization/ActivityText";
import { cellText } from "#localization/Cells";
import { projectStatusName, statusName } from "#localization/Statuses";

import * as CustomerData from "../CustomerData.ts";
import { Database } from "../database/Database.ts";
import * as tables from "../database/schema/index.ts";
import * as Exports from "../Exports.ts";
import * as Modules from "../Modules.ts";
import { Account } from "../Operation.ts";
import { plainReader } from "../Site.ts";
import type { Wording } from "../Wording.ts";
import { type Sheet, type Table, tabled } from "./Sheet.ts";

const {
  activities,
  attachments,
  contacts,
  customerNotes,
  customers,
  domains,
  emailLogs,
  projectMessages,
  projects,
  projectStatuses,
  quotes,
  services,
  staffNoteVersions,
  ticketReplies,
  tickets,
  ticketStatuses,
  todos,
  transactions,
  users,
} = tables;

type Room = Table["columns"][number]["kind"];
type Said = Sheet["talk"][number];

/** Of what was refused as a fraud its customer hears that it was cancelled. */
const asTold = (cell: Cell): Cell =>
  (cell._tag === "OrderStatus" || cell._tag === "ServiceStatus" || cell._tag === "DomainStatus") &&
  cell.value === "fraud"
    ? { ...cell, value: "cancelled" }
    : cell;

/** Some parts as tables, and what was said in them, the first before the rest. */
export const read = Effect.fn("DataTables.read")(function* (
  parts: ReadonlyArray<DataPart>,
  wording: Wording,
  /** What customers call whoever answers them. */
  company: string,
) {
  const { read: from } = yield* Database;
  const { customer } = yield* Account;
  const kept = yield* CustomerData.sources;
  const modules = yield* Modules.namedOpenly;
  const { format, messages, translate } = wording;
  const { document, report, vocabulary } = messages;
  const naming = { modules, translate };
  const plain = yield* plainReader;

  const titled = (
    title: string,
    columns: ReadonlyArray<readonly [keyof typeof report.column, Room]>,
    rows: ReadonlyArray<ReadonlyArray<string>>,
  ) =>
    tabled(
      title,
      Array.map(columns, ([column, kind]) => ({ title: report.column[column], kind })),
      rows,
    );

  /** Records that staff can export as well, with some of the same columns. */
  const exported = <Kind extends ExportKind>(
    kind: Kind,
    { mine }: CustomerData.Source,
    /** Those that the kind has. */
    columns: ReadonlyArray<readonly [ExportColumn & ExportColumn<Kind>, Room]>,
  ) =>
    Effect.map(
      Exports.those(
        kind,
        Array.map(columns, ([column]) => column),
        mine,
      ),
      (rows) =>
        titled(
          vocabulary.takenList[kind],
          columns,
          Array.map(
            rows,
            Array.map((cell) => cellText(asTold(cell), wording, modules)),
          ),
        ),
    );

  const people = Effect.gen(function* () {
    const { contacts: others, customer: self } = kept.profile;
    const columns = {
      company: contacts.company,
      email: contacts.email,
      phone: contacts.phone,
      createdAt: contacts.createdAt,
    };
    const [own, theirs] = yield* Effect.all([
      from
        .select({
          name: customers.name,
          company: customers.company,
          email: customers.email,
          phone: customers.phone,
          createdAt: customers.createdAt,
        })
        .from(customers)
        .where(self.mine),
      from
        .select({ name: contacts.name, ...columns })
        .from(contacts)
        .where(others.mine)
        .orderBy(asc(contacts.id)),
    ]);
    return titled(
      vocabulary.dataPart.profile,
      [
        ["person", "text"],
        ["company", "text"],
        ["email", "text"],
        ["phone", "word"],
        ["registeredOn", "word"],
      ],
      Array.map([...own, ...theirs], ({ company: works, createdAt, email, name, phone }) => [
        name ?? "",
        works ?? "",
        email ?? "",
        phone === null ? "" : format.phone(phone),
        format.day(format.dayOf(createdAt)),
      ]),
    );
  });

  const conversations = Effect.map(
    from
      .select({
        number: tickets.number,
        subject: tickets.subject,
        status: tickets.status,
        name: ticketStatuses.name,
        createdAt: tickets.createdAt,
      })
      .from(tickets)
      .innerJoin(ticketStatuses, eq(ticketStatuses.id, tickets.status))
      .where(kept.support.tickets.mine)
      .orderBy(asc(tickets.id)),
    (found) =>
      titled(
        vocabulary.dataPart.support,
        [
          ["number", "word"],
          ["subject", "text"],
          ["status", "word"],
          ["writtenOn", "word"],
        ],
        Array.map(found, ({ createdAt, name, number, status, subject }) => [
          number,
          subject,
          statusName(wording, { id: status, name }),
          format.day(format.dayOf(createdAt)),
        ]),
      ),
  );

  const plans = Effect.map(
    from
      .select({
        title: projects.title,
        status: projects.status,
        name: projectStatuses.name,
        createdAt: projects.createdAt,
      })
      .from(projects)
      .innerJoin(projectStatuses, eq(projectStatuses.id, projects.status))
      .where(kept.projects.projects.mine)
      .orderBy(asc(projects.id)),
    (found) =>
      titled(
        vocabulary.dataPart.projects,
        [
          ["project", "text"],
          ["status", "word"],
          ["writtenOn", "word"],
        ],
        Array.map(found, ({ createdAt, name, status, title }) => [
          title,
          projectStatusName(wording, { id: status, name }),
          format.day(format.dayOf(createdAt)),
        ]),
      ),
  );

  const mails = Effect.map(
    from
      .select({ createdAt: emailLogs.createdAt, recipient: emailLogs.recipient, subject: emailLogs.subject })
      .from(emailLogs)
      .where(kept.mails.mails.mine)
      .orderBy(asc(emailLogs.id)),
    (found) =>
      titled(
        vocabulary.dataPart.mails,
        [
          ["day", "word"],
          ["subject", "text"],
          ["recipient", "text"],
        ],
        Array.map(found, ({ createdAt, recipient, subject }) => [format.instant(createdAt), subject, recipient]),
      ),
  );

  /** What the log says of the customer, in words. */
  const eventsIn = ({ mine }: CustomerData.Source) =>
    Effect.map(
      from
        .select({
          createdAt: activities.createdAt,
          actor: activities.actor,
          activity: activities.activity,
          name: users.name,
        })
        .from(activities)
        .leftJoin(users, eq(users.id, activities.userId))
        .where(mine)
        .orderBy(asc(activities.id)),
      Array.map(({ activity, actor, createdAt, name }) => ({
        at: createdAt,
        text: activityText({ ...wording, naming }, activity),
        who: name ?? vocabulary.actorKind[actor],
      })),
    );

  const logged = (part: DataPart, source: CustomerData.Source) =>
    Effect.map(eventsIn(source), (events) =>
      titled(
        vocabulary.dataPart[part],
        [
          ["day", "word"],
          ["description", "text"],
          ["person", "word"],
        ],
        Array.map(events, ({ at, text, who }) => [format.instant(at), text, who]),
      ),
    );

  /** What staff wrote for themselves, and what the log tells them alone. Drafts and what else there is are in the other file. */
  const noted = Effect.gen(function* () {
    const { notes } = kept;
    const found = yield* Effect.all([
      from
        .select({ at: customerNotes.createdAt, about: sql<string>`''`, text: customerNotes.text })
        .from(customerNotes)
        .where(notes.customerNotes.mine),
      from
        .select({ at: staffNoteVersions.createdAt, about: staffNoteVersions.title, text: staffNoteVersions.text })
        .from(staffNoteVersions)
        .where(notes.staffNotes.mine),
      from.select({ at: todos.createdAt, about: todos.title, text: todos.text }).from(todos).where(notes.todos.mine),
      from
        .select({ at: ticketReplies.createdAt, about: tickets.number, text: ticketReplies.message })
        .from(ticketReplies)
        .innerJoin(tickets, eq(tickets.id, ticketReplies.ticketId))
        .where(notes.replies.mine),
      from
        .select({
          at: services.createdAt,
          about: sql<string>`coalesce(${services.domain}, '')`,
          text: sql<string>`concat_ws(' ', ${services.notes}, ${services.suspensionRemark})`,
        })
        .from(services)
        .where(notes.services.mine),
      from
        .select({ at: domains.createdAt, about: sql<string>`${domains.name}`, text: domains.notes })
        .from(domains)
        .where(notes.domains.mine),
      from
        .select({ at: quotes.createdAt, about: quotes.number, text: quotes.staffNotes })
        .from(quotes)
        .where(notes.quotes.mine),
      from
        .select({ at: transactions.createdAt, about: transactions.reference, text: transactions.note })
        .from(transactions)
        .where(notes.transactions.mine),
      Effect.map(
        eventsIn(notes.activities),
        Array.map(({ at, text }) => ({ at, about: "", text })),
      ),
    ]);
    return titled(
      vocabulary.dataPart.notes,
      [
        ["writtenOn", "word"],
        ["item", "text"],
        ["comment", "text"],
      ],
      Array.map(
        Array.sortWith(Array.flatten(found), ({ at }) => DateTime.toEpochMillis(at), Order.Number),
        ({ about, at, text }) => [format.day(format.dayOf(at)), about, plain(text)],
      ),
    );
  });

  const tablesOf = Match.type<DataPart>().pipe(
    Match.when("profile", () => people),
    Match.when("orders", () =>
      exported("orders", kept.orders.orders, [
        ["number", "text"],
        ["placedOn", "word"],
        ["status", "word"],
        ["total", "number"],
      ]),
    ),
    Match.when("services", () =>
      exported("services", kept.services.services, [
        ["product", "text"],
        ["domain", "text"],
        ["status", "word"],
        ["registeredOn", "word"],
        ["recurring", "number"],
      ]),
    ),
    Match.when("domains", () =>
      exported("domains", kept.domains.domains, [
        ["domain", "text"],
        ["status", "word"],
        ["registeredOn", "word"],
        ["expiresOn", "word"],
        ["recurring", "number"],
      ]),
    ),
    Match.when("billing", () =>
      Effect.map(
        Effect.all([
          exported("invoices", kept.billing.invoices, [
            ["number", "text"],
            ["issuedOn", "word"],
            ["dueOn", "word"],
            ["status", "word"],
            ["total", "number"],
          ]),
          exported("corrections", kept.billing.corrections, [
            ["number", "text"],
            ["kind", "word"],
            ["invoice", "word"],
            ["issuedOn", "word"],
            ["total", "number"],
          ]),
          exported("quotes", kept.billing.quotes, [
            ["number", "word"],
            ["subject", "text"],
            ["stage", "word"],
            ["writtenOn", "word"],
            ["subtotal", "number"],
          ]),
          exported("transactions", kept.billing.transactions, [
            ["day", "word"],
            ["gateway", "word"],
            ["reference", "text"],
            ["amount", "number"],
          ]),
        ]),
        Array.flatten,
      ),
    ),
    Match.when("support", () => conversations),
    Match.when("projects", () => plans),
    Match.when("mails", () => mails),
    Match.when("activity", () => logged("activity", kept.activity.activities)),
    Match.when("notes", () => noted),
    Match.when("assessments", () => logged("assessments", kept.assessments.activities)),
    Match.exhaustive,
  );

  /** What was said in tickets, but for the notes among staff. */
  const answers = Effect.gen(function* () {
    const files = yield* from
      .select({ replyId: attachments.replyId, name: attachments.name })
      .from(attachments)
      .where(kept.support.attachments.mine)
      .orderBy(asc(attachments.id));
    const found = yield* from
      .select({
        id: ticketReplies.id,
        number: tickets.number,
        author: ticketReplies.author,
        name: contacts.name,
        sender: ticketReplies.sender,
        message: ticketReplies.message,
        notation: ticketReplies.notation,
        createdAt: ticketReplies.createdAt,
      })
      .from(ticketReplies)
      .innerJoin(tickets, eq(tickets.id, ticketReplies.ticketId))
      .leftJoin(contacts, eq(contacts.id, ticketReplies.contactId))
      .where(kept.support.replies.mine)
      .orderBy(asc(ticketReplies.ticketId), asc(ticketReplies.id));
    return Array.map(found, ({ author, createdAt, id, message, name, notation, number, sender }): Said => {
      const own = Array.map(
        Array.filter(files, ({ replyId }) => replyId === id),
        (file) => file.name,
      );
      const who = author === "staff" ? company : (name ?? sender ?? customer.name);
      return {
        name: `${number} · ${who}`,
        when: format.instant(createdAt),
        text: notation === "markdown" ? plain(message) : message,
        files: Array.isReadonlyArrayEmpty(own) ? "" : document.files(format.list(own), format.count(own.length)),
      };
    });
  });

  const messagesOf = Effect.map(
    from
      .select({
        title: projects.title,
        adminId: projectMessages.adminId,
        message: projectMessages.message,
        createdAt: projectMessages.createdAt,
      })
      .from(projectMessages)
      .innerJoin(projects, eq(projects.id, projectMessages.projectId))
      .where(kept.projects.messages.mine)
      .orderBy(asc(projectMessages.projectId), asc(projectMessages.id)),
    Array.map(({ adminId, createdAt, message, title }): Said => ({
      name: Array.join(
        Array.filter([title, Predicate.isNull(adminId) ? customer.name : company], String.isNonEmpty),
        " · ",
      ),
      when: format.instant(createdAt),
      text: plain(message),
      files: "",
    })),
  );

  return {
    further: Array.flatten(yield* Effect.forEach(parts, tablesOf)),
    talk: [
      ...(Array.contains(parts, "support") ? yield* answers : []),
      ...(Array.contains(parts, "projects") ? yield* messagesOf : []),
    ],
  };
});
