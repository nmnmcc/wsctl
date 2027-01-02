/**
 * What the tests of a plugin need: the systems that its modules speak to,
 * played by functions, the services that wsctl gives a module, a database with
 * the tables of wsctl and of the plugin, and what wsctl asks of modules: an
 * invoice to be paid, an account to be made on a server (`Panels`), and a
 * domain to be registered (`Registrars`).
 *
 * @since 0.1.0
 */
import { fileURLToPath } from "node:url";

import * as NodeServices from "@effect/platform-node/NodeServices";
import { PgliteClient } from "@effect/sql-pglite";
import {
  Array,
  Context,
  DateTime,
  Effect,
  Layer,
  MutableHashMap,
  Option,
  pipe,
  Record,
  Result,
  Schema,
  String,
} from "effect";

import type { Address } from "#domain/Address";
import * as Amount from "#domain/Amount";
import { CalendarDate, today } from "#domain/CalendarDate";
import type { Document } from "#domain/Clearances";
import {
  ActivityId,
  AdminId,
  AffiliateId,
  CustomerId,
  InvoiceId,
  ProductId,
  ServiceId,
  TransactionId,
  UserId,
} from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Money } from "#domain/Money";
import { Phone } from "#domain/Phone";
import type { PluginPage } from "#domain/PluginPages";
import { Rate } from "#domain/Rate";
import { read, type VatNumber } from "#domain/TaxId";
import { CountryCode, CurrencyCode, Email, Extension, HostName } from "#domain/Text";
import { Database, Queries, Writer } from "#server/database/Database";
import * as Pglite from "#server/database/Pglite";
import * as PgliteMigrations from "#server/database/PgliteMigrations";
import { currencies } from "#server/database/schema/catalog";
import { customers, users } from "#server/database/schema/customers";
import type { Placed as Ordered } from "#server/modules/Assessor";
import type { Bill, Buyer, Payment } from "#server/modules/Bookkeeper";
import { Lent } from "#server/modules/Connector";
import type { Questions } from "#server/modules/Decider";
import type { Gateway, Holder, Payable, Processor, Visitor } from "#server/modules/Gateway";
import type { Before } from "#server/modules/InvoiceSystem";
import { type Mailbox, none } from "#server/modules/Mailbox";
import type { Subscriber } from "#server/modules/MailingList";
import type { Question, Sale, Trade } from "#server/modules/TaxService";
import { none as noWires, type Wires } from "#server/modules/Wires";
import { type Placed, verifyPlace } from "#server/Places";
import type { BroughtPage, Uses } from "#server/plugins/BroughtPages";
import { loadable, problems } from "#server/plugins/Loader";

import { type Heard, tell } from "./Activity.ts";
import type { GatewayKind, ImporterKind, Kind, Settings, Viewed } from "./Kinds.ts";
import type { Plugin } from "./Plugin.ts";
import { type Received, type Reply, services, simulate } from "./Systems.ts";

export * as Panels from "./PlayedPanels.ts";
export * as Registrars from "./PlayedRegistrars.ts";
export * from "./Systems.ts";

const migrated = Layer.effectDiscard(PgliteMigrations.migrations).pipe(
  Layer.provideMerge(Pglite.layer()),
  Layer.provide(NodeServices.layer),
);

/** The tables of wsctl, made when the first test needs them. A copy of them opens in a fraction of the time that they take. */
const tables = Layer.build(migrated).pipe(
  Effect.flatMap((context) => Context.get(context, PgliteClient.PgliteClient).dumpDataDir("none")),
  Effect.scoped,
  Effect.orDie,
  Effect.uninterruptible,
  Effect.cached,
  Effect.runSync,
);

/**
 * A database in memory, which a test gives the modules that it opens, with
 * the tables of wsctl, and with those that the migrations in a folder make,
 * such as `new URL("../drizzle", import.meta.url)`.
 *
 * @since 0.1.0
 */
export const database = (migrations?: URL): Layer.Layer<Database> => {
  const added =
    migrations === undefined ? Effect.void : PgliteMigrations.migrate({ migrationsFolder: fileURLToPath(migrations) });
  const copied = Effect.map(tables, (loadDataDir) => Pglite.layer({ loadDataDir }));
  return Database.layer.pipe(
    Layer.provide(Layer.merge(Layer.effect(Queries, Pglite.drizzle), Layer.effectDiscard(added))),
    Layer.provide(Layer.merge(Layer.unwrap(copied), NodeServices.layer)),
    Layer.orDie,
  );
};

