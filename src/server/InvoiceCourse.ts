/** What was done about an invoice, what comes next, and how it is paid, as its page tells staff. */
import { Array, DateTime, Effect, HashMap, Option } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { InvoiceId } from "#domain/Ids";
import type { InvoiceCourse } from "#domain/InvoiceCourse";

import * as Ahead from "./Ahead.ts";
import { Database } from "./database/Database.ts";
import { naming } from "./database/Search.ts";
import { asked, ofAccount, Office } from "./Operation.ts";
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

export const of = Effect.fn("InvoiceCourse.of")(function* (id: InvoiceId) {
  const { read } = yield* Database;
  const { customerId, status } = yield* asked(
    read.query.invoices.findFirst({ where: { id }, columns: { customerId: true, status: true } }),
  );
  const ahead = HashMap.get(yield* Ahead.of([id]), id);
  return {
    way: Option.match(ahead, { onNone: () => null, onSome: ({ way }) => way }),
    mails: yield* mailsAbout(id),
    failures: yield* ofAccount(customerId)(failuresOf(id)),
    unmatched: status === "unpaid" ? yield* Unmatched.sumFrom(customerId) : null,
    next: Array.dedupeWith(yield* Ahead.planOf(id), (one, other) => one.step === other.step),
  } satisfies InvoiceCourse;
});
