/** Tickets that have become one, and are made two again. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Schema, Struct } from "effect";
import { SecureRandom } from "effect/crypto";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";

import { Amount, Price } from "#domain/Amount";
import { noAction, noTelling } from "#domain/Automation";
import { CalendarDate } from "#domain/CalendarDate";
import { blankDraft } from "#domain/Drafts";
import { type AdminId, type CustomerId, DraftId, type TicketId } from "#domain/Ids";
import { block } from "#domain/Redaction";
import type { TicketMerger, TicketNumber } from "#domain/Support";
import { Email, Tag } from "#domain/Text";
import * as Articles from "#server/Articles";
import * as Automation from "#server/Automation";
import * as Categories from "#server/Categories";
import * as Contacts from "#server/Contacts";
import { Writer } from "#server/database/Database";
import { admins } from "#server/database/schema/index";
import * as Drafts from "#server/Drafts";
import * as Erasure from "#server/Erasure";
import * as Filing from "#server/Filing";
import * as Invoices from "#server/Invoices";
import { operation } from "#server/Operation";
import * as Projects from "#server/Projects";
import * as Support from "#server/Support";
import * as TicketBills from "#server/TicketBills";
import * as TicketStatuses from "#server/TicketStatuses";

import {
  addAdmin,
  addContact,
  addDepartment,
  addStatus,
  answer,
  answerOf,
  asAdmin,
  look,
  mailedKey,
  open,
  openAsGuest,
  reply,
  staffView,
  status,
  view,
} from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { blank } from "../support/projects.ts";
import * as World from "../support/world.ts";

const merge = (admin: AdminId, merger: TicketMerger) => operation(Filing.merge(merger)).pipe(asAdmin(admin));
/** Merges some tickets into the first of them. */
const into = (admin: AdminId, id: TicketId, ...others: ReadonlyArray<TicketId>) =>
  merge(admin, { into: id, tickets: [id, ...others] });
const separate = (admin: AdminId, ...tickets: ReadonlyArray<TicketId>) =>
  Filing.separateSome({ tickets }).pipe(asAdmin(admin));

const office = Effect.gen(function* () {
  const { id } = yield* World.addCustomer();
  return { id, desk: yield* addDepartment("Desk"), admin: yield* addAdmin("Grace") };
});

const Rows = Schema.Array(Schema.Struct({ holder: Schema.String, key: Schema.Unknown, said: Schema.Unknown }));

/** All that the database has of a ticket. */
const everything = Effect.fnUntraced(function* (id: TicketId) {
  const client = yield* SqlClient.SqlClient;
  const rows = yield* client`select holder, key, said from ticket_rows(${id}) order by holder, key::text`;
  return yield* Schema.decodeUnknownEffect(Rows)(rows);
});

const messagesOf = (admin: AdminId, id: TicketId) =>
  Effect.map(staffView(admin, id), ({ replies }) => Array.map(replies, Struct.get("message")));

