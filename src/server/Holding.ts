/** What staff do to leave unpaid invoices alone, with why they do, and what their customers hear of it. */
import { Array, Effect, Order, String, Struct } from "effect";

import type { Consequences as Found } from "#domain/Consequences";
import type { Holding, Respite } from "#domain/Hold";
import type { InvoiceId, TicketId } from "#domain/Ids";
import type { Pursuit } from "#domain/Pursuit";

import * as Ahead from "./Ahead.ts";
import * as Billing from "./Billing.ts";
import * as Consequences from "./Consequences.ts";
import { Database, Writer } from "./database/Database.ts";
import { heldTickets } from "./database/schema/index.ts";
import * as Holds from "./Holds.ts";
import * as Invoices from "./Invoices.ts";
import * as Jobs from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Notes from "./Notes.ts";
import { asked, officeWording, withAccount } from "./Operation.ts";
import { colleague, sighted } from "./Support.ts";

const begin = Effect.fnUntraced(function* (id: InvoiceId, respite: Respite) {
  if (respite._tag !== "Later") return yield* Holds.put(id, respite);
  yield* Invoices.defer(id, respite.until);
  const { hold } = yield* Ledger.invoiceOf(id);
  // Whoever gives more time asks for the money again. What comes by itself is still under way.
  return hold?._tag === "Collections" ? yield* Holds.release(id) : undefined;
});

/** Notes in which ticket it was agreed that an invoice is left alone. */
const agreedIn = Effect.fnUntraced(function* ({ customerId, id: invoiceId }: Ledger.Invoice, name: TicketId) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const ticketId = yield* sighted(yield* colleague, name);
  yield* asked(read.query.tickets.findFirst({ where: { id: ticketId, customerId }, columns: { id: true } }));
  yield* writer
    .insert(heldTickets)
    .values({ invoiceId, ticketId })
    .onConflictDoUpdate({ target: heldTickets.invoiceId, set: { ticketId } });
});

/** Leaves an invoice of the account alone as staff say. */
const begun = Effect.fnUntraced(function* (id: InvoiceId, { note, notify, respite, ticketId }: Holding) {
  yield* begin(id, respite);
  const invoice = yield* Ledger.invoiceOf(id);
  if (ticketId !== null) yield* agreedIn(invoice, ticketId);
  if (String.isNonEmpty(String.trim(note))) {
    const { messages } = yield* officeWording;
    yield* Notes.add({
      title: messages.vocabulary.respite[respite._tag],
      text: note,
      about: { _tag: "Invoice", id },
      reader: { _tag: "Everyone" },
      readersChange: false,
      pinned: false,
      days: null,
    });
  }
  if (notify) {
    yield* Jobs.mailCustomer(invoice.customerId, { _tag: "InvoiceHeld", invoiceId: id, respite: respite._tag });
  }
});

/** Leaves some invoices alone, and answers which of them it could not. */
export const hold = (ids: ReadonlyArray<InvoiceId>, holding: Holding) =>
  Billing.onEach(ids, (id) => begun(id, holding));

/** What the customer of an invoice notices of it being unpaid, besides what becomes of their services. */
const pursuit: ReadonlyArray<Pursuit["step"]> = ["reminder", "notice", "charge", "late_fee"];

/** The days on which something of that comes next for an invoice. */
const pursuedOn = (id: InvoiceId) =>
  Effect.map(Ahead.planOf(id), (steps) =>
    Array.flatMap(steps, ({ on, step }) => (Array.contains(pursuit, step) ? [on] : [])),
  );

/** What that would bring with it. */
export const foresee = Effect.fn("Holding.foresee")(function* (ids: ReadonlyArray<InvoiceId>, holding: Holding) {
  const found = yield* Effect.forEach(
    yield* Billing.ownersOf(ids),
    ({ id, invoices }) =>
      Consequences.witnessed(
        [id],
        withAccount(id)(
          Effect.map(
            Effect.forEach(invoices, (each) => Effect.andThen(begun(each, holding), pursuedOn(each))),
            (days) => ({ seen: Array.flatten(days), consequences: [] }),
          ),
        ),
      ),
    { concurrency: 4 },
  );
  const days = Array.flatMap(found, Struct.get("seen"));
  const from = Array.isReadonlyArrayNonEmpty(days) ? Array.min(days, Order.String) : null;
  return [
    { _tag: "Pursuit", from },
    ...Consequences.together(Array.map(found, Struct.get("consequences"))),
  ] satisfies Found;
});
