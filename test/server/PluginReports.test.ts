/** Reports that plugins bring: as a table, as a file, in what goes out regularly, and only for those who may see them. */
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { and, asc, eq, gte, lte, sql } from "drizzle-orm";
import { Array, DateTime, Effect, HashMap, Layer, Ref, Schema, Stream, Struct } from "effect";
import { TestClock } from "effect/testing";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { DispatchInput } from "#domain/Dispatches";
import type { AdminId } from "#domain/Ids";
import { ModuleName } from "#domain/Modules";
import type { Permission } from "#domain/Permission";
import { CurrencyCode, HostName } from "#domain/Text";
import * as Plugin from "#plugin/Plugin";
import * as Report from "#plugin/Report";
import * as Tables from "#plugin/Tables";
import { problemsOf } from "#plugin/Testing";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DeliveryServer from "#server/DeliveryServer";
import * as Dispatches from "#server/Dispatches";
import { Backend } from "#server/http/Backend";
import { maxAttempts } from "#server/Jobs";
import { inquiry, office, operation } from "#server/Operation";
import * as Plugins from "#server/Plugins";
import { problems } from "#server/plugins/Loader";
import * as Reports from "#server/Reports";
import * as Sessions from "#server/Sessions";
import { Tallies } from "#server/Tallies";

import { cookieOf, send } from "../support/calls.ts";
import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { SftpServer, user } from "../support/sftp.ts";
import * as World from "../support/world.ts";

const { currencies, customers, invoices } = Tables.records;

/** What our bank takes of each paid invoice, which is a hundredth. */
const charges = Report.make({
  span: "this_month",
  columns: { day: "Day", customer: "Text", charge: "Money", currency: "Text", items: "Count" },
  totals: ["charge", "items"],
  picture: { by: "day", values: ["charge"] },
  rows: ({ from, until }) =>
    Stream.fromIterableEffect(
      Tables.Database.use(({ read }) =>
        read
          .select({
            day: invoices.issuedOn,
            customer: customers.name,
            total: invoices.total,
            code: currencies.code,
            decimals: currencies.decimals,
          })
          .from(invoices)
          .innerJoin(customers, eq(customers.id, invoices.customerId))
          .innerJoin(currencies, eq(currencies.code, customers.currency))
          .where(and(eq(invoices.status, "paid"), gte(invoices.issuedOn, from), lte(invoices.issuedOn, until)))
          .orderBy(asc(invoices.issuedOn), asc(customers.name)),
      ),
    ).pipe(
      Stream.map(({ code, customer, day, decimals, total }) => ({
        day,
        customer,
        charge: { amount: Amount.Amount.make(Math.round(total / 100)), currency: { code, decimals } },
        currency: code,
        // The bank does not count what costs less than two.
        items: total < 200 ? null : 1,
      })),
    ),
});

/** It adds nothing up, and is about the present. */
const terminals = Report.make({
  span: null,
  columns: { place: "Text" },
  rows: ({ today }) => Stream.make({ place: "Kobe" }, { place: `Osaka since ${today}` }),
});

const said = {
  charges: {
    label: "Charges of the bank",
    about: "What our bank takes of each payment.",
    columns: { day: "Day", customer: "Customer", charge: "Charge", currency: "Currency", items: "Items" },
  },
  terminals: { label: "Terminals", about: "Where people pay by card.", columns: { place: "Place" } },
};

const bank = Plugin.make({
  name: "our-bank",
  texts: {
    en: { about: "What our bank takes.", reports: said },
    de: {
      reports: { charges: { label: "Gebühren der Bank", columns: { charge: "Gebühr", customer: "Kundschaft" } } },
    },
  },
  provides: { reports: { charges, terminals } },
});

const name = "our-bank:charges";

/** One has a mistake that shows after its first row, and the other one asks for what this version does not have. */
const faulty = Plugin.make({
  name: "our-till",
  texts: {
    en: {
      about: "What is in the till.",
      reports: {
        coins: { label: "Coins", about: "What people paid with.", columns: { coin: "Coin" } },
        notes: { label: "Notes", about: "What people paid with.", columns: { note: "Note" } },
      },
    },
  },
  provides: {
    reports: {
      coins: Report.make({
        span: null,
        columns: { coin: "Text" },
        rows: () => Stream.concat(Stream.make({ coin: "One yen" }), Stream.die(new TypeError("It has no till"))),
      }),
      notes: Report.make({
        span: null,
        columns: { note: "Text" },
        rows: () =>
          Stream.fromIterableEffect(
            Tables.Database.use(({ read }) => read.select({ note: sql<string>`note` }).from(currencies)),
          ),
      }),
    },
  },
});

