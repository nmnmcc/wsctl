import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Ref, Stream, Struct } from "effect";
import { TestClock } from "effect/testing";

import * as Client from "#client/Client";
import * as CalendarDate from "#domain/CalendarDate";
import { type AdminId, type RoleId, TodoId } from "#domain/Ids";
import type { Permission } from "#domain/Permission";
import { HostName } from "#domain/Text";
import type { TodoFilter, TodoInput } from "#domain/Todos";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Domains from "#server/Domains";
import * as DomainWork from "#server/DomainWork";
import * as Filing from "#server/Filing";
import { inquiry, operation } from "#server/Operation";
import * as Registration from "#server/Registration";
import * as Staff from "#server/Staff";
import * as Timeline from "#server/Timeline";
import * as Todos from "#server/Todos";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const todo = (title: string, values: Partial<TodoInput> = {}): TodoInput => ({
  title,
  text: "",
  dueOn: null,
  assigneeId: null,
  about: null,
  steps: [],
  ...values,
});
const addRole = (name: string, permissions: ReadonlyArray<Permission>) =>
  operation(Staff.addRole({ name, permissions, leavesOut: [] }));
const addClerk = (name: string, roleId: RoleId) => Desk.addAdmin(name, [], { roleId });
const titles = Effect.map(inquiry(Todos.list({})), ({ entries }) => Array.map(entries, Struct.get("title")));

