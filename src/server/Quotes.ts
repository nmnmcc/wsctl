/**
 * Quotes, which staff write for customers and for people who may become
 * customers, and which staff and customers make of what they would order. One
 * that is accepted becomes an invoice, once, and an order if it sells something.
 */
import { and, between, count, eq, gte, inArray, isNotNull, isNull, lte, ne, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Option, pipe, Predicate, Result, Struct } from "effect";

import { isAsked } from "#domain/AllBut";
import * as Amount from "#domain/Amount";
import * as CalendarDate from "#domain/CalendarDate";
import { NotFound, Refused } from "#domain/Errors";
import type { CustomerId, QuoteId } from "#domain/Ids";
import { type Currency, perhaps } from "#domain/Money";
import type { OrderToQuote } from "#domain/Orders";
import { type InParts, oneMore, pageOf } from "#domain/Page";
import {
  amountOf,
  type Deposit,
  divided,
  type OwnQuoteAcceptance,
  type OwnQuoteEntry,
  type OwnQuoteFilter,
  type OwnQuoteState,
  type OwnQuoteSummary,
  type Prospect,
  type QuoteAcceptance,
  type QuoteCounts,
  type QuoteCountsFilter,
  type QuoteSelection,
  type QuotedChange,
  type QuoteDelivery,
  type QuoteInput,
  type QuoteLine,
  type QuoteMessageView,
  type QuoteNote,
  type QuoteRead,
  type QuoteReminder,
  remindersOf,
  type QuoteSetback,
  type QuoteView,
  type StaffQuoteEntry,
  type StaffQuoteFilter,
  type StaffQuoteView,
  usualDays,
} from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import type { CustomerName } from "#domain/Reference";
import type { SaleToQuote } from "#domain/Selling";
import type { Settings } from "#domain/Settings";
import * as Tax from "#domain/Tax";
import type { Taxed } from "#domain/TaxRules";
import { QuoteStage } from "#domain/Vocabulary";
import { counted } from "#localization/Counted";
import { priceWithTerm } from "#localization/Priced";

import * as Acceptance from "./Acceptance.ts";
import * as Accounts from "./Accounts.ts";
import { actingAdmin, Actor } from "./Actor.ts";
import * as Assessing from "./Assessing.ts";
import * as Authors from "./Authors.ts";
import * as Carts from "./Carts.ts";
import * as Consequences from "./Consequences.ts";
import * as Corrections from "./Corrections.ts";
import { Database, Writer } from "./database/Database.ts";
import { narrowed } from "./database/Narrowed.ts";
import * as tables from "./database/schema/index.ts";
import { after, given, matching, searchable } from "./database/Search.ts";
import * as HeldOrders from "./HeldOrders.ts";
import * as Invoices from "./Invoices.ts";
import * as Issuing from "./Issuing.ts";
import { mail, mailCustomer, mailStaff } from "./Jobs.ts";
import * as Ledger from "./Ledger.ts";
import * as Limits from "./Limits.ts";
import { requireProvenActor } from "./Logins.ts";
import {
  Account,
  accountWording,
  asked,
  audit,
  auditAccount,
  first,
  known,
  ofAccount,
  Office,
  operation,
  withAccount,
} from "./Operation.ts";
import * as Ordering from "./Ordering.ts";
import * as Orders from "./Orders.ts";
import { verifyPlace } from "./Places.ts";
import * as QuotedProducts from "./QuotedProducts.ts";
import { invoiceMention, invoiceName, ofCustomer, ofOrder, ofService, serviceName } from "./Reference.ts";
import * as Tokens from "./security/Tokens.ts";
import * as Selling from "./Selling.ts";
import * as ServiceChanges from "./ServiceChanges.ts";
import * as Services from "./Services.ts";
import * as Taxes from "./Taxes.ts";
import { ofTerms } from "./Terms.ts";
import * as TermsOfService from "./TermsOfService.ts";
import * as TimeToPay from "./TimeToPay.ts";
import * as Upgrades from "./Upgrades.ts";
import { wordingFor } from "./Wording.ts";
import { newestYear, yearOf } from "./Years.ts";

const { admins, currencies, customers, quoteChanges, quoteOrders, quotes, quoteItems } = tables;

export type Quote = typeof quotes.$inferSelect;

const ownerOf = Effect.fnUntraced(function* (id: QuoteId) {
  const writer = yield* Writer;
  const found = yield* asked(writer.query.quotes.findFirst({ where: { id }, columns: { customerId: true } }));
  return found.customerId;
});

/** A quote that is for the given account or for none, and that nobody else changes meanwhile. */
const locked = Effect.fnUntraced(function* (id: QuoteId, customerId: CustomerId | null) {
  const writer = yield* Writer;
  const isFor = Predicate.isNull(customerId) ? isNull(quotes.customerId) : eq(quotes.customerId, customerId);
  return yield* asked(
    first(
      writer
        .select()
        .from(quotes)
        .where(and(eq(quotes.id, id), isFor))
        .for("update"),
    ),
  );
});

/** Does something with a quote. The account that it is for is locked first, as in every other operation. */
export const withQuote = Effect.fnUntraced(function* <A, E, R>(
  id: QuoteId,
  effect: (quote: Quote) => Effect.Effect<A, E, R>,
) {
  const customerId = yield* ownerOf(id);
  const work = Effect.flatMap(locked(id, customerId), effect);
  return yield* Predicate.isNull(customerId) ? work : withAccount(customerId)(work);
});

/** Nobody accepts what they have not read. */
export const unlessChanged = ({ version }: Quote, read: QuoteRead) =>
  version === read.version ? Effect.void : Ledger.refuse("quote_changed");

/** Nothing changes any more about a quote that has become an invoice. */
export const unlessAccepted = ({ stage }: Quote) =>
  stage === "accepted" ? Ledger.refuse("quote_accepted") : Effect.void;

export const nameOf = ({ id, number }: Pick<Quote, "id" | "number">) => ({ quoteId: id, quote: number });

type Line = Omit<typeof quoteItems.$inferInsert, "id" | "quoteId">;

/** How a line is kept that staff have written. */
const written = ({ product, ...line }: QuoteLine): Line => ({ ...line, ...QuotedProducts.keptOf(product) });

const addLines = Effect.fnUntraced(function* (quoteId: QuoteId, lines: ReadonlyArray<Line>) {
  const writer = yield* Writer;
  yield* writer.insert(quoteItems).values(Array.map(lines, (line) => ({ ...line, quoteId })));
});

const kept = (reminder: QuoteReminder | null) => ({
  remindDays: reminder?.days ?? null,
  remindTimes: reminder?.times ?? null,
});

/** When the reader of a quote is reminded of it, as long as nobody has said that of this one. */
const usualReminder = Effect.map(Office, ({ settings: { remindQuotes } }) =>
  kept(Predicate.isNull(remindQuotes) ? null : { days: remindQuotes, times: 1 }),
);

/**
 * Nobody else reads what one reader and the staff have written to each other, so the quote is duplicated for them. Somebody
 * who has got an account meanwhile is still the same one.
 */
const requireSameReader = Effect.fnUntraced(function* ({ customerId, id, prospect }: Quote, { recipient }: QuoteInput) {
  const writer = yield* Writer;
  const isSame =
    recipient._tag === "Customer"
      ? prospect !== null || recipient.id === customerId
      : recipient.prospect.email === prospect?.email;
  const isDiscussed =
    !isSame &&
    (yield* writer.query.quoteMessages.findFirst({ where: { quoteId: id }, columns: { id: true } })) !== undefined;
  return isDiscussed ? yield* Ledger.refuse("quote_discussed") : undefined;
});

