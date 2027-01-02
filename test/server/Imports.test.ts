/** What comes from another system: that all of it comes or nothing, once, and as it was. */
import { NodeHttpServer } from "@effect/platform-node";
import { assert, layer } from "@effect/vitest";
import { hashSync } from "bcryptjs";
import { eq } from "drizzle-orm";
import {
  Array,
  DateTime,
  Effect,
  Layer,
  Option,
  Order,
  Record,
  Redacted,
  Ref,
  Schema,
  Stream,
  String,
  Struct,
} from "effect";
import { HttpEffect } from "effect/http";

import { ImportOrder } from "#domain/api/Imports";
import { CalendarDate } from "#domain/CalendarDate";
import { allRights } from "#domain/ContactRights";
import { ExportInput } from "#domain/Exports";
import type { Permission } from "#domain/Permission";
import type { Settings } from "#domain/Settings";
import { Email } from "#domain/Text";
import * as Accounts from "#server/Accounts";
import { Actor } from "#server/Actor";
import * as Automation from "#server/Automation";
import * as Books from "#server/Books";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { enclosures, invoicePdf } from "#server/documents/Documents";
import * as Erasure from "#server/Erasure";
import * as Exports from "#server/Exports";
import { Backend } from "#server/http/Backend";
import * as Imports from "#server/Imports";
import { refusedIn } from "#server/imports/Reading";
import * as Sample from "#server/imports/Sample";
import * as Journal from "#server/Journal";
import * as Keys from "#server/Keys";
import * as Merging from "#server/Merging";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Reports from "#server/Reports";
import { Vault } from "#server/security/Vault";
import * as Sequences from "#server/Sequences";

import { jsonOf, origin } from "../support/calls.ts";
import { addAdmin, addDepartment, answerOf } from "../support/desk.ts";
import {
  bytes,
  inEarnest,
  outcomes,
  partly,
  plan,
  problems,
  type Records,
  run,
  sheetOf,
  takingDebits,
  trial,
  written,
} from "../support/imports.ts";
import * as World from "../support/world.ts";

const customer = {
  id: "7",
  email: "grace@navy.example",
  name: "Grace Hopper",
  company: "Navy",
  address1: "1 Harbour Road",
  city: "New York",
  area: "NY",
  postcode: "10001",
  country: "US",
  phone: "(212) 555-0100",
  registeredOn: "2019-03-01",
  credit: "5.00",
};

/** Another one, with this ID there. */
const named = (id: string, name: string) => ({ ...customer, id, name, email: `${name}@navy.example` });

/** The number by which staff call a customer. */
const numberOf = (name: string) =>
  Database.use(({ read }) =>
    Effect.map(known(read.query.customers.findFirst({ where: { name } })), Struct.get("number")),
  );

/** Everything that one customer of the other system had. */
const everything: Records = {
  customers: [
    { ...customer, passwordHash: hashSync("the old one", 4), verified: "yes", notes: "Likes to be called." },
    { id: "8", email: "ken@bell.example", name: "Ken", currency: "JPY", ownerEmail: "grace@navy.example" },
  ],
  contacts: [{ id: "1", customer: "7", email: "books@navy.example", name: "Books", copies: "invoice" }],
  services: [
    {
      id: "100",
      customer: "7",
      product: "Plan 1",
      status: "active",
      domain: "navy.example",
      username: "navy",
      password: "panel password",
      server: "One",
      cycle: "monthly",
      recurringAmount: "10.00",
      registeredOn: "2019-03-01",
      paidUntil: "2025-02-01",
    },
    {
      id: "a1",
      customer: "7",
      parent: "100",
      name: "More space",
      status: "active",
      cycle: "monthly",
      recurringAmount: "2.00",
      registeredOn: "2020-03-01",
      paidUntil: "2025-02-01",
    },
  ],
  domains: [
    {
      id: "3",
      customer: "7",
      name: "navy-yard.com",
      registrar: "namesilo",
      status: "active",
      recurringAmount: "12.00",
      registeredOn: "2019-03-01",
      expiresOn: "2025-03-01",
    },
  ],
  invoices: [
    {
      id: "50",
      customer: "7",
      number: "A-50",
      status: "paid",
      issuedOn: "2024-12-18",
      dueOn: "2025-01-01",
      paidOn: "2024-12-20",
      total: "11.90",
      tax1Name: "VAT",
      tax1Rate: "19",
      tax1: "1.90",
    },
    {
      id: "51",
      customer: "7",
      number: "A-51",
      status: "unpaid",
      issuedOn: "2025-01-14",
      dueOn: "2025-02-01",
      total: "12.00",
    },
    { id: "52", customer: "7", number: "A-52", status: "refunded", issuedOn: "2024-06-01", total: "8.00" },
    { id: "53", customer: "7", status: "cancelled", issuedOn: "2024-07-01", total: "9.00" },
  ],
  lines: [
    { invoice: "50", description: "Hosting", amount: "10.00", taxed: "yes" },
    { invoice: "51", description: "Hosting in February", amount: "10.00", service: "100" },
    { invoice: "51", description: "More space in February", amount: "2.00", service: "a1" },
    { invoice: "52", description: "Setup", amount: "8.00" },
    { invoice: "53", description: "Never wanted", amount: "9.00" },
  ],
  payments: [
    {
      id: "900",
      customer: "7",
      invoice: "50",
      gateway: "stripe",
      reference: "ch_1",
      paidOn: "2024-12-20",
      amount: "11.90",
      fee: "0.60",
    },
    { id: "901", customer: "7", invoice: "52", gateway: "Cheque", paidOn: "2024-06-02", amount: "8.00" },
    { id: "902", customer: "7", gateway: "Cheque", paidOn: "2024-06-20", amount: "-8.00", refundOf: "901" },
  ],
  tickets: [
    {
      id: "600",
      customer: "7",
      number: "123456",
      department: "Support",
      subject: "It is slow",
      status: "Answered",
      service: "100",
    },
    {
      id: "601",
      guestName: "Someone",
      guestEmail: "someone@web.example",
      department: "Support",
      subject: "Hello",
      status: "Open",
    },
  ],
  messages: [
    { id: "t600", ticket: "600", author: "customer", writtenAt: "2025-01-10 09:00", message: "Very slow." },
    { id: "r1", ticket: "600", author: "staff", admin: "Alan", writtenAt: "2025-01-10 10:00", message: "Look now." },
    {
      id: "n1",
      ticket: "600",
      author: "staff",
      writtenAt: "2025-01-10 09:30",
      message: "The disk is full.",
      internal: "yes",
    },
    { id: "t601", ticket: "601", author: "guest", writtenAt: "2025-01-11 09:00", message: "Do you have wsctl?" },
  ],
};

/** What the operator has set up before. */
const setUp = Effect.gen(function* () {
  yield* World.addProduct({ prices: { monthly: 1000 } });
  yield* addDepartment("Support");
  yield* addAdmin("Alan");
});

/** How many rows each table has. */
const rows = Database.use(({ read }) =>
  Effect.all({
    customers: read.$count(tables.customers),
    users: read.$count(tables.users),
    services: read.$count(tables.services),
    domains: read.$count(tables.domains),
    invoices: read.$count(tables.invoices),
    payments: read.$count(tables.transactions),
    credit: read.$count(tables.creditEntries),
    tickets: read.$count(tables.tickets),
    messages: read.$count(tables.ticketReplies),
    origins: read.$count(tables.origins),
    imports: read.$count(tables.imports),
    activities: read.$count(tables.activities),
  }),
);

const same = (cents: number) => ({ there: World.dollars(cents), here: World.dollars(cents) });

/** Where the books of wsctl would put anything. */
const accounts: NonNullable<(typeof Settings.Encoded)["bookAccounts"]> = {
  receivable: "1400",
  credit: "1718",
  revenue: [{ rate: 19_000, account: "8400" }],
  untaxed: "8200",
  reverseCharge: "8338",
  tax: "1776",
  money: {},
  elsewhere: "1000",
  noted: "1590",
  fees: "4970",
  grants: "4900",
  commission: "4760",
  commissionAbroad: "3123",
  inputTax: "1576",
  expenses: "4900",
};

