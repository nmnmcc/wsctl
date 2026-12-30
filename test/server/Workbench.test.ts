/** What waits for the staff in one list, and who looks after it. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Option, Stream, String, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { AdminId, CustomerId, InvoiceId, OrderId } from "#domain/Ids";
import type { Language } from "#domain/Language";
import type { Permission } from "#domain/Permission";
import type { ProjectInput } from "#domain/Projects";
import type { QueueKind } from "#domain/Vocabulary";
import type { QueueEntry } from "#domain/Workbench";
import * as Acceptance from "#server/Acceptance";
import * as Colleagues from "#server/Colleagues";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Endings from "#server/Endings";
import * as Failures from "#server/Failures";
import * as Logs from "#server/Logs";
import { auditPerson, inquiry, operation, withAccount } from "#server/Operation";
import * as Projects from "#server/Projects";
import * as Staff from "#server/Staff";
import * as Todos from "#server/Todos";
import * as Workbench from "#server/Workbench";
import * as WorkbenchFile from "#server/WorkbenchFile";

import * as Desk from "../support/desk.ts";
import { blank } from "../support/projects.ts";
import * as World from "../support/world.ts";

const addClerk = (name: string, permissions: ReadonlyArray<Permission>, leavesOut: ReadonlyArray<QueueKind> = []) =>
  Effect.flatMap(operation(Staff.addRole({ name: `${name}s`, permissions, leavesOut })), (roleId) =>
    Desk.addAdmin(name, [], { roleId }),
  );

const listFor = (id: AdminId, filter: Parameters<typeof Workbench.list>[0] = {}) =>
  inquiry(Workbench.list(filter)).pipe(
    Desk.asAdmin(id),
    Effect.map(({ entries }) => entries),
  );
const tagOf = ({ what }: QueueEntry) => what._tag;
const kindsFor = (id: AdminId, filter: Parameters<typeof Workbench.list>[0] = {}) =>
  Effect.map(listFor(id, filter), Array.map(tagOf));

/** The rows of the file, each with its fields. None of them has a line break or what stands between them in it here. */
const fileFor = (id: AdminId, selection: Parameters<typeof WorkbenchFile.of>[0] = {}, language: Language = "en") =>
  inquiry(
    Effect.gen(function* () {
      const { content } = yield* WorkbenchFile.of(selection, { language, timeZone: "UTC" });
      const text = yield* Stream.mkString(Stream.decodeText(content));
      return Array.map(
        Array.filter(String.split(text, "\r\n"), String.isNonEmpty),
        String.split(language === "de" ? ";" : ","),
      );
    }),
  ).pipe(Desk.asAdmin(id));

/** What a row says besides names and numbers that are others each time. */
const told = ([
  kind,
  _subject,
  contents,
  customer,
  amount,
  currency,
  reason,
  _administrator,
  due,
]: ReadonlyArray<string>) => [kind, contents, customer, amount, currency, reason, due];

/** Accepts an order of a customer. */
const accept = (customerId: CustomerId, id: OrderId, admin: AdminId) =>
  operation(withAccount(customerId)(Acceptance.accept(id))).pipe(Desk.asAdmin(admin));

const paid = (payableId: InvoiceId) =>
  ({ _tag: "Paid", payableId, reference: "pi_1", amount: World.dollars(1000), fee: null, kept: null }) as const;