/** What a quote keeps. The address of whoever has no account yet decides about the taxes. */
const valuesOf = Effect.fnUntraced(function* ({
  deposit,
  introduction,
  notes,
  recipient,
  reminder,
  staffNotes,
  steps,
  subject,
  validUntil,
}: QuoteInput) {
  return {
    subject,
    validUntil,
    introduction,
    notes,
    staffNotes,
    steps,
    depositShare: deposit?.share ?? null,
    restAfter: deposit?.restAfter ?? null,
    ...(reminder === undefined ? {} : kept(reminder)),
    ...(recipient._tag === "Customer"
      ? { customerId: recipient.id, prospect: null, currency: null }
      : {
          customerId: null,
          prospect: { ...recipient.prospect, address: yield* verifyPlace(recipient.prospect.address) },
          currency: recipient.currency,
        }),
  };
});

type Values = Omit<typeof quotes.$inferInsert, "number">;

/** A number that says nothing of how many quotes there are. */
export const newNumber = Tokens.text(10, "0123456789");

const add = Effect.fnUntraced(function* (values: Values, lines: ReadonlyArray<Line>) {
  const writer = yield* Writer;
  const number = yield* newNumber;
  const { id } = yield* known(
    first(
      writer
        .insert(quotes)
        .values({ ...(yield* usualReminder), ...values, number })
        .returning({ id: quotes.id }),
    ),
  );
  yield* addLines(id, lines);
  return { id, number };
});

/** Writes a quote for staff, who send it later. */
const insert = Effect.fnUntraced(function* (values: Values, lines: ReadonlyArray<Line>) {
  const { id, number } = yield* add(values, lines);
  yield* audit({ _tag: "RecordSaved", record: "quote", name: number }, values.customerId);
  return id;
});

type Change = typeof quoteChanges.$inferSelect;
type Order = typeof quoteOrders.$inferSelect;

/** What a quote changes about a service, if it does. */
const changeOf = Effect.fnUntraced(function* (quoteId: QuoteId) {
  const writer = yield* Writer;
  return yield* writer.query.quoteChanges.findFirst({ where: { quoteId } });
});

/** What is ordered with a quote that was made of a cart, if it is one. */
const orderOf = Effect.fnUntraced(function* (quoteId: QuoteId) {
  const writer = yield* Writer;
  return yield* writer.query.quoteOrders.findFirst({ where: { quoteId } });
});

/** Whether the quote is of a whole order. */
const isOrder = (id: QuoteId) => Effect.map(orderOf(id), Predicate.isNotUndefined);

/** Whether something new is ordered as soon as the quote is accepted: the order that it is of, or what its lines sell. */
const placesOrder = Effect.fnUntraced(function* (id: QuoteId) {
  const writer = yield* Writer;
  const where = { quoteId: id, productId: { isNotNull: true } } as const;
  return (yield* isOrder(id)) || (yield* writer.query.quoteItems.findFirst({ where })) !== undefined;
});

/** Such an order is held as it was put together. Whoever wants another one makes another quote. */
export const unlessOrder = (id: QuoteId) =>
  Effect.flatMap(isOrder(id), (is) => (is ? Ledger.refuse("quote_of_order") : Effect.void));

const wrong = (part: keyof QuoteInput) => new Refused({ rule: "quote_of_change", part });

/**
 * A quote that changes a service stays with its customer, is paid at once, and ends before the service is due again, as
 * the price is another one then.
 */
const requireFitting = (
  { deposit, lines, recipient, validUntil }: QuoteInput,
  customerId: CustomerId | null,
  change: Pick<Change, "previousDue"> | undefined,
) => {
  const changes = Array.filter(lines, ({ isChange }) => isChange === true);
  if (changes.length !== (change === undefined ? 0 : 1)) return Effect.fail(wrong("lines"));
  if (change === undefined) return Effect.void;
  // One invoice pays for one order.
  if (Array.some(lines, ({ product }) => Predicate.isNotNullish(product))) return Effect.fail(wrong("lines"));
  if (recipient._tag === "Prospect" || recipient.id !== customerId) return Effect.fail(wrong("recipient"));
  if (deposit !== null) return Effect.fail(wrong("deposit"));
  const { previousDue } = change;
  return Predicate.isNull(previousDue) || CalendarDate.isBefore(validUntil, previousDue)
    ? Effect.void
    : Effect.fail(wrong("validUntil"));
};

/** Writes a quote, which only staff see until it is sent. */
export const create = Effect.fn("Quotes.create")(function* (input: QuoteInput) {
  yield* requireFitting(input, null, undefined);
  yield* QuotedProducts.requireSold(input);
  return yield* insert(yield* valuesOf(input), Array.map(input.lines, written));
});

/** Writes a quote for a change of a service. What the change costs today holds for as long as the quote. */
export const offerChange = Effect.fn("Quotes.offerChange")(({ serviceId, ...wanted }: QuotedChange) =>
  Services.withOwnerOf(serviceId)(
    Effect.gen(function* () {
      const writer = yield* Writer;
      const { customer } = yield* Account;
      const { today } = yield* Office;
      const wording = yield* accountWording;
      const { change, due, name, recurring, taxed } = yield* Upgrades.offer(serviceId, wanted);
      const { previousDue } = change;
      const usual = CalendarDate.addDays(today, usualDays);
      const last = Predicate.isNull(previousDue) ? usual : CalendarDate.addDays(previousDue, -1);
      const line = {
        description: name,
        details: wording.messages.invoice.priceThen(priceWithTerm(wording, recurring, change.cycle)),
        quantity: 1,
        unitPrice: due,
        discount: Rate.zero,
        ...taxed,
        isChange: true,
      };
      const values = { customerId: customer.id, subject: name, validUntil: CalendarDate.min(usual, last) };
      const quoteId = yield* insert(values, [line]);
      yield* writer.insert(quoteChanges).values({ ...change, quoteId });
      return quoteId;
    }),
  ),
);

/**
 * Changes a quote. One that was sent already changes for its reader too, so that it has another version. A draft is saved
 * while it is written, and nobody else has read it.
 */
export const edit = Effect.fn("Quotes.edit")((id: QuoteId, input: QuoteInput) =>
  withQuote(
    id,
    Effect.fnUntraced(function* (quote) {
      yield* unlessAccepted(quote);
      yield* unlessOrder(id);
      yield* requireSameReader(quote, input);
      yield* requireFitting(input, quote.customerId, yield* changeOf(id));
      yield* QuotedProducts.requireSold(input);
      const writer = yield* Writer;
      const isDraft = quote.stage === "draft";
      const values = yield* valuesOf(input);
      yield* writer
        .update(quotes)
        .set({ ...values, writtenAt: sql`now()`, version: isDraft ? quote.version : quote.version + 1 })
        .where(eq(quotes.id, id));
      yield* writer.delete(quoteItems).where(eq(quoteItems.quoteId, id));
      yield* addLines(id, Array.map(input.lines, written));
      if (isDraft) return;
      yield* audit({ _tag: "RecordSaved", record: "quote", name: quote.number }, values.customerId);
    }),
  ),
);

/** Writes the same quote once more, for the same reader, as a draft of its own. */
export const duplicate = Effect.fn("Quotes.duplicate")(function* (id: QuoteId) {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const { change, items, order, ...quote } = yield* asked(
    read.query.quotes.findFirst({
      where: { id },
      columns: {
        customerId: true,
        prospect: true,
        currency: true,
        subject: true,
        introduction: true,
        notes: true,
        staffNotes: true,
        depositShare: true,
        restAfter: true,
        remindDays: true,
        remindTimes: true,
        steps: true,
      },
      with: {
        change: true,
        order: { columns: { quoteId: true } },
        items: { columns: { id: false, quoteId: false }, orderBy: { id: "asc" } },
      },
    }),
  );
  if (order !== null) return yield* Ledger.refuse("quote_of_order");
  // It costs something else by now, so it is offered anew on the page of the service.
  if (change !== null) return yield* Ledger.refuse("quote_of_change");
  return yield* insert({ ...quote, validUntil: CalendarDate.addDays(today, usualDays) }, items);
});

