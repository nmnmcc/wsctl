/** What suppliers send to the operator as e-invoices, and to whom that goes on. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, type Duration, Effect, HashMap, Redacted, Ref, Stream, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { CalendarDate } from "#domain/CalendarDate";
import { ModuleName } from "#domain/Modules";
import { Email } from "#domain/Text";
import { Database } from "#server/database/Database";
import type { Letter } from "#server/mail/Mailer";
import * as Modules from "#server/Modules";
import type { Received } from "#server/modules/Inbox";
import { unreachable } from "#server/modules/ModuleError";
import { Scanner, type Scanning } from "#server/modules/Scanner";
import { inquiry, operation } from "#server/Operation";
import * as Receiving from "#server/Receiving";
import * as Scans from "#server/stores/Scans";

import { addAdmin, asAdmin, stored } from "../support/desk.ts";
import * as Post from "../support/mail.ts";
import * as World from "../support/world.ts";

const books = Email.make("books@example.com");
const source = ModuleName.make("einvoicebe");

const accessPoint = (enabled: boolean) =>
  Modules.save("accessPoint", {
    name: "einvoicebe",
    enabled,
    settings: { apiKey: Redacted.make("api-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d") },
  });

const file = (name: string, text: string) => ({ name, content: Stream.make(new TextEncoder().encode(text)) });

/** A supplier sends an invoice, which is at the access point now. */
const send = Effect.fnUntraced(function* (reference: string, others: Partial<Received> = {}) {
  const arrivedAt = yield* DateTime.now;
  const received: Received = {
    kind: "invoice",
    number: `RE-${reference}`,
    supplier: { name: "Rack & Power Ltd", taxId: "GB123456789" },
    issuedOn: CalendarDate.make("2024-12-30"),
    dueOn: CalendarDate.make("2025-01-30"),
    total: World.dollars(123_40),
    arrivedAt,
    files: [file(`${reference}.xml`, `<Invoice>${reference}</Invoice>`), file("terms.pdf", "%PDF terms")],
    ...others,
  };
  yield* World.Outside.use(({ suppliers }) => Ref.update(suppliers, HashMap.set(reference, received)));
});

/** A minute in which wsctl does what is due. */
const minute = Effect.gen(function* () {
  yield* Receiving.orderDue;
  yield* World.work;
  yield* Receiving.forwardDue;
  yield* World.work;
});
const later = (time: Duration.Input) => Effect.andThen(TestClock.adjust(time), minute);

const list = Effect.map(inquiry(Receiving.list({})), Struct.get("entries"));
const numbers = Effect.map(list, Array.map(Struct.get("number")));
const calls = (name: string) =>
  World.Outside.use(({ calls: all }) => Effect.map(Ref.get(all), Array.filter(String.startsWith(`${name} `))));
const enclosed = ({ enclosures }: Pick<Letter, "enclosures">) => Array.map(enclosures, Struct.get("name"));
const found = (search: string) => Effect.map(inquiry(Receiving.list({ search })), ({ entries }) => entries.length);