/** Something of nearly every kind waits, on the 1st of February. */
const busy = Effect.gen(function* () {
  const ada = yield* Desk.addAdmin("Ada");
  const { id: vips } = yield* World.addGroup("VIP", {});
  const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
  const byHand = yield* World.addProduct({ prices: { monthly: 0 }, setup: "never" });

  const { id: one } = yield* World.addCustomer("Zenobia Quill");
  const { invoice } = yield* World.order(one, { products: [World.cartProduct(plan)] });
  yield* World.tell(paid(invoice.id));
  yield* World.work;
  yield* World.tell({
    _tag: "Disputed",
    payment: "pi_1",
    reference: "du_1",
    amount: World.dollars(1000),
    reason: "fraudulent",
    state: "answer",
    dueBy: DateTime.makeUnsafe("2025-02-03T12:00:00Z"),
    fee: null,
    takesBack: true,
  });
  const department = yield* Desk.addDepartment("Help");
  yield* Desk.open(one, department);

  const { id: other } = yield* World.addCustomer("Mary Shelley", { groupId: vips });
  const pending = yield* World.order(other, { products: [World.cartProduct(plan)] });
  yield* World.order(other, { products: [World.cartProduct(plan)] });
  // As it costs nothing, it is accepted at once.
  yield* World.order(other, { products: [World.cartProduct(byHand)] });
  const service = yield* Database.use(({ read }) =>
    read.query.services.findFirst({ where: { customerId: one }, columns: { id: true } }),
  );
  const serviceId = service?.id ?? assert.fail("There is no service.");
  yield* World.onAccount(
    one,
    Endings.request(serviceId, { kind: "end_of_period", reason: "Too slow", stopDomain: false }),
  );
  yield* operation(
    Failures.record({ _tag: "Provision", serviceId, work: "suspendOverdue" }, "ada.example", {
      _tag: "Elsewhere",
      detail: "",
    }),
  );
  yield* operation(
    Todos.add({
      title: "Buy tea",
      text: "",
      dueOn: CalendarDate.make("2025-02-02"),
      assigneeId: null,
      about: null,
      steps: [],
    }),
  ).pipe(Desk.asAdmin(ada));
  yield* World.work;
  yield* World.setDay("2025-02-01");
  return { ada, vips, pending, other };
});

