/**
 * Which documents the national system for invoices is told of. The one of the operator's country, if it is in use, is told
 * of every invoice and of every note for one, which is noted in the transaction that issues it. `Clearing` tells it.
 * Until the system has taken a document, or knows of it where that is enough, its customer does not get it, and the mails
 * that would bring it wait here.
 */
import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { Array, Effect, Option, Predicate, Struct } from "effect";

import { accountName, type Buyer } from "#domain/Accounts";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import type { Document } from "#domain/Clearances";
import { categoryOf } from "#domain/Electronic";
import { Refused } from "#domain/Errors";
import type { ClearanceId, CorrectionId, InvoiceId } from "#domain/Ids";
import type { Job } from "#domain/Job";
import type { Settings } from "#domain/Settings";
import * as Tax from "#domain/Tax";
import type { CurrencyCode } from "#domain/Text";
import { shown } from "#localization/Sums";

import { Database, Writer } from "./database/Database.ts";
import { clearances, heldMails } from "./database/schema/index.ts";
import * as Electronic from "./Electronic.ts";
import { clear, Jobs } from "./Jobs.ts";
import * as JobStore from "./JobStore.ts";
import type { Invoice } from "./Ledger.ts";
import * as Modules from "./Modules.ts";
import { Account, first, Office } from "./Operation.ts";
import { wordingFor } from "./Wording.ts";

export type Clearance = typeof clearances.$inferSelect;

/** Everything that was told of an invoice and of its notes, the oldest first. */
export const ofInvoice = Effect.fn("Clearances.ofInvoice")(function* (invoiceId: InvoiceId) {
  const { read } = yield* Database;
  return yield* read.query.clearances.findMany({ where: { invoiceId }, orderBy: { id: "asc" } });
});

/**
 * The same for whoever changes them. Of two who do so at once, the second one sees what the first has made of them: a note
 * that is issued while its invoice is settled, or staff while the system answers.
 */
export const locked = Effect.fn("Clearances.locked")(function* (invoiceId: InvoiceId) {
  const writer = yield* Writer;
  return yield* writer
    .select()
    .from(clearances)
    .where(eq(clearances.invoiceId, invoiceId))
    .orderBy(clearances.id)
    .for("update");
});

/** Whether a system has refused a document and nobody has told it anew since. */
export const isRefused = and(
  eq(clearances.state, "refused"),
  isNotNull(clearances.detail),
  sql`not exists (
    select from ${clearances} as later
    where later.id > ${clearances.id} and later.invoice_id = ${clearances.invoiceId}
      and later.correction_id is not distinct from ${clearances.correctionId}
  )`,
);

/** How it stands with a document: what was noted of it last, as one that was refused can be told anew. */
export const standingOf = (all: ReadonlyArray<Clearance>, correctionId: CorrectionId | null) =>
  Array.findLast(all, (one) => one.correctionId === correctionId);

/** What one unit of a currency is worth in another by the rates that were published last, or else by those of the operator. */
const exchangeOf = Effect.fnUntraced(function* (from: CurrencyCode, to: CurrencyCode) {
  const { today } = yield* Office;
  if (from === to) return { rate: 1, on: today };
  const { read } = yield* Database;
  const all = yield* read.query.currencies.findMany({ where: { code: { in: [from, to] } } });
  const named = (code: CurrencyCode) => Array.findFirst(all, (currency) => currency.code === code);
  const { one, other } = yield* Effect.fromOption(
    Option.all({ one: named(from), other: named(to) }),
    () => new Refused({ rule: "national_currency_unknown" }),
  );
  return one.published === null || other.published === null || one.publishedOn === null || other.publishedOn === null
    ? { rate: other.rate / one.rate, on: today }
    : { rate: other.published / one.published, on: CalendarDate.min(one.publishedOn, other.publishedOn) };
});

const lacks = (rule: Refused["rule"]) => new Refused({ rule });

/** A document as the systems are told of it, whichever it is. What none of them can do without is refused. */
const told = Effect.fnUntraced(function* (
  invoice: Invoice,
  policy: Tax.Policy,
  payer: Buyer,
  document: Electronic.Document,
  national: CurrencyCode,
) {
  const { settings, now } = yield* Office;
  const { currency, customer } = yield* Account;
  const { companyAddress: from } = settings;
  if (from === null) return yield* lacks("einvoice_seller_address");
  if (settings.companyTaxId === "") return yield* lacks("einvoice_seller_tax_id");
  if (payer.address === null) return yield* lacks("einvoice_buyer_address");
  const wording = yield* wordingFor(
    { language: invoice.language, region: payer.address.country, timeZone: null },
    settings,
  );
  const lines = shown(invoice, document.lines, wording);
  const categorized = categoryOf(policy, document.totals, settings.untaxedCategory);
  const described = Array.map(
    Array.zip(lines, Tax.chargesByLine(policy, lines, document.totals)),
    ([{ amount, code, description, period, ...line }, taxes]) => {
      const category = categorized(line);
      const isTimed = period !== null && period.end > period.start;
      return category === null
        ? null
        : {
            description,
            code,
            category,
            period: isTimed ? { ...period, end: CalendarDate.addDays(period.end, -1) } : null,
            net: policy.inclusive
              ? Amount.subtract(amount, Amount.sumAll(Array.map(taxes, Struct.get("amount"))))
              : amount,
            taxes: Array.map(taxes, ({ name, ...tax }) => ({ ...tax, name: wording.translate(name) })),
          };
    },
  );
  if (!Array.every(described, Predicate.isNotNull)) return yield* lacks("einvoice_untaxed_category");
  const { receiving } = customer;
  return {
    ...Struct.pick(document, ["dueOn", "issuedOn", "kind", "note", "number", "paid"]),
    ...(yield* Electronic.paymentOf(invoice)),
    issuedAt: now,
    corrects: document.preceding,
    currency: Struct.pick(currency, ["code", "decimals"]),
    exchange: yield* exchangeOf(currency.code, national),
    seller: {
      name: settings.companyName,
      taxId: settings.companyTaxId,
      registration: settings.companyRegistration,
      address: from,
      email: settings.companyEmail ?? "",
      phone: settings.companyPhone ?? "",
    },
    buyer: {
      name: accountName(payer),
      isCompany: payer.company !== "",
      taxId: payer.taxId,
      address: payer.address,
      receivesAt: receiving.systemAddress,
    },
    lines: described,
    total: document.totals.total,
    reverseCharge: policy.reverseCharge,
    reason: wording.translate(settings.untaxedReason),
    purchaseOrder: invoice.purchaseOrder,
    reference: receiving.leitwegId ?? receiving.reference,
  } satisfies Document;
});