const yen = CurrencyCode.make("JPY");
const money = (amount: number, code: CurrencyCode, decimals: number) =>
  Report.Cell.make({ _tag: "Money", value: { amount: Amount.Amount.make(amount), currency: { code, decimals } } });
const words = (value: string) => Report.Cell.make({ _tag: "Text", value });

/** Two pay in dollars and one in yen. */
const paid = Effect.gen(function* () {
  const productId = yield* World.addProduct({ prices: { monthly: 1200 } });
  const price = { productId, currency: yen, cycle: "monthly", setupFee: Amount.zero } as const;
  yield* operation(
    Writer.use((writer) => writer.insert(tables.prices).values({ ...price, price: Amount.Amount.make(1800) })),
  );
  yield* Effect.forEach(
    [
      ["Aiko", yen],
      ["Lena", World.usd],
      ["Mira", World.usd],
    ] as const,
    Effect.fnUntraced(function* ([who, currency]) {
      const { id } = yield* World.addCustomer(who, { currency });
      const { invoice } = yield* World.order(id, { products: [World.cartProduct(productId)] });
      assert.isNotNull(invoice);
      if (invoice !== null) yield* World.pay({ customerId: id, id: invoice.id }, who);
    }),
  );
});

const textOf = <E>(content: Stream.Stream<Uint8Array, E>) =>
  Effect.map(Stream.mkUint8Array(content), (bytes) => new TextDecoder().decode(bytes));

const add = (admin: AdminId, values: Partial<typeof DispatchInput.Encoded> = {}) =>
  Effect.flatMap(
    Schema.decodeEffect(DispatchInput)({
      reports: [name, "our-bank:terminals"],
      exports: [],
      invoices: null,
      rhythm: { _tag: "Daily" },
      hour: 13,
      period: "this_month",
      withFiles: true,
      colleagues: [],
      addresses: ["office@example.com"],
      toServer: false,
      ...values,
    }),
    (input) => operation(Dispatches.add(input)).pipe(Desk.asAdmin(admin)),
  );

const turn = (enabled: boolean) => Plugins.switchTo(ModuleName.make("our-bank"), enabled);
const work = Effect.andThen(Dispatches.order, World.work);

/** Has reports go to a server. */
const toServer = Effect.gen(function* () {
  const server = yield* SftpServer;
  yield* server.authorize(yield* DeliveryServer.makeKey());
  yield* DeliveryServer.save({
    _tag: "Sftp",
    host: HostName.make("127.0.0.1"),
    port: server.port,
    user,
    directory: "reports",
    hostKey: server.hostKey,
  });
});

/** The names of the files that are there. */
const serverFiles = SftpServer.use(({ files }) =>
  Effect.map(Ref.get(files), (all) => Array.fromIterable(HashMap.keys(all))),
);

