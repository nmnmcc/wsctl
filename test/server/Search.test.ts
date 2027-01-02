import { assert, layer } from "@effect/vitest";
import { eq, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Record, Redacted, Schema, Stream, String, Struct } from "effect";
import { SqlClient } from "effect/sql";

import type { Address } from "#domain/Address";
import { Amount } from "#domain/Amount";
import type { DepartmentId } from "#domain/Ids";
import { size } from "#domain/Page";
import type { Permission } from "#domain/Permission";
import { Phone } from "#domain/Phone";
import type { SearchFilter } from "#domain/Search";
import { CountryCode, HostName } from "#domain/Text";
import * as Articles from "#server/Articles";
import * as Categories from "#server/Categories";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { matching } from "#server/database/Search";
import * as Filing from "#server/Filing";
import { inquiry, operation } from "#server/Operation";
import * as Search from "#server/Search";
import * as PaymentTokens from "#server/security/PaymentTokens";
import * as Staff from "#server/Staff";
import * as Support from "#server/Support";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

/** How many of each kind are found, the kind that fits best first. */
const counted = (q: string) =>
  Effect.map(inquiry(Search.find({ q })), (groups) =>
    Array.map(groups, ({ entries, kind }) => [kind, entries.length] as const),
  );

/** All that is found, in one list. */
const searched = (filter: SearchFilter) => inquiry(Search.list(filter));

/** The names of customers who are found, in their order. */
const named = (q: string) =>
  Effect.map(inquiry(Search.find({ q })), (groups) =>
    Array.flatMap(groups, ({ entries }) =>
      Array.flatMap(entries, (hit) => (hit._tag === "Customer" ? [hit.customer.name] : [])),
    ),
  );

/** Somebody among the staff who may see only so much. */
const allowed = (name: string, permissions: ReadonlyArray<Permission>, departments: ReadonlyArray<DepartmentId> = []) =>
  Effect.gen(function* () {
    const roleId = yield* operation(Staff.addRole({ name: `${name}s`, permissions, leavesOut: [] }));
    return Desk.asAdmin(yield* Desk.addAdmin(name, departments, { roleId }));
  });

const Line = Schema.Struct({ "QUERY PLAN": Schema.String });

const someone = (name: string, values: Partial<typeof tables.customers.$inferInsert> = {}) =>
  Effect.flatMap(World.addCustomer(name), ({ id }) =>
    operation(
      Writer.use((writer) =>
        writer
          .update(tables.customers)
          .set({ company: "", ...values })
          .where(eq(tables.customers.id, id)),
      ),
    ).pipe(Effect.as(id)),
  );