/** Writes down for staff what the reader of a quote is not told, also once it is accepted. */
export const keepNote = Effect.fn("Quotes.keepNote")((id: QuoteId, { staffNotes }: QuoteNote) =>
  withQuote(
    id,
    Effect.fnUntraced(function* (quote) {
      if (staffNotes === quote.staffNotes) return;
      const writer = yield* Writer;
      yield* writer.update(quotes).set({ staffNotes }).where(eq(quotes.id, id));
      yield* audit({ _tag: "RecordSaved", record: "quote", name: quote.number }, quote.customerId);
    }),
  ),
);

export const remove = Effect.fn("Quotes.remove")((id: QuoteId) =>
  withQuote(
    id,
    Effect.fnUntraced(function* (quote) {
      yield* unlessAccepted(quote);
      const writer = yield* Writer;
      yield* writer.delete(quotes).where(eq(quotes.id, id));
      yield* audit({ _tag: "RecordDeleted", record: "quote", name: quote.number }, quote.customerId);
    }),
  ),
);

const tellReader = ({ customerId, id }: Quote, _tag: "QuoteDelivered" | "QuoteEnding") =>
  Predicate.isNull(customerId)
    ? mail({ _tag: "Prospect", quoteId: id }, { _tag, quoteId: id })
    : mailCustomer(customerId, { _tag, quoteId: id });

/** When the reader of a quote is reminded of it. */
const reminderOf = ({ remindDays: days, remindTimes: times }: Pick<Quote, "remindDays" | "remindTimes">) =>
  Predicate.isNull(days) || Predicate.isNull(times) ? null : { days, times };

/** What decides when its reader is reminded the next time. */
const ofReminder = { remindDays: true, remindTimes: true, stage: true, toldOn: true, validUntil: true } as const;

/**
 * The day on which the reader of a quote is reminded the next time that it ends. Nothing if that was done, or is not to be.
 * Whoever gets a quote with a few days left reads that then, so that no reminder is still open from before.
 */
const remindOn = Effect.fnUntraced(function* (quote: Pick<Quote, keyof typeof ofReminder>) {
  const { today } = yield* Office;
  const { stage, validUntil } = quote;
  const reminder = reminderOf(quote);
  const toldOn = stage === "draft" ? today : stage === "delivered" ? quote.toldOn : null;
  if (reminder === null || toldOn === null || validUntil < today) return null;
  return pipe(
    remindersOf(validUntil, reminder),
    Array.findFirst((day) => day > toldOn),
    Option.match({ onNone: () => null, onSome: (day) => CalendarDate.max(day, today) }),
  );
});

/** The quotes of which their readers are to be reminded. */
export const unreminded = Effect.gen(function* () {
  const { read } = yield* Database;
  const { today } = yield* Office;
  const ending = yield* read.query.quotes.findMany({
    where: {
      stage: "delivered",
      RAW: ({ remindDays, validUntil }) => between(validUntil, today, sql`${today}::date + ${remindDays}`),
    },
    columns: { id: true, ...ofReminder },
    orderBy: { id: "asc" },
  });
  return yield* Effect.filter(ending, (quote) => Effect.map(remindOn(quote), (day) => day === today));
}).pipe(Effect.withSpan("Quotes.unreminded"));

/** Reminds the reader of a quote that it ends soon, unless it was answered or changed meanwhile. */
export const remind = Effect.fn("Quotes.remind")((id: QuoteId) =>
  withQuote(
    id,
    Effect.fnUntraced(function* (quote) {
      const { today } = yield* Office;
      if (quote.stage !== "delivered" || (yield* remindOn(quote)) !== today) return;
      const writer = yield* Writer;
      yield* writer.update(quotes).set({ toldOn: today }).where(eq(quotes.id, id));
      yield* tellReader(quote, "QuoteEnding");
    }),
  ),
);

/** Whatever the customer has written about a quote no longer waits for the staff. */
const answered = { askedAt: null };

/** Shows a quote to whom it is for, and tells them. */
const deliver = (id: QuoteId) =>
  withQuote(
    id,
    Effect.fnUntraced(function* (quote) {
      yield* unlessAccepted(quote);
      const { now, today } = yield* Office;
      if (CalendarDate.isBefore(quote.validUntil, today)) return yield* Ledger.refuse("quote_expired");
      const writer = yield* Writer;
      yield* writer
        .update(quotes)
        .set({
          stage: "delivered",
          toldOn: today,
          sentAt: now,
          senderId: yield* actingAdmin,
          closedFor: "",
          ...answered,
        })
        .where(eq(quotes.id, id));
      yield* tellReader(quote, "QuoteDelivered");
      return yield* audit({ _tag: "QuoteDelivered", ...nameOf(quote) }, quote.customerId);
    }),
  );

/** Sends a quote, as it is or with what it is to say from now on. One that was declined can be offered again. */
export const send = Effect.fn("Quotes.send")(function* (id: QuoteId, { edit: input }: QuoteDelivery = {}) {
  if (input !== undefined) yield* edit(id, input);
  return yield* deliver(id);
});

/** Writes a quote of what a customer would order, and sends it to whoever decides about that. */
const offerOrder = Effect.fnUntraced(function* ({ days, language, note, recipient, ...wanted }: OrderToQuote) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { now, today } = yield* Office;
  // Otherwise wsctl would write to anybody, for somebody who has come with any address.
  if (Predicate.isNotNull(recipient)) yield* requireProvenActor;
  // Each can send words of the customer to any address, so there are fewer of them than of anything else.
  yield* Limits.allow(["quote", customer.id], { limit: 20, window: "1 day" });
  const { lines, name, order, registers } = yield* HeldOrders.hold(wanted);
  const validUntil = CalendarDate.addDays(today, days);
  const { id, number } = yield* add(
    {
      customerId: customer.id,
      subject: name,
      stage: "delivered",
      sentAt: now,
      validUntil,
      toldOn: today,
      notes: note,
    },
    lines,
  );
  yield* writer.insert(quoteOrders).values({ quoteId: id, held: yield* HeldOrders.seal(order), registers });
  yield* mail(
    Predicate.isNull(recipient)
      ? { _tag: "Owner", customerId: customer.id }
      : { _tag: "Payer", customerId: customer.id, language, to: recipient },
    { _tag: "QuoteShared", quoteId: id },
  );
  yield* auditAccount({ _tag: "QuoteMade", quoteId: id, quote: number, recipient, until: validUntil });
  return id;
});

/**
 * Quotes what a customer would order. It is ordered first and that is taken back, so that nobody accepts what cannot be
 * ordered as it is.
 */
export const quoteOrder = Effect.fn("Quotes.quoteOrder")(function* (customerId: CustomerId, wanted: OrderToQuote) {
  yield* Consequences.foreseen(
    [customerId],
    withAccount(customerId)(
      Effect.gen(function* () {
        const { order } = yield* HeldOrders.hold(wanted);
        yield* Orders.admit;
        return yield* HeldOrders.place(order, {});
      }),
    ),
  );
  return yield* operation(withAccount(customerId)(Effect.tap(offerOrder(wanted), () => Carts.takeOut(wanted.cart))));
});