/** Whether the system is still to say something about a document. */
const isOpen = ({ settledAt }: Pick<Clearance, "settledAt">) => settledAt === null;

/** The system of the operator's country, if it is in use. */
export const nationalOf = ({ companyAddress }: Pick<Settings, "companyAddress">) =>
  companyAddress === null ? Effect.succeedNone : Modules.invoiceSystemFor(companyAddress.country);

/** The system that knows of an invoice is told of its notes as well. */
const systemFor = Option.match({
  onNone: () => Effect.flatMap(Office, ({ settings }) => nationalOf(settings)),
  onSome: ({ system }: Clearance) => Modules.invoiceSystemNamed(system),
});

/**
 * Has the system told of a document that is issued now. What only sells credit is a payment in advance for whatever is
 * bought later, and no supply. A note names who sells and who buys as its invoice did. It waits as long as the system has
 * not settled what came before it, and is of no use to a system that has refused the invoice. Answers whether the customer
 * has to wait for the document.
 */
export const order = Effect.fn("Clearances.order")(function* (
  invoice: Invoice,
  policy: Tax.Policy,
  payer: Buyer,
  document: Electronic.Document,
  correctionId: CorrectionId | null,
) {
  if (Array.every(invoice.items, ({ kind }) => kind === "funds")) return false;
  const writer = yield* Writer;
  const earlier = yield* locked(invoice.id);
  const original = standingOf(earlier, null);
  const found = yield* systemFor(original);
  if (Option.isNone(found)) return false;
  const { name, nature } = found.value;
  const { now } = yield* Office;
  const written = yield* told(invoice, policy, payer, document, nature.currency);
  const parties = Option.match(original, {
    onNone: () => ({}),
    onSome: (one) => Struct.pick(one.document, ["buyer", "seller"]),
  });
  const isUseless = !nature.isChained && Option.exists(original, ({ state }) => state === "refused");
  const waits = !nature.isChained && Array.some(earlier, isOpen);
  yield* writer.insert(clearances).values({
    system: name,
    invoiceId: invoice.id,
    correctionId,
    document: { ...written, ...parties },
    orderedAt: now,
    state: isUseless ? "refused" : "waiting",
    settledAt: isUseless ? now : null,
    dueAt: isUseless || waits ? null : now,
    isHeld: !isUseless,
  });
  if (!isUseless && !waits) yield* clear(name);
  return !isUseless;
});

/** Lets the customer have a document, which goes through Peppol then, and the mails go that would have brought it. */
export const release = Effect.fn("Clearances.release")(function* ({ correctionId, invoiceId }: Clearance) {
  const writer = yield* Writer;
  const all = yield* ofInvoice(invoiceId);
  const ids = Array.map(
    Array.filter(all, (one) => one.correctionId === correctionId),
    Struct.get("id"),
  );
  yield* writer.update(clearances).set({ isHeld: false }).where(inArray(clearances.id, ids));
  const mails = yield* writer
    .delete(heldMails)
    .where(inArray(heldMails.clearanceId, ids))
    .returning({ job: heldMails.job });
  yield* Effect.forEach(
    mails,
    ({ job }) => Effect.flatMap(JobStore.open(job), (mail) => Jobs.use((jobs) => jobs.offer(mail))),
    { discard: true },
  );
  yield* Electronic.startDelivery(invoiceId, correctionId);
});

/** Keeps a mail until its documents may go. Answers whether it is kept, as they may go by now. */
export const hold = Effect.fn("Clearances.hold")(function* (
  awaited: Array.NonEmptyReadonlyArray<ClearanceId>,
  mail: Extract<Job, { readonly _tag: "Mail" }>,
) {
  const writer = yield* Writer;
  const held = yield* first(
    writer
      .select({ id: clearances.id })
      .from(clearances)
      .where(and(inArray(clearances.id, awaited), eq(clearances.isHeld, true)))
      .orderBy(clearances.id)
      .limit(1)
      .for("share"),
  );
  if (held === undefined) return false;
  yield* writer
    .insert(heldMails)
    .values({ id: mail.id, clearanceId: held.id, ...(yield* JobStore.seal(mail)) })
    .onConflictDoNothing();
  return true;
});
