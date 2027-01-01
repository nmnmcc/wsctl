/** What customers have done with everything that is kept about them. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Redacted, String, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { FieldKey } from "#domain/CustomFields";
import { type DataRequestKind, type DataSending, type OwnFileQuery, usualDays } from "#domain/DataRequests";
import { type AdminId, type CustomerId, type DataRequestId, MailId } from "#domain/Ids";
import type { ProjectParts } from "#domain/Projects";
import * as Rate from "#domain/Rate";
import { Email } from "#domain/Text";
import * as Billables from "#server/Billables";
import * as Closing from "#server/Closing";
import * as Closure from "#server/Closure";
import * as CustomerData from "#server/CustomerData";
import * as CustomerNotes from "#server/CustomerNotes";
import * as CustomFields from "#server/CustomFields";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DataRequests from "#server/DataRequests";
import * as Documents from "#server/documents/Documents";
import * as Endings from "#server/Endings";
import * as Invoices from "#server/Invoices";
import * as Merging from "#server/Merging";
import { auditAccount, inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Projects from "#server/Projects";
import * as Quotes from "#server/Quotes";
import * as Withdrawals from "#server/Withdrawals";
import * as Workbench from "#server/Workbench";

import * as Desk from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import { blank } from "../support/projects.ts";
import * as World from "../support/world.ts";

const ask = (id: CustomerId, kind: DataRequestKind, words = "") =>
  World.onAccount(id, DataRequests.ask({ kind, words }));

const ownOf = (id: CustomerId) => inquiry(ofAccount(id)(DataRequests.own));
const latestOf = (id: CustomerId) => known(Effect.map(ownOf(id), ({ requests }) => requests[0]));

const byStaff = <A, E, R>(id: DataRequestId, effect: Effect.Effect<A, E, R>) =>
  operation(DataRequests.withOwnerOf(id)(effect));

/** What the customer finds in the file that they load. */
const loaded = (id: CustomerId, query: OwnFileQuery = {}) =>
  Effect.map(World.onAccount(id, DataRequests.load(query, CustomerData.file)), ({ content }) =>
    new TextDecoder().decode(content),
  );

/** What somebody reads on the paper of it, as one text. */
const readable = Effect.fnUntraced(function* (id: CustomerId, query: OwnFileQuery = {}) {
  const { name, printable } = yield* World.onAccount(id, DataRequests.load(query, Documents.dataSheet));
  return { name, sheet: yield* known(Effect.succeed(printable.sheets[0])) };
});

/** The requests that wait in the queue of somebody of the staff. */
const queuedFor = (admin: AdminId) =>
  Effect.map(inquiry(Workbench.list({ kind: "DataRequest" })).pipe(Desk.asAdmin(admin)), ({ entries }) =>
    Array.map(entries, ({ id }) => id),
  );

/** An answer in words alone. */
const without = { parts: [], days: usualDays };

const day = (text: string) => CalendarDate.make(text);

/** Has an account close and go for good on a day, as a customer who wants that and staff who agree. */
const goes = Effect.fnUntraced(function* (id: CustomerId, erasesOn: string) {
  yield* World.onAccount(id, Closing.close({ erases: true }));
  yield* World.onAccount(id, Closure.eraseOn({ day: day(erasesOn) }));
});

