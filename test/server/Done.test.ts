/** What the staff have done on a day, and what of it can be taken back. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Stream, Struct } from "effect";

import * as Client from "#client/Client";
import { CalendarDate } from "#domain/CalendarDate";
import type { AdminId } from "#domain/Ids";
import type { ProjectInput } from "#domain/Projects";
import type { DoneFilter } from "#domain/Workbench";
import * as Acceptance from "#server/Acceptance";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Done from "#server/Done";
import * as Notes from "#server/Notes";
import { auditPerson, inquiry, operation, withAccount } from "#server/Operation";
import * as Projects from "#server/Projects";
import * as Todos from "#server/Todos";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import { blank } from "../support/projects.ts";
import * as World from "../support/world.ts";

/** The log is on the clock of the database, and what is done today on that of the test. */
const settle = Effect.gen(function* () {
  const createdAt = yield* DateTime.now;
  yield* operation(Writer.use((writer) => writer.update(tables.activities).set({ createdAt })));
});

const todo = { title: "Tea", text: "", dueOn: null, assigneeId: null, about: null, steps: [] } as const;

/** What stands there now, the latest first, with whether it can be taken back. */
const undoable = (id: AdminId) =>
  Effect.gen(function* () {
    yield* settle;
    const { entries } = yield* inquiry(Done.list({}));
    return Array.map(entries, ({ activity, canUndo }) => [activity._tag, canUndo] as const);
  }).pipe(Desk.asAdmin(id));

/** Takes back the latest of what was done so. */
const undoLast = (id: AdminId, event: Parameters<typeof Done.list>[0]["event"] & string) =>
  Effect.gen(function* () {
    yield* settle;
    const { entries } = yield* inquiry(Done.list({ event }));
    const last = yield* Effect.fromOption(Array.head(entries));
    yield* operation(Done.undo(last.id));
  }).pipe(Desk.asAdmin(id));