/**
 * An amount in a currency with so many decimals.
 *
 * @since 0.1.0
 */
export const money = (amount: number, code: string, decimals: number): Money => ({
  amount: Amount.Amount.make(amount),
  currency: { code: CurrencyCode.make(code), decimals },
});

/**
 * A customer, for whom a payment method can be kept.
 *
 * @since 0.1.0
 */
export const holder: Holder = {
  id: CustomerId.make("019b3a5e-0000-7000-8000-000000000007"),
  name: "Ada",
  email: Email.make("ada@example.com"),
  language: "en",
  country: null,
};

const berlin: Address = {
  country: CountryCode.make("DE"),
  area: "",
  locality: "Berlin",
  district: "",
  postcode: "10117",
  sortingCode: "",
  lines: ["Unter den Linden 1"],
};

/**
 * An order of 123.45 dollars that a customer in Germany has placed.
 *
 * @since 0.1.0
 */
export const order: Ordered = {
  number: "2026-0042",
  total: money(123_45, "USD", 2),
  placedAt: DateTime.makeUnsafe("2026-03-04T05:06:07Z"),
  ip: "203.0.113.7",
  customer: {
    id: holder.id,
    name: holder.name,
    company: "",
    phone: Phone.make("+493012345678"),
    where: berlin,
  },
  email: { address: holder.email, isConfirmed: true },
};

/**
 * Whoever pays the bill below, at an address in Berlin.
 *
 * @since 0.1.0
 */
export const buyer: Buyer = {
  id: holder.id,
  number: 1001,
  name: holder.name,
  company: "Rechen GmbH",
  taxId: "DE123456789",
  email: holder.email,
  phone: order.customer.phone,
  where: berlin,
};

/**
 * An invoice of 119.00 euros with 19 % taxes.
 *
 * @since 0.1.0
 */
export const bill: Bill = {
  kind: "invoice",
  number: "2026-0042",
  corrects: null,
  issuedOn: CalendarDate.make("2026-03-04"),
  dueOn: CalendarDate.make("2026-03-18"),
  currency: { code: CurrencyCode.make("EUR"), decimals: 2 },
  total: Amount.Amount.make(119_00),
  taxed: [{ percent: 19, amount: Amount.Amount.make(100_00), tax: Amount.Amount.make(19_00) }],
  secondTax: Amount.zero,
  untaxed: Amount.zero,
  advance: Amount.zero,
  isReverseCharge: false,
  taxedIn: CountryCode.make("DE"),
  seller: CountryCode.make("DE"),
  buyer: CountryCode.make("DE"),
  file: { name: "2026-0042.pdf", content: new TextEncoder().encode("%PDF-1.7") },
};

/**
 * All of that invoice, paid by card two days later.
 *
 * @since 0.1.0
 */
export const payment: Payment = {
  id: TransactionId.make("019b3a5e-0000-7000-8000-000000000042"),
  document: { kind: bill.kind, number: bill.number },
  paidOn: CalendarDate.make("2026-03-06"),
  amount: bill.total,
  currency: bill.currency,
  through: "Stripe",
  reference: "pi_42",
  strikes: null,
};

/**
 * The same invoice as a national system for invoices is told of it: for a month
 * of web hosting, from a company in Berlin to the one above.
 *
 * @since 0.1.0
 */
export const document: Document = {
  kind: "invoice",
  number: bill.number,
  issuedOn: bill.issuedOn,
  issuedAt: DateTime.makeUnsafe("2026-03-04T05:06:07Z"),
  dueOn: bill.dueOn,
  corrects: null,
  currency: bill.currency,
  exchange: { rate: 1, on: bill.issuedOn },
  seller: {
    name: "Example Hosting GmbH",
    taxId: "DE136695976",
    registration: "HRB 12345",
    address: { ...berlin, postcode: "10435", lines: ["Kastanienallee 5"] },
    email: "billing@example.net",
    phone: "+493087654321",
  },
  buyer: { name: buyer.company, taxId: buyer.taxId, isCompany: true, address: berlin, receivesAt: "" },
  lines: [
    {
      description: "Web hosting",
      code: "",
      period: { start: CalendarDate.make("2026-03-04"), end: CalendarDate.make("2026-04-03") },
      net: Amount.Amount.make(100_00),
      category: "S",
      taxes: [{ name: "VAT", rate: Rate.make(19_000), amount: Amount.Amount.make(19_00) }],
    },
  ],
  total: bill.total,
  reverseCharge: false,
  reason: "",
  paid: Amount.zero,
  means: "transfer",
  account: { id: "DE02120300000000202051", bic: "BYLADEM1001", name: "Example Hosting GmbH" },
  purchaseOrder: "",
  reference: "",
  note: "",
};