/** What a quote of a sale holds, in the words in which a cart is held. */
const saleOf = Effect.fnUntraced(function* ({
  cart: { reduction, ...cart },
  notes,
  registrant,
}: Omit<SaleToQuote, "remark">) {
  const promotion = yield* Selling.codeOf(reduction);
  return { cart: { ...cart, promotion }, notes, registrant, referrer: null, isByStaff: true };
});

/** Writes a quote of what staff would sell to a customer, who read it and send it later. */
const offerSale = Effect.fnUntraced(function* ({ remark, ...sale }: SaleToQuote) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  const { lines, name, order, registers } = yield* HeldOrders.hold(yield* saleOf(sale));
  const validUntil = CalendarDate.addDays(today, usualDays);
  const quoteId = yield* insert({ customerId: customer.id, subject: name, validUntil, staffNotes: remark }, lines);
  yield* writer.insert(quoteOrders).values({ quoteId, held: yield* HeldOrders.seal(order), registers });
  return quoteId;
});

/** Quotes what staff would sell, which is ordered and taken back first as well. */
export const quoteSale = Effect.fn("Quotes.quoteSale")(function* (customerId: CustomerId, wanted: SaleToQuote) {
  yield* Consequences.foreseen(
    [customerId],
    withAccount(customerId)(
      Effect.gen(function* () {
        const { order } = yield* HeldOrders.hold(yield* saleOf(wanted));
        return yield* HeldOrders.place(order, {});
      }),
    ),
  );
  return yield* operation(withAccount(customerId)(offerSale(wanted)));
});

/** The deposit that a quote asks for, if any. */
const depositOf = ({ depositShare: share, restAfter }: Pick<Quote, "depositShare" | "restAfter">): Deposit | null =>
  Predicate.isNull(share) || Predicate.isNull(restAfter) ? null : { share, restAfter };

type Reckoned = ReturnType<typeof Tax.estimate>;

/**
 * What the lines of a quote come to as they are billed: on one invoice, or on one for the deposit and one for the rest, each
 * with its own taxes.
 */
const reckoned = Effect.fnUntraced(function* <E, R>(
  quote: Pick<Quote, "depositShare" | "restAfter">,
  lines: ReadonlyArray<Tax.Line>,
  totalsOf: (part: ReadonlyArray<Tax.Line>, invoice: "deposit" | "invoice") => Effect.Effect<Reckoned, E, R>,
) {
  const terms = depositOf(quote);
  if (Predicate.isNull(terms)) return { ...(yield* totalsOf(lines, "invoice")), deposit: null };
  const parts = divided(lines, terms);
  const now = yield* totalsOf(parts.now, "deposit");
  const rest = yield* totalsOf(parts.rest, "invoice");
  return {
    ...Tax.both(now, rest),
    isEstimate: now.isEstimate || rest.isEstimate,
    deposit: { ...terms, now: now.total, rest: rest.total },
  };
});

/** Raises what a quote of the account becomes: one invoice, or one for the deposit and one for the rest. */
const fulfil = Effect.fnUntraced(function* (
  quote: Quote,
  {
    beginsAtOnce,
    due: wanted,
    notify,
    purchaseOrder,
    told,
    total,
  }: Omit<QuoteAcceptance, "told" | "version"> & Pick<Quote, "told">,
) {
  const writer = yield* Writer;
  const { customer } = yield* Account;
  const { today } = yield* Office;
  if (Predicate.isNotNull(wanted) && wanted < today) return yield* Ledger.refuse("due_too_early");
  if (Predicate.isNotNull(told) && told.on > today) return yield* Ledger.refuse("time_in_future");
  const wording = yield* accountWording;
  const { format, messages } = wording;
  const items = yield* writer.query.quoteItems.findMany({
    where: { quoteId: quote.id },
    with: QuotedProducts.ofItem,
    orderBy: { id: "asc" },
  });
  const contents = Array.map(items, ({ description, id, isChange, quantity, taxable, taxClassId, ...price }) => ({
    id,
    isChange,
    line: {
      description: counted(wording, description, quantity),
      amount: amountOf({ ...price, quantity }),
      taxable,
      taxClassId,
    },
  }));
  // Once its invoice is paid, the service is changed.
  const [change] = yield* Effect.forEach(
    Array.filter(contents, Struct.get("isChange")),
    Effect.fnUntraced(function* ({ line }) {
      const offered = yield* known(changeOf(quote.id));
      if (Predicate.isNotNull(offered.serviceId)) yield* ServiceChanges.withdrawWhole(offered.serviceId);
      return yield* Upgrades.accepted(offered, line, beginsAtOnce);
    }),
  );
  const { taxes } = yield* Taxes.ofAccount(customer);
  const totals = yield* reckoned(quote, Array.flatMap(items, QuotedProducts.billedAs), (part) =>
    Assessing.totals({ ...Struct.pick(customer, ["id", "currency"]), taxes }, part),
  );
  yield* Ledger.asTold(total, totals.total);
  const sold = yield* QuotedProducts.order(items, totals, beginsAtOnce === undefined ? {} : { beginsAtOnce });
  const soldAs = sold === null ? undefined : { id: sold.order.id, isConfirmed: Ordering.hasRight(sold.order) };
  const lines = Array.flatMap(contents, ({ id, isChange, line }): ReadonlyArray<Invoices.Line> => {
    if (isChange && change !== undefined) return [change.line];
    const own = sold?.linesFor(id) ?? [];
    return Array.isReadonlyArrayNonEmpty(own) ? own : [{ ...line, kind: "manual" }];
  });
  const raise = (
    part: ReadonlyArray<Invoices.Line>,
    due: CalendarDate.CalendarDate,
    sum: Amount.Amount,
    ordered?: Invoices.Bill["order"],
  ) =>
    Invoices.raise({
      told: sum,
      order: ordered,
      gateway: change?.gateway,
      payMethodId: change?.payMethodId,
      lines: part,
      due,
      notes,
      purchaseOrder,
      announce: notify,
    });
  const dueOn = wanted ?? (yield* TimeToPay.forOrder(change?.gateway ?? null));
  const notes = messages.invoice.quote(quote.number, quote.subject);
  // It comes before the invoices, of which it speaks.
  if (notify) yield* mailCustomer(customer.id, { _tag: "QuoteAccepted", quoteId: quote.id });
  const { deposit } = totals;
  const named = (part: ReadonlyArray<Invoices.Line>, name: (share: string, what: string) => string, share: Rate.Rate) =>
    Array.map(part, (line) => ({ ...line, description: name(format.rate(share), line.description) }));
  const raiseBoth = Effect.fnUntraced(function* (terms: NonNullable<typeof deposit>) {
    const { now, rest } = divided(lines, terms);
    const due = yield* raise(named(now, messages.invoice.deposit, terms.share), dueOn, terms.now, soldAs);
    const later = yield* raise(
      // What is set up gets its time with the deposit.
      Array.map(named(rest, messages.invoice.rest, Rate.Rate.make(Rate.whole - terms.share)), (line): Invoices.Line =>
        line.kind === "service" ? { ...line, kind: "rest" } : line,
      ),
      CalendarDate.addDays(dueOn, terms.restAfter),
      terms.rest,
    );
    return { due, invoiceId: later.id, depositInvoiceId: due.id };
  });
  const order = yield* orderOf(quote.id);
  const place = Effect.fnUntraced(function* ({ held }: Pick<Order, "held">) {
    yield* Orders.admit;
    const opened = yield* HeldOrders.open(held);
    const { invoice, order: placed } = yield* HeldOrders.place(opened, {
      announce: notify,
      ...(beginsAtOnce === undefined ? {} : { beginsAtOnce }),
      notes,
      purchaseOrder,
    });
    yield* Ledger.asTold(totals.total, invoice.total);
    // What was filled in is kept with the services and the domains from now on.
    yield* writer.delete(quoteOrders).where(eq(quoteOrders.quoteId, quote.id));
    if (Predicate.isNotNull(wanted) && wanted !== invoice.dueOn) yield* Invoices.defer(invoice.id, wanted);
    if (opened.isByStaff) yield* Acceptance.acceptOwn(placed.id);
    return invoice;
  });
  const raiseAll = raise(lines, dueOn, totals.total, change?.order ?? soldAs);
  const raiseOne = Effect.map(order === undefined ? raiseAll : place(order), (invoice) => ({
    due: invoice,
    invoiceId: invoice.id,
    depositInvoiceId: null,
  }));
  const { due, ...invoices } = yield* Predicate.isNull(deposit) ? raiseOne : raiseBoth(deposit);
  yield* writer
    .update(quotes)
    .set({ stage: "accepted", told, closedFor: "", ...invoices, ...answered })
    .where(eq(quotes.id, quote.id));
  yield* audit({ _tag: "QuoteAccepted", ...nameOf(quote), ...Ledger.reference(due) }, quote.customerId);
  // Staff have agreed on it when they wrote the quote, so nobody has to look at it once more.
  if (sold !== null) yield* Acceptance.acceptOwn(sold.order.id);
  return due.id;
});