const textOf = <E>(content: Stream.Stream<Uint8Array, E>) =>
  Effect.map(Stream.mkUint8Array(content), (all) => new TextDecoder().decode(all));

const world = Layer.provideMerge(enclosures, World.layer);

/** A payment for the invoice that comes unpaid. */
const paidFor = (payment: string, amount: string, paidOn: string): Records => ({
  payments: [{ id: payment, customer: "7", invoice: "51", gateway: "Cheque", paidOn, amount }],
});

/** A ticket in which staff have written last. */
const answered = (id: string) => ({ id, customer: "7", department: "Support", subject: id, status: "Answered" });

/** An invoice that was paid. */
const issued = (id: string, values: Readonly<Record<string, string>>) => ({
  id,
  customer: "7",
  number: `N-${id}`,
  status: "paid",
  issuedOn: "2024-03-01",
  paidOn: "2024-03-05",
  total: "10.00",
  ...values,
});

/** What is wrong with a file of customers of which nothing can be read. */
const faultsOf = (text: Uint8Array | string) =>
  Effect.map(
    Imports.perform({ customers: typeof text === "string" ? bytes(text) : text }, plan(), inEarnest),
    (report) => {
      assert.deepEqual(report.entries, []);
      return problems(report);
    },
  );

/** The invoices, or their lines, in a list for others. */
const exported = (kind: "invoices" | "lines", filters: (typeof ExportInput.Encoded)["filters"]) =>
  Effect.gen(function* () {
    const input = yield* Schema.decodeEffect(ExportInput)({
      name: "All",
      kind,
      columns: ["number", "past"],
      filters,
    });
    const made = yield* operation(Exports.add(input));
    const { content } = yield* inquiry(Exports.file(made, { language: "en", timeZone: null }));
    return yield* textOf(content);
  });

const ImportText = Schema.fromJsonString(ImportOrder);

/** The form that a program sends, with an attachment. A trial needs only to know that there is one. */
const orderOf = Effect.fnUntraced(function* (isTrial: boolean) {
  const body = new FormData();
  body.set("input", yield* Schema.encodeEffect(ImportText)({ plan: plan(), isTrial, isPartial: false }));
  body.set("customers", new File([new Uint8Array(sheetOf([customer]))], "customers.csv", { type: "text/csv" }));
  const support = {
    tickets: [
      { id: "1", customer: "7", department: "Support", subject: "Slow", status: "open", openedAt: "2024-05-02 09:00" },
    ],
    messages: [{ id: "1", ticket: "1", author: "customer", writtenAt: "2024-05-02 09:00", message: "Look." }],
    attachments: [{ id: "1", reply: "1", file: "1.txt", name: "slow.txt" }],
  };
  for (const [name, lines] of Record.toEntries(support)) {
    body.set(name, new File([new Uint8Array(sheetOf(lines))], `${name}.csv`, { type: "text/csv" }));
  }
  body.append("files", new File(isTrial ? [] : ["ten seconds"], "1.txt"));
  return body;
});