/**
 * The first document that such a system is told of, on the day of the one above.
 *
 * @since 0.1.0
 */
export const first: Before = { taken: [], refused: [], last: null, now: document.issuedAt };

/**
 * A customer in Berlin who wants news, has ordered twice and has paid 238.00
 * euros so far.
 *
 * @since 0.1.0
 */
export const subscriber: Subscriber = {
  id: holder.id,
  email: holder.email,
  name: holder.name,
  company: "Rechen GmbH",
  language: "en",
  country: CountryCode.make("DE"),
  group: "Agencies",
  products: ["Web hosting S"],
  orders: 2,
  lastOrderOn: CalendarDate.make("2026-03-04"),
  customerSince: CalendarDate.make("2025-01-15"),
  paid: money(238_00, "EUR", 2),
};

const portland: Address = {
  country: CountryCode.make("US"),
  area: "OR",
  locality: "Portland",
  district: "",
  postcode: "97204",
  sortingCode: "",
  lines: ["1000 SW Broadway"],
};

const trade: Trade = {
  from: portland,
  to: { ...portland, area: "WA", locality: "Seattle", postcode: "98104", lines: ["600 4th Ave", "Floor 2"] },
  on: CalendarDate.make("2026-03-04"),
  currency: { code: CurrencyCode.make("USD"), decimals: 2 },
};

/**
 * What a service for sales taxes is asked about a document: something for 100
 * dollars, sold from an address in Portland to one in Seattle, where the state
 * and the city charge a tax.
 *
 * @since 0.1.0
 */
export const question: Question = {
  ...trade,
  customer: holder.id,
  isIncluded: false,
  sold: [{ kind: "usual", code: "", amount: Amount.Amount.make(100_00) }],
};

/**
 * An invoice of 110.35 dollars with a sales tax of 10.35 dollars, which was
 * paid a week later.
 *
 * @since 0.1.0
 */
export const sale: Sale = {
  ...trade,
  number: "2026-0042",
  countsOn: CalendarDate.make("2026-03-11"),
  customer: holder.id,
  isExempt: false,
  sold: [{ kind: "usual", code: "", amount: Amount.Amount.make(100_00), tax: Amount.Amount.make(10_35) }],
  assessed: null,
};

/**
 * An invoice of 123.45 dollars to be paid by its customer.
 *
 * @since 0.1.0
 */
export const payable: Payable = {
  payableId: InvoiceId.make("019b3a5e-0000-7000-8000-00000000002a"),
  number: "2026-0042",
  turn: 0,
  amount: money(123_45, "USD", 2),
  description: "Invoice 2026-0042",
  payer: holder,
  holder,
  keeps: true,
  returnUrl: new URL("https://my.example.com/invoices/42/return"),
  cancelUrl: new URL("https://my.example.com/invoices/42"),
  notifyUrl: new URL("https://my.example.com/api/gateways/any/notifications"),
};

/**
 * Adds a customer to the `database` of a test, to try what a plugin keeps of them. What its `holds` does is then done in a `transaction`, as wsctl does
 * it when an account is erased or joined with another.
 *
 * **Example** (Two customers)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Tables } from "@nmnmcc/wsctl/plugin"
 * import { customer, database } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect } from "effect"
 *
 * const counted = Effect.gen(function* () {
 *   yield* customer("Ada Lovelace")
 *   yield* customer("Grace Hopper")
 *   const { read } = yield* Tables.Database
 *   return yield* read.$count(Tables.customers)
 * })
 *
 * deepStrictEqual(await Effect.runPromise(counted.pipe(Effect.provide(database()))), 2)
 * ```
 *
 * @since 0.1.0
 */