const setbacks = { on_hold: "QuoteHeld", lost: "QuoteDeclined", withdrawn: "QuoteWithdrawn" } as const;

/** Nobody can accept the quote any more, until it is sent again. */
const close = Effect.fnUntraced(function* (quote: Quote, { reason, stage }: QuoteSetback) {
  const writer = yield* Writer;
  yield* writer
    .update(quotes)
    .set({ stage, closedFor: reason, ...answered })
    .where(eq(quotes.id, quote.id));
  yield* audit({ _tag: setbacks[stage], ...nameOf(quote) }, quote.customerId);
});

/** Whether a quote is for somebody who has no account yet. */
export const isForStranger = (id: QuoteId) => Effect.map(ownerOf(id), Predicate.isNull);

/** Has a quote for somebody without an account belong to one. */
export const assign = Effect.fnUntraced(function* (id: QuoteId, customerId: CustomerId) {
  const writer = yield* Writer;
  yield* writer.update(quotes).set({ customerId, prospect: null, currency: null }).where(eq(quotes.id, id));
});

/** Gives somebody an account of whom only the quote knows. */
const welcome = Effect.fnUntraced(function* (id: QuoteId, { isKnown = false }: Pick<QuoteAcceptance, "isKnown">) {
  const { currency, prospect } = yield* locked(id, null);
  // The database makes sure that such a quote has both.
  const person = yield* known(
    Effect.succeed(Predicate.isNull(prospect) || Predicate.isNull(currency) ? undefined : { ...prospect, currency }),
  );
  const customerId = yield* Accounts.create({
    ...person,
    reading: "",
    phone: null,
    timeZone: null,
    marketing: "none",
    isKnown,
  });
  yield* assign(id, customerId);
  return customerId;
});

/**
 * Accepts a quote for its recipient, such as after a call. Staff may do that also with one that has expired, and with one for
 * somebody without an account, who gets one with it.
 */
export const acceptFor = Effect.fn("Quotes.acceptFor")(function* (id: QuoteId, acceptance: QuoteAcceptance) {
  const customerId = (yield* ownerOf(id)) ?? (yield* welcome(id, acceptance));
  return yield* withAccount(customerId)(
    Effect.gen(function* () {
      const quote = yield* locked(id, customerId);
      yield* unlessAccepted(quote);
      yield* unlessChanged(quote, acceptance);
      return yield* fulfil(quote, acceptance);
    }),
  );
});

/**
 * Notes that a quote waits, was not wanted, or is not offered any more. What nobody has received is a draft, and stays
 * one.
 */
export const setBack = Effect.fn("Quotes.setBack")((id: QuoteId, setback: QuoteSetback) =>
  withQuote(id, (quote) =>
    quote.stage === "draft"
      ? Ledger.refuse("quote_not_sent")
      : Effect.andThen(unlessAccepted(quote), close(quote, setback)),
  ),
);

/** A quote that the account has received. */
export const received = Effect.fnUntraced(function* (id: QuoteId) {
  const { customer } = yield* Account;
  const quote = yield* locked(id, customer.id);
  return quote.stage === "draft" ? yield* new NotFound() : quote;
});

/**
 * Keeps that a quote was opened by whom it is for. It is the same visit for an hour. Once it is accepted nobody waits for
 * that any more.
 */
export const noteOpening = Effect.fnUntraced(function* (quote: Quote, visitor: string) {
  if (quote.stage === "accepted" || !(yield* Limits.isFirst(["open quote", quote.id, visitor], "1 hour"))) return;
  const writer = yield* Writer;
  const { now } = yield* Office;
  yield* writer
    .update(quotes)
    .set({ openings: sql`${quotes.openings} + 1`, openedAt: now })
    .where(eq(quotes.id, quote.id));
  yield* audit({ _tag: "QuoteOpened", ...nameOf(quote) }, quote.customerId);
});

/** Keeps that somebody of the account has opened a quote. Staff who look at the account have not opened it for the customer. */
export const opened = Effect.fn("Quotes.opened")(function* (id: QuoteId) {
  const quote = yield* received(id);
  const actor = yield* Actor;
  if (actor._tag === "User") yield* noteOpening(quote, actor.id);
});

/** A quote that nobody has answered yet. */
const stillOpen = (quote: Quote) =>
  quote.stage === "delivered" ? Effect.succeed(quote) : Ledger.refuse("quote_not_open");

/** A quote as the account has read it, which it can accept today. */
export const acceptable = Effect.fnUntraced(function* (id: QuoteId, read: QuoteRead) {
  const { today } = yield* Office;
  const quote = yield* Effect.flatMap(received(id), stillOpen);
  yield* unlessChanged(quote, read);
  return CalendarDate.isBefore(quote.validUntil, today) ? yield* Ledger.refuse("quote_expired") : quote;
});

/**
 * Accepts a quote of the account as it was read, which makes an invoice of it. Answers the ID of the invoice. With an
 * order that comes of it, `mayOrder` has to be true of whoever accepts it.
 */
export const accept = Effect.fn("Quotes.accept")(function* <E, R>(
  id: QuoteId,
  { acceptedTerms, beginsAtOnce, purchaseOrder, total, ...read }: OwnQuoteAcceptance,
  mayOrder: Effect.Effect<void, E, R>,
) {
  const quote = yield* acceptable(id, read);
  if (yield* placesOrder(id)) yield* mayOrder;
  yield* TermsOfService.accept((yield* Account).customer.id, acceptedTerms, { quoteId: id });
  yield* mailStaff({ _tag: "StaffQuoteAnswered", quoteId: id, stage: "accepted" });
  return yield* fulfil(quote, {
    notify: true,
    purchaseOrder,
    due: null,
    told: null,
    ...(beginsAtOnce === undefined ? {} : { beginsAtOnce }),
    ...(total === undefined ? {} : { total }),
  });
});

/** Notes that whoever a quote is for does not want it. */
export const turnDown = Effect.fn("Quotes.turnDown")(function* (quote: Quote) {
  yield* close(yield* stillOpen(quote), { stage: "lost", reason: "" });
  yield* mailStaff({ _tag: "StaffQuoteAnswered", quoteId: quote.id, stage: "lost" });
});

export const decline = (id: QuoteId) => Effect.flatMap(received(id), turnDown);

const ofMoney = { columns: { code: true, decimals: true } } as const;

