import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect } from "effect";
import { TestClock } from "effect/testing";

import type { AdminId, CustomerId } from "#domain/Ids";
import { Watchable } from "#domain/Matter";
import { Notice } from "#domain/Notices";
import type { Permission } from "#domain/Permission";
import type { IssueStatus } from "#domain/Vocabulary";
import * as CustomerNotes from "#server/CustomerNotes";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Filing from "#server/Filing";
import * as Merging from "#server/Merging";
import * as Network from "#server/Network";
import * as Notices from "#server/Notices";
import { auditAccount, inquiry, operation } from "#server/Operation";
import * as Projects from "#server/Projects";
import { Releases } from "#server/Releases";
import { reference } from "#server/Services";
import * as Staff from "#server/Staff";
import * as Todos from "#server/Todos";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import { blank } from "../support/projects.ts";
import * as World from "../support/world.ts";

const addRole = (name: string, permissions: ReadonlyArray<Permission>) =>
  operation(Staff.addRole({ name, permissions, leavesOut: [] }));

const told = (id: AdminId) =>
  inquiry(Notices.all).pipe(
    Desk.asAdmin(id),
    Effect.provideService(Releases, { newest: Effect.succeedNone, askedAt: Effect.succeed(null) }),
  );

const settle = (admin: AdminId, until: DateTime.Utc, release: string | null = null) =>
  operation(Notices.settle({ until, release })).pipe(Desk.asAdmin(admin));

/** Where somebody was named: what about, by whom, and how it begins. */
const mentionsOf = (id: AdminId) => Effect.map(told(id), Array.filter(Notice.guards.Mention));
const placesOf = (id: AdminId) =>
  Effect.map(
    mentionsOf(id),
    Array.map(({ place }) => place._tag),
  );

const watch = (who: AdminId, what: Watchable, watches: boolean) =>
  Desk.answerOf(operation(Notices.watch(what, watches)).pipe(Desk.asAdmin(who)));

/** What was done to the records that somebody watches: to which kind of them, and by whom. */
const newsOf = (who: AdminId) =>
  Effect.map(
    told(who),
    Array.flatMap((notice) => (notice._tag === "Watched" ? [[notice.record._tag, notice.name]] : [])),
  );

/** What somebody was given to look after: what it is, by whom, and what they have to know of it. */
const givenTo = (who: AdminId) =>
  Effect.map(
    told(who),
    Array.flatMap((notice) =>
      notice._tag === "Given"
        ? [[notice.record?._tag ?? notice.activity._tag, notice.name, notice.note, notice.isUnread] as const]
        : [],
    ),
  );

const noted = (admin: AdminId, customerId: CustomerId, text: string) =>
  World.onAccount(customerId, CustomerNotes.add({ text, sticky: false })).pipe(Desk.asAdmin(admin));

