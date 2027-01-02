/** What staff begin to write in tickets, who is there with them, and what they say when they open one themselves. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { above, blankDraft, type DraftInput, type DraftState } from "#domain/Drafts";
import { type AdminId, type DepartmentId, DraftId, type TicketId } from "#domain/Ids";
import { Email, Tag } from "#domain/Text";
import * as Drafts from "#server/Drafts";
import * as Filing from "#server/Filing";
import { inquiry, operation, withAccount } from "#server/Operation";
import * as ReadyTexts from "#server/ReadyTexts";
import * as Staff from "#server/Staff";
import * as Support from "#server/Support";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

/** The draft that is written in one of the windows. */
const inWindow = (window: number) => DraftId.make(`0198f000-0000-7000-8000-00000000000${window}`);

/** What somebody saves in one of their windows. */
const save = (
  who: AdminId,
  id: TicketId,
  draft: Partial<DraftInput>,
  {
    number = 1,
    takesIn = [],
    window = 1,
  }: { readonly window?: number; readonly number?: number; readonly takesIn?: ReadonlyArray<DraftState> } = {},
) => operation(Drafts.save(id, inWindow(window), { ...blankDraft, ...draft, number, takesIn })).pipe(Desk.asAdmin(who));
const draftsFor = (who: AdminId, id: TicketId) => inquiry(Drafts.view(id)).pipe(Desk.asAdmin(who));
/** The texts that somebody finds when they open a ticket. */
const textsOf = (who: AdminId, id: TicketId) =>
  Effect.map(draftsFor(who, id), ({ own }) => Array.map(own, Struct.get("message")));
const arrive = (who: AdminId, id: TicketId) => operation(Drafts.arrive(id)).pipe(Desk.asAdmin(who));

const isNewFor = (who: AdminId) =>
  inquiry(Support.staffList({})).pipe(
    Desk.asAdmin(who),
    Effect.map(({ entries }) => Array.map(entries, Struct.get("isNew"))),
  );

/** How many of the messages in the queue are of a kind. */
const countOf = (told: ReadonlyArray<string>, kind: string) =>
  Array.length(Array.filter(told, String.startsWith(kind)));

const input = (departmentId: DepartmentId) => ({ ...Desk.question, departmentId, message: "The site is slow." });

/** A ticket of a customer, and two who can answer it. */
const asked = Effect.gen(function* () {
  const ada = yield* Desk.addAdmin("Ada");
  const bo = yield* Desk.addAdmin("Bo");
  const { id: customerId } = yield* World.addCustomer();
  const departmentId = yield* Desk.addDepartment("Desk");
  const ticket = yield* Desk.open(customerId, departmentId);
  return { ada, bo, customerId, departmentId, ticket };
});

