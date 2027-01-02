/** What is there to be put into an answer: canned replies as they read in the ticket, and links to the help. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Struct } from "effect";

import type { AdminId, TicketId } from "#domain/Ids";
import type { ReadyFilter, TicketToBe } from "#domain/Support";
import type { Readers } from "#domain/Vocabulary";
import * as Articles from "#server/Articles";
import * as Categories from "#server/Categories";
import { inquiry, operation } from "#server/Operation";
import * as ReadyTexts from "#server/ReadyTexts";
import * as Support from "#server/Support";

import * as Desk from "../support/desk.ts";
import * as World from "../support/world.ts";

const find = (who: AdminId, id: TicketId, filter: ReadyFilter = {}) =>
  inquiry(ReadyTexts.inTicket(id, filter)).pipe(Desk.asAdmin(who));

const said = Array.map(({ parts }: { readonly parts: ReadonlyArray<{ readonly text: string }> }) =>
  Array.join(Array.map(parts, Struct.get("text")), ""),
);

const addReply = (name: string, message: string, category = "") =>
  operation(Support.addCannedReply({ category, name, message: { en: message } }));

const addSection = (name: string) =>
  operation(Categories.add({ name: { en: name }, parentId: null, readers: "everyone", position: 0 }));

const addArticle = (title: string, readers: Readers) =>
  Effect.flatMap(addSection(title), (categoryId) =>
    operation(
      Articles.add({
        title: { en: title },
        body: { en: `**${title}** and names with ümlauts.` },
        categoryId,
        readers,
        position: 0,
        tags: [],
        publishedAt: DateTime.makeUnsafe(0),
      }),
    ),
  );

/** Two canned replies and an article for each kind of reader. */
const asked = Effect.gen(function* () {
  const ada = yield* Desk.addAdmin("Ada");
  const { id: customerId } = yield* World.addCustomer("Lena *Schmidt*");
  const departmentId = yield* Desk.addDepartment("Desk");
  const ticket = yield* Desk.open(customerId, departmentId);
  yield* Effect.gen(function* () {
    yield* addReply("Outage", "We are on it. Write `{{name}}` if you like.");
    yield* addReply("Names with Umlauts", "Hello {{name}},\n\nthey work, says {{staff}}.", "Domains");
    yield* addArticle("Domains", "everyone");
    yield* addArticle("Invoices", "customers");
    yield* addArticle("Keys", "nobody");
  }).pipe(Desk.asAdmin(ada));
  return { ada, departmentId, ticket };
});

