import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Exit, Ref, Result, Struct } from "effect";
import { TestClock } from "effect/testing";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, InvoiceId, QuoteId } from "#domain/Ids";
import type { Prospect, QuoteAcceptance, QuoteInput, QuoteLine, StaffQuoteFilter } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { CountryCode, CurrencyCode, Email } from "#domain/Text";
import * as Currencies from "#server/Currencies";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Quotes from "#server/Quotes";
import * as Rewriting from "#server/Rewriting";
import * as Search from "#server/Search";

import * as Desk from "../support/desk.ts";
import { wholeCountry } from "../support/places.ts";
import * as World from "../support/world.ts";

const line = (description: string, unitPrice: number, values: Partial<QuoteLine> = {}): QuoteLine => ({
  description,
  details: "",
  quantity: 1,
  unitPrice: Amount.Amount.make(unitPrice),
  discount: Rate.zero,
  taxable: true,
  taxClassId: null,
  ...values,
});

const input = (recipient: QuoteInput["recipient"], values: Partial<QuoteInput> = {}): QuoteInput => ({
  recipient,
  subject: "A new shop",
  validUntil: CalendarDate.make("2025-02-14"),
  introduction: "",
  deposit: null,
  steps: [],
  notes: "",
  staffNotes: "",
  lines: [
    line("Design", 1000, { quantity: 3, discount: Rate.Rate.make(10_000) }),
    line("Launch", 500, { taxable: false, taxClassId: null }),
  ],
  ...values,
});

const toCustomer = (id: CustomerId) => ({ _tag: "Customer", id }) as const;

const prospect: Prospect = {
  name: "Grace Hopper",
  company: "",
  email: Email.make("grace@example.org"),
  address: {
    country: CountryCode.make("DE"),
    area: "",
    locality: "Berlin",
    district: "",
    postcode: "10115",
    sortingCode: "",
    lines: ["Invalidenstr. 1"],
  },
  taxId: "",
  language: "de",
};

const refusal = <A, E extends object, R>(effect: Effect.Effect<A, E, R>, rule: string) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "Refused", rule }));

const missing = <A, E extends object, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "NotFound" }));

/** What staff write down of a call in which a quote was accepted. */
const told = { way: "phone", name: "Ada Lovelace", on: World.begin, note: "" } as const;

const usually = { notify: true, version: 1, purchaseOrder: "", due: null } as const;

const dueOf = (invoice: InvoiceId) => Effect.map(World.invoiceNow(invoice), Struct.get("dueOn"));

/** Accepts a quote as it was at first, or in a later version. */
const accept = (customerId: CustomerId, id: QuoteId, version = 1) =>
  World.onAccount(customerId, Quotes.accept(id, { version, purchaseOrder: "" }, Effect.void));
const view = (customerId: CustomerId, id: QuoteId) => inquiry(ofAccount(customerId)(Quotes.view(id)));
const staffView = (id: QuoteId) => inquiry(Quotes.staffView(id));

/** What the list of the staff has of those that match. */
const found = (filter: StaffQuoteFilter) =>
  Effect.map(inquiry(Quotes.staffList(filter)), ({ entries }) => Array.map(entries, Struct.get("id")));

/** A quote that its customer has received. */
const delivered = (customerId: CustomerId, values?: Partial<QuoteInput>) =>
  operation(
    Effect.gen(function* () {
      const id = yield* Quotes.create(input(toCustomer(customerId), values));
      yield* Quotes.send(id);
      return id;
    }),
  );

/** Adds 19 % to what is sold to Germany. */
const taxed = Effect.gen(function* () {
  yield* World.setRules({ taxes: true });
  yield* operation(
    Writer.use((writer) =>
      writer.insert(tables.taxRules).values({
        level: 1,
        country: wholeCountry("DE"),
        name: { en: "VAT", de: "USt." },
        rate: Rate.Rate.make(19_000),
      }),
    ),
  );
});