layer(
  Layer.provideMerge(SftpServer.layer, Post.layer).pipe(Layer.provide(Layer.succeed(World.Others, [bank, faulty]))),
  { buildPerTest: true },
)("A report of a plugin", (test) => {
  test.effect("has its rows of the days that are asked for", () =>
    Effect.gen(function* () {
      yield* paid;
      const view = yield* inquiry(Reports.view(name, {}));
      assert.deepStrictEqual(view.period, {
        from: CalendarDate.make("2025-01-01"),
        until: CalendarDate.make("2025-01-15"),
      });
      assert.isTrue(view.isComplete);
      const on = Report.Cell.make({ _tag: "Day", value: CalendarDate.make("2025-01-15") });
      assert.deepStrictEqual(
        Array.map(view.rows, (row) => Array.take(row, 3)),
        [
          [on, words("Aiko"), money(18, yen, 0)],
          [on, words("Lena"), money(12, World.usd, 2)],
          [on, words("Mira"), money(12, World.usd, 2)],
        ],
      );
      const before = yield* inquiry(Reports.view(name, { until: CalendarDate.make("2024-12-31") }));
      assert.deepStrictEqual(before.rows, []);
      assert.strictEqual(before.period?.from, "2024-12-01");
      const now = yield* inquiry(Reports.view("our-bank:terminals", {}));
      assert.isNull(now.period);
      assert.deepStrictEqual(now.rows, [[words("Kobe")], [words("Osaka since 2025-01-15")]]);
    }),
  );

  test.effect("is a file in the words of its reader, and adds up each currency by itself", () =>
    Effect.gen(function* () {
      yield* paid;
      const { settings } = yield* inquiry(office);
      const file = yield* inquiry(
        Reports.file(name, {}, { language: "de", timeZone: DateTime.zoneToString(settings.timeZone) }),
      );
      assert.strictEqual(file.name, "our-bank-charges-2025-01-15.csv");
      const content = yield* textOf(file.content);
      // What a plugin does not say in a language stands there in English.
      assert.include(content, "Day;Kundschaft;Gebühr;Currency;Items");
      assert.include(content, "2025-01-15;Aiko;18;JPY;1");
      assert.include(content, "2025-01-15;Lena;0,12;USD;1");

      assert.deepStrictEqual(yield* inquiry(Reports.totalsOf(name, {})), [
        {
          column: "charge",
          cells: [money(18, yen, 0), money(24, World.usd, 2)],
        },
        { column: "items", cells: [{ _tag: "Count", value: 3 }] },
      ]);
      const none = yield* inquiry(Reports.totalsOf(name, { until: CalendarDate.make("2024-12-31") }));
      assert.deepStrictEqual(Array.flatMap(none, Struct.get("cells")), [
        money(0, World.usd, 2),
        { _tag: "Count", value: 0 },
      ]);
      assert.deepStrictEqual(yield* inquiry(Reports.totalsOf("our-bank:terminals", {})), [
        { column: null, cells: [{ _tag: "Count", value: 2 }] },
      ]);
    }),
  );

  test.effect("goes out regularly, says when it cannot any more, and does so again once its plugin is back", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* paid;
      yield* add(ada, { reports: [name, "income"] });
      yield* TestClock.adjust("1 hour");
      yield* work;
      const first = yield* Post.letterTo("office@example.com");
      assert.include(first.text, "Charges of the bank\nCharge: JP¥18 and US$0.24\nItems: 3\n");
      assert.deepStrictEqual(Array.map(first.enclosures, Struct.get("name")), [
        "our-bank-charges-2025-01-15.csv",
        "income-2025-01-15.csv",
      ]);

      yield* turn(false);
      yield* Post.clear;
      yield* TestClock.adjust("1 day");
      yield* work;
      const without = yield* Post.letterTo("office@example.com");
      assert.include(without.text, "our-bank:charges");
      assert.include(without.text, "Not available, as its plugin is off or removed");
      assert.deepStrictEqual(Array.map(without.enclosures, Struct.get("name")), ["income-2025-01-16.csv"]);
      assert.strictEqual((yield* Effect.flip(inquiry(Reports.view(name, {}))))._tag, "NotFound");

      yield* turn(true);
      yield* Post.clear;
      yield* TestClock.adjust("1 day");
      yield* work;
      assert.include((yield* Post.letterTo("office@example.com")).text, "Charge: JP¥18 and US$0.24");
    }),
  );

  test.effect("goes out without one that has a mistake, which the mail says", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* paid;
      yield* add(ada, { reports: ["our-till:coins", "our-till:notes", name, "income"] });
      yield* TestClock.adjust("1 hour");
      yield* work;
      const { enclosures, text } = yield* Post.letterTo("office@example.com");
      const reason = "Not available, as its plugin has a fault; details in the server log";
      assert.include(text, `Coins\n\n${reason}\n`);
      assert.include(text, `Notes\n\n${reason}\n`);
      assert.include(text, "Charge: JP¥18 and US$0.24");
      assert.deepStrictEqual(Array.map(enclosures, Struct.get("name")), [
        "our-bank-charges-2025-01-15.csv",
        "income-2025-01-15.csv",
      ]);
    }),
  );

  test.effect("is on the server also if another one has a mistake, of which staff hear", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* toServer;
      const id = yield* add(ada, { reports: ["our-till:coins", name, "income"], addresses: [], toServer: true });
      yield* TestClock.adjust("1 hour");
      yield* work;
      assert.sameMembers(yield* serverFiles, [
        "reports/our-bank-charges-2025-01-15.csv",
        "reports/income-2025-01-15.csv",
      ]);
      const day = CalendarDate.make("2025-01-15");
      yield* World.handle({ _tag: "DeliverReports", dispatchId: id, day }, maxAttempts);
      const [failure, ...others] = yield* World.failures;
      assert.isEmpty(others);
      World.isWith(failure, { task: "deliverReports", subject: "Coins, Charges of the bank and Income" });
      // So its page in the settings tells of them as well.
      yield* Tallies.use(({ write }) => write);
      const { plugins } = yield* inquiry(Plugins.list);
      const failing = Array.filter(plugins, ({ own }) => own.failures > 0);
      assert.deepStrictEqual(Array.map(failing, Struct.get("name")), ["our-till"]);
    }),
  );

  test.effect("is put on the server with the others, unless its plugin is off", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* toServer;
      yield* add(ada, { addresses: [], toServer: true });
      yield* TestClock.adjust("1 hour");
      yield* work;
      assert.sameMembers(yield* serverFiles, [
        "reports/our-bank-charges-2025-01-15.csv",
        "reports/our-bank-terminals-2025-01-15.csv",
      ]);
      yield* turn(false);
      yield* TestClock.adjust("1 day");
      yield* work;
      assert.lengthOf(yield* serverFiles, 2);
    }),
  );
});

