import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Redacted, String } from "effect";
import { TestClock } from "effect/testing";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import type { CustomerId, QuoteId } from "#domain/Ids";
import type { StrangerAcceptance } from "#domain/QuoteLinks";
import type { QuoteInput } from "#domain/Quotes";
import * as Rate from "#domain/Rate";
import { CurrencyCode, Email } from "#domain/Text";
import { Actor } from "#server/Actor";
import * as Currencies from "#server/Currencies";
import { Database } from "#server/database/Database";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import type { Link } from "#server/QuoteLinks";
import * as QuoteLinks from "#server/QuoteLinks";
import * as QuoteMessages from "#server/QuoteMessages";
import * as Quotes from "#server/Quotes";

import * as Post from "../support/mail.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const grace = Email.make("grace@example.org");
const prospect = {
  name: "Grace Hopper",
  company: "",
  email: grace,
  address: { ...World.registrant.address, ...addressIn("DE") },
  taxId: "",
  language: "en",
} as const;

const input = (values: Partial<QuoteInput> = {}): QuoteInput => ({
  recipient: { _tag: "Prospect", prospect, currency: World.usd },
  subject: "A new shop",
  validUntil: CalendarDate.make("2025-02-14"),
  introduction: "",
  deposit: null,
  steps: [],
  notes: "",
  staffNotes: "",
  lines: [
    {
      description: "Design",
      details: "",
      quantity: 1,
      unitPrice: Amount.Amount.make(1000),
      discount: Rate.zero,
      taxable: true,
      taxClassId: null,
    },
  ],
  ...values,
});

const here = Effect.provideService(Actor, { _tag: "Guest", ip: "198.51.100.7" } as const);

/** The link that the last mail to somebody has. */
const linkFor = Effect.fnUntraced(function* (id: QuoteId, address: string = grace) {
  const { text } = yield* Post.letterTo(address);
  const before = `https://my.example/quotes/${id}/`;
  const [found] = Option.getOrThrow(String.match(new RegExp(`${RegExp.escape(before)}[\\w-]+`, "u"))(text));
  return { id, token: Redacted.make(String.replace(before, "")(found)) } satisfies Link;
});

/** A quote that was mailed to somebody without an account, and the link that they have got. */
const mailed = Effect.fnUntraced(function* (values?: Partial<QuoteInput>) {
  const id = yield* operation(Effect.tap(Quotes.create(input(values)), Quotes.send));
  yield* Post.send;
  return yield* linkFor(id);
});

const view = (link: Link) => QuoteLinks.view(link);
const stateOf = (link: Link) => Effect.map(view(link), ({ _tag }) => _tag);
const doing = <A, E, R>(effect: Effect.Effect<A, E, R>) => operation(effect).pipe(here);

const { address, company, email, language, name, taxId } = prospect;
const account = {
  name,
  reading: "",
  company,
  address,
  phone: null,
  taxId,
  language,
  timeZone: null,
  marketing: "none",
  email,
} as const;

const acceptance = (values: Partial<StrangerAcceptance["account"]> = {}, total?: number): StrangerAcceptance => ({
  account: { ...account, ...values },
  acceptance: { version: 1, purchaseOrder: "", ...(total === undefined ? {} : { total: Amount.Amount.make(total) }) },
});
const accept = (link: Link, how = acceptance()) => QuoteLinks.accept(link, how).pipe(here);

const refusal = <A, E extends object, R>(effect: Effect.Effect<A, E, R>, rule: string) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "Refused", rule }));

const accounts = Database.use(({ read }) => read.query.customers.findMany({ with: { owner: true } }));

const edited = (id: QuoteId, values: Partial<QuoteInput>) => operation(Quotes.edit(id, input(values)));
const toCustomer = (id: CustomerId) => ({ recipient: { _tag: "Customer", id } }) as const;