layer(World.layer, { buildPerTest: true })("What is kept about a customer", (test) => {
  test.effect("is theirs to load at once, without what staff noted, and a mail tells of it", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      yield* World.onAccount(id, CustomerNotes.add({ text: "Pays late", sticky: false })).pipe(Desk.asAdmin(admin));
      const text = yield* loaded(id);
      assert.isTrue(String.includes(id)(text));
      assert.isFalse(String.includes("Pays late")(text));
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataLoaded"), 1);
      // A request that nobody has answered gives nothing out.
      const request = yield* ask(id, "access");
      assert.strictEqual(yield* Desk.answerOf(loaded(id, { request })), "NotFound");
    }),
  );

  test.effect("is in the file as far as their own pages show it, and with what staff noted otherwise", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      const admin = yield* Desk.addAdmin("Ada");
      const ticket = yield* Desk.open(id, yield* Desk.addDepartment("Desk"));
      yield* Desk.answer(admin, ticket.id, { message: "He sounds upset.", internal: true });
      yield* operation(
        CustomFields.add({
          owner: { _tag: "Customers" },
          key: FieldKey.make("risk"),
          name: { en: "Risk" },
          description: {},
          shape: { _tag: "Line", most: 100, pattern: null },
          staffOnly: true,
          required: false,
          asked: true,
          onInvoice: false,
          origin: false,
          enabled: true,
        }),
      ).pipe(Desk.asAdmin(admin));
      const answers = { risk: Redacted.make("Pays when reminded twice") };
      yield* World.onAccount(id, CustomFields.answer({ _tag: "Customer", customerId: id }, answers, "staff"));
      yield* World.onAccount(id, auditAccount({ _tag: "DuplicateIgnored", otherId: other.id }));
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          const note = yield* known(
            writer.query.ticketReplies.findFirst({ where: { ticketId: ticket.id, internal: true } }),
          );
          const file = {
            name: "call.mp3",
            size: 7,
            storedAs: "call",
            storeId: null,
            scan: { _tag: "Passed" as const },
          };
          yield* writer.insert(tables.attachments).values({ ...file, replyId: note.id });
          const mail = { author: "guest" as const, sender: Email.make("eve@example.net"), held: true };
          yield* writer.insert(tables.ticketReplies).values({ ...mail, ticketId: ticket.id, message: "Mine as well." });
          const [project] = yield* writer
            .insert(tables.projects)
            .values({ title: "Relaunch", customerId: id })
            .returning({ id: tables.projects.id });
          const said = { adminId: admin, isStaff: true, toCustomer: false, message: "Twice the hours." };
          yield* writer
            .insert(tables.projectMessages)
            .values({ ...said, projectId: (yield* known(Effect.succeed(project))).id });
        }),
      );

      const kept = [
        "He sounds upset.",
        "call.mp3",
        "Mine as well.",
        "eve@example.net",
        "Pays when reminded twice",
        other.id,
        "Twice the hours.",
      ];
      const text = yield* loaded(id);
      assert.deepStrictEqual(
        Array.filter(kept, (each) => String.includes(each)(text)),
        [],
      );
      // Nothing of it is lost: it is all among what staff noted, which they can give out.
      const { content } = yield* World.onAccount(id, CustomerData.file(["notes"]));
      const noted = new TextDecoder().decode(content);
      assert.deepStrictEqual(
        Array.filter(kept, (each) => !String.includes(each)(noted)),
        [],
      );
    }),
  );

  test.effect("is in the file without what staff have not sent, not shown or not said, and with that otherwise", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      const member = { id: admin, permissions: ["all"] } as const;
      const amount = Amount.Amount.make(500);
      const raise = (description: string, draft: boolean) =>
        World.onAccount(
          id,
          Invoices.raise({
            lines: [{ kind: "manual", description, amount, taxable: false, taxClassId: null }],
            due: World.begin,
            draft,
          }),
        );
      yield* raise("Line of an invoice", false);
      yield* raise("Line of a draft", true);

      const line = {
        details: "",
        quantity: 1,
        discount: Rate.zero,
        taxable: true,
        taxClassId: null,
        unitPrice: amount,
      };
      const offer = (subject: string) =>
        Quotes.create({
          recipient: { _tag: "Customer", id },
          subject,
          validUntil: day("2025-02-14"),
          introduction: "",
          deposit: null,
          steps: [],
          notes: "",
          staffNotes: "",
          lines: [{ ...line, description: `Line of ${subject}` }],
        });
      yield* operation(Effect.flatMap(offer("Offer"), Quotes.send)).pipe(Desk.asAdmin(admin));
      yield* operation(offer("Thought")).pipe(Desk.asAdmin(admin));

      const work = {
        worth: { _tag: "Fixed", amount },
        taxable: false,
        taxClassId: null,
        plan: { _tag: "Held" },
        note: "",
      } as const;
      yield* World.onAccount(id, Billables.add({ ...work, description: "Not decided", doneOn: null }));

      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { order } = yield* World.order(id, { products: [World.cartProduct(product)] });
      yield* World.onAccount(id, Withdrawals.withdraw(order.id, { reason: "fraud", endsRunning: false }));
      const ending = { cause: "abuse", reason: "", isMailed: false, isRefunded: false, stopDomain: false } as const;
      const service = yield* World.running(id, product);
      yield* World.onAccount(id, Endings.decide(service.id, { ...ending, endsOn: day("2025-02-01") }));

      const project = (title: string, shown: ProjectParts | null) =>
        Effect.gen(function* () {
          const made = yield* Projects.create({ ...blank, title, customerId: id }, member);
          yield* Projects.addTask(
            made,
            { title: `Task of ${title}`, assigneeId: null, checklist: [], dueOn: null },
            member,
          );
          yield* Projects.post(made, { message: `Message of ${title}`, toCustomer: true }, [], member);
          const writer = yield* Writer;
          yield* writer.update(tables.projects).set({ shown }).where(eq(tables.projects.id, made));
        });
      yield* World.setRules({ projects: true, projectsShown: ["messages"] });
      yield* operation(Effect.andThen(project("Usual", null), project("Open", ["tasks"]))).pipe(Desk.asAdmin(admin));

      const kept = [
        "Line of a draft",
        "Thought",
        "Line of Thought",
        "Not decided",
        "fraud",
        "abuse",
        "Task of Usual",
        "Message of Open",
      ];
      const shown = ["Line of an invoice", "Offer", "Line of Offer", "Task of Open", "Message of Usual"];
      const among = (text: string) => Array.filter([...kept, ...shown], (each) => String.includes(`"${each}"`)(text));
      assert.deepStrictEqual(among(yield* loaded(id)), shown);
      const noted = Effect.map(World.onAccount(id, CustomerData.file(["notes"])), ({ content }) =>
        new TextDecoder().decode(content),
      );
      assert.deepStrictEqual(Array.intersection(among(yield* noted), kept), kept);

      // Customers whose projects are not shown to them do not learn that there are any.
      yield* World.setRules({ projects: false });
      assert.isFalse(String.includes("Usual")(yield* loaded(id)));
      assert.isTrue(String.includes(`"Message of Usual"`)(yield* noted));
    }),
  );

  test.effect("is told by staff, who can give out for some days what they noted", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      yield* World.onAccount(id, CustomerNotes.add({ text: "Pays late", sticky: false })).pipe(Desk.asAdmin(admin));
      const asked = yield* ask(id, "access", "Who gets my address?");
      assert.deepStrictEqual(yield* queuedFor(admin), [asked]);
      const seen = yield* inquiry(DataRequests.view(asked));
      // The note, and what the log says to staff alone: that it was written, and that something was asked.
      assert.deepStrictEqual(Struct.pick(seen.counts, ["notes", "profile", "orders"]), {
        notes: 3,
        profile: 1,
        orders: 0,
      });
      assert.strictEqual(seen.dueOn, "2025-02-12");

      const telling = { words: "Our registrars.", parts: ["profile" as const, "notes" as const], days: 7 };
      yield* byStaff(asked, DataRequests.tell(asked, telling)).pipe(Desk.asAdmin(admin));
      assert.deepStrictEqual(yield* queuedFor(admin), []);
      assert.strictEqual((yield* inquiry(DataRequests.view(asked))).answeredBy, "Ada");
      World.isWith((yield* latestOf(id)).answered?.answer, telling);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataTold"), 1);

      assert.deepStrictEqual(Array.map((yield* ownOf(id)).copies, Struct.pick(["id", "parts"])), [
        { id: asked, parts: telling.parts },
      ]);
      const copy = { request: asked };
      const given = yield* loaded(id, copy);
      assert.isTrue(String.includes("Pays late")(given));
      assert.isFalse(String.includes(`"billing"`)(given), "nothing but what was given out");
      assert.isFalse(String.includes("Pays late")(yield* loaded(id)));
      const { sheet } = yield* readable(id, copy);
      assert.deepStrictEqual(Array.map(sheet.further, Struct.get("title")), ["Profile and contacts", "Internal notes"]);
      assert.isTrue(String.includes("Pays late")(Array.join(Array.flatten(sheet.further[1]?.table.rows ?? []), " ")));

      const other = yield* World.addCustomer("Grace Hopper");
      assert.strictEqual(yield* Desk.answerOf(loaded(other.id, copy)), "NotFound");
      yield* World.setDay("2025-01-23");
      assert.deepStrictEqual((yield* ownOf(id)).copies, []);
      assert.strictEqual(yield* Desk.answerOf(loaded(id, copy)), "NotFound");
    }),
  );

  test.effect("is sent to whoever asked for it elsewhere, as a request of that day with its answer", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      const sending = {
        parts: ["orders" as const, "billing" as const],
        days: 14,
        words: "As you asked on the phone.",
        askedOn: day("2025-01-10"),
      };
      const send = (change: Partial<DataSending> = {}) =>
        World.onAccount(id, DataRequests.send({ ...sending, ...change })).pipe(Desk.asAdmin(admin));
      assert.strictEqual(yield* Desk.answerOf(send({ askedOn: day("2025-01-16") })), "data_asked_in_future");

      const sent = yield* send();
      World.isWith(yield* latestOf(id), { id: sent, kind: "access", state: "told", dueOn: day("2025-02-07") });
      const seen = yield* inquiry(DataRequests.view(sent));
      assert.strictEqual(seen.answeredBy, "Ada");
      assert.strictEqual(DateTime.formatIso(seen.askedAt), "2025-01-10T12:00:00.000Z");
      assert.deepStrictEqual(yield* queuedFor(admin), [], "nothing is left to be answered");
      assert.deepStrictEqual(
        Array.map((yield* ownOf(id)).copies, ({ parts, until }) => [parts, DateTime.formatIsoDateUtc(until)]),
        [[sending.parts, "2025-01-29"]],
      );
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataTold"), 1);
      const { read } = yield* Database;
      const logged = yield* read.query.activities.findMany({ where: { customerId: id } });
      assert.deepInclude(Array.map(logged, Struct.get("activity")), {
        _tag: "CustomerDataSent",
        parts: sending.parts,
        until: day("2025-01-29"),
      });

      const waiting = yield* ask(id, "access");
      assert.strictEqual(yield* Desk.answerOf(send()), "data_request_waiting");
      assert.strictEqual((yield* inquiry(ofAccount(id)(DataRequests.survey))).waiting, waiting);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A request about data", (test) => {
  test.effect("is made once until it is answered or taken back", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      const first = yield* ask(id, "erasure");
      assert.strictEqual(yield* Desk.answerOf(ask(id, "erasure")), "data_request_waiting");
      assert.deepStrictEqual((yield* ownOf(id)).open, ["access"]);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataRequested"), 1);

      yield* World.onAccount(id, DataRequests.withdraw(first));
      assert.strictEqual((yield* latestOf(id)).state, "withdrawn");
      // Whoever does it in their place cannot keep it from them.
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataRequestWithdrawn"), 1);
      assert.deepStrictEqual(yield* queuedFor(admin), []);
      const withdraw = World.onAccount(id, DataRequests.withdraw(first));
      assert.strictEqual(yield* Desk.answerOf(withdraw), "data_request_over");
      yield* ask(id, "erasure");
    }),
  );

  test.effect("is nobody else's", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      const asked = yield* ask(id, "access");
      assert.strictEqual(yield* Desk.answerOf(World.onAccount(other.id, DataRequests.withdraw(asked))), "NotFound");
      assert.deepStrictEqual((yield* ownOf(other.id)).requests, []);
    }),
  );

  test.effect("is answered as what it asks for", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const access = yield* ask(id, "access");
      const erasure = yield* ask(id, "erasure");
      const refusal = { grounds: ["law" as const], words: "" };
      const answers = [
        byStaff(access, DataRequests.decline(access, refusal)),
        byStaff(erasure, DataRequests.tell(erasure, { words: "", ...without })),
      ];
      assert.deepStrictEqual(yield* Effect.forEach(answers, Desk.answerOf), ["NotFound", "NotFound"]);
    }),
  );

  test.effect("waits once in the account that two have become", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const other = yield* World.addCustomer("Grace Hopper");
      yield* ask(id, "erasure", "Ada");
      yield* ask(other.id, "erasure", "Grace");
      yield* ask(other.id, "access");
      yield* operation(Merging.merge(other.id, id));
      const requests = Effect.map(ownOf(id), (own) => Array.map(own.requests, Struct.pick(["kind", "words"])));
      assert.deepStrictEqual(yield* requests, [
        { kind: "access", words: "" },
        { kind: "erasure", words: "Ada" },
      ]);
    }),
  );

  test.effect("can take longer, but not without end", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const asked = yield* ask(id, "access");
      const { latest } = yield* inquiry(DataRequests.view(asked));
      assert.strictEqual(latest, "2025-04-09");
      const postpone = (until: string) =>
        Desk.answerOf(byStaff(asked, DataRequests.postpone(asked, { until: day(until), reason: "Much to look up" })));
      assert.strictEqual(yield* postpone("2025-02-12"), "data_request_day");
      assert.strictEqual(yield* postpone("2025-04-10"), "data_request_day");
      assert.strictEqual(yield* postpone("2025-04-09"), "done");
      World.isWith(yield* latestOf(id), { dueOn: "2025-04-09", postponedFor: "Much to look up", state: "waiting" });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("DataRequestPostponed"), 1);
    }),
  );

  test.effect("names what speaks against an erasure, which staff decline with their reasons", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      yield* World.order(id, { products: [World.cartProduct(product)] });
      const asked = yield* ask(id, "erasure");
      const { grounds } = yield* inquiry(DataRequests.view(asked));
      assert.deepStrictEqual(grounds, ["contract", "claims"]);
      yield* byStaff(asked, DataRequests.decline(asked, { grounds, words: "Cancel the order first." }));
      assert.strictEqual((yield* latestOf(id)).state, "declined");
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ErasureDeclined"), 1);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A customer who wants to be erased", (test) => {
  test.effect("closes the account with that wish, and hears the day of it", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      yield* World.onAccount(id, Closing.close({ erases: true }));
      const asked = yield* latestOf(id);
      assert.strictEqual(asked.state, "waiting");
      assert.isTrue((yield* inquiry(DataRequests.view(asked.id))).isClosed);

      // Nobody is erased without having heard of it.
      const erase = World.onAccount(id, Closure.erase({ name: "Ada Lovelace", withUsers: true }));
      assert.strictEqual(yield* Desk.answerOf(erase), "erasure_untold");
      yield* World.onAccount(id, Closure.eraseOn({ day: day("2025-02-01") }));
      World.isWith(yield* latestOf(id), { state: "planned", erasesOn: "2025-02-01" });
      assert.deepStrictEqual(yield* queuedFor(admin), []);
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ErasurePlanned"), 1);

      // A day that is taken back leaves the request to staff again.
      yield* World.onAccount(id, Closure.eraseOn({ day: null }));
      assert.strictEqual((yield* latestOf(id)).state, "waiting");
      assert.deepStrictEqual(yield* queuedFor(admin), [asked.id]);
    }),
  );

  test.effect("hears the day as well if staff had chosen it before they asked", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const admin = yield* Desk.addAdmin("Ada");
      const closure = {
        closesOn: day("2025-02-01"),
        erasesOn: day("2025-03-01"),
        cause: "wish",
        isMailed: false,
      } as const;
      yield* World.onAccount(id, Closure.plan(closure)).pipe(Desk.asAdmin(admin));
      yield* ask(id, "erasure");
      World.isWith(yield* latestOf(id), { state: "planned", erasesOn: "2025-03-01" });
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("ErasurePlanned"), 1);
    }),
  );

  test.effect("does not close the account with a wish that waits already", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      yield* ask(id, "erasure", "All of it, please");
      yield* World.onAccount(id, Closing.close({ erases: true }));
      const { requests } = yield* ownOf(id);
      assert.deepStrictEqual(Array.map(requests, Struct.get("words")), ["All of it, please"]);
    }),
  );

  test.effect("leaves behind that they asked, and not a word of theirs", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer();
      const access = yield* ask(id, "access", "Who gets my address?");
      // Staff are told by mail what was asked. Such a mail names the request, and not whose it is.
      const told = { mailId: MailId.make(access), names: [access], subject: "Ada Lovelace asks for information" };
      const mail = { ...told, isOwn: false, message: "StaffDataRequest" as const, kind: "staff" as const };
      const sent = {
        ...mail,
        ...Post.kept(Email.make("grace@example.com"), "Who gets my address?"),
        language: "en" as const,
      };
      const adminId = yield* Desk.addAdmin("Grace");
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          yield* writer.insert(tables.emailLogs).values(sent);
          yield* writer.insert(tables.digestEntries).values({ ...told, adminId, createdAt: yield* DateTime.now });
        }),
      );
      yield* byStaff(access, DataRequests.postpone(access, { until: day("2025-03-01"), reason: "Ada is ill" }));
      yield* byStaff(access, DataRequests.tell(access, { words: "Only Ada.", ...without }));
      yield* goes(id, "2025-02-01");
      yield* World.liveThrough("2025-02-02");
      const { read } = yield* Database;
      const kept = yield* read.query.dataRequests.findMany({ where: { customerId: id }, orderBy: { id: "asc" } });
      assert.deepStrictEqual(Array.map(kept, Struct.pick(["kind", "words", "postponedFor", "answer"])), [
        { kind: "access", words: "", postponedFor: "", answer: { _tag: "Told", words: "", ...without } },
        { kind: "erasure", words: "", postponedFor: null, answer: null },
      ]);
      const { entries } = yield* inquiry(DataRequests.list({ kind: "erasure" }));
      assert.deepStrictEqual(Array.map(entries, Struct.get("state")), ["erased"]);
      const mails = [yield* read.$count(tables.emailLogs), yield* read.$count(tables.digestEntries)];
      assert.deepStrictEqual(mails, [0, 0]);
    }),
  );
});