layer(World.layer, { buildPerTest: true })("What waits for the staff", (test) => {
  test.effect("can be kept as a file, in the order of the list and in the words of its reader", () =>
    Effect.gen(function* () {
      const { ada, vips } = yield* busy;
      const ordered = ["Order to check", "Plan 1 · example.com", "Mary Shelley", "10.00", "USD", "", "2025-01-15"];
      const late = ["Overdue invoice", "Plan 1 · example.com", "Mary Shelley", "10.00", "USD", "", "2025-01-15"];
      assert.deepStrictEqual(Array.map(yield* fileFor(ada), told), [
        ["Type", "Contents", "Customer", "Amount", "Currency", "Reason", "Due on"],
        ordered,
        late,
        ordered,
        late,
        ["To-do", "", "", "", "", "", "2025-02-02"],
        ["Payment dispute", "", "Zenobia Quill", "10.00", "USD", "fraudulent", "2025-02-03 12:00"],
        ["Cancellation request", "Plan 1", "Zenobia Quill", "", "", "Too slow", "2025-02-15"],
        ["Ticket", "No mail", "Zenobia Quill", "", "", "", ""],
        ["Service to set up", "Plan 2", "Mary Shelley", "", "", "", ""],
        ["Failed job", "ada.example", "Zenobia Quill", "", "", "", ""],
      ]);
      const inGerman = [
        "Zu prüfende Bestellung",
        "Plan 1 · example.com",
        "Mary Shelley",
        "10,00",
        "USD",
        "",
        "2025-01-15",
      ];
      const [, ...theirs] = yield* fileFor(ada, { groupId: vips, kind: "Order" }, "de");
      assert.deepStrictEqual(Array.map(theirs, told), [inGerman, inGerman]);
      // Or only what they have ticked.
      const [first] = yield* listFor(ada, { kind: "Order" });
      const [, ...ticked] = yield* fileFor(ada, { entries: Array.map(Array.fromNullishOr(first), Struct.get("id")) });
      assert.deepStrictEqual(Array.map(ticked, told), [ordered]);
      const [, ...ofClerk] = yield* fileFor(yield* addClerk("Clerk", ["support"], ["Todo"]));
      assert.deepStrictEqual(Array.map(ofClerk, told), [["Ticket", "No mail", "Zenobia Quill", "", "", "", ""]]);
    }),
  );

  test.effect("is one list, in which what is due first comes first", () =>
    Effect.gen(function* () {
      const { ada, vips } = yield* busy;
      const entries = yield* listFor(ada);
      const kinds = Array.map(entries, tagOf);
      // An order that is not paid is due with its invoice.
      const late = ["Invoices", "Order", "Order"];
      assert.sameMembers(Array.take(kinds, 3), late);
      assert.deepStrictEqual(Array.take(Array.drop(kinds, 3), 3), ["Todo", "Dispute", "Cancellation"]);
      assert.sameMembers(Array.drop(kinds, 6), ["Ticket", "Service", "Failure"]);
      // Two invoices of one customer are one entry.
      const together = Array.findFirst(entries, (entry) => tagOf(entry) === "Invoices");
      World.isWith(Option.getOrUndefined(together)?.what, { count: 2, customers: 1, total: World.dollars(2000) });
      World.isWith(entries[4], { due: { _tag: "Moment", at: DateTime.makeUnsafe("2025-02-03T12:00:00Z") } });
      World.isWith(entries[5]?.what, { cause: "wish", reason: "Too slow" });

      assert.deepStrictEqual(yield* kindsFor(ada, { kind: "Invoice" }), ["Invoice", "Invoice"]);
      // Nobody has to open an order or an invoice to see what it is about, and how much is owed for it.
      const inside = (kind: "Invoice" | "Order") =>
        Effect.map(
          listFor(ada, { kind }),
          Array.map(({ contents }) => [contents?.count, contents?.first[0]?._tag]),
        );
      assert.deepStrictEqual(yield* inside("Invoice"), [
        [1, "Service"],
        [1, "Service"],
      ]);
      assert.deepStrictEqual(yield* inside("Order"), [
        [1, "Service"],
        [1, "Service"],
      ]);
      World.isWith((yield* listFor(ada, { kind: "Invoice" }))[0]?.what, { owed: World.dollars(1000) });
      assert.sameMembers(yield* kindsFor(ada, { due: "late" }), late);
      assert.sameMembers(yield* kindsFor(ada, { due: "week" }), [...late, "Todo", "Dispute"]);
      assert.sameMembers(yield* kindsFor(ada, { groupId: vips }), ["Invoices", "Order", "Order", "Service"]);
      assert.sameMembers(yield* kindsFor(ada, { search: "quill" }), ["Dispute", "Cancellation", "Ticket", "Failure"]);
      const counts = yield* inquiry(Workbench.counts({ groupId: vips })).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(
        Array.filter(counts, ({ count }) => count > 0),
        [
          { kind: "Order", count: 2, entries: 2 },
          { kind: "Service", count: 1, entries: 1 },
          { kind: "Invoice", count: 2, entries: 1 },
        ],
      );
    }),
  );

  test.effect(
    "has several late invoices in one entry, which is due when a service is suspended and is given away whole",
    () =>
      Effect.gen(function* () {
        const ada = yield* Desk.addAdmin("Ada");
        const bo = yield* Desk.addAdmin("Bo");
        const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
        const { id: one } = yield* World.addCustomer("Zenobia Quill");
        const { id: other } = yield* World.addCustomer("Mary Shelley");
        yield* World.running(one, plan);
        yield* World.running(other, plan);
        yield* World.liveThrough("2025-02-08");
        yield* World.setDay("2025-02-16");
        const [entry] = yield* listFor(ada);
        World.isWith(entry?.what, { count: 2, customers: 2 });
        // They were due on the day before, and what is not paid for so many days is suspended.
        const suspended = CalendarDate.make("2025-02-18");
        assert.deepStrictEqual(entry?.due, { _tag: "Day", day: suspended });
        World.isWith((yield* listFor(ada, { kind: "Invoice" }))[0], {
          due: { _tag: "Day", day: CalendarDate.make("2025-02-15") },
        });

        const each = entry?.what._tag === "Invoices" ? (entry.what.each ?? []) : [];
        assert.deepStrictEqual(Array.map(each, Struct.get("planned")), [null, null]);
        const entries = Array.map(each, ({ id }) => ({ kind: "Invoice", id }) as const);
        assert(Array.isArrayNonEmpty(entries), "Nobody can give them away.");
        assert.deepStrictEqual(yield* Workbench.assign({ entries, assigneeId: bo }).pipe(Desk.asAdmin(ada)), []);
        const [given, ...rest] = yield* listFor(ada, { assignee: bo });
        World.isWith(given, { assignee: { id: bo, name: "Bo" } });
        assert.deepStrictEqual(rest, []);

        // Staff may want to have it done before.
        const dueOn = CalendarDate.make("2025-02-17");
        yield* Workbench.schedule({ entries: Array.take(entries, 1), dueOn }).pipe(Desk.asAdmin(ada));
        assert.deepStrictEqual((yield* listFor(ada))[0]?.due, { _tag: "Day", day: dueOn });
      }),
  );

  test.effect(
    "is due since it failed if a customer waits for it, and by the day of its invoice if it is an order",
    () =>
      Effect.gen(function* () {
        const ada = yield* Desk.addAdmin("Ada");
        const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
        const { id } = yield* World.addCustomer();
        const { invoice, order } = yield* World.order(id, { products: [World.cartProduct(plan)] });
        const entries = yield* listFor(ada, { kind: "Order" });
        assert.deepStrictEqual(Array.map(entries, Struct.get("due")), [{ _tag: "Day", day: invoice.dueOn }]);
        yield* World.pay(invoice, "bank-1");
        yield* Effect.forEach(yield* listFor(ada, { kind: "Order" }), ({ due }) =>
          Effect.sync(() => assert.isNull(due, "a paid one has nobody to wait for")),
        );

        const service = yield* Database.use(({ read }) =>
          read.query.services.findFirst({ where: { orderId: order.id }, columns: { id: true } }),
        );
        const serviceId = service?.id ?? assert.fail("There is no service.");
        yield* operation(
          Failures.record({ _tag: "Provision", serviceId, work: "create" }, "ada.example", { _tag: "Fault" }),
        );
        yield* operation(Failures.record({ _tag: "TaxRates" }, "EU", { _tag: "Fault" }));
        const failed = yield* listFor(ada, { kind: "Failure" });
        assert.deepStrictEqual(
          Array.map(failed, ({ due }) => due?._tag ?? null),
          ["Moment", null],
        );
      }),
  );

  test.effect("is there for those who may see it, and can be given to them alone", () =>
    Effect.gen(function* () {
      const { ada } = yield* busy;
      const clerk = yield* addClerk("Clara", ["billing"]);
      assert.deepStrictEqual(yield* kindsFor(clerk), ["Invoices", "Todo"]);
      assert.deepStrictEqual(yield* kindsFor(clerk, { kind: "Order" }), []);
      const counted = yield* inquiry(Workbench.counts({})).pipe(Desk.asAdmin(clerk));
      assert.deepStrictEqual(Array.map(counted, Struct.get("kind")), [
        "Invoice",
        "Payout",
        "Quote",
        "TaxReturn",
        "Todo",
      ]);
      assert.deepStrictEqual(Array.map(yield* inquiry(Colleagues.able("Order")), Struct.get("name")), ["Ada"]);

      const orders = Array.map(yield* listFor(ada, { kind: "Order" }), ({ id }) => ({ kind: "Order", id }) as const);
      const first = Array.take(orders, 1);
      // What the clerk may not see is not there for them.
      yield* Workbench.assign({ entries: first, assigneeId: clerk }).pipe(Desk.asAdmin(clerk));
      const refused = yield* Workbench.assign({ entries: first, assigneeId: clerk }).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(Array.map(refused, Struct.get("rule")), ["not_for_assignee"]);
      assert.lengthOf(yield* listFor(ada, { kind: "Order", assignee: "nobody" }), 2);
    }),
  );

  test.effect("does not wait for a role that leaves it to others, who can still be given it", () =>
    Effect.gen(function* () {
      const { ada } = yield* busy;
      const clerk = yield* addClerk("Clara", ["orders", "orders.change", "billing"], ["Order"]);
      assert.deepStrictEqual(yield* kindsFor(clerk), ["Invoices", "Todo"]);
      assert.deepStrictEqual(yield* kindsFor(clerk, { kind: "Order" }), []);
      const counted = yield* inquiry(Workbench.counts({})).pipe(Desk.asAdmin(clerk));
      assert.deepStrictEqual(Array.map(counted, Struct.get("kind")), [
        "Invoice",
        "Payout",
        "Quote",
        "TaxReturn",
        "Todo",
      ]);

      const orders = Array.map(yield* listFor(ada, { kind: "Order" }), ({ id }) => ({ kind: "Order", id }) as const);
      const given = Workbench.assign({ entries: orders, assigneeId: ada }).pipe(Desk.asAdmin(clerk));
      assert.deepStrictEqual(yield* given, []);
      assert.lengthOf(yield* listFor(ada, { kind: "Order", assignee: ada }), 2);
    }),
  );

  test.effect("belongs to whom it is given until it is done", () =>
    Effect.gen(function* () {
      const { ada, other, pending } = yield* busy;
      const bo = yield* Desk.addAdmin("Bo");
      const some = Array.flatMap(yield* listFor(ada), ({ id, what: { _tag: kind } }) =>
        kind === "Order" || kind === "Ticket" || kind === "Todo" ? [{ kind, id }] : [],
      );
      const invoice = { kind: "Invoice", id: pending.invoice.id } as const;
      assert.deepStrictEqual(
        yield* Workbench.assign({ entries: [...some, invoice], assigneeId: bo }).pipe(Desk.asAdmin(ada)),
        [],
      );
      assert.sameMembers(yield* kindsFor(ada, { assignee: bo }), ["Invoice", "Todo", "Ticket", "Order", "Order"]);
      assert.sameMembers(yield* kindsFor(ada, { assignee: "mine" }), [
        "Invoice",
        "Dispute",
        "Cancellation",
        "Service",
        "Failure",
      ]);
      // The invoices of each are an entry of their own, and a single one is there as itself.
      assert.lengthOf(
        Array.filter(yield* kindsFor(bo, { assignee: "mine" }), (kind) => kind === "Invoice"),
        2,
      );
      const ofInvoices = Effect.map(
        inquiry(Workbench.counts({})),
        Array.filter(({ kind }) => kind === "Invoice"),
      );
      assert.deepStrictEqual(yield* ofInvoices.pipe(Desk.asAdmin(bo)), [{ kind: "Invoice", count: 2, entries: 2 }]);

      const orderId = pending.order.id;
      const logged = yield* inquiry(Logs.activities({ about: orderId, event: "WorkAssigned" }));
      // The log of an order has what is done with its invoice too.
      assert.sameDeepMembers(
        Array.flatMap(logged.entries, ({ activity }) =>
          activity._tag === "WorkAssigned" ? [Struct.pick(activity, ["subject", "from", "to"])] : [],
        ),
        [
          { subject: pending.order.number, from: null, to: "Bo" },
          { subject: "INV-2", from: null, to: "Bo" },
        ],
      );

      yield* accept(other, orderId, bo);
      const kept = Database.use(({ read }) => read.$count(tables.assignments, eq(tables.assignments.id, orderId)));
      assert.strictEqual(yield* kept, 1);
      yield* World.dailyWork;
      assert.strictEqual(yield* kept, 0);
    }),
  );

  test.effect("is due on the day that staff set, but not after a moment that others have set", () =>
    Effect.gen(function* () {
      const { ada } = yield* busy;
      const entries = Array.flatMap(yield* listFor(ada), ({ id, what: { _tag: kind } }) =>
        kind === "Dispute" || kind === "Ticket" || kind === "Todo" ? [{ kind, id }] : [],
      );
      const dues = Effect.map(listFor(ada), (all) =>
        Array.flatMap(all, ({ due, what: { _tag: kind } }): ReadonlyArray<readonly [string, string | null]> =>
          kind === "Dispute" || kind === "Ticket" || kind === "Todo"
            ? [[kind, due?._tag === "Day" ? due.day : (due?._tag ?? null)]]
            : [],
        ),
      );
      /** What staff have said is kept also where it does not count, so that it can be taken back. */
      const planned = Effect.map(listFor(ada), (all) =>
        Array.dedupe(
          Array.flatMap(all, (entry) => (Array.some(entries, ({ id }) => id === entry.id) ? [entry.planned] : [])),
        ),
      );
      const plan = (dueOn: string | null) =>
        Workbench.schedule({ entries, dueOn: dueOn === null ? null : CalendarDate.make(dueOn) }).pipe(
          Desk.asAdmin(ada),
        );
      yield* plan("2025-02-10");
      assert.sameDeepMembers(yield* dues, [
        ["Dispute", "Moment"],
        ["Ticket", "2025-02-10"],
        ["Todo", "2025-02-10"],
      ]);
      assert.deepStrictEqual(yield* planned, [CalendarDate.make("2025-02-10")]);
      yield* plan("2025-02-02");
      assert.sameDeepMembers(yield* dues, [
        ["Dispute", "2025-02-02"],
        ["Ticket", "2025-02-02"],
        ["Todo", "2025-02-02"],
      ]);
      yield* plan(null);
      assert.sameDeepMembers(yield* dues, [
        ["Dispute", "Moment"],
        ["Ticket", null],
        ["Todo", null],
      ]);
      assert.deepStrictEqual(yield* planned, [null]);
    }),
  );

  test.effect("leaves behind what was done today, of what everybody may see", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const clerk = yield* addClerk("Clara", ["orders"]);
      const { id: customerId } = yield* World.addCustomer();
      const { order } = yield* World.order(customerId, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      });
      yield* accept(customerId, order.id, ada);
      yield* operation(
        Todos.add({ title: "Tea", text: "", dueOn: null, assigneeId: null, about: null, steps: [] }),
      ).pipe(Desk.asAdmin(ada));
      // That somebody was there is no work of theirs.
      yield* operation(auditPerson({ _tag: "Admin", id: ada }, { _tag: "PersonConfirmed" })).pipe(Desk.asAdmin(ada));
      // The log is on the clock of the database.
      const createdAt = yield* DateTime.now;
      yield* operation(Writer.use((writer) => writer.update(tables.activities).set({ createdAt })));
      const doneFor = (id: AdminId) =>
        inquiry(Workbench.done({ adminId: ada })).pipe(
          Desk.asAdmin(id),
          Effect.map(({ entries }) => Array.map(entries, ({ activity }) => activity._tag)),
        );
      assert.deepStrictEqual(yield* doneFor(ada), ["TodoAdded", "OrderAccepted"]);
      assert.deepStrictEqual(yield* doneFor(clerk), ["OrderAccepted"]);
    }),
  );

  test.effect(
    "leaves behind what was done with the tickets and the projects that somebody sees, and with no others",
    () =>
      Effect.gen(function* () {
        yield* World.setRules({ projects: true });
        const ada = yield* Desk.addAdmin("Ada");
        const [sales, support] = [yield* Desk.addDepartment("Sales"), yield* Desk.addDepartment("Support")];
        const clara = yield* Desk.addColleague("Clara", ["support", "projects", "logs"], [support]);
        const { id: customerId } = yield* World.addCustomer();
        const [theirs, other] = [yield* Desk.open(customerId, support), yield* Desk.open(customerId, sales)];
        yield* Effect.forEach([theirs, other], ({ id }) =>
          Workbench.schedule({ entries: [{ kind: "Ticket", id }], dueOn: CalendarDate.make("2025-02-10") }).pipe(
            Desk.asAdmin(ada),
          ),
        );
        yield* Desk.answer(ada, theirs.id);
        yield* Desk.answer(ada, other.id);
        const member = { id: ada, permissions: ["all"] } as const;
        const begin = (values: Partial<ProjectInput>) =>
          operation(Projects.create({ ...blank, ...values }, member)).pipe(Desk.asAdmin(ada));
        yield* begin({ title: "Hers", assigneeId: clara });
        const secret = yield* begin({ title: "Secret" });
        // The log is on the clock of the database.
        const createdAt = yield* DateTime.now;
        const settle = operation(Writer.use((writer) => writer.update(tables.activities).set({ createdAt })));
        yield* settle;
        const aboutWhat = (id: AdminId) =>
          inquiry(Workbench.done({ adminId: ada })).pipe(
            Desk.asAdmin(id),
            Effect.map(({ entries }) =>
              Array.dedupe(
                Array.flatMap(entries, ({ activity }) =>
                  "project" in activity
                    ? [activity.project]
                    : "ticketId" in activity
                      ? [activity.ticketId]
                      : activity._tag === "WorkScheduled"
                        ? [`due ${activity.about?.id}`]
                        : [],
                ),
              ),
            ),
          );
        const hers = ["Hers", theirs.id, `due ${theirs.id}`];
        assert.deepStrictEqual(yield* aboutWhat(clara), hers);
        assert.deepStrictEqual(yield* aboutWhat(ada), [
          "Secret",
          "Hers",
          other.id,
          theirs.id,
          `due ${other.id}`,
          `due ${theirs.id}`,
        ]);
        // Whoever sees all of them is told of those that are gone, too.
        yield* operation(Projects.remove(secret, member)).pipe(Desk.asAdmin(ada));
        yield* settle;
        const { entries } = yield* inquiry(Workbench.done({ adminId: ada })).pipe(Desk.asAdmin(ada));
        assert.strictEqual(entries[0]?.activity._tag, "ProjectDeleted");
        assert.deepStrictEqual(yield* aboutWhat(clara), hers);
      }),
  );
});