layer(World.layer, { buildPerTest: true })("What the staff are told", (test) => {
  test.effect("says where somebody was named, and what of it is new", () =>
    Effect.gen(function* () {
      yield* World.setRules({ projects: true });
      const ada = yield* Desk.addAdmin("Ada");
      const grace = yield* Desk.addAdmin("Grace");
      const customer = yield* World.addCustomer("Kim Lee");
      const department = yield* Desk.addDepartment("Technical");
      const ticket = yield* Desk.open(customer.id, department);
      yield* Desk.answer(ada, ticket.id, { message: "@Grace, is this the **mail server**?", internal: true });
      yield* noted(ada, customer.id, "@Grace knows her well.");
      const member = { id: ada, permissions: ["all"] } as const;
      const project = yield* operation(Projects.create({ ...blank, title: "Relaunch" }, member)).pipe(
        Desk.asAdmin(ada),
      );
      yield* operation(Projects.post(project, { message: "Ready, @Grace?", toCustomer: false }, [], member)).pipe(
        Desk.asAdmin(ada),
      );

      // The latest comes first, and nobody is named by themselves.
      assert.deepStrictEqual(yield* placesOf(grace), ["Project", "Customer", "Ticket"]);
      assert.isEmpty(yield* placesOf(ada));
      const [inProject, inNote, inTicket] = yield* mentionsOf(grace);
      assert(inProject !== undefined && inNote !== undefined && inTicket !== undefined);
      World.isWith(inTicket, { author: "Ada", text: "@Grace, is this the mail server?" });
      assert(inTicket.place._tag === "Ticket");
      World.isWith(inTicket.place, { id: ticket.id, subject: "No mail" });

      // It is theirs alone to say up to where they have read. What they have read stays for a while.
      const isNew = (admin: AdminId) =>
        Effect.map(
          mentionsOf(admin),
          Array.map(({ isUnread }) => isUnread),
        );
      yield* settle(ada, inProject.createdAt);
      assert.deepStrictEqual(yield* isNew(grace), [true, true, true]);
      yield* settle(grace, inNote.createdAt);
      assert.deepStrictEqual(yield* isNew(grace), [true, false, false]);
      yield* settle(grace, inTicket.createdAt);
      assert.deepStrictEqual(yield* isNew(grace), [true, false, false]);

      yield* World.setRules({ projects: false });
      assert.deepStrictEqual(yield* placesOf(grace), ["Customer", "Ticket"]);
    }),
  );

  test.effect("says what somebody was given to look after, with the note for them", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const grace = yield* Desk.addAdmin("Grace", [], { notices: { assigned: "now" } });
      const { id } = yield* World.addCustomer("Kim Lee");
      const department = yield* Desk.addDepartment("Technical");
      const [handed, filed, answered] = [
        yield* Desk.open(id, department),
        yield* Desk.open(id, department),
        yield* Desk.open(id, department),
      ];
      yield* operation(
        Filing.handOver(handed.id, { departmentId: department, assigneeId: grace, note: "@Grace, **256 MB** please." }),
      ).pipe(Desk.asAdmin(ada));
      yield* operation(Filing.edit(filed.id, { assigneeId: grace })).pipe(Desk.asAdmin(ada));
      yield* Desk.answer(ada, answered.id, {
        message: "We look into it.",
        assigneeId: grace,
        note: "It is the quota.",
      });

      // The note is told once, although it names her, and nobody hears of what they have done themselves.
      assert.deepStrictEqual(yield* givenTo(grace), [
        ["Ticket", "Ada", "It is the quota.", true],
        ["Ticket", "Ada", "", true],
        ["Ticket", "Ada", "@Grace, 256 MB please.", true],
      ]);
      assert.isEmpty(yield* placesOf(grace));
      assert.isEmpty(yield* givenTo(ada));
      yield* operation(Filing.edit(filed.id, { assigneeId: ada })).pipe(Desk.asAdmin(ada));
      assert.isEmpty(yield* givenTo(ada));

      // Whoever watches it as well is told of that once.
      yield* operation(Filing.edit(filed.id, { assigneeId: null })).pipe(Desk.asAdmin(ada));
      yield* operation(
        Writer.use((writer) => writer.insert(tables.ticketWatchers).values({ ticketId: filed.id, adminId: grace })),
      );
      yield* operation(Filing.edit(filed.id, { assigneeId: grace })).pipe(Desk.asAdmin(ada));
      assert.lengthOf(yield* givenTo(grace), 4);
      assert.isEmpty(yield* newsOf(grace));

      // Whoever wants no mails about such work has one all the same if the note names them.
      const bea = yield* Desk.addAdmin("Bea");
      const note = "Can you do that, @Bea?";
      const hand = operation(Filing.handOver(filed.id, { departmentId: department, assigneeId: bea, note }));
      assert.sameMembers(yield* Desk.telling(hand.pipe(Desk.asAdmin(ada))), [
        "StaffAssignment to Colleague",
        "StaffMention to Person",
        "StaffTicketNews to Person",
        "StaffTicketNews to Person",
      ]);
      assert.lengthOf(yield* givenTo(bea), 1);
    }),
  );

  test.effect("says it of all other work, as long as they may see it", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const role = yield* addRole("Sales", ["orders"]);
      const grace = yield* Desk.addAdmin("Grace", [], { roleId: role });
      const { id } = yield* World.addCustomer("Kim Lee");
      const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { order } = yield* World.order(id, { products: [World.cartProduct(plan)] });
      yield* operation(
        Todos.add({ title: "Call Kim", text: "", dueOn: null, assigneeId: grace, about: null, steps: [] }),
      ).pipe(Desk.asAdmin(ada));
      yield* Workbench.assign({ entries: [{ kind: "Order", id: order.id }], assigneeId: grace }).pipe(
        Desk.asAdmin(ada),
      );
      assert.deepStrictEqual(yield* givenTo(grace), [
        ["Order", "Ada", "", true],
        ["TodoAdded", "Ada", "", true],
      ]);
      yield* operation(Staff.editRole(role, { name: "Sales", permissions: ["support"], leavesOut: [] }));
      assert.deepStrictEqual(yield* givenTo(grace), [["TodoAdded", "Ada", "", true]]);
    }),
  );

  test.effect("says nothing of where somebody was named and may not look any more", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const [technical, billing] = [yield* Desk.addDepartment("Technical"), yield* Desk.addDepartment("Billing")];
      const role = yield* addRole("Support", ["support", "customers"]);
      const grace = yield* Desk.addAdmin("Grace", [technical], { roleId: role });
      const { id } = yield* World.addCustomer("Kim Lee");
      const ticket = yield* Desk.open(id, technical);
      yield* Desk.answer(ada, ticket.id, { message: "@Grace?", internal: true });
      yield* noted(ada, id, "Ask @Grace.");
      assert.deepStrictEqual(yield* placesOf(grace), ["Customer", "Ticket"]);

      yield* operation(Staff.editRole(role, { name: "Support", permissions: ["support"], leavesOut: [] }));
      assert.deepStrictEqual(yield* placesOf(grace), ["Ticket"]);
      yield* operation(Writer.use((writer) => writer.update(tables.tickets).set({ departmentId: billing })));
      assert.isEmpty(yield* placesOf(grace));
      yield* operation(Staff.editRole(role, { name: "Support", permissions: ["billing"], leavesOut: [] }));
      assert.isEmpty(yield* placesOf(grace));
    }),
  );

  test.effect("forgets who was named once a note does not name them any more", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const [grace, alan] = [yield* Desk.addAdmin("Grace"), yield* Desk.addAdmin("Alan")];
      const { id } = yield* World.addCustomer();
      const noteId = yield* noted(ada, id, "@Grace, please call.");
      const rewrite = (text: string) =>
        World.onAccount(id, CustomerNotes.edit(noteId, { text, sticky: false })).pipe(Desk.asAdmin(ada));
      yield* rewrite("@Alan, please call.");
      assert.isEmpty(yield* placesOf(grace));
      assert.deepStrictEqual(yield* placesOf(alan), ["Customer"]);
      yield* rewrite("Was called.");
      assert.isEmpty(yield* placesOf(alan));
      yield* rewrite("@Alan, please call again.");
      yield* World.onAccount(id, CustomerNotes.remove(noteId)).pipe(Desk.asAdmin(ada));
      assert.isEmpty(yield* placesOf(alan));
    }),
  );

  test.effect("says what others do to a record that somebody watches, once, and from then on", () =>
    Effect.gen(function* () {
      const [ada, grace] = [yield* Desk.addAdmin("Ada"), yield* Desk.addAdmin("Grace")];
      const { id: customerId } = yield* World.addCustomer("Kim Lee");
      const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 500 } }));
      const about = Watchable.cases.Service.make({ id: service.id });
      const edited = (by: AdminId) =>
        World.onAccount(
          customerId,
          Effect.flatMap(reference(service), (named) => auditAccount({ _tag: "ServiceEdited", ...named })),
        ).pipe(Desk.asAdmin(by));

      yield* edited(ada);
      assert.strictEqual(yield* watch(grace, about, true), "done");
      assert.strictEqual(yield* watch(grace, about, true), "done");
      // What was done before is no news, nor is what somebody has done themselves.
      assert.isEmpty(yield* newsOf(grace));
      yield* edited(grace);
      assert.isEmpty(yield* newsOf(grace));
      yield* edited(ada);
      assert.deepStrictEqual(yield* newsOf(grace), [["Service", "Ada"]]);
      assert.isEmpty(yield* newsOf(ada));

      // Whoever watches the customer is told of all that they have, and of nothing twice.
      yield* watch(grace, Watchable.cases.Customer.make({ id: customerId }), true);
      yield* watch(ada, Watchable.cases.Customer.make({ id: customerId }), true);
      yield* edited(ada);
      yield* edited(grace);
      assert.deepStrictEqual(yield* newsOf(grace), [
        ["Service", "Ada"],
        ["Service", "Ada"],
      ]);
      assert.deepStrictEqual(yield* newsOf(ada), [["Customer", "Grace"]]);

      assert.strictEqual(yield* watch(grace, about, false), "done");
      assert.lengthOf(yield* inquiry(Notices.watched).pipe(Desk.asAdmin(grace)), 1);
      assert.deepStrictEqual(yield* newsOf(grace), [["Customer", "Ada"]]);
    }),
  );

  test.effect("lets nobody watch what they may not see, and says nothing of it once they may not any more", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const role = yield* addRole("Sales", ["customers"]);
      const grace = yield* Desk.addAdmin("Grace", [], { roleId: role });
      const { id } = yield* World.addCustomer("Kim Lee");
      const service = yield* World.running(id, yield* World.addProduct({ prices: { monthly: 500 } }));
      assert.strictEqual(yield* watch(grace, Watchable.cases.Service.make({ id: service.id }), true), "NotFound");
      assert.strictEqual(yield* watch(grace, Watchable.cases.Customer.make({ id }), true), "done");
      yield* World.onAccount(
        id,
        Effect.flatMap(reference(service), (named) => auditAccount({ _tag: "ServiceEdited", ...named })),
      ).pipe(Desk.asAdmin(ada));
      // It is about something of a customer whom they see, and still nothing that they may know of.
      assert.isEmpty(yield* told(grace));
      yield* noted(ada, id, "Called.");
      assert.lengthOf(yield* told(grace), 1);
      yield* operation(Staff.editRole(role, { name: "Sales", permissions: ["services"], leavesOut: [] }));
      assert.isEmpty(yield* told(grace));
    }),
  );

  test.effect("goes on with the account that remains when two are merged", () =>
    Effect.gen(function* () {
      const [ada, grace] = [yield* Desk.addAdmin("Ada"), yield* Desk.addAdmin("Grace")];
      const [merged, remaining] = [yield* World.addCustomer("Kim Lee"), yield* World.addCustomer("Kim L.")];
      for (const [who, id] of [
        [grace, merged.id],
        [ada, merged.id],
        [ada, remaining.id],
      ] as const) {
        yield* operation(Notices.watch(Watchable.cases.Customer.make({ id }), true)).pipe(Desk.asAdmin(who));
      }
      yield* operation(Merging.merge(merged.id, remaining.id));
      for (const who of [ada, grace]) {
        assert.deepStrictEqual(yield* inquiry(Notices.watched).pipe(Desk.asAdmin(who)), [
          { _tag: "Customer", id: remaining.id },
        ]);
      }
    }),
  );

  test.effect("says how the daily work went, and that a release is out, to those whom it concerns", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const grace = yield* Desk.addAdmin("Grace", [], { roleId: yield* addRole("Logs", ["logs"]) });
      // The clock of the test is far behind that of the database.
      yield* operation(
        Writer.use((writer) => writer.update(tables.admins).set({ readUntil: DateTime.makeUnsafe(World.begin) })),
      );
      yield* World.dailyWork;
      const release = { tag: "v99.0.0", version: { major: 99, minor: 0, patch: 0 }, publishedAt: yield* DateTime.now };
      const systemOf = (id: AdminId) =>
        inquiry(Notices.all).pipe(
          Desk.asAdmin(id),
          Effect.provideService(Releases, { newest: Effect.succeedSome(release), askedAt: Effect.succeed(null) }),
          Effect.map(Array.map(({ _tag, isUnread }) => [_tag, isUnread] as const)),
        );
      assert.deepStrictEqual(yield* systemOf(grace), [["DailyWork", true]]);
      assert.sameDeepMembers(
        [...(yield* systemOf(ada))],
        [
          ["Release", true],
          ["DailyWork", true],
        ],
      );
      // What is older than two weeks goes once it was read.
      yield* settle(ada, yield* DateTime.now, "99.0.0");
      assert.deepStrictEqual(yield* systemOf(ada), [["Release", false]]);
    }),
  );
});