/** Gives a ticket something of each kind that a ticket can have. */
const fill = Effect.fnUntraced(function* (
  { admin, id }: { readonly admin: AdminId; readonly id: CustomerId },
  ticket: { readonly id: TicketId; readonly number: TicketNumber },
  name: string,
) {
  const client = yield* SqlClient.SqlClient;
  const random = yield* SecureRandom.SecureRandom;
  const colleague = yield* addAdmin(name);
  yield* reply(id, ticket.number, `More of ${name}`);
  yield* answer(admin, ticket.id, { message: `An answer of ${name}` });
  yield* operation(Support.watch(ticket.id, true)).pipe(asAdmin(admin));
  yield* operation(Support.watch(ticket.id, true)).pipe(asAdmin(colleague));
  yield* operation(
    TicketBills.bill(ticket.id, {
      description: `Work of ${name}`,
      taxable: true,
      taxClassId: null,
      offer: null,
      terms: { _tag: "Fixed", unitPrice: Price.make(100), quantity: 1, invoicing: "next" },
    }),
  ).pipe(asAdmin(admin));
  yield* operation(
    TicketBills.bill(ticket.id, {
      description: `Offer of ${name}`,
      taxable: true,
      taxClassId: null,
      offer: { details: "All of it", dueOn: null },
      terms: { _tag: "Fixed", unitPrice: Price.make(100), quantity: 1, invoicing: "next" },
    }),
  ).pipe(asAdmin(admin));
  yield* operation(
    Automation.plan(ticket.id, {
      dueAt: DateTime.add(yield* DateTime.now, { hours: 200 }),
      skipsRestDays: false,
      conditions: { needs: "all", of: [] },
      tells: noTelling,
      does: { ...noAction, note: `Look at ${name}` },
    }),
  ).pipe(asAdmin(admin));
  const { id: invoice } = yield* World.onAccount(
    id,
    Invoices.raise({
      lines: [{ kind: "manual", description: name, amount: Amount.make(1000), taxable: false, taxClassId: null }],
      due: CalendarDate.make("2025-02-15"),
    }),
  );
  yield* client`insert into objections (invoice_id, ticket_id) values (${invoice}, ${ticket.id})`;
  yield* client`insert into held_tickets (invoice_id, ticket_id) values (${invoice}, ${ticket.id})`;
  const plan = yield* World.addProduct({ prices: { monthly: 1000 } });
  const { order } = yield* World.order(id, { products: [World.cartProduct(plan)] });
  yield* client`insert into ticket_orders (order_id, ticket_id) values (${order.id}, ${ticket.id})`;
  yield* Post.send;
  yield* client`insert into incoming_mails (id, sender_name, subject, message, outcome, ticket_id) values (gen_random_uuid(), ${name}, ${name}, ${name}, 'answered', ${ticket.id})`;
  yield* client`insert into ticket_looks (ticket_id, admin_id, at) values (${ticket.id}, ${colleague}, now())`;
  yield* client`insert into ticket_opinions (ticket_id, comment, created_at) values (${ticket.id}, ${name}, now())`;
  yield* client`insert into ticket_scores (ticket_id, admin_id, score) values (${ticket.id}, ${admin}, 4)`;
  for (const [who, message] of [
    [admin, `Both begun in ${name}`],
    [colleague, `Begun in ${name}`],
  ] as const) {
    const draftId = DraftId.make(yield* random.uuidV7());
    yield* operation(Drafts.save(ticket.id, draftId, { ...blankDraft, message, number: 1, takesIn: [] })).pipe(
      asAdmin(who),
    );
    yield* TestClock.adjust("1 minute");
  }
  const staff: Projects.Member = { id: admin, permissions: ["all"] };
  const project = yield* operation(Projects.create({ ...blank, title: name, customerId: id }, staff)).pipe(
    asAdmin(admin),
  );
  yield* client`insert into project_tickets (project_id, ticket_id) values (${project}, ${ticket.id})`;
  return project;
});