layer(world, { buildPerTest: true })("An import", (it) => {
  it.effect("leaves customers the number that they had, unless somebody has it, and counts on behind it", () =>
    Effect.gen(function* () {
      const { id: here } = yield* World.addCustomer("Ada Lovelace");
      const taken = yield* numberOf("Ada Lovelace");
      yield* run({ customers: [named(`${taken}`, "grace"), named("5000", "ken"), named("A-7", "alan")] });
      assert.strictEqual(yield* numberOf("ken"), 5000);
      const rest = yield* Effect.forEach(["grace", "alan"], numberOf);
      yield* World.addCustomer("Barbara Liskov");
      const next = yield* numberOf("Barbara Liskov");
      assert.isTrue(Array.every([...rest, next], (number) => number > 5000));
      assert.lengthOf(Array.dedupe([taken, 5000, next, ...rest]), 5);
      // Staff find them by it.
      const { entries } = yield* inquiry(Accounts.list({ search: `${taken}` }));
      assert.deepStrictEqual(Array.map(entries, Struct.get("id")), [here]);
    }),
  );

  it.effect("tries everything out without leaving anything, takes it over, and takes nothing over twice", () =>
    Effect.gen(function* () {
      yield* setUp;
      const before = yield* rows;
      const tried = yield* run(everything, trial);
      assert.deepEqual(problems(tried), []);
      assert.isFalse(tried.isDone);
      assert.deepEqual(yield* rows, before);

      const done = yield* run(everything);
      assert.deepEqual(problems(done), []);
      assert.isTrue(done.isDone);
      assert.deepEqual({ ...done, isDone: false, isTrial: true, id: null }, tried);
      assert.deepEqual(Array.dedupe(Record.values(outcomes(done))), ["added"]);
      assert.deepEqual(
        Array.filter(done.sums, ({ there }) => there.currency.code === "USD"),
        [
          { of: "invoiced", ...same(3190) },
          { of: "paid", ...same(1190) },
          { of: "open", ...same(1200) },
          { of: "credit", ...same(500) },
          // Two services for 12.00 in all each month, and a domain for as much each year.
          { of: "recurring", ...same(15_600) },
        ],
      );

      const after = yield* rows;
      const again = yield* run(everything);
      assert.isFalse(again.isDone);
      assert.deepEqual(Array.dedupe(Record.values(outcomes(again))), ["known"]);
      assert.deepEqual(again.sums, done.sums);
      assert.deepEqual(yield* rows, after);
    }),
  );

  it.effect("counts what was paid back alike on both sides, whether it has a column of its own or a minus", () =>
    Effect.gen(function* () {
      yield* setUp;
      const paidBack = Effect.fnUntraced(function* (back: Readonly<Record<string, string>>) {
        const payments = Array.map(everything.payments ?? [], (each) =>
          each["id"] === "902" ? { ...each, ...back } : each,
        );
        const { sums } = yield* run({ ...everything, payments }, trial);
        return sums;
      });
      const usual = yield* paidBack({});
      assert.deepEqual(yield* paidBack({ amount: "0", refund: "8.00" }), usual);
      assert.deepEqual(yield* paidBack({ amount: "0", refund: "-8.00" }), usual);
    }),
  );

  it.effect("closes tickets whose time to answer was over there, and says so before", () =>
    Effect.gen(function* () {
      yield* setUp;
      const now = yield* DateTime.now;
      const ago = (hours: number) => DateTime.formatIso(DateTime.subtract(now, { hours }));
      const records = {
        customers: [customer],
        tickets: [answered("over"), answered("going on")],
        messages: [
          // An hour more than somebody has to answer, so that it would have been closed in the first minute.
          { id: "m1", ticket: "over", author: "staff", writtenAt: ago(73), message: "Better now?" },
          { id: "m2", ticket: "going on", author: "staff", writtenAt: ago(71), message: "Better now?" },
        ],
      };
      const tried = yield* run(records, trial);
      assert.deepEqual(problems(tried), []);
      assert.deepEqual(
        Array.map(
          Array.filter(tried.entries, ({ kind }) => kind === "tickets"),
          ({ id, remarks }) => [id, Array.map(remarks, Struct.get("_tag"))],
        ),
        [
          ["over", ["Quiet"]],
          ["going on", []],
        ],
      );
      assert.isTrue((yield* run(records)).isDone);
      yield* Automation.run;
      yield* World.work;
      const { mails } = yield* World.Outside;
      assert.deepEqual(yield* Ref.get(mails), []);
      const { read } = yield* Database;
      const found = yield* read.query.tickets.findMany({ columns: { subject: true, status: true } });
      assert.deepEqual(Record.fromEntries(Array.map(found, ({ status, subject }) => [subject, status] as const)), {
        over: "closed",
        "going on": "answered",
      });
    }),
  );

  it.effect("takes over an account that had closed there, and erases it on no day by itself", () =>
    Effect.gen(function* () {
      yield* setUp;
      const done = yield* run({ customers: [{ ...customer, status: "closed" }] });
      assert.deepEqual(problems(done), []);
      assert.isTrue(done.isDone);
      const { read } = yield* Database;
      const grace = yield* known(read.query.customers.findFirst({ where: { name: "Grace Hopper" } }));
      World.isWith(grace, { status: "closed", closing: { ...World.closed, cause: "other" } });
    }),
  );

  it.effect("brings everything as it was, and nobody is told", () =>
    Effect.gen(function* () {
      yield* setUp;
      const { calls, mails, waiting } = yield* World.Outside;
      assert.isTrue((yield* run(everything)).isDone);
      // Neither at once nor by what is done every minute.
      yield* Automation.run;
      yield* World.work;
      assert.deepEqual(yield* Ref.get(calls), []);
      assert.deepEqual(yield* Ref.get(mails), []);
      assert.deepEqual(yield* Ref.get(waiting), []);

      const { read } = yield* Database;
      const grace = yield* known(
        read.query.customers.findFirst({ where: { name: "Grace Hopper" }, with: { owner: true, contacts: true } }),
      );
      World.isWith(grace, { currency: "USD", company: "Navy", phone: "+12125550100", credit: 500 });
      World.isWith(grace.address ?? undefined, { country: "US", area: "NY", locality: "New York" });
      assert.deepEqual(DateTime.formatIsoDate(grace.createdAt), "2019-03-01");
      assert.deepEqual(grace.contacts[0]?.copies, ["invoice"]);
      const ken = yield* known(read.query.customers.findFirst({ where: { name: "Ken" } }));
      assert.strictEqual(ken.ownerId, grace.ownerId);

      const [first, second] = yield* read.query.services.findMany({ orderBy: { registeredOn: "asc" } });
      World.isWith(first, {
        username: "navy",
        cycle: "monthly",
        recurringAmount: 1000,
        nextDue: "2025-02-01",
        anchorDay: 1,
      });
      World.isWith(second, {
        parentId: first?.id,
        domain: "navy.example",
        custom: { name: { en: "More space" }, taxable: true, taxClassId: null },
      });
      const secret = yield* known(Effect.succeed(first?.password ?? undefined));
      assert.strictEqual(Redacted.value(yield* (yield* Vault).open("service", secret)), "panel password");

      const [refunded, withdrawn, paid, unpaid, ...others] = yield* read.query.invoices.findMany({
        where: { number: { isNotNull: true } },
        with: { items: { orderBy: { id: "asc" } }, allocations: true },
        orderBy: { issuedOn: "asc" },
      });
      assert.deepEqual(others, []);
      World.isWith(withdrawn, { number: "53", proforma: "53", status: "cancelled", isFinal: false });
      World.isWith(refunded, { number: "A-52", status: "refunded", total: 800, paid: 0, paidOn: "2024-06-02" });
      assert.deepEqual(
        Array.sort(Array.map(refunded?.allocations ?? [], Struct.get("amount")), Order.Number),
        [-800, 800],
      );
      World.isTaxed(paid, 190, {
        number: "A-50",
        status: "paid",
        subtotal: 1000,
        paid: 1190,
        paidOn: "2024-12-20",
      });
      World.isWith(unpaid, {
        number: "A-51",
        status: "unpaid",
        past: "open",
        dueOn: "2025-02-01",
        dueAsIssued: "2025-02-01",
      });
      World.isWith(unpaid?.items[0], {
        kind: "service",
        serviceId: first?.id,
        periodStart: "2025-02-01",
        periodEnd: "2025-03-01",
      });

      const [slow, hello] = yield* read.query.tickets.findMany({
        with: { replies: { orderBy: { createdAt: "asc" } } },
        orderBy: { createdAt: "asc" },
      });
      World.isWith(slow, { number: "123456", customerId: grace.id, serviceId: first?.id, priority: "medium" });
      assert.deepEqual(
        Array.map(slow?.replies ?? [], ({ author, internal }) => [author, internal]),
        [
          ["customer", false],
          ["staff", true],
          ["staff", false],
        ],
      );
      assert.strictEqual(DateTime.formatIso(DateTime.makeUnsafe(slow?.lastReplyAt ?? 0)), "2025-01-10T10:00:00.000Z");
      World.isWith(hello, { customerId: null, guestEmail: "someone@web.example" });
      assert.isNotNull(hello?.accessKey);

      const [done] = yield* Imports.list;
      World.isWith(done, { source: "old", admin: null });
      const { entries } = yield* Imports.origins({ kind: "services" });
      assert.deepEqual(
        Array.map(entries, ({ id, record }) => [id, record]),
        [
          ["a1", second?.id],
          ["100", first?.id],
        ],
      );
      assert.deepEqual(
        Array.map((yield* Imports.origins({ record: grace.id })).entries, ({ id }) => id),
        ["7"],
      );
    }),
  );

  it.effect("goes on with what came: the old password, the next invoice and the day it is paid until", () =>
    Effect.gen(function* () {
      yield* setUp;
      yield* run(everything);
      const { read } = yield* Database;
      const guest = Effect.provideService(Actor, { _tag: "Guest", ip: "192.0.2.7" });
      const signIn = (password: string) =>
        World.entered("customer", {
          email: Email.make("grace@navy.example"),
          password: Redacted.make(password),
        }).pipe(guest);
      assert.strictEqual(yield* answerOf(signIn("another one")), "credentials_wrong");
      yield* signIn("the old one");
      const user = yield* known(read.query.users.findFirst({ where: { email: Email.make("grace@navy.example") } }));
      assert.match(user.passwordHash ?? "", /^\$argon2id\$/);

      const grace = yield* known(read.query.customers.findFirst({ where: { name: "Grace Hopper" } }));
      yield* World.liveThrough("2025-01-25");
      const [bill, ...more] = yield* World.unpaid(grace.id);
      assert.deepEqual(more, []);
      World.isWith(bill, { number: "A-51" });
      // Those that were brought along have no number from here.
      const counted = Array.map(yield* inquiry(Sequences.all()), ({ document, issued: given }) => [document, given]);
      assert.deepInclude(counted, ["invoice", 0]);
      assert.deepInclude(counted, ["proforma", 0]);
      const invoice = yield* known(Effect.succeed(bill));
      yield* World.pay(invoice, "in time");
      World.isWith(yield* World.invoiceNow(invoice.id), { status: "paid", past: "open" });
      const services = yield* read.query.services.findMany();
      assert.deepEqual(
        Array.map(services, ({ nextDue }): string | null => nextDue),
        ["2025-03-01", "2025-03-01"],
      );
      // The next one is of wsctl, with a number of its own, for both services and the domain.
      yield* World.liveThrough("2025-02-20");
      const next = yield* World.unpaid(grace.id);
      assert.deepEqual(
        Array.map(next, ({ total }): number => total),
        [2400],
      );
      assert.isTrue(
        Array.every(next, ({ number, past }) => past === null && number !== null && !String.startsWith("A-")(number)),
      );
    }),
  );

  it.effect("takes over nothing if one record is wrong, and all the others if it may", () =>
    Effect.gen(function* () {
      yield* setUp;
      const records: Records = {
        customers: [customer, { id: "8", email: "nobody", name: "Ken", credit: "3.00" }],
        services: [
          {
            id: "1",
            customer: "8",
            name: "Work",
            status: "active",
            cycle: "monthly",
            recurringAmount: "2.00",
            registeredOn: "2024-01-01",
            paidUntil: "2025-02-01",
          },
          { id: "2", customer: "9", name: "Work", status: "active", cycle: "onetime", registeredOn: "2024-01-01" },
        ],
        invoices: [{ id: "1", customer: "8", number: "1", status: "paid", issuedOn: "2024-01-01", total: "3.00" }],
        lines: [{ invoice: "1", description: "Work", amount: "3.00" }],
      };
      const before = yield* rows;
      const refused = yield* run(records);
      assert.isFalse(refused.isDone);
      assert.deepEqual(yield* rows, before);
      assert.deepEqual(problems(refused), [
        ["customers:3 email", "Field"],
        ["services:2 customer", "Dependent"],
        ["services:3 customer", "NoRecord"],
        ["invoices:2 customer", "Dependent"],
      ]);
      const partial = yield* run(records, partly);
      assert.isTrue(partial.isDone);
      assert.deepEqual(outcomes(partial), {
        "customers 7": "added",
        "customers 8": "refused",
        "services 1": "refused",
        "services 2": "refused",
        "invoices 1": "refused",
      });
      // What was left out shows in what it comes to, but for a line that cannot be read.
      assert.deepEqual(
        Array.map(partial.sums, ({ here, of, there }) => [of, there.amount, here.amount]),
        [
          ["invoiced", 300, 0],
          ["paid", 0, 0],
          ["open", 0, 0],
          ["credit", 500, 500],
          ["recurring", 2400, 0],
        ],
      );
      // What was refused goes on from files of its own, once it is right.
      const files = yield* refusedIn(written(records), plan(), partial, ({ column }) => `See ${column}`);
      assert.deepEqual(Record.keys(files), ["customers", "services", "invoices", "lines"]);
      const text = new TextDecoder().decode(files["customers"]);
      assert.include(text, "See email");
      const corrected = {
        ...files,
        customers: bytes(String.replace("nobody", "ken@bell.example")(text)),
        services: undefined,
      };
      const { services: _, ...rest } = corrected;
      const later = yield* Imports.perform(rest, plan(), inEarnest);
      assert.deepEqual(problems(later), []);
      assert.deepEqual(outcomes(later), { "customers 8": "added", "invoices 1": "added" });
    }),
  );

  it.effect("gives an account to somebody who is here only if the address is theirs", () =>
    Effect.gen(function* () {
      yield* setUp;
      const signedUp = yield* World.addCustomer("Mallory", {
        email: Email.make("grace@navy.example"),
        isProven: false,
      });
      yield* World.addCustomer("Ken Thompson", { email: Email.make("ken@bell.example") });
      const mine = { ...customer, id: "1", email: "office@navy.example", ownerEmail: "grace@navy.example" };
      assert.deepEqual(problems(yield* run({ customers: [mine] })), [["customers:2 ownerEmail", "Taken"]]);
      assert.deepEqual(problems(yield* run({ customers: [{ ...mine, email: "ken@bell.example", ownerEmail: "" }] })), [
        ["customers:2 email", "Taken"],
      ]);

      const his = { ...mine, id: "2", email: "labs@bell.example", ownerEmail: "ken@bell.example" };
      const done = yield* run({ customers: [{ ...his, passwordHash: hashSync("the old one", 4) }] });
      assert.isTrue(done.isDone);
      // The password that he has here stays his.
      assert.deepEqual(done.entries[0]?.remarks, [{ _tag: "LeftOut", column: "passwordHash" }]);
      const owners = yield* Database.use(({ read }) =>
        read.query.customers.findMany({ columns: { id: true, ownerId: true } }),
      );
      const both = Array.filter(owners, ({ id }) => id !== signedUp.id);
      assert.strictEqual(both.length, 2);
      assert.strictEqual(Array.dedupe(Array.map(both, Struct.get("ownerId"))).length, 1);
    }),
  );

  it.effect("lets those in who got into the account there, with what they might do and their password", () =>
    Effect.gen(function* () {
      yield* setUp;
      yield* World.addCustomer("Mallory", { email: Email.make("mallory@navy.example"), isProven: false });
      const ken = yield* World.addCustomer("Ken Thompson", { email: Email.make("ken@bell.example") });
      const passwordHash = hashSync("the old one", 4);
      const contact = { customer: "7", passwordHash, verified: "yes" };
      const contacts = [
        { ...contact, id: "1", email: "alan@navy.example", name: "Alan", permissions: "technical billing" },
        { ...contact, id: "2", email: "ken@bell.example", name: "Ken", permissions: "domains.change" },
        { ...contact, id: "3", email: "grace@navy.example", name: "Grace", permissions: "everything" },
        { ...contact, id: "4", email: "books@navy.example", name: "Books" },
        { ...contact, id: "5", customer: "8", email: "alan@navy.example", name: "Alan", permissions: "look" },
      ];
      const taken = { ...contact, id: "6", email: "mallory@navy.example", name: "M", permissions: "look" };
      assert.deepEqual(problems(yield* run({ customers: [customer], contacts: [taken] })), [
        ["contacts:2 email", "Taken"],
      ]);
      const done = yield* run({ customers: [customer, named("8", "Labs")], contacts });
      assert.deepEqual(problems(done), []);
      assert.deepEqual(
        Array.flatMap(done.entries, ({ id, kind, remarks }) =>
          kind === "contacts" && Array.isReadonlyArrayNonEmpty(remarks) ? [[id, remarks]] : [],
        ),
        [
          // The password that he has here stays his.
          ["2", [{ _tag: "LeftOut", column: "passwordHash" }]],
          // Whoever owns the account may do everything in it.
          ["3", [{ _tag: "LeftOut", column: "permissions" }]],
        ],
      );

      const { read } = yield* Database;
      const grace = yield* known(
        read.query.customers.findFirst({ where: { name: "Grace Hopper" }, with: { contacts: true } }),
      );
      const rightsOf = (email: string) =>
        Option.getOrUndefined(Array.findFirst(grace.contacts, (one) => one.email === email));
      World.isWith(rightsOf("books@navy.example"), { rights: null, userId: null });
      World.isWith(rightsOf("grace@navy.example"), { rights: null, userId: null });
      World.isWith(rightsOf("ken@bell.example"), {
        userId: ken.ownerId,
        rights: { ...allRights, permissions: ["domains", "domains.change"] },
      });
      const alan = yield* known(read.query.users.findFirst({ where: { email: Email.make("alan@navy.example") } }));
      assert.lengthOf(yield* read.query.contacts.findMany({ where: { userId: alan.id } }), 2);
      assert.isNotNull(alan.verifiedAt);
      assert.strictEqual(yield* read.$count(tables.users), 5);

      const guest = Effect.provideService(Actor, { _tag: "Guest", ip: "192.0.2.7" });
      yield* World.entered("customer", { email: alan.email, password: Redacted.make("the old one") }).pipe(guest);
      assert.strictEqual(
        yield* World.entered("customer", { email: ken.email, password: Redacted.make("the old one") }).pipe(
          guest,
          answerOf,
        ),
        "credentials_wrong",
      );
    }),
  );

  it.effect(
    "adds what a customer had there to the account that they have made here, if staff say that both are one",
    () =>
      Effect.gen(function* () {
        yield* setUp;
        const carla = yield* World.addCustomer("Carla Neri", { email: Email.make("carla@ferro.example") });
        const mallory = yield* World.addCustomer("Mallory", {
          email: Email.make("grace@navy.example"),
          isProven: false,
        });
        const [service = {}] = everything.services ?? [];
        const records: Records = {
          customers: [customer, { ...customer, id: "9", email: "carla@ferro.example", name: "Carla", notes: "Rings." }],
          services: [{ ...service, customer: "9", username: "ferro", domain: "ferro.example" }],
        };
        const alone = yield* run(records, trial);
        assert.deepEqual(problems(alone), [
          ["customers:2 email", "Taken"],
          ["customers:3 email", "Taken"],
          ["services:2 customer", "Dependent"],
        ]);
        assert.sameDeepMembers(Array.fromIterable(alone.met), [
          {
            id: "7",
            name: "Grace Hopper",
            email: Email.make("grace@navy.example"),
            here: { id: mallory.id, name: "Mallory" },
            isProven: false,
          },
          {
            id: "9",
            name: "Carla",
            email: Email.make("carla@ferro.example"),
            here: { id: carla.id, name: "Carla Neri" },
            isProven: true,
          },
        ]);

        // Nobody gets the account of somebody else by signing up with their address, whatever the plan says.
        const done = yield* run(records, partly, { same: ["7", "9"] });
        assert.deepEqual(problems(done), [["customers:2 email", "Taken"]]);
        World.isWith(Array.findFirst(done.entries, ({ id }) => id === "9").pipe(Option.getOrThrow), {
          outcome: "added",
          remarks: [{ _tag: "Joined" }],
        });
        const { read } = yield* Database;
        World.isWith(yield* read.query.services.findFirst(), { customerId: carla.id, username: "ferro" });
        const theirs = yield* read.query.customers.findFirst({ where: { id: carla.id } });
        World.isWith(theirs, { name: "Carla Neri", credit: 500 });
        World.isWith(yield* read.query.customerNotes.findFirst(), { customerId: carla.id, text: "Rings." });
        assert.strictEqual(yield* read.$count(tables.customers), 2);

        // From then on it is known where the customer went.
        const again = yield* run({ customers: Array.drop(records.customers ?? [], 1) });
        assert.deepEqual(outcomes(again), { "customers 9": "known" });
        assert.deepEqual(again.met, []);
      }),
  );

  it.effect("understands what can mean one thing only, however it is written", () =>
    Effect.gen(function* () {
      yield* setUp;
      const [service = {}] = everything.services ?? [];
      const customers = bytes(
        "ID,E-Mail Address,Name,Status,Language,Country,Address,Town,Postal code,VAT number,Phone number\n7,grace@navy.example,Grace,ACTIVE,german,Germany,Hafenstr. 1,Hamburg,20457,DE123456789,040 1234567",
      );
      const rest = Struct.omit(service, ["cycle", "paidUntil", "status"]);
      const due = { "Next Due Date": "2025-02-01" };
      const services = sheetOf([
        { ...rest, ...due, id: "1", username: "a", status: "Active", "Billing Cycle": "Semi-Annually" },
        { ...rest, ...due, id: "2", username: "b", status: "Suspended", "Billing Cycle": "Yearly" },
      ]);
      const done = yield* Imports.perform({ customers, services }, plan(), inEarnest);
      assert.deepEqual(problems(done), []);
      assert.deepEqual(done.ignored, []);
      const { read } = yield* Database;
      World.isWith(yield* read.query.customers.findFirst(), {
        language: "de",
        taxId: "DE123456789",
        address: {
          country: "DE",
          locality: "Hamburg",
          postcode: "20457",
          area: "",
          district: "",
          sortingCode: "",
          lines: ["Hafenstr. 1"],
        },
      });
      assert.deepEqual(
        Array.map(yield* read.query.services.findMany({ orderBy: { username: "asc" } }), Struct.get("cycle")),
        ["semiannually", "annually"],
      );
    }),
  );

  it.effect("tells what stood where something is wrong, but no password", () =>
    Effect.gen(function* () {
      yield* setUp;
      const [service = {}] = everything.services ?? [];
      const tried = yield* run(
        {
          customers: [
            { ...customer, registeredOn: "2020-02-31", passwordHash: String.repeat(5000)("x"), language: "Klingon" },
          ],
          services: [{ ...service, recurringAmount: "4,99" }],
        },
        trial,
      );
      const told = Array.flatMap(tried.entries, ({ problems: all }) => Array.map(all, Struct.get("fault")));
      assert.sameDeepMembers(told, [
        { _tag: "Field", problem: { _tag: "Misshapen", shape: "no_such_day" }, value: "2020-02-31" },
        { _tag: "Field", problem: { _tag: "Unknown" }, value: "Klingon" },
        { _tag: "Field", problem: { _tag: "NotLike", like: "1234.50" }, value: "4,99" },
      ]);
    }),
  );

  it.effect("books what was paid there meanwhile for an invoice that came unpaid", () =>
    Effect.gen(function* () {
      yield* setUp;
      yield* run(everything);
      const { read } = yield* Database;
      const { id } = yield* known(read.query.invoices.findFirst({ where: { number: "A-51" } }));
      yield* run(paidFor("903", "5.00", "2025-01-15"));
      World.isWith(yield* World.invoiceNow(id), { status: "unpaid", paid: 500 });
      const wrong = yield* run({
        payments: [{ id: "905", customer: "8", invoice: "51", paidOn: "2025-01-15", amount: "7" }],
      });
      assert.deepEqual(problems(wrong), [["payments:2 invoice", "OfAnother"]]);
      yield* run(paidFor("904", "7.00", "2025-01-16"));
      World.isWith(yield* World.invoiceNow(id), { status: "paid", paid: 1200, paidOn: "2025-01-16", past: "settled" });
      const services = yield* read.query.services.findMany();
      assert.deepEqual(
        Array.map(services, ({ nextDue }): string | null => nextDue),
        ["2025-03-01", "2025-03-01"],
      );
      assert.isFalse((yield* run(paidFor("904", "7.00", "2025-01-16"))).isDone);
    }),
  );

  it.effect("sees what does not add up, and what nobody explains", () =>
    Effect.gen(function* () {
      yield* setUp;
      const vat = { tax1Name: "VAT", tax1Rate: "19", tax1: "1.60" };
      const wrong = yield* run({
        customers: [customer],
        invoices: [
          issued("1", {}),
          issued("2", vat),
          issued("3", { status: "unpaid", credit: "10.00" }),
          issued("4", { number: "P-4", proforma: "P-4" }),
          issued("5", { number: "N-1" }),
          issued("6", { total: "ten" }),
        ],
        lines: [
          { invoice: "1", description: "Work", amount: "9.00" },
          { invoice: "2", description: "Work", amount: "8.40", taxed: "no" },
          { invoice: "99", description: "Work", amount: "1.00" },
        ],
      });
      assert.deepEqual(problems(wrong), [
        ["invoices:2 total", "Sum"],
        ["invoices:3 tax1", "Sum"],
        ["invoices:4 status", "Settled"],
        ["invoices:5 number", "Field"],
        ["invoices:6 number", "Twice"],
        ["invoices:7 total", "Field"],
        ["lines:4 invoice", "NoRecord"],
      ]);

      const right = yield* run({
        customers: [{ ...customer, credit: "" }],
        invoices: [
          issued("1", vat),
          issued("2", { ...vat, credit: "4.00" }),
          issued("3", {}),
          issued("4", { status: "unpaid", number: "", proforma: "P-4" }),
        ],
        lines: [
          // The first contains its tax, and to the second it is added.
          { invoice: "1", description: "Work", amount: "10.00", taxed: "yes" },
          { invoice: "2", description: "Work", amount: "8.40", taxed: "yes" },
          { invoice: "4", description: "Work", amount: "10.00" },
        ],
        payments: [
          { id: "1", customer: "7", invoice: "1", paidOn: "2024-03-05", amount: "12.00" },
          { id: "2", customer: "7", invoice: "2", paidOn: "2024-03-05", amount: "6.00" },
        ],
      });
      assert.deepEqual(problems(right), []);
      const invoices = yield* Database.use(({ read }) => read.query.invoices.findMany({ orderBy: { number: "asc" } }));
      World.isTaxed(invoices[0], 160, { subtotal: 840, total: 1000, paid: 1000, taxInclusive: true });
      World.isTaxed(invoices[1], 160, { subtotal: 840, total: 1000, paid: 600, credit: 400, taxInclusive: false });
      World.isWith(invoices[2], { total: 1000, paid: 0, credit: 1000, status: "paid" });
      World.isWith(invoices[3], { proforma: "P-4", total: 1000, paid: 0, status: "unpaid" });
      assert.deepEqual(
        Array.flatMap(right.entries, ({ id, kind, remarks }) =>
          Array.map(remarks, (remark) => [`${kind} ${id}`, remark]),
        ),
        [
          ["invoices 3", { _tag: "NoLines" }],
          ["invoices 3", { _tag: "Unexplained", amount: World.dollars(1000) }],
          ["payments 1", { _tag: "Unallotted", amount: World.dollars(200) }],
        ],
      );
    }),
  );

  it.effect("calls an invoice without a number by its ID, or its request for payment where others have one", () =>
    Effect.gen(function* () {
      yield* setUp;
      const unpaid = { status: "unpaid", number: "", paidOn: "" };
      const namesHere = Database.use(({ read }) =>
        read.query.invoices.findMany({ columns: { number: true, proforma: true }, orderBy: { id: "asc" } }),
      );
      const none = yield* run({
        customers: [customer],
        invoices: [issued("4", { number: "" }), issued("5", unpaid), issued("6", { ...unpaid, proforma: "P-6" })],
      });
      assert.deepEqual(problems(none), []);
      const without = [
        { number: "4", proforma: null },
        { number: "5", proforma: null },
        { number: "P-6", proforma: "P-6" },
      ];
      assert.deepEqual(yield* namesHere, without);

      const some = yield* run({
        customers: [customer],
        invoices: [issued("7", {}), issued("8", unpaid), issued("9", { number: "" })],
      });
      assert.deepEqual(problems(some), []);
      assert.deepEqual(yield* namesHere, [
        ...without,
        { number: "N-7", proforma: null },
        { number: "8", proforma: "8" },
        { number: "9", proforma: null },
      ]);
    }),
  );

  it.effect("takes what was paid back from a column of its own", () =>
    Effect.gen(function* () {
      yield* setUp;
      const done = yield* Imports.perform(
        {
          ...written({ customers: [customer], invoices: [issued("1", {}), issued("2", { status: "refunded" })] }),
          payments: bytes(
            Array.join(
              [
                "ID,Client ID,Invoice ID,Date,Amount In,Amount Out,Transaction ID",
                "1,7,1,2024-03-05,10.00,0.00,a",
                "2,7,2,2024-03-05,10.00,0.00,b",
                "3,7,2,2024-03-06,0.00,10.00,c",
                "4,7,,2024-03-07,,2.00,d",
              ],
              "\n",
            ),
          ),
        },
        plan(),
        inEarnest,
      );
      assert.deepEqual(problems(done), []);
      assert.deepEqual(done.ignored, []);
      const moved = yield* Database.use(({ read }) =>
        read.query.transactions.findMany({ columns: { reference: true, amount: true }, orderBy: { reference: "asc" } }),
      );
      assert.deepEqual(moved, [
        { reference: "a", amount: 1000 },
        { reference: "b", amount: 1000 },
        { reference: "c", amount: -1000 },
        { reference: "d", amount: -200 },
      ]);
    }),
  );

  it.effect("reads files as spreadsheets and other systems write them", () =>
    Effect.gen(function* () {
      yield* setUp;
      const customers = bytes(
        '\uFEFFID;E-Mail;Full Name;Guthaben;Registered On;Kind\r\n7;grace@navy.example;"Grace\r\nHopper";1.234,50;01.03.2019;x\r\n\r\n8;ken@bell.example;Ken;5;1/4/2019;x\r\n',
      );
      const services = bytes(
        'id,customer,product,status,cycle,registeredOn,paidUntil,recurringAmount\n1,8,Basic 5 GB,Live,monthly,2019-04-01,1.2.2025,"10,00"',
      );
      const how = plan({
        days: "dmy",
        decimal: ",",
        columns: { customers: { email: "E-Mail", name: "Full Name", credit: "Guthaben" } },
        values: { services: { product: { "Basic 5 GB": "Plan 1" }, status: { Live: "active" } } },
      });
      const wrong = yield* Imports.perform({ customers, services }, how, inEarnest);
      assert.deepEqual(problems(wrong), [["customers:2 name", "Field"]]);
      // A name on two lines, and a line with nothing, count as what they are.
      assert.deepEqual(
        Array.map(wrong.entries, ({ line }) => line),
        [2, 5, 2],
      );
      assert.deepEqual(wrong.ignored, [{ file: "customers", column: "Kind" }]);

      const oneLine = bytes(
        String.replace("Grace\r\nHopper", "Grace")(new TextDecoder("utf-8", { ignoreBOM: true }).decode(customers)),
      );
      const done = yield* Imports.perform({ customers: oneLine, services }, how, inEarnest);
      assert.deepEqual(problems(done), []);
      assert.deepEqual(
        Array.map(done.entries, ({ line }) => line),
        [2, 4, 2],
      );
      const { read } = yield* Database;
      const [grace, ken] = yield* read.query.customers.findMany({ orderBy: { id: "asc" } });
      World.isWith(grace, { name: "Grace", credit: 123_450 });
      assert.strictEqual(DateTime.formatIsoDate(DateTime.makeUnsafe(ken?.createdAt ?? 0)), "2019-04-01");
      World.isWith(yield* read.query.services.findFirst(), { status: "active", recurringAmount: 1000 });
    }),
  );

  it.effect("reads the days of a database that writes a time behind each, and zeros where there is none", () =>
    Effect.gen(function* () {
      yield* setUp;
      const never = "0000-00-00 00:00:00";
      const paid = {
        ...issued("1", { paidOn: "2024-05-06 09:12:00" }),
        issuedOn: "2024-05-01 00:00:00",
        dueOn: "0000-00-00",
      };
      const report = yield* run({
        customers: [{ ...customer, credit: "0" }],
        invoices: [paid, { ...issued("2", { status: "unpaid", paidOn: never }), issuedOn: "2024-06-01 00:00:00" }],
        lines: [
          { invoice: "1", description: "Hosting", amount: "10.00" },
          { invoice: "2", description: "Hosting", amount: "10.00" },
        ],
        payments: [{ id: "1", customer: "7", invoice: "1", paidOn: "2024-05-06 09:12:00", amount: "10.00" }],
      });
      assert.deepEqual(problems(report), []);
      const { read } = yield* Database;
      const found = yield* read.query.invoices.findMany({
        columns: { number: true, status: true, issuedOn: true, paidOn: true },
        orderBy: { issuedOn: "asc" },
      });
      assert.deepEqual(found, [
        {
          number: "N-1",
          status: "paid",
          issuedOn: CalendarDate.make("2024-05-01"),
          paidOn: CalendarDate.make("2024-05-06"),
        },
        { number: "N-2", status: "unpaid", issuedOn: CalendarDate.make("2024-06-01"), paidOn: null },
      ]);
      const missing = yield* run(
        {
          customers: [{ ...named("9", "Ada"), registeredOn: never }],
          services: [{ id: "1", customer: "9", name: "X", status: "active", cycle: "monthly", registeredOn: never }],
        },
        trial,
      );
      assert.deepEqual(
        Array.flatMap(missing.entries, ({ problems: all }) =>
          Array.map(all, ({ column, fault }) => ({ column, fault })),
        ),
        [{ column: "registeredOn", fault: { _tag: "Field", problem: { _tag: "Missing" }, value: never } }],
      );
    }),
  );

  it.effect("names only registrars and payment providers that the database knows", () =>
    Effect.gen(function* () {
      yield* setUp;
      // As if their plugins were there and `wsctl migrate` had not run since.
      yield* operation(
        Writer.use((writer) =>
          Effect.andThen(
            writer.delete(tables.registrars).where(eq(tables.registrars.name, "namecheap")),
            writer.delete(tables.gateways).where(eq(tables.gateways.name, "mollie")),
          ),
        ),
      );
      const customers = [{ ...customer, gateway: "Mollie" }];
      const domains = Array.map(everything.domains ?? [], (domain) => ({ ...domain, registrar: "Namecheap" }));
      const tried = yield* run({ customers, domains }, trial);
      assert.deepEqual(problems(tried), [["domains:2 registrar", "Unassigned"]]);
      const done = yield* run({ customers, domains }, inEarnest, {
        values: { domains: { registrar: { Namecheap: "namesilo" } } },
      });
      assert.deepEqual(problems(done), []);
      assert.deepEqual(done.entries[0]?.remarks, [{ _tag: "LeftOut", column: "gateway" }]);
    }),
  );

  it.effect(
    "knows the columns of other systems by the names that these give them, and says for what it takes each",
    () =>
      Effect.gen(function* () {
        yield* setUp;
        const theirs: Records = {
          customers: [
            {
              "Client ID": "7",
              "First Name": "Kim",
              "Last Name": "Lee",
              Email: "kim@old.example",
              "Date Created": "2021-04-01",
              Balance: "5",
            },
          ],
          services: [
            {
              ID: "1",
              "Client ID": "7",
              Package: "Plan 1",
              Status: "Active",
              "Billing Cycle": "Monthly",
              "Reg Date": "2024-01-01",
              "Next Due Date": "2031-01-01",
              "Recurring Amount": "10.00",
            },
          ],
          invoices: [
            {
              ID: "70",
              "Client ID": "7",
              "Invoice Number": "2024-70",
              Date: "2024-01-01",
              "Due Date": "2024-01-15",
              "Date Paid": "2024-01-10",
              Status: "Paid",
              Total: "11.90",
              "Tax Name": "VAT",
              "Tax Rate": "19",
              Tax: "1.90",
            },
          ],
          payments: [
            {
              ID: "700",
              "Client ID": "7",
              "Invoice ID": "70",
              Date: "2024-01-10",
              Amount: "11.90",
              "Transaction ID": "T-700",
            },
          ],
        };
        const { entries, faults, guessed, ignored } = yield* run(theirs, trial);
        assert.deepEqual(faults, []);
        assert.deepEqual(
          Array.flatMap(entries, (entry) => entry.problems),
          [],
        );
        assert.deepEqual(ignored, [{ file: "customers", column: "Balance" }]);
        const taken = (file: string) =>
          Array.flatMap(guessed, (one) => (one.file === file ? [`${one.column}: ${one.here}`] : []));
        assert.sameMembers(taken("customers"), [
          "Client ID: id",
          "Date Created: registeredOn",
          "First Name: name",
          "Last Name: name",
        ]);
        assert.sameMembers(taken("payments"), [
          "Client ID: customer",
          "Invoice ID: invoice",
          "Date: paidOn",
          "Transaction ID: reference",
        ]);
        assert.include(taken("invoices"), "Date: issuedOn");

        // The plan has the last word: what it does not want to be read is not.
        const unread = yield* run(theirs, trial, { unread: { services: ["Package"] } });
        assert.deepEqual(
          Array.filter(unread.guessed, ({ column }) => column === "Package"),
          [],
        );
        assert.deepInclude(unread.ignored, { file: "services", column: "Package" });
      }),
  );

  it.effect("knows the headings of a list of services and invoices that somebody has exported", () =>
    Effect.gen(function* () {
      yield* setUp;
      const report = yield* run(
        {
          customers: [{ ...Struct.omit(customer, ["registeredOn"]), "Creation Date": "2024-01-01" }],
          services: [
            {
              ID: "1",
              "Client ID": "7",
              "Product/Service": "Plan 1",
              Status: "Active",
              "Billing Cycle": "Monthly",
              "Creation Date": "2024-01-01",
              "Next Due Date": "2031-01-01",
              "Recurring Amount": "10.00",
            },
          ],
          invoices: [
            {
              ID: "70",
              "Client ID": "7",
              "Creation Date": "2024-01-01",
              Subtotal: "10.00",
              Total: "10.00",
              Status: "Unpaid",
            },
          ],
        },
        trial,
      );
      assert.deepEqual(problems(report), []);
      // It follows from the others.
      assert.deepEqual(report.ignored, [{ file: "invoices", column: "Subtotal" }]);
    }),
  );

  it.effect("says that a file lacks a column, and not that its lines lack what would stand there", () =>
    Effect.gen(function* () {
      yield* setUp;
      const service = {
        customer: "7",
        status: "active",
        cycle: "monthly",
        registeredOn: "2024-01-01",
        paidUntil: "2031-01-01",
      };
      const some = [
        { ...service, id: "1", recurringAmount: "10.00", "Sold as": "Plan 1" },
        { ...service, id: "2", recurringAmount: "10.00", "Sold as": "Plan 1" },
      ];
      assert.deepEqual(problems(yield* run({ customers: [customer], services: some }, trial)), [
        ["services:2 product", "NoColumn"],
        ["services:3 product", "NoColumn"],
      ]);
      // Here there is such a column, and one line says nothing in it.
      const [first] = some;
      const mixed = [
        { ...service, id: "1", recurringAmount: "", product: "" },
        { ...first, id: "2", product: "Plan 1" },
      ];
      assert.deepEqual(problems(yield* run({ customers: [customer], services: mixed }, trial)), [
        ["services:2 product", "Field"],
        ["services:2 recurringAmount", "Field"],
      ]);
    }),
  );

  it.effect("says each name and word once that means nothing here, and what could be meant", () =>
    Effect.gen(function* () {
      yield* setUp;
      const service = { customer: "7", status: "running", cycle: "monthly", registeredOn: "2024-01-01" };
      const tried = yield* run(
        {
          customers: [{ ...customer, country: "Freedonia", gateway: "Cheque" }],
          services: [
            { ...service, id: "1", product: "Basic 5 GB" },
            { ...service, id: "2", product: " Basic 5 GB ", status: "active" },
            { ...service, id: "3", product: "Plan 1", cycle: "", username: "u" },
          ],
          domains: [{ ...everything.domains?.[0], name: "navy.nowhere", registrar: "Elsewhere", recurringAmount: "-" }],
        },
        trial,
      );
      // An extension that is not sold here, an amount and what is missing cannot be named in the plan.
      assert.sameDeepMembers(Array.fromIterable(tried.unassigned), [
        { file: "customers", column: "country", value: "Freedonia" },
        { file: "services", column: "status", value: "running" },
        // It is told at once, though the customer of the line is rejected and so is the line.
        { file: "services", column: "product", value: "Basic 5 GB" },
      ]);
      const next = yield* run(
        {
          customers: [{ ...customer, gateway: "Cheque" }],
          services: [
            { ...service, id: "1", status: "active", product: "Basic 5 GB" },
            { ...service, id: "2", status: "active", product: " Basic 5 GB " },
          ],
        },
        trial,
      );
      assert.sameDeepMembers(Array.fromIterable(next.unassigned), [
        { file: "customers", column: "gateway", value: "Cheque" },
        { file: "services", column: "product", value: "Basic 5 GB" },
      ]);

      const names = yield* inquiry(Imports.names);
      assert.include(names.product, "Plan 1");
      assert.include(names.gateway, "banktransfer");
      assert.include(names.currency, "USD");
    }),
  );

  it.effect("takes a word for itself that every object has", () =>
    Effect.gen(function* () {
      yield* setUp;
      const [service = {}] = everything.services ?? [];
      const done = yield* run({
        customers: [{ ...customer, company: "constructor" }],
        services: [{ ...service, username: "toString" }],
      });
      assert.deepEqual(problems(done), []);
      World.isWith(yield* Database.use(({ read }) => read.query.services.findFirst()), { username: "toString" });
    }),
  );

  it.effect("reads yen from a system that writes decimals for every currency", () =>
    Effect.gen(function* () {
      yield* setUp;
      const customers = [{ ...customer, currency: "JPY", credit: "500.00" }];
      const wrong = yield* run({ customers, invoices: [issued("1", { total: "1000.50" })] });
      assert.deepEqual(problems(wrong), [["invoices:2 total", "Field"]]);
      const done = yield* run({ customers, invoices: [issued("1", { total: "1,000.00", status: "unpaid" })] });
      assert.deepEqual(problems(done), []);
      World.isWith(yield* Database.use(({ read }) => read.query.invoices.findFirst()), { total: 1000 });
      const [owner] = yield* Database.use(({ read }) => read.query.customers.findMany({ orderBy: { id: "desc" } }));
      World.isWith(owner, { currency: "JPY", credit: 500 });
    }),
  );

  it.effect("looks at no record as long as a file cannot be read", () =>
    Effect.gen(function* () {
      assert.deepEqual(yield* faultsOf(new Uint8Array([0x69, 0x64, 0xfc])), [["customers:1 ", "NotUtf8"]]);
      assert.deepEqual(yield* faultsOf("i\0d\0"), [["customers:1 ", "NotUtf8"]]);
      assert.deepEqual(yield* faultsOf('id,email,name\n1,"a@b.example,Ada\n'), [["customers:2 ", "Unreadable"]]);
      assert.deepEqual(yield* faultsOf("id,email,name\n1,a@b.example,Ada,more"), [["customers:2 ", "Unreadable"]]);
      assert.deepEqual(yield* faultsOf("id,email\n1,a@b.example"), [["customers:1 name", "NoColumn"]]);
      assert.deepEqual(yield* faultsOf("id,email,name,Name\n1,a@b.example,Ada,Ada"), [
        ["customers:1 name", "TwoColumns"],
      ]);
      assert.deepEqual(yield* faultsOf(""), [["customers:1 ", "Unreadable"]]);
    }),
  );

  it.effect("does not bring back who was erased, and finds who was merged", () =>
    Effect.gen(function* () {
      yield* setUp;
      const twin = { ...customer, id: "9", email: "twin@navy.example" };
      const lone = { ...customer, id: "10", email: "lone@navy.example" };
      yield* run({
        customers: [
          { ...twin, credit: "" },
          { ...lone, credit: "" },
        ],
      });
      const { read } = yield* Database;
      const idOf = (email: string) =>
        Effect.map(known(read.query.customers.findFirst({ where: { email: Email.make(email) } })), ({ id }) => id);
      const remaining = yield* World.addCustomer("Grace Hopper");
      yield* operation(Merging.merge(yield* idOf("twin@navy.example"), remaining.id));
      yield* World.onAccount(yield* idOf("lone@navy.example"), Erasure.erase(true));

      const work = { name: "Work", status: "active", cycle: "onetime", registeredOn: "2024-01-01" };
      const after = yield* rows;
      const report = yield* run(
        {
          customers: [twin, lone],
          services: [
            { ...work, id: "1", customer: "9" },
            { ...work, id: "2", customer: "10" },
          ],
        },
        partly,
      );
      assert.deepEqual(problems(report), [["services:3 customer", "Gone"]]);
      World.isWith(yield* read.query.services.findFirst(), { customerId: remaining.id });
      assert.strictEqual((yield* rows).customers, after.customers);
    }),
  );

  it.effect("keeps what was before out of the books of wsctl, and in the account of the customer", () =>
    Effect.gen(function* () {
      yield* setUp;
      yield* run(everything);
      const { read } = yield* Database;
      const { id } = yield* known(read.query.customers.findFirst({ where: { name: "Grace Hopper" } }));
      yield* World.setRules({ bookAccounts: accounts });
      const span = { from: CalendarDate.make("2024-01-01"), until: CalendarDate.make("2099-12-31") };
      const statement = yield* inquiry(ofAccount(id)(Books.statement(span)));
      // She owes the open invoice, and has credit.
      assert.strictEqual(statement.closing.amount, 1200 - 500);
      const journal = yield* inquiry(
        Effect.flatMap(Journal.journal(span, { language: "en", timeZone: null }), ({ content }) => textOf(content)),
      );
      assert.strictEqual(String.split("\r\n")(String.trimEnd(journal)).length, 1);
      for (const name of ["income", "taxes", "products", "gateways", "credit_given"] as const) {
        const { rows: found } = yield* inquiry(Reports.view(name, name === "income" ? {} : span));
        const sums = Array.flatMap(Array.flatten(found), (cell) => (cell._tag === "Money" ? [cell.value.amount] : []));
        assert.isTrue(
          Array.every(sums, (amount) => amount === 0),
          name,
        );
      }
      for (const kind of ["invoices", "lines"] as const) {
        assert.notInclude(yield* exported(kind, []), "A-50");
        assert.include(yield* exported(kind, [{ column: "past", test: "is", value: ["true"] }]), "A-50");
      }

      const paid = yield* known(read.query.invoices.findFirst({ where: { number: "A-50" } }));
      const { content } = yield* inquiry(invoicePdf(paid.id));
      const { sheets } = yield* Schema.decodeEffect(World.Printed)(new TextDecoder().decode(content));
      assert.strictEqual(sheets[0].introduction, "This is a copy of an invoice issued by our earlier system.");
      assert.isTrue(
        Array.some(
          sheets[0].sums,
          ({ label, value }) => String.startsWith("VAT")(label) && String.endsWith("1.90")(value),
        ),
      );
    }),
  );

  it.effect("goes on with the numbers behind those that came", () =>
    Effect.gen(function* () {
      yield* setUp;
      const report = yield* run({
        customers: [customer],
        invoices: [
          { id: "1", customer: "7", number: "INV-4711", status: "paid", issuedOn: "2024-03-01", total: "10.00" },
        ],
      });
      assert.deepEqual(report.numbers, [{ document: "invoice", next: 4712, written: "INV-4712" }]);
    }),
  );

  it.effect("takes the sample over as it is written", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      yield* takingDebits;
      const files = yield* Sample.files;
      const report = yield* World.stripeWith({ adopt: () => Effect.die("Nobody is asked before all is written.") })(
        Imports.perform(
          files,
          plan(Sample.plan),
          trial,
          new Map(
            Array.map(Record.toEntries(Sample.enclosures), ([name, text]) => [name, Stream.succeed(bytes(text))]),
          ),
        ),
      );
      assert.deepEqual(problems(report), []);
      assert.deepEqual(report.ignored, []);
      const {
        "currencies EUR": euro,
        "currencies USD": dollar,
        "extensions .com": extension,
        ...others
      } = outcomes(report);
      assert.deepEqual([euro, dollar, extension], ["known", "known", "known"]);
      assert.isTrue(Array.every(Record.values(others), (outcome) => outcome === "added"));
    }),
  );
});

