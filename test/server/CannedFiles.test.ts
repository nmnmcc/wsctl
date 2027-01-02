/** Files that go along with every answer into which a canned reply is put. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Option, Stream, Struct } from "effect";
import { TestClock } from "effect/testing";

import { noAction, noTelling } from "#domain/Automation";
import { type AdminId, CannedFileId, type CannedReplyId, type TicketId } from "#domain/Ids";
import { maxAttachments, type StaffReplyInput } from "#domain/Support";
import { withFiles } from "#server/Attachments";
import * as Automation from "#server/Automation";
import * as Drafts from "#server/Drafts";
import { inquiry, operation } from "#server/Operation";
import * as ReadyTexts from "#server/ReadyTexts";
import * as Sendings from "#server/Sendings";
import * as Stores from "#server/stores/Stores";
import * as Support from "#server/Support";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const reply = { category: "", name: "Form", message: { en: "Please fill in the form." } };

const add = (admin: AdminId, files: ReadonlyArray<string>) =>
  withFiles(
    Array.map(files, (name) => Desk.upload(name, `This is ${name}`)),
    (stored) => Support.addCannedReply(reply, stored),
    "attachments",
    "messages",
  ).pipe(Desk.asAdmin(admin));

const filesOf = (id: CannedReplyId) =>
  Effect.map(inquiry(Support.cannedReplyList), (all) =>
    Array.flatMap(all, ({ files, id: found }) => (found === id ? files : [])),
  );

const input = (values: Partial<StaffReplyInput> = {}): StaffReplyInput => ({ message: "Here it is.", ...values });

/** The files of the last message of a ticket, with what is in them for its customer. */
const got = (admin: AdminId, ticket: TicketId) =>
  Effect.gen(function* () {
    const { replies } = yield* Desk.staffView(admin, ticket);
    const attachments = Array.flatMap(Array.takeRight(replies, 1), Struct.get("attachments"));
    return yield* Effect.forEach(attachments, ({ id, name }) =>
      Effect.gen(function* () {
        const { content } = yield* inquiry(Support.staffAttachment(id)).pipe(Desk.asAdmin(admin));
        return [name, yield* Stream.mkString(Stream.decodeText(content))];
      }),
    );
  });

const desk = Effect.gen(function* () {
  const ada = yield* Desk.addAdmin("Ada");
  const departmentId = yield* Desk.addDepartment("Desk");
  const { id: customerId } = yield* World.addCustomer("Bo");
  const ticket = yield* Desk.open(customerId, departmentId);
  return { ada, customerId, departmentId, ticket };
});

layer(World.layer, { buildPerTest: true })("A file of a canned reply", (test) => {
  test.effect("stays or goes as staff say, and is offered with the text", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* desk;
      const id = yield* add(ada, ["form.pdf", "guide.pdf"]);
      const [form] = yield* filesOf(id);
      assert(form !== undefined);
      yield* withFiles(
        [Desk.upload("terms.pdf")],
        (stored) => Support.editCannedReply(id, { ...reply, files: [form.id] }, stored),
        "attachments",
        "messages",
      ).pipe(Desk.asAdmin(ada));
      const names = Array.map(Struct.get<{ readonly name: string }, "name">("name"));
      assert.deepStrictEqual(names(yield* filesOf(id)), ["form.pdf", "terms.pdf"]);

      const { replies } = yield* inquiry(ReadyTexts.inTicket(ticket.id, {})).pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(names(Array.flatMap(replies, Struct.get("files"))), ["form.pdf", "terms.pdf"]);
      const { content } = yield* inquiry(Support.cannedFile(id, form.id)).pipe(Desk.asAdmin(ada));
      assert.strictEqual(yield* Stream.mkString(Stream.decodeText(content)), "This is form.pdf");

      const many = Array.makeBy(maxAttachments, (index) => `${index}.pdf`);
      const more = withFiles(
        Array.map(many, (name) => Desk.upload(name)),
        (stored) => Support.editCannedReply(id, { ...reply, files: [form.id] }, stored),
        "attachments",
        "messages",
      );
      assert.strictEqual(yield* Desk.answerOf(more.pipe(Desk.asAdmin(ada))), "attachments_too_many");
    }),
  );

  test.effect("goes along with an answer, at once or in a moment, and is there once for all of them", () =>
    Effect.gen(function* () {
      const { ada, customerId, departmentId, ticket } = yield* desk;
      const canned = yield* add(ada, ["form.pdf"]);
      const cannedFiles = Array.map(yield* filesOf(canned), Struct.get("id"));
      const other = yield* Desk.open(customerId, departmentId);
      yield* TestClock.adjust("1 minute");

      yield* withFiles(
        [Desk.upload("own.txt", "My own")],
        (stored) => Drafts.answer(ticket.id, input({ canned: [canned], cannedFiles }), stored),
        "attachments",
        "messages",
      ).pipe(Desk.asAdmin(ada));
      const sending = yield* operation(Sendings.add(other.id, input({ cannedFiles }), [])).pipe(Desk.asAdmin(ada));
      assert.strictEqual(sending.files, 1);
      yield* TestClock.adjust("1 minute");
      yield* Sendings.run;
      const form = ["form.pdf", "This is form.pdf"];
      assert.sameDeepMembers(yield* got(ada, ticket.id), [["own.txt", "My own"], form]);
      assert.deepStrictEqual(yield* got(ada, other.id), [form]);
      assert.lengthOf(yield* Desk.stored, 2);
      const { kinds } = yield* inquiry(Stores.view);
      World.isWith(Array.findFirst(kinds, ({ kind }) => kind === "attachments").pipe(Option.getOrUndefined), {
        files: 2,
        bytes: "My own".length + "This is form.pdf".length,
      });

      // The messages keep it when the canned reply is no more.
      yield* operation(Support.removeCannedReply(canned)).pipe(Desk.asAdmin(ada));
      yield* World.setDay("2090-01-01");
      yield* Stores.sweep;
      assert.deepStrictEqual(yield* got(ada, other.id), [form]);
    }),
  );

  test.effect("is not left out in silence when it is gone", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* desk;
      const cannedFiles = [CannedFileId.make("0198f000-0000-7000-8000-000000000001")];
      const answers = [
        operation(Drafts.answer(ticket.id, input({ cannedFiles }), [])),
        Effect.asVoid(operation(Sendings.add(ticket.id, input({ cannedFiles }), []))),
      ];
      const said = yield* Effect.forEach(answers, (answer) => Desk.answerOf(answer.pipe(Desk.asAdmin(ada))));
      assert.deepStrictEqual(said, ["NotFound", "NotFound"]);
      assert.lengthOf((yield* Desk.staffView(ada, ticket.id)).replies, 1);
    }),
  );

  test.effect("goes out with what is planned for a ticket", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* desk;
      const cannedId = yield* add(ada, ["form.pdf"]);
      yield* operation(
        Automation.plan(ticket.id, {
          dueAt: DateTime.add(yield* DateTime.now, { hours: 2 }),
          skipsRestDays: false,
          conditions: { needs: "all", of: [] },
          tells: noTelling,
          does: { ...noAction, cannedId },
        }),
      ).pipe(Desk.asAdmin(ada));
      yield* TestClock.adjust("1 day");
      yield* Automation.run;
      assert.deepStrictEqual(yield* got(ada, ticket.id), [["form.pdf", "This is form.pdf"]]);
    }),
  );
});