layer(World.layer, { buildPerTest: true })("What staff write", (test) => {
  test.effect("is kept until its window says that it was sent, for each of them", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "Dear Ma" });
      yield* save(ada, ticket.id, { message: "Dear Mary," }, { number: 2 });
      yield* save(bo, ticket.id, { message: "Is it the disk?", internal: true });
      const { others, own } = yield* draftsFor(ada, ticket.id);
      assert.lengthOf(own, 1);
      World.isWith(own[0], { message: "Dear Mary,", internal: false });
      assert.lengthOf(others, 1);
      World.isWith(others[0], { id: bo, name: "Bo", message: "Is it the disk?", internal: true });

      yield* Desk.answer(ada, ticket.id, { message: "Dear Mary, it works." });
      yield* save(ada, ticket.id, {}, { number: 3 });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), []);
      yield* save(bo, ticket.id, { message: " " }, { number: 2 });
      assert.deepStrictEqual(yield* textsOf(bo, ticket.id), []);
      assert.deepStrictEqual((yield* draftsFor(ada, ticket.id)).others, []);
      // Whoever does not see a ticket has nothing there.
      const outsider = yield* Desk.addAdmin("Cy", [yield* Desk.addDepartment("Sales")]);
      assert.strictEqual(yield* Desk.answerOf(save(outsider, ticket.id, { message: "Hello" })), "NotFound");
      assert.strictEqual(yield* Desk.answerOf(draftsFor(outsider, ticket.id)), "NotFound");
    }),
  );

  test.effect("is the last that was written, in whatever order it arrives", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "Dear Mary, it works." }, { number: 3 });
      const kept = yield* save(ada, ticket.id, { message: "Dear Ma" }, { number: 2 });
      World.isWith(kept ?? {}, { message: "Dear Mary, it works.", number: 3 });
      // They have thrown it away, and what was still on its way then does not bring it back.
      yield* save(ada, ticket.id, {}, { number: 5 });
      assert.isNull(yield* save(ada, ticket.id, { message: "Dear Mary, it works. We" }, { number: 4 }));
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), []);
    }),
  );

  test.effect("is gone with the answer that it has become, but for what was written since", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "It wor" });
      yield* save(bo, ticket.id, { message: "Of Bo" }, { window: 2 });
      const takesIn = [
        { id: inWindow(1), number: 3 },
        { id: inWindow(2), number: 3 },
      ];
      yield* operation(Drafts.answer(ticket.id, { message: "It works", internal: true, takesIn }, [])).pipe(
        Desk.asAdmin(ada),
      );
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), []);
      assert.isNull(yield* save(ada, ticket.id, { message: "It works" }, { number: 3 }));
      yield* save(ada, ticket.id, { message: "It works again" }, { number: 4 });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["It works again"]);
      // Nobody else's draft goes with it, whatever it says.
      assert.deepStrictEqual(yield* textsOf(bo, ticket.id), ["Of Bo"]);
    }),
  );

  test.effect("never takes the place of what the same person writes in another window", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "At the desk" });
      yield* TestClock.adjust("1 minute");
      yield* save(ada, ticket.id, { message: "On the train" }, { window: 2 });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["At the desk", "On the train"]);
      const { others } = yield* draftsFor(bo, ticket.id);
      assert.lengthOf(others, 1);
      World.isWith(others[0], { name: "Ada", message: "At the desk\n\nOn the train" });
      // An answer that was given in one of them leaves what was begun in the other.
      yield* Desk.answer(ada, ticket.id, { message: "At the desk" });
      yield* save(ada, ticket.id, {}, { number: 2 });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["On the train"]);
    }),
  );

  test.effect("is gone on with in the next window, unless it is gone on with in its own", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      const first = { id: inWindow(1), number: 1 };
      yield* save(ada, ticket.id, { message: "Dear Mary," });
      yield* save(ada, ticket.id, { message: "Dear Mary, it" }, { window: 2, takesIn: [first] });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["Dear Mary, it"]);
      // What was on its way from the first one is a part of the second one already, and what is written there now is not.
      yield* save(ada, ticket.id, { message: "Dear Mary," });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["Dear Mary, it"]);
      yield* save(ada, ticket.id, { message: "Dear Mary, no" }, { number: 2 });
      yield* save(ada, ticket.id, { message: "Dear Mary, it works" }, { window: 2, number: 2, takesIn: [first] });
      assert.sameMembers(yield* textsOf(ada, ticket.id), ["Dear Mary, it works", "Dear Mary, no"]);
      // It can be taken in before it is there.
      const later = { id: inWindow(3), number: 4 };
      yield* save(ada, ticket.id, { message: "All" }, { window: 2, number: 3, takesIn: [first, later] });
      yield* save(ada, ticket.id, { message: "Late" }, { window: 3, number: 4 });
      assert.sameMembers(yield* textsOf(ada, ticket.id), ["All", "Dear Mary, no"]);
    }),
  );

  test.effect("belongs to whoever writes it, also if somebody else gives theirs the same name", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "Of Ada" });
      const state = { id: inWindow(1), number: 9 };
      yield* save(bo, ticket.id, { message: "Of Bo" }, { window: 2, takesIn: [state] });
      yield* save(bo, ticket.id, { message: "Of Bo, too" }, { number: 10 });
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["Of Ada"]);
    }),
  );

  test.effect("can be gone on with by a colleague, and never makes an answer of a note", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      yield* save(ada, ticket.id, { message: "He owes us money.", internal: true });
      yield* save(bo, ticket.id, { message: "Dear Mary,", note: "Call her." });
      yield* TestClock.adjust("1 minute");
      const taken = yield* operation(Drafts.take(ticket.id, ada)).pipe(Desk.asAdmin(bo));
      World.isWith(taken, { message: "He owes us money.", internal: true });
      const { others, own } = yield* draftsFor(bo, ticket.id);
      assert.deepStrictEqual(others, []);
      assert.deepStrictEqual(Array.map(own, Struct.get("message")), ["Dear Mary,", "He owes us money."]);
      assert.deepStrictEqual(Array.reduce(own, blankDraft, above), {
        message: "Dear Mary,\n\nHe owes us money.",
        internal: true,
        note: "Call her.",
      });
      assert.strictEqual(
        yield* Desk.answerOf(operation(Drafts.take(ticket.id, ada)).pipe(Desk.asAdmin(bo))),
        "NotFound",
      );
    }),
  );

  test.effect(
    "moves along when tickets are merged, and back when they are separated, with what was written since",
    () =>
      Effect.gen(function* () {
        const { ada, bo, customerId, departmentId, ticket } = yield* asked;
        yield* TestClock.adjust("1 minute");
        const other = yield* Desk.open(customerId, departmentId);
        yield* save(ada, other.id, { message: "Of the second" });
        yield* save(bo, ticket.id, { message: "Of the first" });
        yield* TestClock.adjust("1 minute");
        yield* save(bo, other.id, { message: "Of the second" }, { window: 2 });
        const id = yield* operation(Filing.merge({ tickets: [ticket.id, other.id] })).pipe(Desk.asAdmin(ada));
        assert.strictEqual(id, ticket.id);
        assert.deepStrictEqual(yield* textsOf(ada, id), ["Of the second"]);
        assert.deepStrictEqual(yield* textsOf(bo, id), ["Of the first", "Of the second"]);
        // Whoever still has the page of the one that is no more goes on with the same draft.
        yield* save(bo, other.id, { message: "Of both" }, { window: 2, number: 2 });
        assert.deepStrictEqual(yield* textsOf(bo, id), ["Of the first", "Of both"]);
        // This was begun on that page since then, and it goes on there.
        yield* save(ada, other.id, { message: "Since" }, { window: 3 });
        assert.deepStrictEqual(yield* textsOf(ada, id), ["Of the second", "Since"]);

        yield* Filing.separateSome({ tickets: [other.id] }).pipe(Desk.asAdmin(ada));
        assert.deepStrictEqual(yield* textsOf(ada, other.id), ["Of the second"]);
        assert.deepStrictEqual(yield* textsOf(ada, id), ["Since"]);
        assert.deepStrictEqual(yield* textsOf(bo, other.id), ["Of both"]);
        assert.deepStrictEqual(yield* textsOf(bo, id), ["Of the first"]);
        yield* save(ada, other.id, { message: "Since then" }, { window: 3, number: 2 });
        yield* save(bo, other.id, { message: "Of the second again" }, { window: 2, number: 3 });
        assert.deepStrictEqual(yield* textsOf(ada, other.id), ["Of the second", "Since then"]);
        assert.deepStrictEqual(yield* textsOf(ada, id), []);
        assert.deepStrictEqual(yield* textsOf(bo, other.id), ["Of the second again"]);
      }),
  );

  test.effect("goes to the ticket that stays, from whoever still has the other one open", () =>
    Effect.gen(function* () {
      const { ada, bo, customerId, departmentId, ticket } = yield* asked;
      const { id: later } = yield* Desk.open(customerId, departmentId);
      yield* arrive(ada, later);
      yield* operation(Filing.merge({ tickets: [ticket.id, later] })).pipe(Desk.asAdmin(bo));
      yield* save(ada, later, { message: "Dear Mary," });
      assert.deepStrictEqual(yield* textsOf(ada, later), ["Dear Mary,"]);
      assert.deepStrictEqual(yield* textsOf(ada, ticket.id), ["Dear Mary,"]);
      yield* arrive(ada, later);
      assert.lengthOf(yield* arrive(bo, ticket.id), 1);
      // They have gone from the one that is no more, and not from the one that stays.
      yield* operation(Drafts.leave(later)).pipe(Desk.asAdmin(ada));
      assert.lengthOf(yield* arrive(bo, ticket.id), 1);
      yield* operation(Drafts.leave(ticket.id)).pipe(Desk.asAdmin(ada));
      assert.lengthOf(yield* arrive(bo, ticket.id), 0);
    }),
  );

  test.effect("can be an answer with a note, and says which canned replies it was made with", () =>
    Effect.gen(function* () {
      const { ada, customerId, departmentId, ticket } = yield* asked;
      const ready = yield* operation(
        Support.addCannedReply({ category: "", name: "Hello", message: { en: "Hello,", de: "Guten Tag," } }),
      ).pipe(Desk.asAdmin(ada));
      yield* Desk.answer(ada, ticket.id, { message: "Hello, all is well.", note: "It was the disk.", canned: [ready] });
      const { replies } = yield* Desk.staffView(ada, ticket.id);
      assert.deepStrictEqual(
        Array.map(replies, ({ internal, message }) => [internal, message]),
        [
          [false, Desk.question.message],
          [false, "Hello, all is well."],
          [true, "It was the disk."],
        ],
      );
      assert.lengthOf((yield* Desk.view(customerId, ticket.number)).replies, 2);
      yield* Desk.answer(ada, (yield* Desk.open(customerId, departmentId)).id, { canned: [ready] });
      const uses = Effect.map(inquiry(Support.cannedReplyList), Array.map(Struct.get("uses")));
      assert.deepStrictEqual(yield* uses, [2]);
      yield* TestClock.adjust("31 days");
      assert.deepStrictEqual(yield* uses, [0]);
    }),
  );

  test.effect("says of a canned reply how often it had to be changed, and who changed it last", () =>
    Effect.gen(function* () {
      const { ada, bo, customerId, departmentId } = yield* asked;
      const message = { en: "Hello {{name}},\n\nplease send us the receipt." };
      const ready = yield* operation(Support.addCannedReply({ category: "", name: "Receipt", message })).pipe(
        Desk.asAdmin(ada),
      );
      const list = inquiry(Support.cannedReplyList);
      const answer = (text: string) =>
        Effect.flatMap(Desk.open(customerId, departmentId), ({ id }) =>
          Desk.answer(ada, id, { message: text, canned: [ready] }),
        );
      const added = yield* DateTime.now;
      World.isWith((yield* list)[0] ?? {}, { uses: 0, rewrites: 0, changed: { at: added, by: "Ada" } });

      // Something may stand around it, and its lines may be wrapped in another way.
      const { id: other } = yield* Desk.open(customerId, departmentId);
      const facts = yield* inquiry(ReadyTexts.factsOf(other)).pipe(Desk.asAdmin(ada));
      yield* answer(`Hello ${facts.name},\nplease send us  the receipt.\n\nThank you!`);
      World.isWith((yield* list)[0] ?? {}, { uses: 1, rewrites: 0 });
      yield* answer(`Hello ${facts.name},\n\nplease send us the invoice.`);
      World.isWith((yield* list)[0] ?? {}, { uses: 2, rewrites: 1 });

      yield* TestClock.adjust("1 day");
      yield* operation(
        Support.editCannedReply(ready, { category: "Billing", name: "Receipt", message, files: [] }),
      ).pipe(Desk.asAdmin(bo));
      const changed = yield* DateTime.now;
      World.isWith((yield* list)[0] ?? {}, { category: "Billing", changed: { at: changed, by: "Bo" } });
    }),
  );

  test.effect("does not count as changed what had to be filled in by hand", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      const message = { en: "Yes, {{domain}} can have umlauts." };
      const ready = yield* operation(Support.addCannedReply({ category: "", name: "Umlauts", message })).pipe(
        Desk.asAdmin(ada),
      );
      yield* Desk.answer(ada, ticket.id, { message: "Yes, müller.example can have umlauts.", canned: [ready] });
      World.isWith((yield* inquiry(Support.cannedReplyList))[0] ?? {}, { uses: 1, rewrites: 0 });
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A ticket", (test) => {
  test.effect("tells who has it open and who writes there", () =>
    Effect.gen(function* () {
      const { ada, bo, ticket } = yield* asked;
      assert.deepStrictEqual(yield* arrive(ada, ticket.id), []);
      const begun = yield* DateTime.now;
      yield* TestClock.adjust("1 minute");
      assert.deepStrictEqual(yield* arrive(bo, ticket.id), [{ id: ada, name: "Ada", since: begun, writes: null }]);
      yield* arrive(ada, ticket.id);
      yield* save(ada, ticket.id, { message: "Is it" });
      const writing = yield* DateTime.now;
      yield* TestClock.adjust("90 seconds");
      yield* save(ada, ticket.id, { message: "Is it the disk?", internal: true }, { number: 2 });
      assert.deepStrictEqual(yield* arrive(bo, ticket.id), [
        { id: ada, name: "Ada", since: begun, writes: { internal: true, since: writing } },
      ]);
      const present = inquiry(Drafts.present);
      const namesFor = (who: AdminId) =>
        present.pipe(
          Desk.asAdmin(who),
          Effect.map(Array.map((each) => [each.ticketId, Array.map(each.present, Struct.get("name"))])),
        );
      assert.deepStrictEqual(yield* namesFor(bo), [[ticket.id, ["Ada"]]]);
      assert.deepStrictEqual(yield* namesFor(ada), [[ticket.id, ["Bo"]]]);
      const outsider = yield* Desk.addAdmin("Cy", [yield* Desk.addDepartment("Sales")]);
      assert.deepStrictEqual(yield* present.pipe(Desk.asAdmin(outsider)), []);

      // Whoever closes the page is gone at once, and others after a while.
      yield* operation(Drafts.leave(ticket.id)).pipe(Desk.asAdmin(bo));
      assert.deepStrictEqual(yield* present.pipe(Desk.asAdmin(ada)), []);
      yield* TestClock.adjust("121 seconds");
      assert.deepStrictEqual(yield* present.pipe(Desk.asAdmin(bo)), []);
    }),
  );

  test.effect("is new to each of the staff until they have had it open", () =>
    Effect.gen(function* () {
      const { ada, bo, customerId, ticket } = yield* asked;
      assert.deepStrictEqual(yield* isNewFor(ada), [true]);
      yield* arrive(ada, ticket.id);
      assert.deepStrictEqual(yield* isNewFor(ada), [false]);
      assert.deepStrictEqual(yield* isNewFor(bo), [true]);
      yield* TestClock.adjust("1 minute");
      yield* Desk.reply(customerId, ticket.number);
      assert.deepStrictEqual(yield* isNewFor(ada), [true]);
      yield* Desk.answer(ada, ticket.id);
      assert.deepStrictEqual(yield* isNewFor(ada), [false]);
      yield* Desk.answer(ada, ticket.id, { status: "closed" });
      assert.deepStrictEqual(yield* isNewFor(bo), [false]);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("Staff who open a ticket for a customer", (test) => {
  test.effect("say who takes care of it, who gets copies, and what only they know", () =>
    Effect.gen(function* () {
      const { ada, customerId, departmentId } = yield* asked;
      const bo = yield* Desk.addAdmin("Bea", [], { notices: { tickets: "now" } });
      const copy = Email.make("it@example.com");
      const said = {
        ...input(departmentId),
        assigneeId: bo,
        copies: [copy],
        tags: [Tag.make("speed")],
        note: "He was angry.",
      };
      const before = (yield* Desk.told).length;
      const { id, number } = yield* operation(withAccount(customerId)(Support.openFor(said, []))).pipe(
        Desk.asAdmin(ada),
      );
      const view = yield* Desk.staffView(ada, id);
      World.isWith(view, { source: "staff", copies: [copy], tags: ["speed"], assignee: { id: bo, name: "Bea" } });
      assert.deepStrictEqual(Array.map(view.replies, Struct.get("internal")), [false, true]);
      const told = Array.drop(yield* Desk.told, before);
      assert.strictEqual(countOf(told, "StaffAssignment"), 1);
      // One to the customer, and one to whom they get copies for.
      assert.strictEqual(countOf(told, "TicketReplied"), 2);
      assert.lengthOf((yield* Desk.view(customerId, number)).replies, 1);
    }),
  );

  test.effect("can keep a call for themselves, which waits for them and tells the customer nothing", () =>
    Effect.gen(function* () {
      const { ada, customerId, departmentId } = yield* asked;
      const said = { ...input(departmentId), source: "phone", internal: true } as const;
      const before = (yield* Desk.told).length;
      const { id } = yield* operation(withAccount(customerId)(Support.openFor(said, []))).pipe(Desk.asAdmin(ada));
      const { source, status } = yield* Desk.staffView(ada, id);
      assert.deepStrictEqual([source, status.id], ["phone", "open"]);
      assert.strictEqual(countOf(Array.drop(yield* Desk.told, before), "TicketReplied"), 0);
    }),
  );

  test.effect("give it to nobody who would not see it", () =>
    Effect.gen(function* () {
      const { ada, customerId, departmentId } = yield* asked;
      const roleId = yield* operation(Staff.addRole({ name: "Clerks", permissions: ["billing"], leavesOut: [] }));
      const clerk = yield* Desk.addAdmin("Clara", [], { roleId });
      const said = { ...input(departmentId), assigneeId: clerk };
      assert.strictEqual(
        yield* Desk.answerOf(operation(withAccount(customerId)(Support.openFor(said, []))).pipe(Desk.asAdmin(ada))),
        "not_for_assignee",
      );
    }),
  );
});