layer(World.layer, { buildPerTest: true })("What is ready to go into an answer", (test) => {
  test.effect("reads as it would in the ticket, and says what was put in", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      const { replies } = yield* find(ada, ticket.id);
      assert.deepStrictEqual(said(replies), [
        "We are on it. Write `{{name}}` if you like.",
        "Hello Lena \\*Schmidt\\*,\n\nthey work, says Ada.",
      ]);
      const facts = Array.flatMap(replies, ({ parts }) => Array.filter(parts, ({ kind }) => kind === "fact"));
      assert.deepStrictEqual(Array.map(facts, Struct.get("text")), ["Lena \\*Schmidt\\*", "Ada"]);
    }),
  );

  test.effect("tells what the placeholders stand for only to who can see the ticket", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      const facts = (who: AdminId) => inquiry(ReadyTexts.factsOf(ticket.id)).pipe(Desk.asAdmin(who));
      World.isWith(yield* facts(ada), {
        name: "Lena *Schmidt*",
        department: "Desk",
        staff: "Ada",
        ticket: ticket.number,
      });
      const bo = yield* Desk.addAdmin("Bo", [yield* Desk.addDepartment("Billing")]);
      assert.strictEqual((yield* Effect.flip(facts(bo)))._tag, "NotFound");
    }),
  );

  test.effect("is there for a ticket that somebody is about to open, in the language of whoever it is for", () =>
    Effect.gen(function* () {
      const { ada, departmentId } = yield* asked;
      const { id: customerId } = yield* World.addCustomer("Petra", { language: "de" });
      const { id: contactId } = yield* Desk.addContact(customerId, { name: "Paul", language: "fr" });
      const service = yield* World.running(customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      const message = {
        en: "Hello {{name}}, {{domain}} ({{ticket}})",
        de: "Guten Tag {{name}}, {{domain}} ({{ticket}})",
        fr: "Bonjour {{name}}, {{domain}} ({{ticket}})",
      };
      yield* operation(Support.addCannedReply({ category: "", name: "Umlauts", message })).pipe(Desk.asAdmin(ada));
      const reads = (ticket: TicketToBe) =>
        inquiry(ReadyTexts.toBegin({ ...ticket, search: "Umlauts" })).pipe(
          Desk.asAdmin(ada),
          Effect.map(({ replies }) => said(Array.filter(replies, ({ name }) => name === "Umlauts"))),
        );
      assert.deepStrictEqual(yield* reads({ customerId, serviceId: service.id }), [
        "Guten Tag Petra, example.com ({{ticket}})",
      ]);
      // What there is nothing for stays there to be filled in.
      assert.deepStrictEqual(yield* reads({ customerId, contactId }), ["Bonjour Paul, {{domain}} ({{ticket}})"]);
      assert.deepStrictEqual(yield* reads({ name: "Alan", language: "fr" }), ["Bonjour Alan, {{domain}} ({{ticket}})"]);
      assert.deepStrictEqual(yield* reads({}), ["Hello {{name}}, {{domain}} ({{ticket}})"]);

      const facts = yield* inquiry(ReadyTexts.factsFor({ customerId, departmentId })).pipe(Desk.asAdmin(ada));
      World.isWith(facts, { name: "Petra", department: "Desk", domain: "", ticket: null, subject: null });
      const { id: other } = yield* World.addCustomer("Bo");
      const ofOthers = inquiry(ReadyTexts.factsFor({ customerId: other, serviceId: service.id }));
      assert.strictEqual(yield* Desk.answerOf(ofOthers.pipe(Desk.asAdmin(ada))), "NotFound");
    }),
  );

  test.effect("is found by its name, its category and its text, and by the name first", () =>
    Effect.gen(function* () {
      const { ada, ticket } = yield* asked;
      const names = (search: string) =>
        Effect.map(find(ada, ticket.id, { search }), ({ replies }) => Array.map(replies, Struct.get("name")));
      assert.deepStrictEqual(yield* names("UMLAUT"), ["Names with Umlauts"]);
      assert.deepStrictEqual(yield* names("domains"), ["Names with Umlauts"]);
      assert.deepStrictEqual(yield* names("names if"), []);
      yield* addReply("An umlaut", "Hello.").pipe(Desk.asAdmin(ada));
      yield* addReply("A hint", "Umlauts work.").pipe(Desk.asAdmin(ada));
      assert.deepStrictEqual(yield* names("umlaut"), ["An umlaut", "Names with Umlauts", "A hint"]);
    }),
  );

  test.effect("links only to what whoever asked can open", () =>
    Effect.gen(function* () {
      const { ada, departmentId, ticket } = yield* asked;
      const guest = yield* Desk.openAsGuest(departmentId);
      const titles = (id: TicketId) =>
        Effect.map(find(ada, id, { search: "ümlauts" }), ({ articles }) =>
          Array.map(articles, ({ beginning, title }) => [title.text, beginning]),
        );
      const domains = ["Domains", "Domains and names with ümlauts."];
      const invoices = ["Invoices", "Invoices and names with ümlauts."];
      assert.sameDeepMembers(yield* titles(ticket.id), [domains, invoices]);
      assert.deepStrictEqual(yield* titles(guest.id), [domains]);
      const [first] = (yield* find(ada, guest.id)).articles;
      assert.strictEqual(first?.link, "[Domains](https://my.example/help/domains)");
      const [there] = (yield* World.belowPath(find(ada, guest.id))).articles;
      assert.strictEqual(there?.link, `[Domains](${World.below}/help/domains)`);
      const outsider = yield* Desk.addAdmin("Cy", [yield* Desk.addDepartment("Sales")]);
      assert.strictEqual(yield* Desk.answerOf(find(outsider, ticket.id)), "NotFound");
    }),
  );
});