layer(Post.layer, { buildPerTest: true })("Tickets that were merged", (test) => {
  test.effect("are both again what they were, with all that belonged to each", () =>
    Effect.gen(function* () {
      const client = yield* SqlClient.SqlClient;
      const { admin, desk, id } = yield* office;
      yield* World.setRules({ projects: true });
      const line = yield* World.addField({ _tag: "Department", departmentId: desk }, "server_name");
      const other = yield* World.addField({ _tag: "Department", departmentId: desk }, "risk");
      const one = yield* open(id, desk);
      yield* TestClock.adjust("1 minute");
      const two = yield* open(id, desk);
      yield* operation(
        Filing.edit(one.id, {
          status: "closed",
          tags: [Tag.make("mail"), Tag.make("dns")],
          copies: [Email.make("books@example.org")],
        }),
      ).pipe(asAdmin(admin));
      const project = yield* fill({ admin, id }, one, "One");
      yield* fill({ admin, id }, two, "Two");
      yield* operation(
        Filing.edit(two.id, {
          assigneeId: admin,
          pinned: true,
          tags: [Tag.make("dns"), Tag.make("web")],
          copies: [Email.make("carl@example.org")],
        }),
      ).pipe(asAdmin(admin));
      yield* client`insert into project_tickets (project_id, ticket_id, talk_until) values (${project}, ${two.id}, now())`;
      const section = yield* operation(
        Categories.add({ parentId: null, name: { en: "Mail" }, readers: "everyone", position: 0 }),
      );
      const article = yield* operation(
        Articles.add({
          categoryId: section,
          title: { en: "Mail" },
          body: { en: "Wait." },
          readers: "everyone",
          position: 0,
          tags: [],
          publishedAt: null,
        }),
      );
      for (const ticket of [one.id, two.id])
        yield* client`insert into article_tickets (article_id, ticket_id) values (${article}, ${ticket})`;
      for (const [field, ticket, value] of [
        [line, one.id, "web1"],
        [line, two.id, "web2"],
        [other, two.id, "high"],
      ] as const)
        yield* client`insert into field_values (field_id, "of", ticket_id, value) values (${field}, 'department', ${ticket}, to_jsonb(${value}::text))`;

      const before = yield* Effect.all([everything(one.id), everything(two.id)]);
      assert.sameMembers(Array.dedupe(Array.map(before[1], Struct.get("holder"))), [
        "article_tickets",
        "email_logs",
        "field_values",
        "held_tickets",
        "incoming_mails",
        "objections",
        "project_tickets",
        "ticket_billables",
        "ticket_drafts",
        "ticket_fees",
        "ticket_looks",
        "ticket_opinions",
        "ticket_orders",
        "ticket_plans",
        "ticket_replies",
        "ticket_scores",
        "ticket_watchers",
        "tickets",
      ]);
      const { number } = yield* staffView(admin, two.id);
      assert.strictEqual(yield* merge(admin, { tickets: [one.id, two.id] }), one.id);
      const merged = yield* staffView(admin, two.id);
      World.isWith(merged, {
        id: one.id,
        pinned: true,
        former: [{ id: two.id, number, separable: { subject: "No mail", until: CalendarDate.make("2025-02-14") } }],
      });
      yield* separate(admin, two.id);
      assert.deepStrictEqual(yield* Effect.all([everything(one.id), everything(two.id)]), before);
      const again = yield* staffView(admin, two.id);
      World.isWith(again, { id: two.id, number, former: [] });
      World.isWith(yield* staffView(admin, one.id), { id: one.id, former: [] });
      assert.deepStrictEqual(again.events[0]?.activity, {
        _tag: "TicketsSeparated",
        ticketId: two.id,
        ticket: two.number,
        other: one.number,
      });
      World.isWith((yield* view(id, one.number)).marks[0]?.step, { _tag: "Separated", number: two.number });

      // They can be merged and separated once more.
      yield* merge(admin, { tickets: [one.id, two.id] });
      yield* separate(admin, one.id, two.id);
      assert.deepStrictEqual(yield* Effect.all([everything(one.id), everything(two.id)]), before);
    }),
  );

  test.effect("belong again to whoever asked in each, and nobody sees what is of the other", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      yield* World.setRules({ projects: true });
      const contact = yield* addContact(id, {});
      const theirs = yield* open(id, desk);
      yield* fill({ admin, id }, theirs, "Theirs");
      yield* operation(Filing.move(theirs.id, { customerId: id, contactId: contact.id })).pipe(asAdmin(admin));
      const guest = yield* openAsGuest(desk);
      const key = yield* mailedKey(guest.number);
      const { id: stranger } = yield* World.addCustomer("Eve");
      const ticket = yield* open(stranger, desk);
      const all = Effect.all(Array.map([ticket.id, theirs.id, guest.id], everything));
      const before = yield* all;

      yield* into(admin, ticket.id, theirs.id, guest.id);
      const { fees, invoices } = yield* staffView(admin, ticket.id);
      assert.deepStrictEqual([fees, invoices], [[], []]);
      assert.strictEqual(yield* answerOf(view(id, theirs.number)), "NotFound");
      assert.strictEqual(yield* look(guest.number, key), "NotFound");
      yield* separate(admin, theirs.id, guest.id);
      assert.deepStrictEqual(yield* all, before);
      assert.strictEqual(yield* look(guest.number, key), "done");
      assert.lengthOf((yield* view(stranger, ticket.number)).replies, 1);
      World.isWith((yield* view(id, theirs.number)).replies[1] ?? {}, { author: "customer" });
    }),
  );

  test.effect("keep what was done since", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const one = yield* open(id, desk);
      yield* TestClock.adjust("1 minute");
      const two = yield* open(id, desk);
      for (const message of ["Remove this", "Take this elsewhere", "And this stays"])
        yield* reply(id, two.number, message);
      const file = (ticket: TicketId, tags: ReadonlyArray<string>) =>
        operation(Filing.edit(ticket, { tags: Array.map(tags, (tag) => Tag.make(tag)) })).pipe(asAdmin(admin));
      yield* file(one.id, ["a"]);
      yield* file(two.id, ["a", "b"]);
      yield* into(admin, one.id, two.id);
      yield* file(one.id, ["a", "b", "c"]);
      yield* reply(id, two.number, "Said since");
      yield* answer(admin, one.id, { message: "Answered since" });
      const { replies } = yield* staffView(admin, one.id);
      const idsOf = (message: string) =>
        Array.map(
          Array.filter(replies, (said) => said.message === message),
          Struct.get("id"),
        );
      for (const message of idsOf("Remove this"))
        yield* operation(Filing.removeReply(one.id, message)).pipe(asAdmin(admin));
      const split = yield* operation(
        Filing.split(one.id, {
          assigneeId: null,
          serviceId: null,
          replies: idsOf("Take this elsewhere"),
          departmentId: desk,
          subject: "Something else",
          priority: "low",
          tells: false,
        }),
      ).pipe(asAdmin(admin));

      yield* separate(admin, two.id);
      assert.deepStrictEqual(yield* messagesOf(admin, one.id), ["Nothing arrives.", "Said since", "Answered since"]);
      assert.deepStrictEqual(yield* messagesOf(admin, two.id), ["Nothing arrives.", "And this stays"]);
      assert.deepStrictEqual(yield* messagesOf(admin, split.id), ["Take this elsewhere"]);
      World.isWith(yield* staffView(admin, one.id), { tags: ["a", "c"] });
      World.isWith(yield* staffView(admin, two.id), { tags: ["a", "b"] });
      assert.deepStrictEqual([yield* status(one.id), yield* status(two.id)], ["answered", "open"]);
    }),
  );

  test.effect("can be taken out in any order, also of one that is a part of a third one itself", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const opened = Effect.fnUntraced(function* (message: string, to: "closed" | "open") {
        yield* TestClock.adjust("1 minute");
        const ticket = yield* open(id, desk);
        yield* reply(id, ticket.number, message);
        yield* operation(Filing.edit(ticket.id, { status: to, tags: [Tag.make(message)] })).pipe(asAdmin(admin));
        return ticket.id;
      });
      const one = yield* opened("one", "closed");
      const two = yield* opened("two", "open");
      const three = yield* opened("three", "closed");
      const all = Effect.all(Array.map([one, two, three], everything));
      const before = yield* all;
      for (const order of [
        [two, three],
        [three, two],
      ]) {
        yield* into(admin, one, two, three);
        assert.strictEqual(yield* status(one), "closed");
        for (const each of order) yield* separate(admin, each);
        assert.deepStrictEqual(yield* all, before);

        yield* into(admin, two, three);
        yield* into(admin, one, two);
        World.isWith(yield* staffView(admin, three), { id: one });
        for (const each of order) yield* separate(admin, each);
        assert.deepStrictEqual(yield* messagesOf(admin, one), ["Nothing arrives.", "one"]);
        assert.deepStrictEqual(yield* messagesOf(admin, two), ["Nothing arrives.", "two"]);
        assert.deepStrictEqual(yield* messagesOf(admin, three), ["Nothing arrives.", "three"]);
        yield* operation(Filing.edit(two, { status: "open", tags: [Tag.make("two")] })).pipe(asAdmin(admin));
        assert.deepStrictEqual(yield* all, before);
      }
    }),
  );

  test.effect("go to the account that a guest has got since", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const guest = yield* openAsGuest(desk);
      const ticket = yield* open(id, desk);
      yield* into(admin, ticket.id, guest.id);
      const { id: account } = yield* World.addCustomer("Grace Hopper", { email: Email.make("grace@example.org") });
      yield* separate(admin, guest.id);
      const { replies } = yield* view(account, guest.number);
      assert.deepStrictEqual(Array.map(replies, Struct.pick(["author", "message"])), [
        { author: "customer", message: "How much is it?" },
      ]);
    }),
  );

  test.effect("name what took the place of what is gone since", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const sales = yield* addDepartment("Sales");
      const orders = yield* addDepartment("Orders");
      const bo = yield* addAdmin("Bo");
      const contact = yield* addContact(id, {});
      const waiting = yield* addStatus("Waiting", "waiting");
      const one = yield* open(id, desk);
      const two = yield* open(id, sales);
      yield* operation(Filing.move(two.id, { customerId: id, contactId: contact.id })).pipe(asAdmin(admin));
      yield* operation(Filing.edit(two.id, { assigneeId: bo, status: waiting })).pipe(asAdmin(admin));
      yield* into(admin, one.id, two.id);
      World.isWith(yield* staffView(admin, one.id), { assignee: { id: bo, name: "Bo" } });
      yield* operation(Support.removeDepartment(sales, { successor: orders })).pipe(asAdmin(admin));
      yield* operation(TicketStatuses.remove(waiting, { successor: "answered" })).pipe(asAdmin(admin));
      yield* World.onAccount(id, Contacts.remove(contact.id));
      yield* operation(Writer.use((writer) => writer.delete(admins).where(eq(admins.id, bo))));

      yield* separate(admin, two.id);
      const parted = yield* staffView(admin, two.id);
      World.isWith(parted, { departmentId: orders, assignee: null });
      assert.strictEqual(parted.status.id, "answered");
      World.isWith(parted.requester, { contact: null });
    }),
  );

  test.effect("stay one after some weeks, and once somebody of them is forgotten", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const { id: stranger } = yield* World.addCustomer("Eve");
      const one = yield* open(id, desk);
      const two = yield* open(id, desk);
      const eve = yield* open(stranger, desk);
      yield* operation(Filing.edit(two.id, { subject: "My sesame" })).pipe(asAdmin(admin));
      yield* reply(id, two.number, "It is sesame.");
      yield* into(admin, one.id, two.id, eve.id);
      yield* operation(Filing.redact(one.id, { words: ["sesame"] })).pipe(asAdmin(admin));
      const former = Effect.map(staffView(admin, one.id), (ticket) =>
        Array.map(ticket.former, ({ separable }) => separable?.subject ?? null),
      );
      assert.deepStrictEqual(yield* former, [`My ${block}`, "No mail"]);
      yield* World.onAccount(stranger, Erasure.erase(true));
      assert.deepStrictEqual(yield* former, [`My ${block}`, null]);
      yield* separate(admin, eve.id);
      assert.strictEqual((yield* staffView(admin, eve.id)).id, one.id);
      yield* World.liveThrough("2025-02-14");
      assert.deepStrictEqual(yield* former, [`My ${block}`, null]);
      yield* World.liveThrough("2025-02-15");
      assert.deepStrictEqual(yield* former, [null, null]);
      yield* separate(admin, two.id);
      assert.strictEqual((yield* staffView(admin, two.id)).id, one.id);
    }),
  );

  test.effect("are separated only by staff who see them", () =>
    Effect.gen(function* () {
      const { admin, desk, id } = yield* office;
      const [one, two] = [yield* open(id, desk), yield* open(id, desk)];
      const seller = yield* addAdmin("Sales", [yield* addDepartment("Sales")]);
      yield* into(admin, one.id, two.id);
      yield* separate(seller, two.id);
      assert.strictEqual((yield* staffView(admin, two.id)).id, one.id);
    }),
  );
});
