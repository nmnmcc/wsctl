/** What was done about an invoice, what comes next, and how it is paid, as its page tells staff. */
import { sql } from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Option, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { CustomerId, InvoiceId } from "#domain/Ids";
import type { InvoiceCourse } from "#domain/InvoiceCourse";

import * as Ahead from "./Ahead.ts";
import { Database } from "./database/Database.ts";
import { naming } from "./database/Search.ts";
import * as Ledger from "./Ledger.ts";
import { Account, asked, ofAccount, Office } from "./Operation.ts";
import { failuresOf } from "./OwnInvoices.ts";
import * as Unmatched from "./Unmatched.ts";

/** The mails that remind of an invoice, by what they are in its course. */
const reminding = { InvoiceReminder: "reminder", InvoiceOverdue: "notice" } as const;

/** The last mail of each kind that went out about an invoice. */
const mailsAbout = Effect.fnUntraced(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const found = yield* Effect.forEach(["InvoiceReminder", "InvoiceOverdue"] as const, (message) =>
    Effect.map(
      read.query.emailLogs.findFirst({
        where: { message, sentAt: { isNotNull: true }, RAW: ({ names }) => naming(names, [id]) },
        columns: { sentAt: true },
        orderBy: { id: "desc" },
      }),
      (mail) => ({ step: reminding[message], sentAt: mail?.sentAt ?? null }),
    ),
  );
  return Array.flatMap(found, ({ sentAt, step }) =>
    sentAt === null ? [] : [{ step, on: CalendarDate.ofInstant(DateTime.setZone(sentAt, settings.timeZone)) }],
  );
});

/** The last day on which somebody of the account opened an invoice. */
const openedOn = Effect.fnUntraced(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  const last = yield* read.query.activities.findFirst({
    columns: { createdAt: true },
    where: { RAW: ({ activity, names }) => sql`${naming(names, [id])} and ${activity}->>'_tag' = 'InvoiceOpened'` },
    orderBy: { id: "desc" },
  });
  return last === undefined ? null : CalendarDate.ofInstant(DateTime.setZone(last.createdAt, settings.timeZone));
});

/** So many others stand beside it. The list of invoices has all of them. */
const most = 5;

/** What else its customer has to pay. */
const othersOf = Effect.fnUntraced(function* (customerId: CustomerId, id: InvoiceId) {
  const { read } = yield* Database;
  const { currency } = yield* Account;
  const found = yield* read.query.invoices.findMany({
    columns: { id: true, number: true, status: true, dueOn: true, hold: true, payable: true, credit: true, paid: true },
    where: { customerId, status: "unpaid", id: { ne: id } },
    orderBy: { dueOn: "asc", id: "asc" },
    limit: most,
  });
  return Array.map(found, (invoice) => ({
    ...Struct.pick(invoice, ["id", "number", "status", "dueOn"]),
    hold: invoice.hold?._tag ?? null,
    balance: { amount: Ledger.balanceOf(invoice), currency },
  }));
});

export const of = Effect.fn("InvoiceCourse.of")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customerId, status } = yield* asked(
    read.query.invoices.findFirst({ where: { id }, columns: { customerId: true, status: true } }),
  );
  const ahead = HashMap.get(yield* Ahead.of([id]), id);
  return {
    way: Option.match(ahead, { onNone: () => null, onSome: ({ way }) => way }),
    openedOn: yield* openedOn(id),
    mails: yield* mailsAbout(id),
    failures: yield* ofAccount(customerId)(failuresOf(id)),
    unmatched: status === "unpaid" ? yield* Unmatched.sumFrom(customerId) : null,
    others: status === "unpaid" ? yield* ofAccount(customerId)(othersOf(customerId, id)) : [],
    next: Array.dedupeWith(yield* Ahead.planOf(id), (one, other) => one.step === other.step),
  } satisfies InvoiceCourse;
});