layer(Post.layer, { buildPerTest: true })("A quote for somebody without an account", (test) => {
  test.effect("is read with the link from its mail, and with no other", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      const found = yield* view(link);
      World.isWith(found._tag === "Found" ? { ...found.quote, ...found.reader } : undefined, {
        subject: "A new shop",
        total: 1000,
        stage: "delivered",
        order: null,
        name,
        email,
      });

      const another = yield* operation(Effect.tap(Quotes.create(input()), Quotes.send));
      assert.strictEqual(yield* stateOf({ ...link, id: another }), "Over");
      for (const token of ["", "token", `${Redacted.value(link.token)}A`, "ü"]) {
        assert.strictEqual(yield* stateOf({ ...link, token: Redacted.make(token) }), "Over");
      }
      const wrong = { ...link, token: Redacted.make("token") };
      yield* refusal(doing(QuoteLinks.decline(wrong)), "link_expired");
      yield* refusal(accept(wrong), "link_expired");
      yield* refusal(inquiry(QuoteLinks.admit(wrong)), "link_expired");
      yield* doing(QuoteLinks.opened(wrong));
      assert.strictEqual((yield* inquiry(Quotes.staffView(link.id))).openings, 0);
      assert.lengthOf(yield* accounts, 0);
    }),
  );

  test.effect("has a link that no log repeats, and that nobody else gets", () =>
    Effect.gen(function* () {
      const { id, token } = yield* mailed();
      const { read } = yield* Database;
      const logged = yield* read.query.emailLogs.findMany();
      assert.lengthOf(logged, 1);
      for (const { body, html } of logged) {
        assert.notInclude(body, Redacted.value(token));
        assert.notInclude(html, Redacted.value(token));
      }
      yield* Post.clear;
      const other = Email.make("bo@example.net");
      yield* Post.deliver(
        { _tag: "Addresses", customerId: null, to: [other] },
        { _tag: "QuoteDelivered", quoteId: id },
      );
      assert.notInclude((yield* Post.letterTo(other)).text, "https://my.example/quotes");
    }),
  );

  test.effect("cannot be read as a draft, or by whom it was for before", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      const bo = Email.make("bo@example.net");
      yield* edited(link.id, {
        recipient: { _tag: "Prospect", prospect: { ...prospect, email: bo }, currency: World.usd },
      });
      assert.strictEqual(yield* stateOf(link), "Over");
      yield* operation(Quotes.send(link.id));
      yield* Post.send;
      const next = yield* linkFor(link.id, bo);
      assert.strictEqual(yield* stateOf(next), "Found");

      const draft = yield* operation(Quotes.create(input()));
      const token = yield* QuoteLinks.tokenFor(draft, prospect);
      assert.strictEqual(yield* stateOf({ id: draft, token }), "Over");
    }),
  );

  test.effect("gives them an account once they accept it, in its currency, and signs them in", () =>
    Effect.gen(function* () {
      // They were written to, so that it does not matter who else can register.
      yield* World.setRules({ registration: "closed" });
      const link = yield* mailed();
      const { invoice, token } = yield* accept(link);
      World.isWith(invoice, { total: 1000, status: "unpaid" });
      const [customer, ...others] = yield* accounts;
      assert.lengthOf(others, 0);
      World.isWith(customer, { id: invoice.customerId, name, currency: World.usd, email });
      World.isWith(customer?.owner ?? undefined, { email, passwordHash: null, verifiedAt: null });
      assert.isNotEmpty(Redacted.value(token));
      const { read } = yield* Database;
      assert.lengthOf(yield* read.query.sessions.findMany(), 1);
      World.isWith(yield* known(read.query.quotes.findFirst({ where: { id: link.id } })), {
        stage: "accepted",
        customerId: invoice.customerId,
        prospect: null,
        currency: null,
      });
      assert.strictEqual(yield* stateOf(link), "Taken");
      yield* refusal(accept(link), "link_expired");
      assert.lengthOf(yield* accounts, 1);
    }),
  );

  test.effect("leaves nobody with an account who could not accept it", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      yield* edited(link.id, { subject: "A newer shop" });
      yield* refusal(accept(link), "quote_changed");
      assert.lengthOf(yield* accounts, 0);
      assert.strictEqual(yield* stateOf(link), "Found");

      yield* World.addCustomer("Grace", { email });
      yield* refusal(
        accept(link, { ...acceptance(), acceptance: { version: 2, purchaseOrder: "" } }),
        "users_email_taken",
      );
      assert.lengthOf(yield* accounts, 1);

      yield* TestClock.setTime(Date.parse("2025-02-20T12:00:00Z"));
      const other = acceptance({ email: Email.make("g.hopper@example.org") });
      yield* refusal(accept(link, { ...other, acceptance: { version: 2, purchaseOrder: "" } }), "quote_expired");
      assert.lengthOf(yield* accounts, 1);
    }),
  );

  test.effect("costs what they were told, wherever they are", () =>
    Effect.gen(function* () {
      yield* World.setRules({ companyAddress: addressIn("DE"), companyTaxId: "DE111111111", taxes: true });
      yield* World.addTax("DE", 19_000);
      yield* World.addTax("AT", 20_000);
      const link = yield* mailed();
      const totalOf = (country: "AT" | "DE") =>
        QuoteLinks.price(link, { ...addressIn(country), taxId: "" }).pipe(
          here,
          Effect.map((found) => (found._tag === "Found" ? found.quote.total : null)),
        );
      assert.strictEqual(yield* totalOf("DE"), 1190);
      assert.strictEqual(yield* totalOf("AT"), 1200);
      const there = { address: { ...address, ...addressIn("AT") } };
      yield* refusal(accept(link, acceptance(there, 1190)), "price_changed");
      assert.lengthOf(yield* accounts, 0);
      World.isWith((yield* accept(link, acceptance(there, 1200))).invoice, { total: 1200 });
    }),
  );

  test.effect("is taken into the account of whoever is signed in, if that has its currency", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      const euro = CurrencyCode.make("EUR");
      yield* operation(Currencies.add({ code: euro, decimals: 2, rate: 0.9 }));
      const { id: other } = yield* World.addCustomer("Bo", { currency: euro });
      yield* refusal(World.onAccount(other, QuoteLinks.take(link)), "quote_currency");
      const { id: customerId } = yield* World.addCustomer("Grace", { email });
      yield* World.onAccount(customerId, QuoteLinks.take(link));
      assert.strictEqual(yield* stateOf(link), "Taken");
      yield* refusal(World.onAccount(other, QuoteLinks.take(link)), "link_expired");
      const own = yield* inquiry(ofAccount(customerId)(Quotes.view(link.id)));
      World.isWith(own, { stage: "delivered", total: 1000 });
      yield* World.onAccount(customerId, Quotes.accept(link.id, { version: 1, purchaseOrder: "" }, Effect.void));
    }),
  );

  test.effect("is declined and asked for again", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      yield* refusal(doing(QuoteLinks.askAgain(link)), "quote_open");
      yield* doing(QuoteLinks.decline(link));
      yield* refusal(doing(QuoteLinks.decline(link)), "quote_not_open");
      yield* refusal(accept(link), "quote_not_open");
      World.isWith(yield* inquiry(Quotes.staffView(link.id)), { stage: "lost" });
      yield* doing(QuoteLinks.askAgain(link));
      yield* refusal(doing(QuoteLinks.askAgain(link)), "quote_asked");
    }),
  );

  test.effect("is talked about, and every answer has the link too", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      yield* Post.clear;
      yield* doing(QuoteLinks.write(link, { message: "Does it have a cart?" }));
      yield* operation(QuoteMessages.answer(link.id, { message: "It has one." }));
      yield* Post.send;
      const { text } = yield* Post.letterTo(grace);
      assert.include(text, "It has one.");
      assert.deepStrictEqual(yield* linkFor(link.id), link);
      const found = yield* view(link);
      assert.deepStrictEqual(found._tag === "Found" ? Array.map(found.quote.messages, ({ message }) => message) : [], [
        "Does it have a cart?",
        "It has one.",
      ]);
      // Whoever comes next would read what was written here, unless they have only got an account meanwhile.
      const bo = { ...prospect, email: Email.make("bo@example.net") };
      yield* refusal(
        edited(link.id, { recipient: { _tag: "Prospect", prospect: bo, currency: World.usd } }),
        "quote_discussed",
      );
      const { id: customerId } = yield* World.addCustomer("Grace", { email });
      yield* edited(link.id, toCustomer(customerId));
      const { id: other } = yield* World.addCustomer("Bo", { email: bo.email });
      yield* refusal(edited(link.id, toCustomer(other)), "quote_discussed");
      const copy = yield* operation(Quotes.duplicate(link.id));
      yield* edited(copy, toCustomer(other));
    }),
  );

  test.effect("says how often they have opened it, and no message comes too often", () =>
    Effect.gen(function* () {
      const link = yield* mailed();
      assert.strictEqual((yield* inquiry(Quotes.staffView(link.id))).openings, 0);
      yield* doing(QuoteLinks.opened(link));
      yield* doing(QuoteLinks.opened(link));
      assert.strictEqual((yield* inquiry(Quotes.staffView(link.id))).openings, 1);
      const writing = doing(QuoteLinks.write(link, { message: String.repeat(3)("Hello! ") }));
      yield* Effect.repeat(writing, { times: 19 });
      World.isWith(yield* Effect.flip(writing), { _tag: "TooMany" });
    }),
  );
});