/** Whom a quote is for, and the currency of its amounts. */
type Side<Owner> =
  | { readonly _tag: "Customer"; readonly customer: Owner; readonly currency: Currency }
  | { readonly _tag: "Prospect"; readonly prospect: Prospect; readonly currency: Currency };

/** The customer or the prospect. The database makes sure that there is one of them. */
const sideOf = <Owner extends { readonly money: Currency }>({
  customer,
  money,
  prospect,
}: {
  readonly customer: Owner | null;
  readonly money: Currency | null;
  readonly prospect: Prospect | null;
}): Effect.Effect<Side<Owner>> =>
  Predicate.isNotNull(customer)
    ? Effect.succeed({ _tag: "Customer", customer, currency: customer.money })
    : Predicate.isNotNull(prospect) && Predicate.isNotNull(money)
      ? Effect.succeed({ _tag: "Prospect", prospect, currency: money })
      : Effect.die("This quote is for nobody.");

const recipientOf = (side: Side<typeof CustomerName.Type>): StaffQuoteEntry["recipient"] =>
  side._tag === "Customer"
    ? { _tag: side._tag, ...Struct.pick(side.customer, ["id", "name"]) }
    : { _tag: side._tag, prospect: side.prospect };

const dayOf = (moment: DateTime.Utc | null, { timeZone }: Pick<Settings, "timeZone">) =>
  Predicate.isNull(moment) ? null : CalendarDate.ofInstant(DateTime.setZone(moment, timeZone));

/** What decides the taxes of a customer. */
const ofBuyer = {
  ...ofCustomer,
  columns: {
    ...ofCustomer.columns,
    company: true,
    address: true,
    taxId: true,
    payerId: true,
    confirmedTaxId: true,
    ...ofTerms,
  },
} as const;

type Invoice = typeof tables.invoices.$inferSelect;

/**
 * What the lines of a quote come to that are on an invoice, with the taxes of that. Where a service has computed them, the
 * invoice says what they are, or roughly if it has taken the place of others and has more on it.
 */
const acceptedAt = (invoice: Invoice, lines: ReadonlyArray<Tax.Line>): Reckoned => {
  const policy = Corrections.policyOf(invoice);
  if (invoice.assessed === null) {
    return { ...Tax.compute(policy, Tax.settle(policy, lines, null)), isEstimate: false };
  }
  const { charges, subtotal, total } = invoice;
  const isAlone = Amount.sumAll(Array.map(lines, Struct.get("amount"))) === (policy.inclusive ? total : subtotal);
  return isAlone ? { charges, subtotal, total, isEstimate: false } : Tax.estimate(policy, lines);
};

/** What a quote comes to with its taxes: those of its invoice once it is accepted, and those of today until then. */
const totalOf = Effect.fnUntraced(function* ({
  depositInvoice,
  invoice,
  items,
  side,
  ...quote
}: Pick<
  Effect.Success<ReturnType<typeof select>>[number],
  "depositInvoice" | "depositShare" | "invoice" | "items" | "restAfter" | "side"
>) {
  const lines = Array.flatMap(items, QuotedProducts.billedAs);
  const { isEstimate, total } = yield* reckoned(quote, lines, (part, which) => {
    const bill = which === "deposit" ? depositInvoice : invoice;
    return bill === null
      ? Effect.map(
          side._tag === "Customer"
            ? Taxes.ofAccount(side.customer)
            : Taxes.of({ ...side.prospect, confirmedTaxId: null, taxExempt: false }),
          ({ taxes }) => Tax.estimate(taxes, part),
        )
      : Effect.succeed(acceptedAt(bill, part));
  });
  return perhaps(isEstimate, { amount: total, currency: side.currency });
});

type Columns = Pick<
  typeof quotes,
  "currency" | "customerId" | "id" | "number" | "prospect" | "senderId" | "subject" | "validUntil"
>;

/** The quotes whose amounts are in the currency that is asked for: those of an account are in its own. */
const isIn = ({ currency: own, customerId }: Columns, { currency, totalFrom, totalUntil }: QuoteCountsFilter) => {
  if (currency === undefined && totalFrom === undefined && totalUntil === undefined) return undefined;
  const wanted = currency ?? sql`(select ${currencies.code} from ${currencies} where ${currencies.isDefault})`;
  return sql`(${own} = ${wanted} or ${customerId} in (select ${customers.id} from ${customers} where ${customers.currency} = ${wanted}))`;
};

/** What every column of a list is asked, but for what the quotes come to, of which no column knows. */
interface Asked extends QuoteCountsFilter {
  /** Those that come to what is asked, if anything is asked of that. */
  readonly ids?: ReadonlyArray<QuoteId> | undefined;
}

const meant = (quote: Columns, { ids, ...filter }: Asked) => {
  const { customerId, endsFrom, endsUntil, search, senderId } = filter;
  return and(
    ids === undefined ? undefined : inArray(quote.id, [...ids]),
    isIn(quote, filter),
    customerId === undefined ? undefined : eq(quote.customerId, customerId),
    narrowed(senderId, (one) => eq(quote.senderId, one)),
    endsFrom === undefined ? undefined : gte(quote.validUntil, endsFrom),
    endsUntil === undefined ? undefined : lte(quote.validUntil, endsUntil),
    matching(search, searchable.quote(quote)),
  );
};

/** What says how much a quote comes to. */
const ofTotal = {
  customer: ofBuyer,
  money: ofMoney,
  invoice: true,
  depositInvoice: true,
  items: {
    columns: { quantity: true, unitPrice: true, discount: true, taxable: true, taxClassId: true },
    with: QuotedProducts.ofItem,
  },
} as const;

/** The filter with those quotes that come to what it asks. Their taxes are those of the day, so that no column has the sum. */
const amounting = Effect.fnUntraced(function* <Filter extends QuoteCountsFilter>(filter: Filter) {
  const { totalFrom: least = 0, totalUntil: most = globalThis.Number.MAX_SAFE_INTEGER } = filter;
  if (filter.totalFrom === undefined && filter.totalUntil === undefined) return filter;
  const { read } = yield* Database;
  const found = yield* read.query.quotes.findMany({
    where: { RAW: (quote) => given(meant(quote, filter)) },
    columns: { id: true, prospect: true, depositShare: true, restAfter: true },
    with: ofTotal,
  });
  const totals = yield* Effect.forEach(found, ({ customer, id, money, prospect, ...quote }) =>
    Effect.flatMap(sideOf({ customer, money, prospect }), (side) =>
      Effect.map(totalOf({ ...quote, side }), ({ amount }) => ({ id, amount })),
    ),
  );
  return {
    ...filter,
    ids: Array.filterMap(totals, ({ amount, id }) =>
      Number.between(amount, { minimum: least, maximum: most }) ? Result.succeed(id) : Result.failVoid,
    ),
  };
});

/** Which quotes are wanted. */
interface Wanted extends Omit<Asked, "before">, InParts<QuoteId> {
  readonly stages: ReadonlyArray<QuoteStage>;
  /** Whether their last day has passed, if that matters. */
  readonly isExpired?: boolean | undefined;
  /** The year in which they were sent. */
  readonly year?: string | undefined;
}