layer(World.layer, { buildPerTest: true })("Quotes", (test) => {
  test.effect("are accepted as they were read, and not as they were changed meanwhile", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* operation(Quotes.create(input(toCustomer(customerId), { lines: [line("Design", 1000)] })));
      yield* operation(Quotes.send(id));
      const { total, version } = yield* view(customerId, id);
      yield* operation(Quotes.edit(id, input(toCustomer(customerId), { lines: [line("Design", 2000)] })));
      yield* refusal(
        World.onAccount(customerId, Quotes.accept(id, { version, purchaseOrder: "" }, Effect.void)),
        "quote_changed",
      );
      yield* refusal(
        operation(Quotes.acceptFor(id, { notify: true, version, purchaseOrder: "", due: null, told })),
        "quote_changed",
      );

      const now = yield* view(customerId, id);
      assert.strictEqual(now.total, total * 2);
      const invoiceId = yield* World.onAccount(
        customerId,
        Quotes.accept(id, { version: now.version, purchaseOrder: "" }, Effect.void),
      );
      World.isWith(yield* World.invoiceNow(invoiceId), { total: now.total });
    }),
  );

  test.effect("are drafts until they are sent, and become an invoice once they are accepted", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* operation(Quotes.create(input(toCustomer(customerId))));
      yield* missing(view(customerId, id));
      yield* missing(accept(customerId, id));
      assert.deepStrictEqual((yield* inquiry(ofAccount(customerId)(Quotes.list({})))).entries, []);

      yield* operation(Quotes.send(id));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("QuoteDelivered"), 1);
      const seen = yield* view(customerId, id);
      World.isWith(seen, { stage: "delivered", total: 3200, invoices: [] });
      assert.deepStrictEqual(Array.map(seen.lines, Struct.get("amount")), [2700, 500]);

      const invoiceId = yield* accept(customerId, id);
      const invoice = yield* World.invoiceNow(invoiceId);
      World.isWith(invoice, { status: "unpaid", total: 3200, dueOn: World.begin });
      assert.deepStrictEqual(Array.map(invoice.items, Struct.get("description")), ["3\u00a0× Design", "Launch"]);

      yield* refusal(accept(customerId, id), "quote_not_open");
      yield* refusal(World.onAccount(customerId, Quotes.decline(id)), "quote_not_open");
      yield* refusal(operation(Quotes.edit(id, input(toCustomer(customerId)))), "quote_accepted");
      yield* refusal(operation(Quotes.send(id)), "quote_accepted");
      yield* refusal(operation(Quotes.remove(id)), "quote_accepted");
      World.isWith(yield* view(customerId, id), { stage: "accepted", total: 3200 });
    }),
  );

  test.effect("cost what they said, also once another currency is the default", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId);
      yield* operation(Currencies.makeStandard(CurrencyCode.make("JPY")));
      World.isWith(yield* view(customerId, id), { total: 3200, currency: { code: World.usd, decimals: 2 } });
      World.isWith(yield* World.invoiceNow(yield* accept(customerId, id)), { total: 3200 });
    }),
  );

  test.effect("can be accepted on their last day and not after it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ timeZone: "Asia/Tokyo" });
      const { id: customerId } = yield* World.addCustomer();
      const last = yield* delivered(customerId, { validUntil: CalendarDate.make("2025-02-01") });
      const late = yield* delivered(customerId, { validUntil: CalendarDate.make("2025-01-31") });
      // It is still noon of 1 February in London, and 21:00 in Tokyo.
      yield* World.setDay("2025-02-01");
      World.isWith(yield* view(customerId, late), { isExpired: true });
      const looked = inquiry(Search.list({ q: "new shop", kind: "Quote" }));
      const { entries } = yield* looked.pipe(Desk.asAdmin(yield* Desk.addAdmin("Ada")));
      const over = Array.map(entries, ({ hit }) => hit._tag === "Quote" && [hit.id, hit.isExpired]);
      assert.sameDeepMembers(over, [
        [last, false],
        [late, true],
      ]);
      yield* refusal(accept(customerId, late), "quote_expired");
      yield* refusal(operation(Quotes.send(late)), "quote_expired");
      yield* accept(customerId, last);
      // Staff may still agree.
      yield* operation(Quotes.acceptFor(late, { notify: true, version: 1, purchaseOrder: "", due: null, told }));
      World.isWith(yield* view(customerId, late), { stage: "accepted" });
    }),
  );

  test.effect("are accepted by staff with who has said so and when, and with more time to pay", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const [id, own] = yield* Effect.all([delivered(customerId), delivered(customerId)]);
      yield* World.setDay("2025-01-10");
      const acceptance = { notify: false, version: 1, purchaseOrder: "" };
      const said = {
        way: "in_person",
        name: "Charles",
        on: CalendarDate.make("2025-01-09"),
        note: "At the fair",
      } as const;
      const due = CalendarDate.make("2025-01-24");
      const acceptedWith = (more: Partial<QuoteAcceptance>) =>
        operation(Quotes.acceptFor(id, { ...acceptance, told: said, due, ...more }));
      yield* refusal(acceptedWith({ due: CalendarDate.make("2025-01-09") }), "due_too_early");
      yield* refusal(acceptedWith({ told: { ...said, on: CalendarDate.make("2025-01-11") } }), "time_in_future");
      assert.isNull((yield* staffView(id)).told);

      yield* acceptedWith({});
      const [invoice] = yield* World.unpaid(customerId);
      World.isWith(invoice ?? {}, { dueOn: due });
      assert.deepStrictEqual((yield* staffView(id)).told, said);
      // The customer reads nothing of what staff have noted, and what they accept themselves has no such note.
      assert.notProperty(yield* view(customerId, id), "told");
      yield* accept(customerId, own);
      assert.isNull((yield* staffView(own)).told);
    }),
  );

  test.effect("become one invoice if they are accepted twice at the same time", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId);
      const exits = yield* Effect.all(
        [
          Effect.exit(accept(customerId, id)),
          Effect.exit(
            operation(Quotes.acceptFor(id, { notify: true, version: 1, purchaseOrder: "", due: null, told })),
          ),
        ],
        { concurrency: "unbounded" },
      );
      assert.strictEqual(Array.filter(exits, Exit.isSuccess).length, 1);
      assert.strictEqual((yield* World.unpaid(customerId)).length, 1);
    }),
  );

  test.effect("of one customer are nobody else's business", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const id = yield* delivered(customerId);
      yield* missing(view(other, id));
      yield* missing(accept(other, id));
      yield* missing(World.onAccount(other, Quotes.decline(id)));
      assert.deepStrictEqual((yield* inquiry(ofAccount(other)(Quotes.list({})))).entries, []);
    }),
  );

  test.effect("say how often their customer has opened them until they are accepted, and count nobody else", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const { id: other } = yield* World.addCustomer("Charles Babbage");
      const id = yield* delivered(customerId);
      const open = World.onAccount(customerId, Quotes.opened(id)).pipe(World.asCustomer(customerId));
      const openings = Effect.map(staffView(id), Struct.get("openings"));
      yield* open;
      yield* open;
      assert.strictEqual(yield* openings, 1, "it is still the same visit");
      yield* TestClock.adjust("61 minutes");
      yield* open;
      assert.strictEqual(yield* openings, 2);
      const { openedAt } = yield* staffView(id);
      assert.isNotNull(openedAt);

      yield* World.onAccount(customerId, Quotes.opened(id)).pipe(Desk.asAdmin(yield* Desk.addAdmin("Ada")));
      yield* missing(World.onAccount(other, Quotes.opened(id)));
      const draft = yield* operation(Quotes.create(input(toCustomer(customerId))));
      yield* missing(World.onAccount(customerId, Quotes.opened(draft)));
      yield* accept(customerId, id);
      yield* TestClock.adjust("61 minutes");
      yield* open;
      assert.strictEqual(yield* openings, 2);
      const logged = yield* Database.use(({ read }) => read.query.activities.findMany({ where: { customerId } }));
      assert.lengthOf(
        Array.filter(logged, ({ activity }) => activity._tag === "QuoteOpened"),
        2,
      );
    }),
  );

  test.effect("are found by who has sent them and when they end, and say when they remind of that", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const ada = yield* Desk.addAdmin("Ada");
      const early = yield* delivered(customerId).pipe(Desk.asAdmin(ada));
      const late = yield* delivered(customerId, { validUntil: CalendarDate.make("2025-03-14") });
      const draft = yield* operation(Quotes.create(input(toCustomer(customerId))));
      assert.deepStrictEqual(yield* found({ endsUntil: CalendarDate.make("2025-02-14") }), [draft, early]);
      assert.deepStrictEqual(yield* found({ endsFrom: CalendarDate.make("2025-02-15") }), [late]);
      World.isWith(yield* inquiry(Quotes.counts({ endsFrom: CalendarDate.make("2025-02-15") })), { all: 1, draft: 0 });
      assert.deepStrictEqual(yield* inquiry(Quotes.senders), [{ id: ada, name: "Ada" }]);
      assert.deepStrictEqual(yield* found({ senderId: ada }), [early]);

      const reminders = Effect.map(inquiry(Quotes.staffList({})), ({ entries }) =>
        Array.map(entries, ({ remindOn }): string | null => remindOn),
      );
      // A draft says when that is so once it is sent today.
      assert.deepStrictEqual(yield* reminders, ["2025-02-11", "2025-03-11", "2025-02-11"]);
      yield* World.liveThrough("2025-02-11");
      assert.deepStrictEqual(yield* reminders, [null, "2025-03-11", null]);
      yield* World.setRules({ remindQuotes: null });
      yield* delivered(customerId, { validUntil: CalendarDate.make("2025-03-20") });
      assert.deepStrictEqual(yield* reminders, [null, null, "2025-03-11", null]);
    }),
  );

  test.effect("are found by what they come to with the taxes of their reader, in one currency", () =>
    Effect.gen(function* () {
      yield* taxed;
      const { address, name } = prospect;
      const { id: taxedId } = yield* World.addCustomer(name, { address });
      const { id: other } = yield* World.addCustomer();
      const lines = [line("Design", 1000)];
      const dear = yield* operation(Quotes.create(input(toCustomer(taxedId), { lines })));
      const cheap = yield* operation(Quotes.create(input(toCustomer(other), { lines })));
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.currencies).values({ code: CurrencyCode.make("EUR"), decimals: 2, rate: 1 }),
        ),
      );
      const foreign = yield* operation(
        Quotes.create(input({ _tag: "Prospect", prospect, currency: CurrencyCode.make("EUR") }, { lines })),
      );
      assert.deepStrictEqual(yield* found({ totalFrom: Amount.Amount.make(1100) }), [dear]);
      assert.deepStrictEqual(yield* found({ totalUntil: Amount.Amount.make(1100) }), [cheap]);
      assert.deepStrictEqual(
        yield* found({ currency: CurrencyCode.make("EUR"), totalFrom: Amount.Amount.make(1190) }),
        [foreign],
      );
      assert.deepStrictEqual(yield* found({ currency: CurrencyCode.make("USD") }), [cheap, dear]);
      World.isWith(yield* inquiry(Quotes.counts({ totalFrom: Amount.Amount.make(1100) })), { all: 1, draft: 1 });
    }),
  );

  test.effect("are saved while they are written without another version, and are sent as they were changed last", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* operation(Quotes.create(input(toCustomer(customerId))));
      const logged = Database.use(({ read }) => read.query.activities.findMany({ where: { customerId } })).pipe(
        Effect.map(Array.filter(({ activity }) => activity._tag === "RecordSaved")),
        Effect.map((entries) => entries.length),
      );
      const { writtenAt } = yield* staffView(id);
      yield* operation(Quotes.edit(id, input(toCustomer(customerId), { subject: "Two shops" })));
      const saved = yield* staffView(id);
      World.isWith(saved, { subject: "Two shops", version: 1 });
      assert.isTrue(DateTime.isGreaterThan(saved.writtenAt, writtenAt));
      assert.strictEqual(yield* logged, 1, "it was written once");
      yield* operation(Quotes.send(id, { edit: input(toCustomer(customerId), { subject: "Three shops" }) }));
      World.isWith(yield* view(customerId, id), { stage: "delivered", subject: "Three shops", version: 1 });
      yield* operation(Quotes.edit(id, input(toCustomer(customerId), { subject: "Four shops" })));
      World.isWith(yield* view(customerId, id), { version: 2 });
      assert.strictEqual(yield* logged, 2);
    }),
  );

  test.effect("tell the staff what a customer has answered, but not what they have noted themselves", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const [wanted, unwanted, noted, gone] = yield* Effect.all([
        delivered(customerId),
        delivered(customerId),
        delivered(customerId),
        delivered(customerId),
      ]);
      yield* accept(customerId, wanted);
      yield* World.onAccount(customerId, Quotes.decline(unwanted));
      yield* operation(Quotes.acceptFor(noted, { notify: true, version: 1, purchaseOrder: "", due: null, told }));
      yield* operation(Quotes.setBack(gone, { stage: "lost", reason: "" }));
      yield* World.work;
      const { mails } = yield* World.Outside;
      assert.deepStrictEqual(
        Array.filterMap(yield* Ref.get(mails), (mail) =>
          mail._tag === "StaffQuoteAnswered" ? Result.succeed([mail.quoteId, mail.stage]) : Result.failVoid,
        ),
        [
          [wanted, "accepted"],
          [unwanted, "lost"],
        ],
      );
    }),
  );

  test.effect("remind of themselves once before they end, and again if they end later", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId);
      yield* operation(
        Effect.flatMap(Quotes.create(input({ _tag: "Prospect", prospect, currency: World.usd })), Quotes.send),
      );
      const declined = yield* delivered(customerId);
      yield* World.onAccount(customerId, Quotes.decline(declined));
      // Whoever gets it with three days left has just read when it ends.
      yield* World.liveThrough("2025-02-10");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 0);
      yield* World.liveThrough("2025-02-11");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 2);
      yield* delivered(customerId);
      yield* World.liveThrough("2025-02-13");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 2);

      const later = { validUntil: CalendarDate.make("2025-02-20") };
      yield* operation(Quotes.edit(id, input(toCustomer(customerId), later)));
      yield* World.liveThrough("2025-02-16");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 2);
      yield* World.liveThrough("2025-02-18");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 3);
    }),
  );

  test.effect("remind of themselves as often as they say, or never, whatever is usual", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      yield* delivered(customerId, { reminder: null });
      const id = yield* delivered(customerId, { reminder: { days: 10, times: 2 } });
      World.isWith(yield* staffView(id), { reminder: { days: 10, times: 2 }, remindOn: "2025-02-04" });
      yield* World.liveThrough("2025-02-03");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 0);
      yield* World.liveThrough("2025-02-04");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 1);
      World.isWith(yield* staffView(id), { remindOn: "2025-02-09" });
      yield* World.liveThrough("2025-02-13");
      assert.strictEqual(yield* World.mailsOf("QuoteEnding"), 2);
      World.isWith(yield* staffView(id), { remindOn: null });
    }),
  );

  test.effect("that were declined can be changed and offered again", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId);
      yield* World.onAccount(customerId, Quotes.decline(id));
      yield* refusal(accept(customerId, id), "quote_not_open");
      yield* operation(Quotes.edit(id, input(toCustomer(customerId), { lines: [line("Design", 2000)] })));
      World.isWith(yield* view(customerId, id), { stage: "lost", total: 2000 });
      yield* operation(Quotes.send(id));
      yield* accept(customerId, id, 2);
      World.isWith((yield* World.unpaid(customerId))[0], { total: 2000 });
    }),
  );

  test.effect("go to people without an account, with the taxes of their country and in their language", () =>
    Effect.gen(function* () {
      yield* taxed;
      const id = yield* operation(Quotes.create(input({ _tag: "Prospect", prospect, currency: World.usd })));
      const seen = yield* staffView(id);
      World.isWith(seen, { subtotal: 3200, total: 3713, recipient: { _tag: "Prospect", prospect } });
      assert.strictEqual(seen.taxes.length, 1);
      World.isWith(seen.taxes[0], { name: "USt.", rate: 19_000, base: 2700, amount: 513 });

      yield* operation(Quotes.send(id));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("QuoteDelivered"), 1);

      const { address, language, name } = prospect;
      const { id: customerId } = yield* World.addCustomer(name, { address, language });
      yield* operation(Quotes.edit(id, input(toCustomer(customerId))));
      const invoice = yield* World.invoiceNow(yield* accept(customerId, id, 2));
      World.isTaxed(invoice, 513, { total: 3713 });
    }),
  );

  test.effect("give whoever had no account one, once staff accept them", () =>
    Effect.gen(function* () {
      yield* taxed;
      const id = yield* operation(Quotes.create(input({ _tag: "Prospect", prospect, currency: World.usd })));
      const invoice = yield* World.invoiceNow(yield* operation(Quotes.acceptFor(id, { ...usually, told })));
      World.isTaxed(invoice, 513, { total: 3713 });
      const { recipient } = yield* staffView(id);
      assert.deepStrictEqual(recipient, { _tag: "Customer", id: invoice.customerId, name: "Grace Hopper" });
      const { read } = yield* Database;
      const customer = yield* known(
        read.query.customers.findFirst({ where: { id: invoice.customerId }, with: { owner: true } }),
      );
      const { company, email, language } = prospect;
      World.isWith(customer, {
        name: "Grace Hopper",
        company,
        email,
        language,
        currency: World.usd,
        marketing: "none",
      });
      assert.strictEqual(customer.address?.country, "DE");
      assert.strictEqual(customer.owner?.email, email);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("Invitation"), 1);
      assert.strictEqual(yield* World.mailsOf("QuoteAccepted"), 1);
    }),
  );

  test.effect("are taxed by the country of whoever has no account, also if no more is known of where they are", () =>
    Effect.gen(function* () {
      yield* taxed;
      const address = { country: CountryCode.make("DE"), area: "" };
      const id = yield* operation(
        Quotes.create(input({ _tag: "Prospect", prospect: { ...prospect, address }, currency: World.usd })),
      );
      World.isWith(yield* staffView(id), { total: 3713 });
      const invoice = yield* World.invoiceNow(yield* operation(Quotes.acceptFor(id, { ...usually, told })));
      World.isTaxed(invoice, 513, { total: 3713 });
      const { read } = yield* Database;
      const customer = yield* known(read.query.customers.findFirst({ where: { id: invoice.customerId } }));
      assert.deepStrictEqual(customer.address, address);
    }),
  );

  test.effect("give nobody an account by accident who has signed in with the address before", () =>
    Effect.gen(function* () {
      const { email, id: before } = yield* World.addCustomer();
      const id = yield* operation(
        Quotes.create(input({ _tag: "Prospect", prospect: { ...prospect, email }, currency: World.usd })),
      );
      yield* refusal(operation(Quotes.acceptFor(id, { ...usually, told })), "address_known");
      assert.strictEqual((yield* staffView(id)).recipient._tag, "Prospect");
      yield* refusal(operation(Quotes.acceptFor(id, { ...usually, version: 2, told, isKnown: true })), "quote_changed");
      assert.strictEqual((yield* staffView(id)).recipient._tag, "Prospect");
      const { customerId } = yield* World.invoiceNow(
        yield* operation(Quotes.acceptFor(id, { ...usually, told, isKnown: true })),
      );
      assert.notStrictEqual(customerId, before);
      assert.deepStrictEqual(yield* World.ownerOf(customerId), yield* World.ownerOf(before));
    }),
  );

  test.effect("say on which day they are to be paid before they are accepted, as orders do", () =>
    Effect.gen(function* () {
      yield* World.setRules({ firstInvoiceDays: 3 });
      const { id: customerId } = yield* World.addCustomer();
      const [one, divided, called] = yield* Effect.all([
        delivered(customerId),
        delivered(customerId, { deposit: { share: Rate.Rate.make(50_000), restAfter: 14 } }),
        delivered(customerId),
      ]);
      const seen = yield* view(customerId, one);
      assert.strictEqual(seen.dueOn, "2025-01-18");
      assert.strictEqual((yield* staffView(one)).dueOn, seen.dueOn);
      assert.strictEqual(yield* dueOf(yield* accept(customerId, one)), seen.dueOn);

      // The rest is due after the deposit, and never before it.
      yield* accept(customerId, divided);
      const { invoices } = yield* view(customerId, divided);
      assert.deepStrictEqual(Array.map(invoices, Struct.get("dueOn")), [seen.dueOn, "2025-02-01"]);

      const byStaff = yield* operation(
        Quotes.acceptFor(called, { notify: false, version: 1, purchaseOrder: "", due: null, told }),
      );
      assert.strictEqual(yield* dueOf(byStaff), seen.dueOn);
    }),
  );

  test.effect("ask for a deposit, so that they become two invoices which are together what they cost", () =>
    Effect.gen(function* () {
      yield* taxed;
      const { id: customerId } = yield* World.addCustomer("Grace", { address: prospect.address });
      const deposit = { share: Rate.Rate.make(33_333), restAfter: 14 };
      const lines = [
        line("Design", 333, { quantity: 3, details: "Three drafts" }),
        line("Launch", 501, { taxable: false, taxClassId: null }),
      ];
      const id = yield* delivered(customerId, { deposit, lines });
      // 999 and 501 are divided into 333 and 167, and 666 and 334. The customer lives in Germany.
      const seen = yield* view(customerId, id);
      assert.deepStrictEqual(seen.deposit, {
        ...deposit,
        now: Amount.Amount.make(563),
        rest: Amount.Amount.make(1127),
      });

      const first = yield* World.invoiceNow(yield* accept(customerId, id));
      World.isTaxed(first, 63, { dueOn: World.begin, subtotal: 500, total: 563 });
      const after = yield* view(customerId, id);
      assert.deepStrictEqual(after.deposit, seen.deposit);
      const [, second] = after.invoices;
      const rest = yield* World.invoiceNow(yield* known(Effect.succeed(second?.id)));
      World.isTaxed(rest, 127, { dueOn: "2025-01-29", subtotal: 1000, total: 1127 });
      assert.deepStrictEqual(Array.map(first.items, Struct.get("description")), [
        "Deposit (33.333%): 3\u00a0× Design",
        "Deposit (33.333%): Launch",
      ]);
      assert.deepStrictEqual(Array.map(rest.items, Struct.get("description")), [
        "Remainder (66.667%): 3\u00a0× Design",
        "Remainder (66.667%): Launch",
      ]);

      // One invoice can take the place of both.
      const merged = yield* World.onAccount(customerId, Rewriting.merge({ invoices: [first.id, rest.id] }));
      assert.deepStrictEqual(Array.map((yield* view(customerId, id)).invoices, Struct.get("id")), [merged]);
    }),
  );

  test.effect("that wait, were not wanted or were withdrawn can only be accepted once they are sent again", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* operation(Quotes.create(input(toCustomer(customerId))));
      yield* refusal(operation(Quotes.setBack(id, { stage: "withdrawn", reason: "" })), "quote_not_sent");
      yield* operation(Quotes.send(id));
      yield* Effect.forEach(
        ["on_hold", "lost", "withdrawn"] as const,
        Effect.fnUntraced(function* (stage) {
          yield* operation(Quotes.setBack(id, { stage, reason: "Too dear" }));
          World.isWith(yield* view(customerId, id), { stage });
          World.isWith(yield* staffView(id), { closedFor: "Too dear" });
          assert.notProperty(yield* view(customerId, id), "closedFor");
          yield* refusal(accept(customerId, id), "quote_not_open");
          yield* refusal(World.onAccount(customerId, Quotes.decline(id)), "quote_not_open");
        }),
      );
      yield* operation(Quotes.send(id));
      World.isWith(yield* staffView(id), { closedFor: "" });
      yield* accept(customerId, id);
      yield* refusal(operation(Quotes.setBack(id, { stage: "lost", reason: "" })), "quote_accepted");
    }),
  );

  test.effect("are accepted by staff without a mail if they want it so, and keep what only staff know", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId, { staffNotes: "She asked for a discount", introduction: "Dear Ada" });
      assert.notProperty(yield* view(customerId, id), "staffNotes");
      World.isWith(yield* staffView(id), { staffNotes: "She asked for a discount", introduction: "Dear Ada" });
      yield* operation(Quotes.acceptFor(id, { notify: false, version: 1, purchaseOrder: "", due: null, told }));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("InvoiceCreated"), 0);
      assert.strictEqual(yield* World.mailsOf("QuoteAccepted"), 0);
      World.isWith(yield* view(customerId, id), { stage: "accepted" });
      yield* operation(Quotes.keepNote(id, { staffNotes: "She called again" }));
      World.isWith(yield* staffView(id), { staffNotes: "She called again", version: 1 });
    }),
  );

  test.effect("that were accepted keep the taxes of their invoice", () =>
    Effect.gen(function* () {
      yield* taxed;
      const { id: customerId } = yield* World.addCustomer("Grace", { address: prospect.address });
      const id = yield* delivered(customerId);
      yield* accept(customerId, id);
      yield* World.setRules({ taxes: false });
      World.isWith(yield* view(customerId, id), { total: 3713 });
    }),
  );

  test.effect("are copied as drafts that begin anew", () =>
    Effect.gen(function* () {
      const { id: customerId } = yield* World.addCustomer();
      const id = yield* delivered(customerId);
      yield* accept(customerId, id);
      const copy = yield* operation(Quotes.duplicate(id));
      const [before, after] = [yield* staffView(id), yield* staffView(copy)];
      World.isWith(after, { stage: "draft", invoices: [], validUntil: "2025-02-14", subject: before.subject });
      assert.notStrictEqual(after.number, before.number);
      assert.deepStrictEqual(after.lines, before.lines);

      yield* operation(Quotes.remove(copy));
      yield* missing(staffView(copy));
      const { entries } = yield* inquiry(Quotes.staffList({ search: "shop", customerId }));
      assert.deepStrictEqual(Array.map(entries, Struct.get("id")), [id]);
      // The list says what is to be paid, as the quote does.
      assert.deepStrictEqual(Array.map(entries, Struct.get("total")), [World.dollars(before.total)]);
      World.isWith(yield* inquiry(Quotes.counts({ customerId })), { all: 1, accepted: 1, delivered: 0, draft: 0 });
      assert.deepStrictEqual((yield* inquiry(Quotes.staffList({ stage: "draft" }))).entries, []);
    }),
  );
});