export const customer = Effect.fnUntraced(function* (name: string) {
  const { transaction } = yield* Database;
  const { code, decimals } = payable.amount.currency;
  return yield* transaction(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer.insert(currencies).values({ code, decimals }).onConflictDoNothing();
      const email = Email.make(`customer${yield* writer.$count(customers)}@example.com`);
      const person = { email, name, language: "en" } as const;
      const [owner] = yield* writer.insert(users).values(person).returning();
      const [added] = yield* writer
        .insert(customers)
        .values({ ...person, currency: code, ownerId: yield* Effect.fromNullishOr(owner?.id) })
        .returning({ id: customers.id });
      return yield* Effect.fromNullishOr(added?.id);
    }),
  );
}, Effect.orDie);

/**
 * An address as wsctl keeps one. One whose area its country does not have
 * stops the test.
 *
 * @since 0.1.0
 */
export const placed = (address: Address): Effect.Effect<Placed<Address>> => Effect.orDie(verifyPlace(address));

/**
 * Someone at a computer, and someone at a telephone.
 *
 * @since 0.1.0
 */
export const computer: Visitor = {
  ip: "203.0.113.7",
  userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
};
export const telephone: Visitor = {
  ip: "203.0.113.8",
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
};

/**
 * Answers by method and path, and by the name of the request for an API that
 * has one address and names what it is asked in the body, as `{"…Request": …}`.
 * Of several for the same request each is given once, and the last one from then on.
 *
 * @since 0.1.0
 */
export type Answers = Readonly<Record<string, Array.NonEmptyReadonlyArray<Reply> | Reply>>;