const select = Effect.fnUntraced(function* ({ before, isExpired, stages, year, ...filter }: Wanted) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const inYear = yield* yearOf;
  const found = yield* read.query.quotes.findMany({
    where: {
      id: after(before),
      stage: { in: [...stages] },
      validUntil: given(isExpired === undefined ? undefined : isExpired ? { lt: today } : { gte: today }),
      RAW: (quote) => given(and(meant(quote, filter), year === undefined ? undefined : eq(inYear(quote.sentAt), year))),
    },
    columns: {
      id: true,
      number: true,
      subject: true,
      prospect: true,
      sentAt: true,
      askedAt: true,
      openings: true,
      openedAt: true,
      depositShare: true,
      restAfter: true,
      ...ofReminder,
    },
    with: ofTotal,
    orderBy: { id: "desc" },
    limit: oneMore(filter),
  });
  return yield* Effect.forEach(found, ({ askedAt, customer, money, prospect, sentAt, ...quote }) =>
    Effect.map(sideOf({ customer, money, prospect }), (side) => ({
      ...quote,
      side,
      isExpired: CalendarDate.isBefore(quote.validUntil, today),
      sentOn: dayOf(sentAt, settings),
      isAsked: Predicate.isNotNull(askedAt),
    })),
  );
});

/** The quotes that match, the newest first. */
export const staffList = Effect.fn("Quotes.staffList")(function* ({ stage, ...filter }: StaffQuoteFilter) {
  const found = yield* select({
    ...(yield* amounting(filter)),
    stages: Array.filter(QuoteStage.literals, (each) => isAsked(stage, (one) => one === each)),
  });
  return pageOf(
    yield* Effect.forEach(found, ({ items, side, ...quote }) =>
      Effect.map(
        Effect.all([totalOf({ ...quote, items, side }), remindOn(quote)]),
        ([total, reminded]): StaffQuoteEntry => ({
          ...Struct.omit(quote, [
            "depositInvoice",
            "depositShare",
            "invoice",
            "remindDays",
            "remindTimes",
            "restAfter",
            "toldOn",
          ]),
          total,
          recipient: recipientOf(side),
          remindOn: reminded,
        }),
      ),
    ),
    filter,
  );
});

/** The IDs of the quotes that match, for a query about something else of them. */
export const thoseThatMatch = Effect.fnUntraced(function* ({ stage, ...filter }: QuoteSelection) {
  const { read } = yield* Database;
  const selected = yield* amounting(filter);
  return read
    .select({ id: quotes.id })
    .from(quotes)
    .where(
      and(
        meant(quotes, selected),
        narrowed(stage, (one) => eq(quotes.stage, one)),
      ),
    );
});

/** So many of those that match at most, the newest first. */
export const newest = Effect.fnUntraced(function* (filter: QuoteSelection, most: number) {
  const { read } = yield* Database;
  const those = yield* thoseThatMatch(filter);
  return yield* read.query.quotes.findMany({
    where: { RAW: ({ id }) => inArray(id, those) },
    columns: { id: true, subject: true },
    orderBy: { id: "desc" },
    limit: most,
  });
});

/** How many quotes match in each part of that list. */
export const counts = Effect.fn("Quotes.counts")(function* (filter: QuoteCountsFilter) {
  const { read } = yield* Database;
  const found = yield* read
    .select({ stage: quotes.stage, count: count() })
    .from(quotes)
    .where(meant(quotes, yield* amounting(filter)))
    .groupBy(quotes.stage);
  const inStage = (stage: QuoteStage) =>
    Option.match(
      Array.findFirst(found, (each) => each.stage === stage),
      { onNone: () => 0, onSome: Struct.get("count") },
    );
  return {
    all: Number.sumAll(Array.map(found, Struct.get("count"))),
    draft: inStage("draft"),
    delivered: inStage("delivered"),
    on_hold: inStage("on_hold"),
    accepted: inStage("accepted"),
    lost: inStage("lost"),
    withdrawn: inStage("withdrawn"),
  } satisfies QuoteCounts;
});

/** Those of the staff who have sent quotes. */
export const senders = Effect.gen(function* () {
  const { read } = yield* Database;
  return yield* read
    .selectDistinct({ id: admins.id, name: admins.name })
    .from(quotes)
    .innerJoin(admins, eq(admins.id, quotes.senderId))
    .orderBy(admins.name, admins.id);
}).pipe(Effect.withSpan("Quotes.senders"));

/** Customers do not see what is not sent yet. */
export const sent = Array.filter(QuoteStage.literals, (stage) => stage !== "draft");

/** What a state is to whoever has to answer the quote, for whom it ends with its last day. */
const inState = (state: OwnQuoteState | undefined): Pick<Wanted, "isExpired" | "stages"> =>
  state === undefined
    ? { stages: sent }
    : state === "open" || state === "expired"
      ? { stages: ["delivered"], isExpired: state === "expired" }
      : { stages: [state] };

type Raised = Parameters<typeof invoiceName>[0];

/** What a quote has become. One invoice may have taken the place of both. */
const invoicesOf = (raised: { readonly depositInvoice: Raised | null; readonly invoice: Raised | null }) =>
  pipe(
    [raised.depositInvoice, raised.invoice],
    Array.filter(Predicate.isNotNull),
    Array.dedupeWith((one, other) => one.id === other.id),
    Array.map((invoice) => invoiceMention(invoiceName(invoice))),
  );

/** The quotes that the account has received, the newest first. */
export const list = Effect.fn("Quotes.list")(function* ({ state, ...filter }: OwnQuoteFilter) {
  const { customer } = yield* Account;
  const found = yield* select({ ...filter, ...inState(state), customerId: customer.id });
  return pageOf(
    yield* Effect.forEach(found, ({ items, side, ...quote }) =>
      Effect.map(totalOf({ ...quote, items, side }), (total): OwnQuoteEntry => ({
        ...Struct.omit(quote, ["depositInvoice", "depositShare", "invoice", "restAfter"]),
        total,
        invoices: invoicesOf(quote),
      })),
    ),
    filter,
  );
});

/** By what that list can be narrowed down. */
export const summary = Effect.gen(function* () {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const found = yield* read
    .selectDistinct({ year: (yield* yearOf)(quotes.sentAt) })
    .from(quotes)
    .where(and(eq(quotes.customerId, customer.id), ne(quotes.stage, "draft"), isNotNull(quotes.sentAt)));
  return { years: Array.sort(Array.map(found, Struct.get("year")), newestYear) } satisfies OwnQuoteSummary;
}).pipe(Effect.withSpan("Quotes.summary"));

/** Who reads a quote. */
interface Reading {
  /** The customer who has to be the one that it is for. */
  readonly customerId?: CustomerId | undefined;
  /** What decides about the taxes of somebody without an account, if that is not what the quote says of them. */
  readonly stranger?: Pick<Taxed, "address" | "confirmedTaxId" | "taxId"> | undefined;
}

/**
 * A quote with what it costs, and how to speak to its reader. The taxes of
 * one that was accepted are those of its invoice, and else those of today.
 */