/** Until when more was promised of the issues that somebody looks after, of those where that time has come. */
const dueFor = (who: AdminId) =>
  Effect.map(
    told(who),
    Array.flatMap((notice) => (notice._tag === "UpdateDue" ? [notice.createdAt] : [])),
  );

layer(World.layer, { buildPerTest: true })("Whoever looks after a network issue", (test) => {
  test.effect("is told when more was promised by then, until somebody tells more", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bob = yield* Desk.addAdmin("Bob");
      const startsAt = yield* DateTime.now;
      const [first, second] = [DateTime.add(startsAt, { hours: 1 }), DateTime.add(startsAt, { hours: 2 })];
      const id = yield* operation(
        Network.addIssue({
          title: { en: "Outage" },
          kind: "outage",
          serverId: null,
          parts: [],
          priority: "high",
          startsAt,
          assigneeId: null,
          update: null,
        }),
      );
      const tell = (who: AdminId, status: IssueStatus, nextAt: DateTime.Utc | null) =>
        operation(
          Network.tell(id, { status, body: { en: "We work on it." }, endsAt: null, nextAt, isMailed: false }),
        ).pipe(Desk.asAdmin(who));
      const record = inquiry(Network.issueRecord(id)).pipe(Desk.asAdmin(ada));
      World.isWith(yield* record, { assignee: null });

      // Whoever tells of it first looks after it from then on, whoever tells more later.
      yield* tell(ada, "investigating", first);
      assert.isEmpty(yield* dueFor(ada));
      yield* TestClock.adjust("61 minutes");
      assert.deepStrictEqual(yield* dueFor(ada), [first]);
      assert.isEmpty(yield* dueFor(bob));
      yield* tell(bob, "identified", second);
      World.isWith(yield* record, { assignee: "Ada" });
      assert.isEmpty(yield* dueFor(ada));
      yield* TestClock.adjust("60 minutes");
      assert.deepStrictEqual(yield* dueFor(ada), [second]);
      yield* tell(bob, "resolved", null);
      assert.isEmpty(yield* dueFor(ada));
    }),
  );

  test.effect("is somebody who may tell of it, and nobody any more once they leave", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const clerk = yield* Desk.addClerk("Clara", ["content"]);
      const issue = {
        title: { en: "Outage" },
        kind: "outage",
        serverId: null,
        parts: [],
        priority: "high",
        startsAt: yield* DateTime.now,
      } as const;
      World.isWith(yield* Effect.flip(operation(Network.addIssue({ ...issue, assigneeId: clerk, update: null }))), {
        rule: "not_for_assignee",
      });
      const id = yield* operation(Network.addIssue({ ...issue, assigneeId: ada, update: null }));
      World.isWith(yield* Effect.flip(operation(Network.editIssue(id, { ...issue, assigneeId: clerk }))), {
        rule: "not_for_assignee",
      });
      const record = inquiry(Network.issueRecord(id)).pipe(Desk.asAdmin(ada));
      World.isWith(yield* record, { assignee: "Ada", assigneeId: ada });
      yield* operation(Network.letGo(ada));
      World.isWith(yield* record, { assignee: null, assigneeId: null });
    }),
  );
});