const commandOf = ({ body, method, url }: Pick<Received, "body" | "method" | "url">): string =>
  Option.match(String.match(/^\{"(\w+Request)":/)(body), {
    onNone: () => `${method} ${url.pathname}`,
    onSome: ([, name]) => `${method} ${url.pathname} ${name}`,
  });

/** What a request said, apart from its path: in the address, in a form or in JSON. */
const parametersOf = ({ body, headers, url }: Received): Effect.Effect<Readonly<Record<string, Schema.Json>>> =>
  headers["content-type"] === "application/json"
    ? Effect.orDie(Schema.decodeEffect(Schema.fromJsonString(Schema.Record(Schema.String, Schema.Json)))(body))
    : Effect.succeed(Record.fromEntries([...url.searchParams, ...new URLSearchParams(body)]));

/**
 * What a reader brings from a system that answers as `answer` says, and what
 * that system was asked. Its settings are as they would be stored.
 *
 * @since 0.1.0
 */
export const reading = Effect.fnUntraced(function* (
  importer: ImporterKind,
  settings: Schema.Json,
  answer: (received: Received) => Reply | Effect.Effect<Reply>,
) {
  const { http, received } = yield* simulate(answer);
  const taken = yield* Effect.provide(importer.read(settings), yield* Layer.build(services(http)));
  return { taken, received: yield* received };
});

const missing = () => Effect.die("The gateway has no such function.");

/**
 * A gateway with every function. A test that calls one that the gateway lacks
 * is wrong.
 *
 * @since 0.1.0
 */
export const complete = (gateway: Gateway): Required<Processor> => ({
  element: "Stripe",
  currencies: [],
  isTest: false,
  keepsFromHolder: false,
  chargesAbsentOnly: false,
  paysFromKept: false,
  evidenceFiles: { types: null, megabytes: 1 },
  trial: missing(),
  merchant: missing(),
  checkout: missing,
  fields: missing,
  subscribe: missing,
  notified: missing,
  returned: missing,
  charge: missing,
  refund: missing,
  lookUp: missing,
  adopt: missing,
  forget: missing,
  kinds: missing,
  keep: missing,
  kept: missing,
  change: missing,
  answer: missing,
  accept: missing,
  disputesPage: new URL("https://pay.example/disputes"),
  balance: missing(),
  settlements: missing,
  ...gateway,
});

/**
 * A payment provider whose system has an answer for each request, and the
 * requests that it was sent so far.
 *
 * @since 0.1.0
 */
export const play = Effect.fnUntraced(function* (kind: GatewayKind, settings: Schema.Json, answers: Answers) {
  const given = MutableHashMap.empty<string, number>();
  const { http, received } = yield* simulate((request) => {
    const command = commandOf(request);
    const count = Option.getOrElse(MutableHashMap.get(given, command), () => 0);
    MutableHashMap.set(given, command, count + 1);
    const known = pipe(
      Record.get(answers, command),
      Option.map(Array.ensure),
      Option.flatMap((replies) => Array.get(replies, Math.min(count, replies.length - 1))),
    );
    return Option.getOrElse(known, () => ({ status: 404, body: `{"error":{"type":"nobody expected ${command}"}}` }));
  });
  const context = yield* Layer.build(services(http));
  const open = (others: Schema.Json) => Effect.provide(kind.open(others), context);
  const opened = yield* open(settings);
  return {
    gateway: complete(opened),
    /** What the gateway offers, which may be less than every function. */
    offered: opened,
    /** Opens the same provider once more, as wsctl does each time that it needs it. */
    open: (others: Schema.Json) => Effect.map(open(others), complete),
    received,
    calls: Effect.flatMap(
      received,
      Effect.forEach((request) =>
        Effect.map(parametersOf(request), (parameters) => [commandOf(request), parameters] as const),
      ),
    ),
  };
});

/**
 * A VAT number as wsctl reads it from what someone entered.
 *
 * @since 0.1.0
 */
export const vatNumber = (text: string): VatNumber => Option.getOrThrow(read(text, null));

const unitsOf = (units: number) => Amount.Amount.make(units);

/**
 * What a decider is asked, once for each thing that it can decide: about a
 * customer in Germany who pays in euros, on the first of February 2025.
 *
 * @since 0.1.0
 */
export const asked: Questions = (() => {
  const { currency } = money(0, "EUR", 2);
  const party = { customer: holder.id, group: null, country: CountryCode.make("DE") };
  const every = { today: CalendarDate.make("2025-02-01"), party, currency };
  const product = ProductId.make("0194f1b0-0000-7000-8000-00000000000a");
  const service = ServiceId.make("0194f1b0-0000-7000-8000-00000000000b");
  const plan = { product, cycle: "monthly", quantity: 1, choices: [] } as const;
  return {
    Product: {
      ...every,
      ...plan,
      together: 1,
      addonOf: null,
      service: null,
      price: unitsOf(1000),
      setup: unitsOf(500),
    },
    Domain: {
      ...every,
      name: HostName.make("example.com"),
      extension: Extension.make(".com"),
      kind: "register",
      years: 1,
      together: 1,
      first: unitsOf(1200),
      renewal: unitsOf(1500),
    },
    Change: { ...every, service, from: plan, to: plan, charge: unitsOf(800), credit: unitsOf(300) },
    Cart: {
      ...every,
      items: [{ _tag: "Product", product, quantity: 1, amount: unitsOf(1500) }],
      sum: unitsOf(1500),
      inclusive: true,
      promotion: null,
    },
    Commission: {
      ...every,
      affiliate: AffiliateId.make("0194f1b0-0000-7000-8000-00000000000c"),
      brought: { _tag: "Service", id: service },
      isAddon: false,
      product,
      isRenewal: false,
      paid: unitsOf(1000),
      earned: unitsOf(100),
    },
    LateFee: {
      ...every,
      invoice: InvoiceId.make("0194f1b0-0000-7000-8000-00000000000d"),
      dueOn: CalendarDate.make("2025-01-15"),
      open: unitsOf(1000),
    },
    Suspension: { ...every, service, product, dueOn: CalendarDate.make("2025-01-15") },
  };
})();

/**
 * A module of any kind, opened with `settings` and the services that wsctl
 * gives it, whose system answers with `answer`, by mail into the `mailbox` of
 * `correspond`, or at the other end of the `wires` of `converse`.
 *
 * @since 0.1.0
 */
export const open = Effect.fnUntraced(function* <Opened>(
  kind: Kind<Settings, Opened>,
  settings: Schema.Json,
  answer: (received: Received) => Reply | Effect.Effect<Reply> = () => ({ status: 500, body: null }),
  mailbox: Layer.Layer<Mailbox> = none,
  wires: Layer.Layer<Wires> = noWires,
) {
  const { http, received } = yield* simulate(answer);
  const opened = yield* Effect.provide(kind.open(settings), yield* Layer.build(services(http, mailbox, wires)));
  return {
    opened,
    received,
    calls: Effect.map(
      received,
      Array.map(({ method, url }) => `${method} ${url.pathname}`),
    ),
  };
});

/**
 * An activity as the log has it, for what listens for it. It concerns the
 * `customer` that a test has added with `customer`, or else one of whom the
 * database knows nothing.
 *
 * @since 0.1.0
 */
export const heard = (activity: Heard["activity"], concerned: CustomerId = holder.id): Effect.Effect<Heard> =>
  Effect.map(DateTime.now, (at) => ({
    id: ActivityId.make("019b3a5e-0000-7000-8000-0000000000ac"),
    at,
    activity,
    customerId: concerned,
    userId: null,
    actor: "system",
    actorId: null,
  }));

/**
 * Tells a plugin of an activity, as wsctl does once the operation that did it
 * is done. It concerns `customer`, which `customer` adds to the database of the
 * test: a plugin that keeps something of customers has to have one there.
 * Whatever system the plugin asks then answers with `answer`. A connector is
 * told with `hear` of what `open` gives, once it has its settings.
 *
 * **Example** (A plugin that greets those who open an account)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Http, Plugin } from "@nmnmcc/wsctl/plugin"
 * import { customer, database, hear, ok } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect } from "effect"
 *
 * const greeter = Plugin.make({
 *   name: "greeter",
 *   texts: { en: { about: "Greets new customers." } },
 *   provides: {},
 *   listens: {
 *     AccountCreated: ({ customerId }) =>
 *       Effect.gen(function* () {
 *         const { verifying } = yield* Http.Http
 *         yield* Effect.orDie(verifying.post(`https://greetings.example/${customerId}`))
 *       })
 *   }
 * })
 *
 * const told = await Effect.runPromise(
 *   customer("Ada Lovelace").pipe(
 *     Effect.flatMap((added) => hear(greeter, { _tag: "AccountCreated" }, { customer: added, answer: () => ok("") })),
 *     Effect.provide(database())
 *   )
 * )
 *
 * deepStrictEqual(told.length, 1)
 * ```
 *
 * @since 0.1.0
 */
export const hear = Effect.fnUntraced(function* (
  { listens = {} }: Plugin,
  activity: Heard["activity"],
  {
    answer = () => ({ status: 500, body: null }),
    customer: concerned,
  }: {
    readonly answer?: (received: Received) => Reply | Effect.Effect<Reply>;
    readonly customer?: CustomerId;
  } = {},
) {
  const { http, received } = yield* simulate(answer);
  yield* tell(listens, activity._tag, yield* heard(activity, concerned), undefined).pipe(
    Effect.provide(yield* Layer.build(services(http))),
  );
  return yield* received;
}, Effect.scoped);

/**
 * What a test says of whoever is on a page of a plugin, and of the system that
 * this asks: what it `answer`s, and the `connector` settings with which it is
 * in use, if the page names one.
 *
 * @since 0.1.0
 */
export interface Visit {
  readonly answer?: (received: Received) => Reply | Effect.Effect<Reply>;
  readonly connector?: Schema.Json;
  /** The account that it is about: always on a page for customers, and in a section unless it is that of a ticket of a stranger. */
  readonly customer?: CustomerId;
  /** The ID of the record on whose page a section is. */
  readonly record?: string;
  readonly language?: Language;
}

/** What wsctl makes of a plugin that it loads, whose `answer` and connector a test plays. */
const loaded = Effect.fnUntraced(function* (
  plugin: Plugin,
  { answer = () => ({ status: 500, body: null }), connector = {} }: Pick<Visit, "answer" | "connector">,
) {
  const [checked] = yield* loadable([
    { source: "bundled", origin: "", version: "", directory: null, exported: Result.succeed(plugin) },
  ]);
  if (checked === undefined) return yield* Effect.die(new TypeError("There is no plugin."));
  const { http, received } = yield* simulate(answer);
  const given = yield* Layer.build(services(http));
  const through = <A, E>(by: string | null, task: Effect.Effect<A, E, Uses>) => {
    const kind = by === null ? undefined : plugin.provides.connectors?.[by];
    return (
      kind === undefined
        ? Effect.provideService(task, Lent, {})
        : Effect.flatMap(kind.open(connector), ({ lend }) => lend(task))
    ).pipe(Effect.provideContext(given));
  };
  return { ...checked, received, through };
});

/**
 * Opens a page or a section of a plugin as somebody who may do everything
 * there. `shown` is what wsctl makes of what the plugin reads, and null if that
 * is nothing. `does` does something there with what was filled in, and with a
 * row if it is for one. It does not look first whether the page offers that
 * now, which is in `shown`. What the plugin asks of the database, it asks of the
 * `database` of the test.
 *
 * **Example** (A page that greets, and how often somebody has waved back)
 *
 * ```ts
 * import { deepStrictEqual } from "node:assert"
 * import { Deed, Page, Part, Plugin } from "@nmnmcc/wsctl/plugin"
 * import { database, visit } from "@nmnmcc/wsctl/plugin/testing"
 * import { Effect, Ref, Schema } from "effect"
 *
 * const waves = Ref.makeUnsafe(0)
 * const hello = Page.forStaff({
 *   needs: "customers",
 *   parts: { waves: Part.facts({ times: "Count" }) },
 *   deeds: {
 *     wave: Deed.make({
 *       needs: "customers",
 *       asks: Schema.Struct({}),
 *       does: () => Ref.update(waves, (times) => times + 1)
 *     })
 *   },
 *   read: () => Effect.map(Ref.get(waves), (times) => ({ waves: { times } }))
 * })
 * const greeter = Plugin.make({
 *   name: "greeter",
 *   texts: {
 *     en: {
 *       about: "Greets",
 *       pages: {
 *         hello: {
 *           label: "Hello",
 *           about: "Who has waved",
 *           parts: { waves: { columns: { times: "Times" } } },
 *           deeds: { wave: { label: "Wave" } }
 *         }
 *       }
 *     }
 *   },
 *   provides: { pages: { hello } }
 * })
 *
 * const shown = await Effect.runPromise(
 *   Effect.gen(function* () {
 *     const page = yield* visit(greeter, "hello")
 *     yield* page.does("wave")
 *     return yield* page.shown
 *   }).pipe(Effect.scoped, Effect.provide(database()))
 * )
 *
 * deepStrictEqual(shown?.offered, ["wave"])
 * deepStrictEqual(shown?.parts, [
 *   {
 *     _tag: "Facts",
 *     name: "waves",
 *     title: null,
 *     facts: [{ label: { en: "Times" }, value: { _tag: "Count", value: 1 } }]
 *   }
 * ])
 * ```
 *
 * @since 0.1.0
 */
export const visit = Effect.fnUntraced(function* (
  plugin: Plugin,
  name: string,
  { customer: customerId, language = "en", record, ...played }: Visit = {},
) {
  const { pages, received, through } = yield* loaded(plugin, played);
  const isIt = ({ view }: { readonly view: PluginPage }) => view.name === `${plugin.name}:${name}`;
  const isOfStaff = Array.some(pages.staff, isIt);
  const all: ReadonlyArray<BroughtPage<unknown, Uses>> = isOfStaff ? pages.staff : pages.customer;
  const page = yield* Effect.orDie(Effect.fromOption(Array.findFirst(all, isIt)));
  const viewed: Viewed = {
    who: isOfStaff
      ? { _tag: "Admin", id: AdminId.make("0194f1b0-0000-7000-8000-0000000000a1") }
      : { _tag: "User", id: UserId.make("0194f1b0-0000-7000-8000-0000000000a2") },
    language,
    today: yield* today.pipe(DateTime.withCurrentZoneOffset(0)),
    timeZone: "UTC",
    customerId: customerId ?? null,
    id: record ?? null,
  };
  return {
    shown: through(page.by, page.read(viewed)),
    does: (deed: string, filled: Schema.Json = {}, row: string | null = null) =>
      Effect.fromOption(Array.findFirst(page.deeds, ({ view }) => view.name === deed)).pipe(
        Effect.orDie,
        Effect.flatMap(({ does }) => through(page.by, does(viewed, row, filled))),
      ),
    received,
  };
});

/**
 * Runs a command of a plugin with what it is told, and answers with the lines
 * that it prints.
 *
 * @since 0.1.0
 */
export const run = Effect.fnUntraced(function* (
  plugin: Plugin,
  name: string,
  given: Schema.Json = {},
  played: Pick<Visit, "answer" | "connector"> = {},
) {
  const { commands, through } = yield* loaded(plugin, played);
  const { by, does } = yield* Effect.orDie(
    Effect.fromOption(Array.findFirst(commands, (command) => command.name === name)),
  );
  return yield* through(by, does(given));
}, Effect.scoped);

/**
 * What keeps a plugin from loading, as wsctl checks it: its words in every
 * language, its names, and the settings of its modules. A plugin that loads
 * has none.
 *
 * @since 0.1.0
 */
export const problemsOf = (plugin: Plugin): ReadonlyArray<string> => problems(plugin);