/** An administrator who may do just this, and what the API answers them. */
const asking = Effect.fnUntraced(function* (who: string, permissions: ReadonlyArray<Permission>) {
  const admin = yield* Desk.addColleague(who, permissions);
  const headers = {
    cookie: cookieOf("staff", yield* operation(Sessions.begin({ _tag: "Admin", id: admin }, ["password"]))),
  };
  return {
    statusOf: (path: string) => Effect.map(send(path, { headers }), ({ status }) => status),
    offered: send("/api/staff/plugin-reports", { headers }).pipe(
      Effect.flatMap((answer) => Effect.promise(() => answer.json())),
      Effect.flatMap(Schema.decodeUnknownEffect(Schema.Array(Schema.Struct({ name: Schema.String })))),
      Effect.map(Array.map(Struct.get("name"))),
    ),
  };
});

layer(
  Backend.layer.pipe(
    Layer.provide(NodeHttpServer.layerHttpServices),
    Layer.provideMerge(World.layer),
    Layer.provide(Layer.succeed(World.Others, [bank])),
  ),
  { buildPerTest: true },
)("A report of a plugin in the API", (test) => {
  test.effect("has a permission of its own, and is not there while its plugin is off", () =>
    Effect.gen(function* () {
      const all = yield* asking("Ada", ["all"]);
      const some = yield* asking("Ben", ["reports.our-bank:charges"]);
      const none = yield* asking("Cleo", ["reports.income", "billing"]);
      const path = `/api/staff/reports/${name}`;
      assert.deepStrictEqual(yield* all.offered, [name, "our-bank:terminals"]);
      assert.deepStrictEqual(yield* some.offered, [name]);
      assert.deepStrictEqual(yield* none.offered, []);
      assert.strictEqual(yield* some.statusOf(path), 200);
      assert.strictEqual(yield* some.statusOf(`${path}/file`), 200);
      assert.strictEqual(yield* some.statusOf("/api/staff/reports/our-bank:terminals"), 403);
      assert.strictEqual(yield* none.statusOf(path), 403);
      assert.strictEqual(yield* none.statusOf(`${path}/file`), 403);

      yield* turn(false);
      assert.deepStrictEqual(yield* all.offered, []);
      assert.strictEqual(yield* all.statusOf(path), 404);
      assert.strictEqual(yield* all.statusOf("/api/staff/reports/our-shop:sales"), 404);
      assert.strictEqual(yield* none.statusOf(path), 403);
    }),
  );
});

/** The types refuse this already, but not where a plugin is written in JavaScript. */
const wrong = (reports: Readonly<Record<string, unknown>>, texts: unknown = said) =>
  problems({ ...bank, texts: { en: { about: "Our bank.", reports: texts } }, provides: { reports } });

describe("A plugin that brings a report", () => {
  it("loads with all that it says", () => {
    assert.deepStrictEqual(problemsOf(bank), []);
  });

  it("has words for it and for each of its columns", () => {
    assert.deepStrictEqual(wrong({ charges }, {}), ["The English words of the report charges are missing."]);
    const { items, ...columns } = said.charges.columns;
    assert.strictEqual(items, "Items");
    assert.deepStrictEqual(wrong({ charges }, { charges: { ...said.charges, columns } }), [
      "The report charges: The English word of items is missing.",
    ]);
  });

  it("knows what is in its columns, adds up numbers alone, and draws what is there", () => {
    assert.deepStrictEqual(wrong({ terminals: { ...terminals, columns: {} } }), [
      "The report terminals: It has no columns.",
    ]);
    assert.deepStrictEqual(wrong({ terminals: { ...terminals, columns: { place: "Place" }, span: "today" } }), [
      "The report terminals: It is about today, which is no time that wsctl knows.",
      "The report terminals: place holds Place, which is no kind of value.",
    ]);
    assert.deepStrictEqual(
      wrong({ terminals: { ...terminals, totals: ["place"], picture: { by: "town", values: ["people"] } } }),
      [
        "The report terminals: It adds up or draws place, which is no column with numbers.",
        "The report terminals: It adds up or draws people, which is no column with numbers.",
        "The report terminals: Its picture is by town, which is no column.",
      ],
    );
  });
});