layer(World.layer, { buildPerTest: true })("What the staff plan", (test) => {
  test.effect("is ordered by day, and told to whom it is given", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bo = yield* Desk.addAdmin("Bo");
      yield* Effect.gen(function* () {
        yield* operation(Todos.add(todo("Some day")));
        yield* operation(
          Todos.add(todo("Later", { dueOn: CalendarDate.CalendarDate.make("2025-03-01"), assigneeId: ada })),
        );
        const id = yield* operation(
          Todos.add(todo("Soon", { dueOn: CalendarDate.CalendarDate.make("2025-02-01"), assigneeId: bo })),
        );
        yield* World.work;
        // Nobody is written to about what they gave to themselves.
        assert.strictEqual(yield* World.mailsOf("StaffTodo"), 1);
        assert.deepStrictEqual(yield* titles, ["Soon", "Later", "Some day"]);
        const inParts = Stream.paginate({}, (from: Pick<TodoFilter, "before">) =>
          Effect.map(inquiry(Todos.list({ limit: 1, ...from })), Client.part),
        );
        const found = Array.map(yield* Stream.runCollect(inParts), Struct.get("title"));
        assert.deepStrictEqual(found, ["Soon", "Later", "Some day"]);
        const mine = yield* inquiry(Todos.list({ assignee: "mine" }));
        assert.deepStrictEqual(Array.map(mine.entries, Struct.get("title")), ["Later", "Some day"]);

        yield* operation(Todos.settle({ isDone: true, todos: [id] }));
        assert.deepStrictEqual(yield* titles, ["Later", "Some day"]);
        const done = yield* inquiry(Todos.list({ state: "done" }));
        assert.deepStrictEqual(Array.map(done.entries, Struct.get("title")), ["Soon"]);
      }).pipe(Desk.asAdmin(ada));
    }),
  );

  test.effect("has what nobody does for a domain, until it is done", () =>
    Effect.gen(function* () {
      const { calls } = yield* World.Outside;
      const all = yield* Desk.addAdmin("Ada");
      const help = yield* addClerk("Help", yield* addRole("Support desk", ["support"]));
      yield* operation(Writer.use((writer) => writer.update(tables.tlds).set({ registrar: null })));
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, { domains: [World.cartDomain("example.com")] });
      yield* World.pay(invoice, "paid");
      yield* World.work;

      const [entry] = (yield* inquiry(Todos.list({})).pipe(Desk.asAdmin(all))).entries;
      assert(entry !== undefined);
      World.isWith(entry, {
        title: { work: "register", domain: "example.com" },
        author: null,
        doneAt: null,
        work: "register",
      });
      assert.strictEqual(yield* World.mailsOf("StaffTodo"), 1);
      assert.strictEqual(yield* World.mailsOf("StaffFailure"), 0);
      assert.isEmpty(yield* Ref.get(calls));
      // It is about a domain, and those are no matter of the support desk.
      assert.isEmpty((yield* inquiry(Todos.list({})).pipe(Desk.asAdmin(help))).entries);

      const domain = yield* World.onlyDomain;
      const { agreed, agreedExtras, gateway, notes, priceGuaranteedUntil, registrant, registrar, years, language } =
        yield* inquiry(Domains.staffView(domain.id));
      yield* World.onAccount(
        id,
        Domains.edit(domain.id, {
          registrar,
          gateway,
          status: "active",
          years,
          agreed,
          agreedExtras,
          includedIn: null,
          priceGuaranteedUntil,
          expiresOn: CalendarDate.CalendarDate.make("2026-01-15"),
          registrant,
          language,
          notes,
        }),
      );
      assert.isEmpty((yield* inquiry(Todos.list({})).pipe(Desk.asAdmin(all))).entries);
      const { doneAt } = yield* inquiry(Todos.view(entry.id)).pipe(Desk.asAdmin(all));
      assert.isNotNull(doneAt);
    }),
  );

  test.effect("keeps what nobody does for a paid domain until the domain itself is recorded as done", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      yield* operation(Writer.use((writer) => writer.update(tables.tlds).set({ registrar: null })));
      const hosts = Array.map(["ns1.operator.example", "ns2.operator.example"], (host) => HostName.make(host));
      yield* World.setRules({ nameservers: hosts });
      const { id } = yield* World.addCustomer();
      const { invoice } = yield* World.order(id, { domains: [World.cartDomain("example.com")] });
      yield* World.pay(invoice, "paid");
      yield* World.work;
      const [entry] = (yield* inquiry(Todos.list({})).pipe(Desk.asAdmin(ada))).entries;
      assert(entry !== undefined);
      assert.strictEqual(entry.work, "register");
      const { id: domainId } = yield* World.onlyDomain;
      World.isWith(yield* inquiry(Domains.staffView(domainId)), { left: "register" });

      // Whoever ticks it off would leave the customer with a domain that is under way for good.
      for (const ending of [Todos.settle({ isDone: true, todos: [entry.id] }), Todos.remove(entry.id)]) {
        assert.strictEqual(yield* Desk.answerOf(operation(ending).pipe(Desk.asAdmin(ada))), "todo_ends_with_domain");
      }
      const done = { work: "register", expiresOn: CalendarDate.CalendarDate.make("2026-01-16") } as const;
      yield* World.onAccount(id, Registration.recordWork(domainId, done)).pipe(Desk.asAdmin(ada));
      World.isWith(yield* World.onlyDomain, {
        status: "active",
        expiresOn: "2026-01-16",
        registeredOn: World.begin,
        nextDue: "2026-01-16",
        // Nobody chose any, and staff read there that it leads to the usual ones.
        nameservers: hosts,
      });
      World.isWith(yield* inquiry(Domains.staffView(domainId)), { left: null });
      yield* World.work;
      assert.isNotNull((yield* inquiry(Todos.view(entry.id)).pipe(Desk.asAdmin(ada))).doneAt);
      assert.strictEqual(yield* World.mailsOf("DomainRegistered"), 1);
      const again = World.onAccount(id, Registration.recordWork(domainId, done));
      assert.strictEqual(yield* Desk.answerOf(again.pipe(Desk.asAdmin(ada))), "domain_not_in_state");
    }),
  );

  test.effect("knows a renewal by hand by the day until which the domain is paid", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const nextDue = CalendarDate.addYears(domain.nextDue, 1);
      yield* World.onAccount(customer.id, Domains.update(domain.id, { nextDue, nextInvoice: nextDue }));
      yield* operation(DomainWork.leave(domain, "renew"));
      World.isWith(yield* inquiry(Domains.staffView(domain.id)), { left: "renew" });
      yield* World.onAccount(customer.id, Registration.recordWork(domain.id, { work: "renew", expiresOn: nextDue }));
      World.isWith(yield* World.onlyDomain, { status: "active", expiresOn: nextDue, nextDue });
      World.isWith(yield* inquiry(Domains.staffView(domain.id)), { left: null });
    }).pipe((effect) => Effect.flatMap(Desk.addAdmin("Ada"), (ada) => Desk.asAdmin(ada)(effect))),
  );

  test.effect("leaves what wsctl wrote down itself about its domain, and never twice while it is open", () =>
    Effect.gen(function* () {
      const { customer, domain } = yield* World.holding();
      const left = Effect.map(inquiry(Todos.list({ source: "system" })), ({ entries }) => entries);
      yield* operation(DomainWork.leave(domain, "renew"));
      yield* operation(DomainWork.leave(domain, "renew"));
      yield* operation(Todos.add(todo("Buy tea")));
      const [first, ...others] = yield* left;
      assert(first !== undefined);
      assert.isEmpty(others);
      yield* operation(Todos.change(first.id, todo("Renew it", { about: { _tag: "Customer", id: customer.id } })));
      const kept = yield* inquiry(Todos.view(first.id));
      World.isWith(kept.about ?? undefined, { _tag: "Domain", id: domain.id });
      assert.deepStrictEqual(kept.title, { work: "renew", domain: domain.name });
      // Somebody ends this by hand, as no state of the domain says that it was given back.
      yield* operation(DomainWork.leave(domain, "giveBack"));
      World.isWith(yield* inquiry(Domains.staffView(domain.id)), { left: "renew" });
      const given = yield* Effect.fromOption(Array.findFirst(yield* left, ({ id }) => id !== first.id));
      World.isWith(given, { title: { work: "giveBack", domain: domain.name }, work: null });
      yield* operation(Todos.settle({ isDone: true, todos: [given.id] }));

      yield* operation(Todos.settle({ isDone: true, todos: [first.id] }));
      yield* operation(DomainWork.leave(domain, "renew"));
      World.isWith(yield* Effect.flip(operation(Todos.settle({ isDone: false, todos: [first.id] }))), {
        _tag: "Refused",
        rule: "todos_one_open",
      });
    }).pipe((effect) => Effect.flatMap(Desk.addAdmin("Ada"), (ada) => Desk.asAdmin(ada)(effect))),
  );

  test.effect("can be about a record, and is there for those who may see that or have to do it", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const clerk = yield* addClerk("Clara", yield* addRole("Clerks", ["billing"]));
      const { id: customerId } = yield* World.addCustomer();
      const about = { _tag: "Customer", id: customerId } as const;
      const [call, check] = yield* Effect.all([
        operation(Todos.add({ ...todo("Call them"), about })),
        operation(Todos.add({ ...todo("Check the payment", { assigneeId: clerk }), about })),
      ]).pipe(Desk.asAdmin(ada));
      yield* operation(Todos.add(todo("Buy tea"))).pipe(Desk.asAdmin(ada));

      const ofCustomer = inquiry(Todos.list({ about: customerId }));
      const { entries } = yield* ofCustomer.pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(Array.map(entries, Struct.get("id")), [call, check]);
      World.isWith(entries[0]?.about ?? undefined, { _tag: "Customer", company: "" });
      // Whoever may not see customers has to do it all the same, and learns nothing else of them.
      const own = yield* ofCustomer.pipe(Desk.asAdmin(clerk));
      assert.deepStrictEqual(
        Array.map(own.entries, ({ about: record, id }) => ({ id, record })),
        [{ id: check, record: null }],
      );
      World.isWith(yield* Effect.flip(operation(Todos.change(call, todo("Call them"))).pipe(Desk.asAdmin(clerk))), {
        _tag: "NotFound",
      });
      World.isWith(
        yield* Effect.flip(operation(Todos.add({ ...todo("Call them"), about })).pipe(Desk.asAdmin(clerk))),
        { _tag: "NotFound" },
      );
      // What they do not see they cannot take away either.
      yield* operation(Todos.change(check, todo("Check it", { assigneeId: clerk }))).pipe(Desk.asAdmin(clerk));
      World.isWith((yield* inquiry(Todos.view(check)).pipe(Desk.asAdmin(ada))).about ?? undefined, {
        _tag: "Customer",
      });
      yield* operation(Todos.settle({ isDone: true, todos: [call] })).pipe(Desk.asAdmin(ada));
      const left = yield* ofCustomer.pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(Array.map(left.entries, Struct.get("id")), [check]);
      yield* operation(Todos.change(check, todo("Check it", { assigneeId: clerk }))).pipe(Desk.asAdmin(ada));
      assert.isEmpty((yield* ofCustomer.pipe(Desk.asAdmin(ada))).entries);
    }),
  );

  test.effect("is there about a ticket only for those of its department, also once the ticket is gone", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const desk = yield* Desk.addDepartment("Desk");
      const helper = yield* Desk.addAdmin("Bo", [desk]);
      const seller = yield* Desk.addAdmin("Cy", [yield* Desk.addDepartment("Sales")]);
      const { id: customerId } = yield* World.addCustomer();
      const { id } = yield* Desk.open(customerId, desk);
      yield* operation(Todos.add({ ...todo("Ask why they leave"), about: { _tag: "Ticket", id } })).pipe(
        Desk.asAdmin(ada),
      );
      const read = Effect.forEach([ada, helper, seller], (one) => titles.pipe(Desk.asAdmin(one)));
      assert.deepStrictEqual(yield* read, [["Ask why they leave"], ["Ask why they leave"], []]);
      yield* operation(Filing.remove(id)).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual((yield* read).slice(0, 2), [["Ask why they leave"], ["Ask why they leave"]]);
    }),
  );

  test.effect("is done with others at once, and what is gone meanwhile is not missed", () =>
    Effect.gen(function* () {
      const [one, two, gone] = yield* Effect.all([
        operation(Todos.add(todo("One"))),
        operation(Todos.add(todo("Two"))),
        operation(Todos.add(todo("Gone"))),
      ]);
      yield* operation(Todos.remove(gone));
      yield* operation(Todos.settle({ isDone: true, todos: [one, two, gone] }));
      assert.isEmpty(yield* titles);
      yield* operation(Todos.settle({ isDone: false, todos: [two] }));
      assert.deepStrictEqual(yield* titles, ["Two"]);
    }).pipe((effect) => Effect.flatMap(Desk.addAdmin("Ada"), (ada) => Desk.asAdmin(ada)(effect))),
  );

  test.effect("is found by its words, by whom it is for, by when and by who wrote it down", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bo = yield* Desk.addAdmin("Bo");
      yield* World.setDay("2025-01-01");
      const find = (filter: TodoFilter) =>
        inquiry(Todos.list(filter)).pipe(
          Effect.map(({ entries }) => Array.map(entries, Struct.get("title"))),
          Desk.asAdmin(ada),
        );
      yield* Effect.all([
        operation(
          Todos.add(
            todo("Bestellung für Müller", { dueOn: CalendarDate.CalendarDate.make("2024-12-31"), assigneeId: bo }),
          ),
        ),
        operation(
          Todos.add(
            todo("Call", { dueOn: CalendarDate.CalendarDate.make("2025-01-01"), text: "About the müller account" }),
          ),
        ),
        operation(Todos.add(todo("Meet", { dueOn: CalendarDate.CalendarDate.make("2025-01-07"), assigneeId: ada }))),
        operation(Todos.add(todo("Tidy up", { dueOn: CalendarDate.CalendarDate.make("2025-01-08") }))),
      ]).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(yield* find({ search: "muller" }), ["Bestellung für Müller", "Call"]);
      assert.deepStrictEqual(yield* find({ assignee: bo }), ["Bestellung für Müller"]);
      assert.deepStrictEqual(yield* find({ assignee: "nobody" }), ["Call", "Tidy up"]);
      assert.deepStrictEqual(yield* find({ due: "late" }), ["Bestellung für Müller"]);
      assert.deepStrictEqual(yield* find({ due: "today" }), ["Bestellung für Müller", "Call"]);
      assert.deepStrictEqual(yield* find({ due: "week", assignee: "mine" }), ["Call", "Meet"]);
      assert.isEmpty(yield* find({ source: "system" }));
      assert.lengthOf(yield* find({ source: "staff" }), 4);
    }),
  );

  test.effect("consists of steps, and says since when each is done", () =>
    Effect.gen(function* () {
      const id = yield* operation(
        Todos.add(
          todo("Move a website", {
            steps: [
              { title: "Copy", assigneeId: null },
              { title: "Compare", assigneeId: null },
            ],
          }),
        ),
      );
      const steps = Effect.map(inquiry(Todos.view(id)), Struct.get("steps"));
      const shown = Effect.map(
        steps,
        Array.map(({ doneAt, title }) => [title, doneAt] as const),
      );
      assert.deepStrictEqual(yield* shown, [
        ["Copy", null],
        ["Compare", null],
      ]);
      const [copy, compare] = yield* steps;
      assert(copy !== undefined && compare !== undefined);
      const first = yield* DateTime.now;
      yield* operation(Todos.settleStep(id, copy.id, true));
      yield* TestClock.adjust("1 hour");
      // It says since when, however often somebody presses.
      yield* operation(Todos.settleStep(id, copy.id, true));
      // The rest can change around it, and it stays as it is.
      yield* operation(
        Todos.change(
          id,
          todo("Move a website", {
            steps: [
              { title: "Ask", assigneeId: null },
              { id: compare.id, title: "Compare all", assigneeId: null },
              { id: copy.id, title: "Copy", assigneeId: null },
            ],
          }),
        ),
      );
      assert.deepStrictEqual(yield* shown, [
        ["Ask", null],
        ["Compare all", null],
        ["Copy", first],
      ]);
      yield* operation(Todos.settleStep(id, copy.id, false));
      yield* operation(
        Todos.change(id, todo("Move a website", { steps: [{ id: copy.id, title: "Copy", assigneeId: null }] })),
      );
      assert.deepStrictEqual(yield* shown, [["Copy", null]]);

      // A step belongs to its to-do, and cannot be reached through another.
      const other = yield* operation(Todos.add(todo("Another")));
      World.isWith(yield* Effect.flip(operation(Todos.settleStep(other, copy.id, true))), { _tag: "NotFound" });
      yield* operation(
        Todos.change(other, todo("Another", { steps: [{ id: copy.id, title: "Taken", assigneeId: null }] })),
      );
      assert.deepStrictEqual(yield* shown, [["Copy", null]]);
    }).pipe((effect) => Effect.flatMap(Desk.addAdmin("Ada"), (ada) => Desk.asAdmin(ada)(effect))),
  );

  test.effect("waits also for whoever has a step of it, until that is done", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const seller = yield* addRole("Sales", ["orders"]);
      const [bo, cy] = [yield* addClerk("Bo", seller), yield* addClerk("Cy", seller)];
      const { id: customerId } = yield* World.addCustomer();
      const input = todo("Move them", {
        assigneeId: ada,
        // Neither Bo nor Cy may see it, and they see what they have to do all the same.
        about: { _tag: "Customer", id: customerId },
        steps: [
          { title: "Copy", assigneeId: bo },
          { title: "Compare", assigneeId: null },
          { title: "Clean up", assigneeId: bo },
        ],
      });
      const id = yield* operation(Todos.add(input)).pipe(Desk.asAdmin(ada));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("StaffTodo"), 1);
      const seen = inquiry(Todos.view(id));
      const { steps } = yield* seen.pipe(Desk.asAdmin(bo));
      assert.deepStrictEqual(
        Array.map(steps, ({ assignee, title }) => [title, assignee?.name]),
        [
          ["Copy", "Bo"],
          ["Compare", undefined],
          ["Clean up", "Bo"],
        ],
      );
      World.isWith(yield* Effect.flip(seen.pipe(Desk.asAdmin(cy))), { _tag: "NotFound" });

      /** What waits for somebody, and what they have to do of it. */
      const left = Effect.fnUntraced(function* (who: AdminId) {
        const { entries } = yield* inquiry(Workbench.list({ kind: "Todo", assignee: "mine" }));
        const { entries: same } = yield* inquiry(Todos.list({ assignee: who }));
        assert.deepStrictEqual(
          Array.map(same, Struct.get("id")),
          Array.map(entries, ({ id: one }) => TodoId.make(one)),
        );
        return Array.flatMap(entries, ({ what }) => (what._tag === "Todo" ? [[what.title, what.step]] : []));
      });
      const leftFor = (who: AdminId) => left(who).pipe(Desk.asAdmin(who));
      assert.deepStrictEqual(yield* leftFor(ada), [["Move them", null]]);
      assert.deepStrictEqual(yield* leftFor(bo), [["Move them", "Copy"]]);
      assert.isEmpty(yield* leftFor(cy));

      const [copy, compare, clean] = Array.map(steps, ({ id: one, title }) => ({ id: one, title }));
      assert(copy !== undefined && compare !== undefined && clean !== undefined);
      yield* operation(Todos.settleStep(id, copy.id, true)).pipe(Desk.asAdmin(bo));
      assert.deepStrictEqual(yield* leftFor(bo), [["Move them", "Clean up"]]);
      yield* operation(
        Todos.change(id, {
          ...input,
          steps: [
            { ...copy, assigneeId: bo },
            { ...compare, assigneeId: cy },
            { ...clean, assigneeId: cy },
            { title: "Tell them", assigneeId: cy },
          ],
        }),
      ).pipe(Desk.asAdmin(ada));
      yield* World.work;
      // Cy got three at once, and is told of that once.
      assert.strictEqual(yield* World.mailsOf("StaffTodo"), 2);
      assert.isEmpty(yield* leftFor(bo));
      assert.deepStrictEqual(yield* leftFor(cy), [["Move them", "Compare"]]);
      // What somebody has done of it stays there to be seen.
      World.isWith(yield* seen.pipe(Desk.asAdmin(bo)), { id });
    }),
  );

  test.effect("tells what was done with it, on its page and with what it is about", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bo = yield* Desk.addAdmin("Bo");
      const { id: customerId } = yield* World.addCustomer();
      yield* Effect.gen(function* () {
        const about = { _tag: "Customer", id: customerId } as const;
        const id = yield* operation(
          Todos.add(todo("Call them", { about, steps: [{ title: "Find the number", assigneeId: null }] })),
        );
        const [step] = (yield* inquiry(Todos.view(id))).steps;
        assert(step !== undefined);
        yield* operation(Todos.settleStep(id, step.id, true));
        yield* operation(Todos.give(id, bo));
        yield* operation(Todos.give(id, bo));
        yield* operation(Todos.settle({ isDone: true, todos: [id] }));
        const { entries } = yield* inquiry(Todos.log(id));
        assert.deepStrictEqual(
          Array.map(entries, ({ activity }) => activity._tag),
          ["TodoDone", "TodoHanded", "TodoStepDone", "TodoAdded"],
        );
        World.isWith(entries[1]?.activity, {
          from: null,
          to: World.colleague(bo, "Bo"),
          todo: "Call them",
        });
        World.isWith(entries[2]?.activity, { step: "Find the number" });
        const history = yield* inquiry(Timeline.of("Customer", customerId, {}));
        assert.isTrue(
          Array.some(history.entries, (entry) => entry._tag === "Activity" && entry.activity._tag === "TodoDone"),
        );
      }).pipe(Desk.asAdmin(ada));
    }),
  );
});