layer(Post.layer, { buildPerTest: true })("What suppliers send", (test) => {
  test.effect("is taken in once with all of its files, and sent on to whoever keeps the books", () =>
    Effect.gen(function* () {
      yield* World.setRules({ supplierInvoicesTo: books });
      yield* accessPoint(true);
      yield* send("doc-1");
      yield* minute;

      const [invoice, ...others] = yield* list;
      assert.deepStrictEqual(others, []);
      World.isWith(invoice, {
        kind: "invoice",
        number: "RE-doc-1",
        supplier: { name: "Rack & Power Ltd", taxId: "GB123456789" },
        source,
        total: World.dollars(123_40),
        forwardedTo: books,
      });
      assert.isNotNull(invoice?.forwardedAt);
      assert.deepStrictEqual(Array.map(invoice?.files ?? [], Struct.get("name")), ["doc-1.xml", "terms.pdf"]);
      const letter = yield* Post.onlyLetter;
      assert.strictEqual(letter.recipient, books);
      assert.include(letter.subject, "RE-doc-1");
      assert.include(letter.text, "Rack & Power Ltd");
      assert.deepStrictEqual(enclosed(letter), ["doc-1.xml", "terms.pdf"]);

      // The access point goes on naming it, as nothing is ever marked as read there.
      yield* send("doc-2", { kind: "credit_note" });
      yield* later("1 hour");
      assert.deepStrictEqual(yield* numbers, ["RE-doc-2", "RE-doc-1"]);
      assert.deepStrictEqual(yield* calls("fetched"), ["fetched doc-1", "fetched doc-2"]);
      assert.lengthOf(yield* Post.letters, 2);
    }),
  );

  test.effect("is asked for once an hour, a month back at first and some days back then", () =>
    Effect.gen(function* () {
      yield* minute;
      assert.deepStrictEqual(yield* calls("arrived"), []);
      yield* accessPoint(true);
      yield* minute;
      yield* minute;
      yield* later("59 minutes");
      yield* later("1 minute");
      assert.deepStrictEqual(yield* calls("arrived"), ["arrived 2024-12-16", "arrived 2025-01-08"]);
      assert.deepStrictEqual(Array.map(yield* inquiry(Receiving.inboxesNow), Struct.get("name")), [source]);
      yield* accessPoint(false);
      yield* later("1 day");
      assert.lengthOf(yield* calls("arrived"), 2);
      assert.deepStrictEqual(yield* inquiry(Receiving.inboxesNow), []);
    }),
  );

  test.effect("keeps nothing else back if one of them cannot be read, and is sent to nobody if nobody is named", () =>
    Effect.gen(function* () {
      yield* accessPoint(true);
      yield* send("doc-1", { files: [{ name: "doc-1.xml", content: Stream.fromEffect(unreachable("Broken off.")) }] });
      yield* send("doc-2");
      yield* minute;
      assert.deepStrictEqual(yield* numbers, ["RE-doc-2"]);
      assert.deepStrictEqual(yield* Post.letters, []);
      // Nothing of what was not taken in stays.
      assert.lengthOf(yield* stored, 2);
      // It is tried again by the same job, and then once more after an answer that was lost.
      yield* send("doc-1");
      const arrivals = yield* Database.use(({ read }) => read.query.arrivals.findMany({ columns: { id: true } }));
      for (const { id } of [...arrivals, ...arrivals]) yield* Receiving.takeIn(id);
      assert.deepStrictEqual(yield* numbers, ["RE-doc-1", "RE-doc-2"]);
      assert.lengthOf(yield* calls("fetched"), 3);
    }),
  );

  test.effect("goes to whomever staff want, whenever they want it, and only this one", () =>
    Effect.gen(function* () {
      yield* accessPoint(true);
      yield* send("doc-1");
      yield* send("doc-2");
      yield* minute;
      const one = Array.findFirst(yield* list, ({ number }) => number === "RE-doc-1");
      const { id } = yield* Effect.orDie(Effect.fromOption(one));
      yield* operation(Receiving.forward(id, books)).pipe(asAdmin(yield* addAdmin("Ada")));
      yield* World.work;
      const letter = yield* Post.onlyLetter;
      assert.strictEqual(letter.recipient, books);
      assert.include(letter.subject, "RE-doc-1");
      const logged = yield* Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } }));
      assert.deepStrictEqual(
        Array.map(
          Array.filter(logged, ({ activity }) => String.startsWith("SupplierInvoice")(activity._tag)),
          ({ activity }) => activity._tag,
        ),
        ["SupplierInvoiceReceived", "SupplierInvoiceReceived", "SupplierInvoiceForwarded"],
      );
    }),
  );

  test.effect("waits for the scanner, and does not take along what is harmful", () =>
    Effect.gen(function* () {
      const isAway = yield* Ref.make(true);
      const scanning: Scanning = {
        scan: (content) =>
          Effect.gen(function* () {
            if (yield* Ref.get(isAway)) return yield* unreachable("ECONNREFUSED");
            const text = yield* Stream.mkString(Stream.decodeText(content));
            return String.includes("harmful")(text) ? { _tag: "Found", what: "Test.1" } : { _tag: "Passed" };
          }),
        about: Effect.succeed("Played 1.0"),
      };
      const scanned = Effect.provideService(Scanner, scanning);
      yield* World.setRules({ supplierInvoicesTo: books });
      yield* accessPoint(true);
      yield* send("doc-1", { files: [file("doc-1.xml", "<Invoice/>"), file("terms.exe", "harmful")] });
      yield* scanned(minute);
      assert.deepStrictEqual(yield* numbers, ["RE-doc-1"]);
      assert.deepStrictEqual(yield* Post.letters, []);

      yield* Ref.set(isAway, false);
      yield* scanned(Scans.run);
      yield* scanned(minute);
      const letter = yield* Post.onlyLetter;
      assert.deepStrictEqual(enclosed(letter), ["doc-1.xml"]);
    }),
  );

  test.effect("is written on one line, whatever a supplier has typed", () =>
    Effect.gen(function* () {
      yield* accessPoint(true);
      yield* send("doc-1", { number: "A\u0000 1\n2", supplier: { name: "\u202EdtL\r\nBcc: all", taxId: null } });
      yield* minute;
      const [invoice] = yield* list;
      World.isWith(invoice, { number: "A 1 2", supplier: { name: "dtL Bcc: all", taxId: null } });
      assert.deepStrictEqual([yield* found("bcc"), yield* found("%")], [1, 0]);
    }),
  );
});