export const find = Effect.fn("Quotes.find")(function* (id: QuoteId, { customerId, stranger }: Reading = {}) {
  const { read } = yield* Database;
  const { settings, today } = yield* Office;
  const { createdAt, customer, items, messages, money, order, prospect, sender, ...quote } = yield* asked(
    read.query.quotes.findFirst({
      where: { id, customerId: given(customerId), ...(customerId === undefined ? {} : { stage: { in: sent } }) },
      with: {
        customer: {
          columns: {
            id: true,
            name: true,
            company: true,
            address: true,
            taxId: true,
            payerId: true,
            confirmedTaxId: true,
            ...ofTerms,
            language: true,
            timeZone: true,
          },
          with: { ...ofCustomer.with, group: { columns: { discount: true } } },
        },
        money: ofMoney,
        invoice: true,
        depositInvoice: true,
        items: { columns: { id: false, quoteId: false }, with: QuotedProducts.ofItem, orderBy: { id: "asc" } },
        change: {
          with: {
            service: { ...ofService, columns: { ...ofService.columns, gateway: true } },
            product: { columns: { name: true, withdrawable: true } },
          },
        },
        order: { columns: { held: true } },
        sender: { columns: { name: true } },
        messages: {
          with: { ...Authors.ofAuthor, files: true },
          orderBy: { id: "asc" },
        },
      },
    }),
  );
  const { depositInvoice, invoice } = quote;
  const side = yield* sideOf({ customer, money, prospect });
  const buyer =
    side._tag === "Customer"
      ? side.customer
      : { ...side.prospect, confirmedTaxId: null, ...stranger, taxExempt: false, timeZone: null };
  const wording = yield* wordingFor({ ...buyer, region: buyer.address?.country ?? null }, settings);
  const { relief, taxes } = yield* side._tag === "Customer" ? Taxes.ofAccount(side.customer) : Taxes.of(buyer);
  const policy = Predicate.isNull(invoice) ? taxes : Corrections.policyOf(invoice);
  const terms = { discount: customer?.group?.discount ?? Rate.zero, relief };
  const billed = Array.flatMap(items, QuotedProducts.billedAs);
  const payer = {
    id: side._tag === "Customer" ? side.customer.id : null,
    currency: side.currency.code,
    taxes,
  };
  /** One that is not accepted yet costs what its invoices would come to if that happened now. */
  const totals = yield* reckoned(quote, billed, (part, which) => {
    const bill = which === "deposit" ? depositInvoice : invoice;
    return bill === null ? Assessing.totals(payer, part) : Effect.succeed(acceptedAt(bill, part));
  });
  const rates = Array.some(totals.charges, ({ rate }) => rate === null)
    ? Array.map(items, () => null)
    : Tax.ratesByLine(
        policy,
        Array.map(items, (item) => ({ ...item, tax: null })),
      );
  const own: Omit<QuoteView, "dueOn" | "lines" | "order" | "withdrawal"> & Pick<StaffQuoteView, "lines"> = {
    id,
    number: quote.number,
    subject: quote.subject,
    stage: quote.stage,
    version: quote.version,
    validUntil: quote.validUntil,
    isExpired: CalendarDate.isBefore(quote.validUntil, today),
    sentOn: dayOf(quote.sentAt, settings),
    isAsked: Predicate.isNotNull(quote.askedAt),
    createdOn: CalendarDate.ofInstant(DateTime.setZone(createdAt, settings.timeZone)),
    contact: sender?.name ?? null,
    seller: Issuing.sellerOf(settings, buyer.language, policy.taxedIn),
    buyer: Issuing.buyerOf(buyer),
    introduction: quote.introduction,
    notes: quote.notes,
    currency: side.currency,
    lines: Array.zipWith(items, rates, ({ cycle, domain, productId, ...line }, taxRate) => ({
      ...Struct.omit(line, ["product"]),
      amount: amountOf(line),
      product: QuotedProducts.productIn({ cycle, domain, productId }),
      taxRate,
      renewal: QuotedProducts.renewalOf({ ...line, cycle }, terms),
    })),
    ...Struct.pick(totals, ["deposit", "isEstimate", "subtotal", "total"]),
    taxes: Tax.charges(totals, wording.translate),
    taxInclusive: policy.inclusive,
    steps: quote.steps,
    acceptedTerms: yield* TermsOfService.withQuote(id),
    invoices: invoicesOf(quote),
    messages: Array.map(
      messages,
      ({ createdAt: writtenAt, files, id: messageId, isStaff, message, wish, ...said }): QuoteMessageView => ({
        id: messageId,
        isStaff,
        name: Authors.nameOf({ ...said, isStaff }, buyer),
        wish,
        message,
        files: Array.map(files, Struct.pick(["id", "name", "size", "scan"])),
        createdAt: writtenAt,
      }),
    ),
  };
  const service = quote.change?.service ?? null;
  return {
    own,
    side,
    buyer,
    wording,
    staffNotes: quote.staffNotes,
    reminder: reminderOf(quote),
    writtenAt: quote.writtenAt,
    closedFor: quote.closedFor,
    openings: quote.openings,
    openedAt: quote.openedAt,
    reminded: yield* remindOn(quote),
    told: quote.told,
    service,
    /** What the service is once it is changed. */
    product: quote.change?.product ?? null,
    held: order?.held ?? null,
    items,
    /** The invoice that pays for what is ordered with it. */
    invoiceId: quote.depositInvoiceId ?? quote.invoiceId,
  };
});

/** What it orders, for those alone who can accept it. Neither its mail nor its document says more than its lines. */
const orderIn = ({ held }: Pick<Effect.Success<ReturnType<typeof find>>, "held">) =>
  Predicate.isNull(held) ? Effect.succeed(null) : Effect.flatMap(HeldOrders.open(held), HeldOrders.tell);

/** The day on which it is to be paid if the account accepts it now, and nobody names another. */
const usualDue = ({ service }: Pick<Effect.Success<ReturnType<typeof find>>, "service">) =>
  TimeToPay.forOrder(service?.gateway ?? null);

type Found = Effect.Success<ReturnType<typeof find>>;

const isAnswerable = ({ isExpired, stage }: Found["own"]) => stage === "delivered" && !isExpired;

/** What is told of the right to withdraw from the order or the change that comes of it, as long as it can be accepted. */
const noticeOf = ({ held, items, own, product, ...offered }: Found) =>
  !isAnswerable(own)
    ? Effect.succeed(null)
    : Predicate.isNotNull(held)
      ? Effect.flatMap(HeldOrders.open(held), (order) => HeldOrders.noticeOf(order, offered))
      : Predicate.isNull(product)
        ? QuotedProducts.noticeOf(items, offered)
        : Upgrades.noticeOf({ due: own.total, product });

/** A quote of the account as its customer sees it. */
export const view = Effect.fn("Quotes.view")(function* (id: QuoteId) {
  const { customer } = yield* Account;
  const found = yield* find(id, { customerId: customer.id });
  return {
    ...found.own,
    order: yield* orderIn(found),
    dueOn: yield* usualDue(found),
    withdrawal: yield* noticeOf(found),
  } satisfies QuoteView;
});

/**
 * A quote as somebody sees it who has no account. It orders nothing that was put together before, and changes nothing that
 * they have.
 */
export const strangerView = Effect.fn("Quotes.strangerView")(function* (id: QuoteId, stranger?: Reading["stranger"]) {
  const { buyer, items, own, side, wording } = yield* find(id, { stranger });
  if (side._tag === "Customer") return yield* new NotFound();
  const quote = {
    ...own,
    order: null,
    dueOn: yield* TimeToPay.by(null, { currency: side.currency.code, groupId: null }),
    withdrawal: isAnswerable(own) ? yield* QuotedProducts.noticeOf(items, { buyer, wording }) : null,
  } satisfies QuoteView;
  return { quote, reader: side.prospect };
});

/** A quote as staff see it. */
export const staffView = Effect.fn("Quotes.staffView")(function* (id: QuoteId) {
  const { read } = yield* Database;
  const { held, invoiceId, own, reminded, service, side, ...quote } = yield* find(id);
  const placed = Predicate.isNull(invoiceId)
    ? undefined
    : yield* read.query.orders.findFirst({ ...ofOrder, where: { invoiceId } });
  return {
    ...own,
    order: yield* orderIn({ held }),
    dueOn: side._tag === "Customer" ? yield* ofAccount(side.customer.id)(usualDue({ service })) : null,
    recipient: recipientOf(side),
    ...Struct.pick(quote, ["closedFor", "openedAt", "openings", "reminder", "staffNotes", "told", "writtenAt"]),
    remindOn: reminded,
    service: Predicate.isNull(service) ? null : serviceName(service),
    placed: placed ?? null,
  } satisfies StaffQuoteView;
});