layer(World.layer, { buildPerTest: true })("The search", (test) => {
  test.effect("finds whoever calls by their number, as a telephone shows it and as people say it", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* someone("Lena Schmidt", { phone: Phone.make("+4930901820") });
      // Her number has the same digits at its end, and is another one.
      yield* someone("Grace Hopper", { phone: Phone.make("+12125901820") });
      yield* someone("Kovács Anna", { phone: Phone.make("+3612345678") });
      yield* someone("Иван Петров", { phone: Phone.make("+74951234567") });
      yield* someone("Maria Rossi", { phone: Phone.make("+390655512345") });
      const expected = {
        "+49 30 901820": "Lena Schmidt",
        "030 901820": "Lena Schmidt",
        "030901820": "Lena Schmidt",
        "030/90 18 20": "Lena Schmidt",
        "0049 30 901820": "Lena Schmidt",
        "+49 (0)30 901820": "Lena Schmidt",
        "011 49 30 901820": "Lena Schmidt",
        // Other countries have other digits before a number.
        "06 1 234 5678": "Kovács Anna",
        "8 (495) 123-45-67": "Иван Петров",
        "06 5551 2345": "Maria Rossi",
      };
      assert.deepStrictEqual(
        yield* Effect.all(Record.map(expected, (_, q) => named(q))).pipe(Desk.asAdmin(ada)),
        Record.map(expected, (name) => [name]),
      );
      // A part of a number is found as any other part of a word.
      assert.sameMembers(yield* named("901820").pipe(Desk.asAdmin(ada)), ["Lena Schmidt", "Grace Hopper"]);
    }),
  );

  test.effect("finds parts of words, however they are written, and what fits best first", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* someone("Zoë Müller", { company: "Müller & Töchter", phone: Phone.make("+4930123456") });
      yield* someone("Иван Петров", { company: "ООО Хостинг" });
      yield* someone("田中 太郎", { company: "株式会社ＡＢＣ" });
      yield* someone("Samuel Muller");
      yield* someone("Mullerine Smith");
      const expected = {
        muller: ["Mullerine Smith", "Samuel Muller", "Zoë Müller"],
        "MÜLLER zoe": ["Zoë Müller"],
        töchter: ["Zoë Müller"],
        ИВАН: ["Иван Петров"],
        хостинг: ["Иван Петров"],
        田中: ["田中 太郎"],
        abc: ["田中 太郎"],
        "0123": ["Zoë Müller"],
        "100%": [],
        "\\": [],
        "＼＼＼": [],
        mu: [],
        "": [],
        "   ": [],
      };
      const found = yield* Effect.forEach(Record.keys(expected), named).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(found, Record.values(expected));
    }),
  );

  test.effect("finds a name with an umlaut or its like also as it is written without one", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* someone("Jörg Müller");
      yield* someone("Karin Schroeder");
      yield* someone("Søren Ågård");
      yield* someone("Joe Bloggs");
      yield* someone("John Doe");
      const expected = {
        mueller: ["Jörg Müller"],
        JOERG: ["Jörg Müller"],
        schröder: ["Karin Schroeder"],
        soeren: ["Søren Ågård"],
        aagaard: ["Søren Ågård"],
        joe: ["Joe Bloggs"],
      };
      const found = yield* Effect.forEach(Record.keys(expected), named).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(found, Record.values(expected));
    }),
  );

  test.effect("finds records of every kind, but only those that the role may see", () =>
    Effect.gen(function* () {
      const customerId = yield* someone("Grace Hopper");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { invoice, order } = yield* World.order(customerId, {
        products: [World.cartProduct(plan)],
        domains: [World.cartDomain("cobol.com")],
      });
      yield* World.pay(invoice, "ch_cobol_1");
      const { read } = yield* Database;
      const { id: transactionId } = yield* Effect.fromNullishOr(
        yield* read.query.transactions.findFirst({ columns: { id: true }, where: { reference: "ch_cobol_1" } }),
      );
      yield* operation(
        Writer.use((writer) =>
          writer.insert(tables.disputes).values({
            customerId,
            transactionId,
            gateway: "stripe",
            reference: "dp_cobol_1",
            amount: Amount.make(1000),
            reason: "",
            state: "answer",
            takesBack: true,
          }),
        ),
      );
      yield* Desk.addContact(customerId, { name: "Cobol Friend" });
      const stored = yield* PaymentTokens.stored(Redacted.make("pm_1"));
      yield* operation(
        Writer.use((writer) =>
          writer
            .insert(tables.payMethods)
            .values({ customerId, gateway: "stripe", ...stored, label: "Visa •••• 4242", position: 0 }),
        ),
      );
      const [sales, help] = [yield* Desk.addDepartment("Sales"), yield* Desk.addDepartment("Help")];
      const ask = (departmentId: typeof sales, subject: string) =>
        World.onAccount(
          customerId,
          Support.open({ departmentId, subject, priority: "low", message: "Hello.", serviceId: null, answers: {} }, []),
        );
      yield* ask(sales, "Cobol prices");
      yield* ask(help, "Cobol does not compile");

      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      assert.deepStrictEqual(yield* ada(counted("cobol")), [
        ["Contact", 1],
        ["Domain", 1],
        ["Ticket", 2],
        ["Payment", 1],
        ["Dispute", 1],
      ]);
      assert.deepStrictEqual(yield* ada(counted(order.number)), [["Order", 1]]);
      // The number of an order is made by chance and may have these digits as well.
      const withDigits = yield* ada(counted("4242"));
      assert.deepStrictEqual(
        Array.filter(withDigits, ([kind]) => kind !== "Order"),
        [["Card", 1]],
      );
      assert.deepStrictEqual(yield* ada(counted("example.com")), [
        ["Customer", 1],
        ["Contact", 1],
        ["Service", 1],
        ["Domain", 1],
        ["Invoice", 1],
        ["Order", 1],
        ["Ticket", 2],
        ["Dispute", 1],
      ]);

      const desk = yield* allowed("Helper", ["support"], [help]);
      assert.deepStrictEqual(yield* desk(counted("cobol")), [["Ticket", 1]]);
      const clerk = yield* allowed("Clerk", ["billing"]);
      assert.deepStrictEqual(yield* clerk(counted("cobol")), [
        ["Payment", 1],
        ["Dispute", 1],
      ]);
      const writer = yield* allowed("Writer", ["content"]);
      assert.deepStrictEqual(yield* writer(counted("cobol")), []);

      const [tickets] = yield* ada(inquiry(Search.find({ q: "cobol", each: 1 }))).pipe(
        Effect.map(Array.filter(({ kind }) => kind === "Ticket")),
      );
      assert.lengthOf(tickets?.entries ?? [], 1);
      assert.strictEqual(tickets?.count, 2);
    }),
  );

  test.effect("has whoever is called so before what is only named like that", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const lena = yield* someone("Lena Schmidt");
      yield* World.order(lena, {
        products: [{ ...World.cartProduct(plan), domain: HostName.make("schmidt.com") }],
        domains: [World.cartDomain("schmidt-toechter.com")],
      });
      yield* Desk.addContact(lena, { name: "Jonas Schmidt" });
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const kinds = (q: string) =>
        Effect.map(
          ada(counted(q)),
          Array.map(([kind]) => kind),
        );
      assert.deepStrictEqual(Array.take(yield* kinds("schmidt"), 4), ["Customer", "Contact", "Service", "Domain"]);
      // Whoever writes the whole name of something else means that.
      assert.strictEqual((yield* kinds("schmidt-toechter.com"))[0], "Domain");
    }),
  );

  test.effect("finds a ticket by the number that it had before it was merged, for whoever sees it", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Kim Lee");
      const [technical, billing] = [yield* Desk.addDepartment("Technical"), yield* Desk.addDepartment("Billing")];
      const [first, second] = [yield* Desk.open(id, technical), yield* Desk.open(id, technical)];
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const clerk = Desk.asAdmin(yield* Desk.addAdmin("Clara", [billing]));
      yield* ada(operation(Filing.merge({ tickets: [first.id, second.id], into: first.id })));
      const [found] = yield* ada(inquiry(Search.find({ q: second.number })));
      assert.strictEqual(found?.kind, "Ticket");
      assert.deepStrictEqual(
        Array.flatMap(found?.entries ?? [], (hit) => (hit._tag === "Ticket" ? [hit.number] : [])),
        [first.number],
      );
      assert.isEmpty(yield* clerk(counted(second.number)));
    }),
  );

  test.effect("finds customers by where they live, also together with their name", () =>
    Effect.gen(function* () {
      const address: Address = {
        ...World.registrant.address,
        country: CountryCode.make("DE"),
        area: "",
        locality: "Berlin",
        postcode: "10115",
        lines: ["Invalidenstraße 117"],
      };
      yield* World.addCustomer("Lena Schmidt", { address });
      yield* World.addCustomer("Jonas Schmidt", {
        address: { ...address, locality: "Bonn", postcode: "53111", lines: ["Am Hof 1"] },
      });
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const expected = {
        "10115": ["Lena Schmidt"],
        "invalidenstr 117": ["Lena Schmidt"],
        "schmidt berlin": ["Lena Schmidt"],
        "am hof": ["Jonas Schmidt"],
      };
      const found = yield* ada(Effect.forEach(Record.keys(expected), named));
      assert.deepStrictEqual(found, Record.values(expected));
    }),
  );

  test.effect("finds invoices, orders and payments by their amount, as anybody writes it", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 123_450 } });
      const { id } = yield* World.addCustomer("Kim Lee");
      const { invoice } = yield* World.order(id, { products: [World.cartProduct(plan)] });
      yield* World.pay(invoice, "ch_1");
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const all = [
        ["Invoice", 1],
        ["Order", 1],
        ["Payment", 1],
      ] as const;
      for (const q of ["1234.50", "1,234.50", "1.234,50", "1 234,50", "$1,234.50", "1234,50 €"]) {
        assert.deepStrictEqual(yield* ada(counted(q)), [...all], q);
      }
      // The number of cents is no amount.
      assert.isEmpty(yield* ada(counted("123.450")));
      // What is more than an amount can be is found nowhere.
      assert.isEmpty(yield* ada(counted("9007199254740993.00")));
      const clerk = yield* Desk.addClerk("Clara", ["orders"]);
      assert.deepStrictEqual(yield* counted("1234.50").pipe(Desk.asAdmin(clerk)), [["Order", 1]]);
    }),
  );

  test.effect("finds what customers have by the customer, after all that says it itself", () =>
    Effect.gen(function* () {
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const lena = yield* someone("Lena Schmidt");
      const jonas = yield* someone("Jonas Weber");
      const { order } = yield* World.order(lena, { products: [World.cartProduct(plan)] });
      yield* World.order(jonas, { domains: [World.cartDomain("schmidt-weber.com")] });
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));

      const all = yield* ada(searched({ q: "schmidt" }));
      assert.deepStrictEqual(
        Array.map(all.entries, ({ hit }) => hit._tag),
        ["Customer", "Domain", "Service", "Invoice", "Order"],
      );
      assert.deepStrictEqual(all.counts, [
        { kind: "Customer", count: 1 },
        { kind: "Service", count: 1 },
        { kind: "Domain", count: 1 },
        { kind: "Invoice", count: 1 },
        { kind: "Order", count: 1 },
      ]);
      assert.isNull(all.next);
      // The quick search has each kind at its place, however well it fits.
      assert.deepStrictEqual(
        Array.map(yield* ada(counted("schmidt")), ([kind]) => kind),
        ["Customer", "Service", "Domain", "Invoice", "Order"],
      );

      // One kind alone leaves the numbers of the others as they are.
      const orders = yield* ada(searched({ q: "schmidt", kind: "Order" }));
      assert.deepStrictEqual(orders.counts, all.counts);
      assert.deepStrictEqual(
        Array.map(orders.entries, ({ hit }) => (hit._tag === "Order" ? [hit.order.number, hit.total.amount] : [])),
        [[order.number, 1000]],
      );

      // What is called just so comes before every other kind.
      yield* someone("Ida Blum", { company: "Schmidt-weber.com GmbH" });
      assert.deepStrictEqual(
        Array.map(yield* ada(counted("schmidt-weber.com")), ([kind]) => kind),
        ["Domain", "Customer"],
      );
    }),
  );

  test.effect("goes on in parts where the one before has ended, and tells when something was last done", () =>
    Effect.gen(function* () {
      const ada = Desk.asAdmin(yield* Desk.addAdmin("Ada"));
      const names = Array.makeBy(size + 5, (place) => `Schmidt ${String.padStart(3, "0")(`${place}`)}`);
      const ids = yield* Effect.forEach(names, (name) => someone(name));
      const first = yield* ada(searched({ q: "schmidt" }));
      assert.lengthOf(first.entries, size);
      assert.deepStrictEqual(first.counts, [{ kind: "Customer", count: names.length }]);
      const before = yield* Effect.fromNullishOr(first.next);
      const second = yield* ada(searched({ q: "schmidt", before }));
      assert.isNull(second.next);
      const found = Array.flatMap([...first.entries, ...second.entries], ({ hit }) =>
        hit._tag === "Customer" ? [hit.customer.id] : [],
      );
      assert.deepStrictEqual(found, Array.reverse(ids));

      const [newest] = first.entries;
      const id = yield* Effect.fromOption(Array.last(ids));
      yield* World.setDay("2031-05-06");
      yield* World.order(id, { domains: [World.cartDomain("later.com")] });
      const { entries } = yield* ada(searched({ q: "schmidt" }));
      assert.isTrue(
        DateTime.isLessThanOrEqualTo(
          yield* Effect.fromNullishOr(newest?.changedAt),
          yield* Effect.fromNullishOr(entries[0]?.changedAt),
        ),
      );
    }),
  );

  test.effect("does not say by the numbers of a customer whose something is, to whoever may not see customers", () =>
    Effect.gen(function* () {
      const customerId = yield* someone("Lena Schmidt", { phone: Phone.make("+4930123456") });
      yield* World.order(customerId, { domains: [World.cartDomain("cobol.com")] });
      // The first one may do everything.
      yield* Desk.addAdmin("Ada");
      const roleId = yield* operation(
        Staff.addRole({ name: "Sellers", permissions: ["orders", "services"], leavesOut: [] }),
      );
      const seller = Desk.asAdmin(yield* Desk.addAdmin("Bob", [], { roleId }));
      assert.deepStrictEqual(yield* seller(counted("schmidt")), []);
      assert.deepStrictEqual(yield* seller(counted("30123456")), []);
      assert.deepStrictEqual(yield* seller(counted("cobol")), [["Domain", 1]]);
    }),
  );

  test.effect(
    "finds an article of the help by its words in every language, whether readers see it already or not",
    () =>
      Effect.gen(function* () {
        // The first of them all has to be allowed everything.
        yield* Desk.addAdmin("Ada");
        const categoryId = yield* operation(
          Categories.add({ parentId: null, name: { en: "Domains" }, readers: "everyone", position: 0 }),
        );
        yield* operation(
          Articles.add({
            categoryId,
            title: { en: "Point a domain", de: "Eine Domain umleiten" },
            body: { en: "Enter our name servers.", de: "Tragen Sie unsere Nameserver ein." },
            readers: "everyone",
            position: 0,
            tags: [],
            publishedAt: null,
          }),
        );
        const writer = yield* allowed("Writer", ["content"]);
        const [found] = yield* writer(inquiry(Search.find({ q: "umleiten" })));
        const [article] = found?.entries ?? [];
        assert.deepInclude(article, {
          _tag: "Article",
          title: { en: "Point a domain", de: "Eine Domain umleiten" },
          category: { en: "Domains" },
          state: "draft",
        });
        assert.deepStrictEqual(yield* writer(counted("our name servers")), [["Article", 1]]);
        const clerk = yield* allowed("Clerk", ["billing"]);
        assert.deepStrictEqual(yield* clerk(counted("umleiten")), []);
      }),
  );

  test.effect("has an index for each kind, so that it stays quick", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const { stream } = yield* Database;
      const plans = Effect.gen(function* () {
        // An empty table is read as a whole otherwise.
        yield* client`set local enable_seqscan = off`;
        // Servers are too few for an index to be of use.
        const texts = Array.flatMap(
          Record.values(Struct.omit(Search.places, ["Server"])),
          ({ table, text, ...place }) => [
            { table, text },
            ...("also" in place ? [{ table: place.also.from, text: place.also.text }] : []),
          ],
        );
        return yield* Effect.forEach(texts, ({ table, text }) =>
          Stream.runCollect(
            stream(sql`explain select from ${table} where ${matching("Müller GmbH", text)}`).pipe(
              Stream.mapEffect((row) => Schema.decodeUnknownEffect(Line)(row)),
              Stream.map((line) => line["QUERY PLAN"]),
            ),
          ),
        );
      }).pipe(client.withTransaction);
      const names = Array.map(yield* plans, (plan) => /Index Scan on (\w+)/.exec(Array.join(plan, "\n"))?.[1]);
      assert.deepStrictEqual(names, [
        "customers_searchable",
        "customers_residents",
        "contacts_searchable",
        "services_searchable",
        "licenses_searchable",
        "domains_searchable",
        "invoices_searchable",
        "orders_searchable",
        "quotes_searchable",
        "tickets_searchable",
        "ticket_aliases_searchable",
        "projects_searchable",
        "transactions_searchable",
        "billables_searchable",
        "expenses_searchable",
        "disputes_searchable",
        "pay_methods_searchable",
        "mistakes_searchable",
        "articles_searchable",
      ]);
    }),
  );
});