const served = Backend.layer.pipe(Layer.provide(NodeHttpServer.layerHttpServices), Layer.provideMerge(World.layer));

layer(served, { buildPerTest: true })("An import over HTTP", (it) => {
  it.effect("is for whoever may do everything, and answers with the report", () =>
    Effect.gen(function* () {
      yield* setUp;
      const { answer } = yield* Backend;
      const handle = HttpEffect.toWebHandler(answer);
      const context = yield* Effect.context();
      const ask = (path: string, key: Redacted.Redacted, request: RequestInit = {}) =>
        Effect.promise(() =>
          handle(
            new Request(new URL(path, origin), {
              ...request,
              headers: { authorization: `Bearer ${Redacted.value(key)}` },
            }),
            context,
          ),
        );
      const id = yield* addAdmin("Ada");
      const keyOf = (permission: Permission) =>
        Effect.map(
          operation(
            Keys.addForStaff(id, { description: "Moving", permissions: [permission], networks: [], days: null }),
          ),
          ({ key }) => key,
        );
      const upload = (key: Redacted.Redacted, isTrial: boolean) =>
        Effect.flatMap(orderOf(isTrial), (body) => ask("/api/staff/imports", key, { method: "POST", body }));

      assert.strictEqual((yield* upload(yield* keyOf("customers.change"), false)).status, 403);
      const key = yield* keyOf("all");
      const tried = yield* upload(key, true);
      assert.strictEqual(tried.status, 200);
      assert.include(yield* jsonOf(tried), { source: "old", isTrial: true, isDone: false, id: null });
      assert.include(yield* jsonOf(yield* upload(key, false)), { isDone: true });
      const attachment = yield* Database.use(({ read }) => read.query.attachments.findFirst());
      World.isWith(attachment, { name: "slow.txt", size: 11 });
      const list = yield* ask("/api/staff/imports", key);
      assert.lengthOf(yield* Effect.promise(() => list.json()), 1);
      const origins = yield* jsonOf(yield* ask("/api/staff/imports/origins?kind=customers", key));
      assert.lengthOf(Array.ensure(origins["entries"]), 1);
    }),
  );
});