layer(World.layer, { buildPerTest: true })("What was done", (test) => {
  test.effect("leaves behind what was done today, of what everybody may see", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const clerk = yield* Desk.addClerk("Clara", ["orders"]);
      const { id: customerId } = yield* World.addCustomer();
      const { order } = yield* World.order(customerId, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      });
      yield* operation(withAccount(customerId)(Acceptance.accept(order.id))).pipe(Desk.asAdmin(ada));
      yield* operation(Todos.add(todo)).pipe(Desk.asAdmin(ada));
      // That somebody was there is no work of theirs.
      yield* operation(auditPerson({ _tag: "Admin", id: ada }, { _tag: "PersonConfirmed" })).pipe(Desk.asAdmin(ada));
      yield* settle;
      const doneFor = (id: AdminId) =>
        inquiry(Done.list({ adminId: ada })).pipe(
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
        yield* settle;
        const aboutWhat = (id: AdminId) =>
          inquiry(Done.list({ adminId: ada })).pipe(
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
        const { entries } = yield* inquiry(Done.list({ adminId: ada })).pipe(Desk.asAdmin(ada));
        assert.strictEqual(entries[0]?.activity._tag, "ProjectDeleted");
        assert.deepStrictEqual(yield* aboutWhat(clara), hers);
      }),
  );

  test.effect("is counted by how it was done, and narrowed down to one way", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const did = <A, E, R>(effect: Effect.Effect<A, E, R>) => operation(effect).pipe(Desk.asAdmin(ada));
      const first = yield* did(Todos.add(todo));
      yield* did(Todos.add({ ...todo, title: "Coffee" }));
      yield* did(Todos.settle({ isDone: true, todos: [first] }));
      yield* settle;
      const all = yield* inquiry(Done.list({})).pipe(Desk.asAdmin(ada));
      const events = [
        { event: "TodoAdded", count: 2 },
        { event: "TodoDone", count: 1 },
      ];
      assert.deepStrictEqual(all.events, events);
      assert.strictEqual(yield* inquiry(Done.count).pipe(Desk.asAdmin(ada)), 3);
      const added = yield* inquiry(Done.list({ event: "TodoAdded" })).pipe(Desk.asAdmin(ada));
      assert.lengthOf(added.entries, 2);
      // The others are still offered.
      assert.deepStrictEqual(added.events, events);
    }),
  );

  test.effect("comes in parts, each of which counts the whole day", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const did = <A, E, R>(effect: Effect.Effect<A, E, R>) => operation(effect).pipe(Desk.asAdmin(ada));
      const first = yield* did(Todos.add(todo));
      yield* did(Todos.add({ ...todo, title: "Coffee" }));
      yield* did(Todos.settle({ isDone: true, todos: [first] }));
      yield* settle;
      const parts = Stream.paginate({}, (from: Pick<DoneFilter, "before">) =>
        Effect.map(inquiry(Done.list({ limit: 1, ...from })), (part) => {
          assert.deepStrictEqual(Array.map(part.events, Struct.get("count")), [2, 1]);
          return Client.part(part);
        }),
      );
      const found = yield* Stream.runCollect(parts).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(
        Array.map(found, ({ activity }) => activity._tag),
        ["TodoDone", "TodoAdded", "TodoAdded"],
      );
    }),
  );

  test.effect("is taken back as long as nothing newer was done with the same", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const did = <A, E, R>(effect: Effect.Effect<A, E, R>) => operation(effect).pipe(Desk.asAdmin(ada));
      const id = yield* did(Todos.add({ ...todo, steps: [{ title: "Water", assigneeId: null }] }));
      const seen = inquiry(Todos.view(id)).pipe(Desk.asAdmin(ada));
      const [step] = (yield* seen).steps;
      assert(step !== undefined);
      yield* did(Todos.settleStep(id, step.id, true));
      yield* did(Todos.settle({ isDone: true, todos: [id] }));
      assert.deepStrictEqual(yield* undoable(ada), [
        ["TodoDone", true],
        ["TodoStepDone", true],
        ["TodoAdded", false],
      ]);
      yield* undoLast(ada, "TodoDone");
      yield* undoLast(ada, "TodoStepDone");
      World.isWith(yield* seen, { doneAt: null, steps: [{ ...step, doneAt: null }] });
      // It was taken back already.
      assert.deepStrictEqual(yield* undoable(ada), [
        ["TodoStepReopened", false],
        ["TodoReopened", false],
        ["TodoDone", false],
        ["TodoStepDone", false],
        ["TodoAdded", false],
      ]);
      assert.strictEqual(yield* Desk.answerOf(undoLast(ada, "TodoDone")), "undo_overtaken");
    }),
  );

  test.effect("goes back to whoever does the rest, if it was a step of a to-do", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bo = yield* Desk.addAdmin("Bo");
      const did = <A, E, R>(doing: Effect.Effect<A, E, R>) =>
        settle.pipe(Effect.andThen(operation(doing)), Desk.asAdmin(ada));
      const id = yield* did(Todos.add({ ...todo, steps: [{ title: "Water", assigneeId: null }] }));
      const seen = inquiry(Todos.view(id)).pipe(Desk.asAdmin(ada));
      const holders = Effect.map(seen, ({ steps }) => Array.map(steps, ({ assignee }) => assignee?.name ?? null));
      const steps = Array.map((yield* seen).steps, (step) => ({ id: step.id, title: step.title, assigneeId: bo }));
      yield* did(Todos.change(id, { ...todo, steps }));
      assert.deepStrictEqual(yield* holders, ["Bo"]);
      yield* undoLast(ada, "TodoStepHanded");
      assert.deepStrictEqual(yield* holders, [null]);
      assert.deepStrictEqual(yield* undoable(ada), [
        ["TodoStepHanded", true],
        ["TodoStepHanded", false],
        ["TodoEdited", false],
        ["TodoAdded", false],
      ]);
    }),
  );

  test.effect("goes back to whoever had it before", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const [bo, grace] = [yield* Desk.addAdmin("Bo"), yield* Desk.addAdmin("Grace")];
      const { id: customerId } = yield* World.addCustomer();
      const { order } = yield* World.order(customerId, {
        products: [World.cartProduct(yield* World.addProduct({ prices: { monthly: 1000 } }))],
      });
      const ticket = yield* Desk.open(customerId, yield* Desk.addDepartment("Help"));
      const todoId = yield* operation(Todos.add(todo)).pipe(Desk.asAdmin(ada));
      const entries = [
        { kind: "Order", id: order.id },
        { kind: "Ticket", id: ticket.id },
        { kind: "Todo", id: todoId },
      ] as const;
      const giveTo = (assigneeId: AdminId) => Workbench.assign({ entries, assigneeId }).pipe(Desk.asAdmin(ada));
      yield* giveTo(bo);
      yield* giveTo(grace);
      const holders = inquiry(Workbench.list({})).pipe(
        Desk.asAdmin(ada),
        Effect.map(({ entries: all }) =>
          Array.dedupe(
            Array.flatMap(all, ({ assignee, id }) =>
              Array.some(entries, (one) => one.id === id) ? [assignee?.name ?? null] : [],
            ),
          ),
        ),
      );
      assert.deepStrictEqual(yield* holders, ["Grace"]);
      const undoing = Effect.map(
        undoable(ada),
        Array.map(([, canUndo]) => canUndo),
      );
      assert.deepStrictEqual(yield* undoing, [true, true, true, false, false, false, false]);
      // Whoever may not change orders leaves this one with whom it is.
      const clara = yield* Desk.addClerk("Clara", ["orders", "logs"]);
      assert.strictEqual(yield* Desk.answerOf(undoLast(clara, "WorkAssigned")), "another error");
      yield* undoLast(ada, "WorkAssigned");
      yield* undoLast(ada, "TicketEdited");
      yield* undoLast(ada, "TodoHanded");
      assert.deepStrictEqual(yield* holders, ["Bo"]);
    }),
  );

  test.effect("says again what a note has said, for whoever may write in it", () =>
    Effect.gen(function* () {
      const ada = yield* Desk.addAdmin("Ada");
      const bo = yield* Desk.addClerk("Bo", ["orders"]);
      const note = {
        title: "Holidays",
        text: "Ada is away.",
        about: null,
        days: null,
        pinned: false,
        reader: { _tag: "Everyone" },
        readersChange: false,
      } as const;
      const id = yield* operation(Notes.add(note)).pipe(Desk.asAdmin(ada));
      yield* operation(Notes.write(id, { title: "Holidays", text: "Bo is away." })).pipe(Desk.asAdmin(ada));
      yield* operation(Notes.pin(id, true)).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(yield* undoable(ada), [
        ["RecordSaved", false],
        ["RecordSaved", true],
        ["RecordSaved", false],
      ]);
      yield* settle;
      const { entries } = yield* inquiry(Done.list({})).pipe(Desk.asAdmin(ada));
      const [, reworded] = entries;
      assert(reworded !== undefined);
      const undo = operation(Done.undo(reworded.id));
      assert.strictEqual(yield* Desk.answerOf(undo.pipe(Desk.asAdmin(bo))), "NotFound");
      yield* undo.pipe(Desk.asAdmin(ada));
      World.isWith(yield* inquiry(Notes.view(id)).pipe(Desk.asAdmin(ada)), { text: "Ada is away.", pinned: true });
    }),
  );
});
