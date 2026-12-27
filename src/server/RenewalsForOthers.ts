/**
 * Domains that are renewed for whoever has them, and paid for by somebody else: a visitor, or another customer.
 *
 * The invoice is that of whoever pays, and nothing in the other account changes before it is paid, so that nobody makes
 * somebody else owe anything. Then the domain gets its years in the account that has it by that time.
 */
import { and, eq, isNull } from "drizzle-orm";
import { Array, Effect, Predicate, Struct } from "effect";

import * as CalendarDate from "#domain/CalendarDate";
import type { InvoiceId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import { isLiveDomain } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import * as Domains from "./Domains.ts";
import * as Invoices from "./Invoices.ts";
import { Jobs } from "./Jobs.ts";
import { refuse } from "./Ledger.ts";
import * as Newcomers from "./Newcomers.ts";
import { asked, auditAccount, first, inquiry, known, Office, operation, withAccount } from "./Operation.ts";
import { mostYears, type RenewalForOther } from "./Renewals.ts";

const { renewalsForOthers } = tables;

type Work = Omit<Extract<Job, { _tag: "RenewForOther" }>, "_tag">;

/** Writes down what an order renews for others. Answers with the lines that bill it. */
export const order = Effect.fn("RenewalsForOthers.order")(function* (renewals: ReadonlyArray<RenewalForOther>) {
  const writer = yield* Writer;
  const billed = yield* Effect.forEach(
    renewals,
    Effect.fnUntraced(function* ({ domain, lines, years }) {
      const { id: renewalForOtherId } = yield* known(
        first(
          writer
            .insert(renewalsForOthers)
            .values({ domainId: domain.id, name: domain.name, years })
            .returning({ id: renewalsForOthers.id }),
        ),
      );
      return Array.map(lines, (line): Invoices.Line => ({ ...line, kind: "domain_renew_other", renewalForOtherId }));
    }),
  );
  return Array.flatten(billed);
});

/**
 * Has the domains renewed that an invoice of the account has paid for. If staff look at the orders of new customers first,
 * they wait for that.
 */
export const bring = Effect.fn("RenewalsForOthers.bring")(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  const paid = yield* read.query.renewalsForOthers.findMany({
    where: { madeAt: { isNull: true }, lines: { invoiceId, ...Invoices.settled } },
    columns: { id: true },
  });
  if (Array.isReadonlyArrayEmpty(paid)) return;
  const placed = yield* read.query.orders.findFirst({ where: { invoiceId }, columns: { id: true } });
  if (yield* Newcomers.awaitsStaff(placed?.id ?? null)) return;
  yield* Effect.forEach(
    paid,
    ({ id: renewalId }) =>
      Jobs.use((jobs) =>
        jobs.offer({ _tag: "RenewForOther", renewalId, invoiceId }, { id: `renewForOther:${renewalId}` }),
      ),
    { discard: true },
  );
});

const find = Effect.fnUntraced(function* ({ invoiceId, renewalId: id }: Work) {
  const { read } = yield* Database;
  // Whoever has got their money back since then has not paid for it.
  return yield* asked(
    read.query.renewalsForOthers.findFirst({
      where: { id, lines: { invoiceId, ...Invoices.settled } },
      with: { domain: { columns: { id: true, customerId: true } } },
    }),
  );
});

/** Gives a domain of the account the years that somebody else has paid for. They take the place of a bill for them. */
const give = Effect.fnUntraced(function* (
  { id, years }: Pick<Effect.Success<ReturnType<typeof find>>, "id" | "years">,
  domain: Domains.Domain,
) {
  const writer = yield* Writer;
  const { now: madeAt, today } = yield* Office;
  const until = CalendarDate.addYears(domain.nextDue, years);
  if (!isLiveDomain(domain.status) || until > CalendarDate.addYears(today, mostYears)) {
    return yield* refuse("name_not_renewable");
  }
  const made = yield* writer
    .update(renewalsForOthers)
    .set({ madeAt })
    .where(and(eq(renewalsForOthers.id, id), isNull(renewalsForOthers.madeAt)))
    .returning({ id: renewalsForOthers.id });
  if (Array.isReadonlyArrayEmpty(made)) return undefined;
  yield* Domains.unbill(domain, "any");
  yield* Domains.update(domain.id, Domains.dueOn(until));
  yield* Domains.paid(domain.id);
  return yield* auditAccount({ _tag: "DomainRenewedByOther", ...Domains.reference(domain), years, until });
});

/** Renews a domain in the account that has it, once. What cannot be renewed any more is for staff to pay back. */
export const make = Effect.fn("RenewalsForOthers.make")((work: Work) =>
  operation(
    Effect.gen(function* () {
      const { domain, ...renewal } = yield* find(work);
      if (Predicate.isNull(domain)) return yield* refuse("name_not_renewable");
      return yield* withAccount(domain.customerId)(
        Effect.flatMap(Domains.domainFrom(domain.id), (found) => give(renewal, found)),
      );
    }),
  ),
);

/** The domain that a job is about. */
export const nameOf = (work: Work) => Effect.map(inquiry(find(work)), Struct.get("name"));
