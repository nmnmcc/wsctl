import { assert, layer } from "@effect/vitest";
import { getTableColumns, getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import { Array, Effect, Exit, Record, Ref, Stream, String, Struct } from "effect";

import type { Refused } from "#domain/Errors";
import type { RecordId } from "#domain/Matter";
import type { ClosedFile } from "#domain/Stores";
import { usualDelivery } from "#domain/Templates";
import { Email } from "#domain/Text";
import { enclosed, sending, withFiles } from "#server/Attachments";
import * as Categories from "#server/Categories";
import * as CustomerFiles from "#server/CustomerFiles";
import { Database, Writer } from "#server/database/Database";
import * as schema from "#server/database/schema/index";
import * as Downloads from "#server/Downloads";
import * as DownloadVersions from "#server/DownloadVersions";
import * as Health from "#server/Health";
import { Jobs } from "#server/Jobs";
import * as Look from "#server/Look";
import { unreachable } from "#server/modules/ModuleError";
import { Scanner, type Scanning } from "#server/modules/Scanner";
import { inquiry, operation, withAccount } from "#server/Operation";
import * as Pictures from "#server/Pictures";
import * as Scans from "#server/stores/Scans";
import * as Support from "#server/Support";
import * as Templates from "#server/Templates";

import { addAdmin, addDepartment, answerOf, stored, upload } from "../../support/desk.ts";
import * as Post from "../../support/mail.ts";
import * as World from "../../support/world.ts";

/** A scanner that takes files of so many letters, and knows by one word what is harmful. */
const playing = Effect.gen(function* () {
  const isAway = yield* Ref.make(false);
  const most = yield* Ref.make(30);
  const there = Effect.flatMap(Ref.get(isAway), (away) => (away ? unreachable("ECONNREFUSED") : Effect.void));
  const scanning: Scanning = {
    scan: (content) =>
      Effect.gen(function* () {
        yield* there;
        const text = yield* Stream.mkString(Stream.decodeText(content));
        if (text.length > (yield* Ref.get(most))) return { _tag: "TooLarge" };
        return String.includes("harmful")(text) ? { _tag: "Found", what: "Win.Test.Harmful-1" } : { _tag: "Passed" };
      }),
    about: Effect.as(there, "Played 1.0"),
  };
  return { isAway, most, by: Effect.provideService(Scanner, scanning) };
});

/** Opens a ticket as a guest, with a file for each of the texts. */
const ask = Effect.fnUntraced(function* (...texts: ReadonlyArray<string>) {
  const departmentId = yield* addDepartment(`Support for ${Array.join(texts, ", ")}`);
  const guest = { name: "Ada", email: Email.make("ada@example.com"), language: "en" } as const;
  const question = { subject: "Help", message: "Please", answers: {} };
  return yield* Support.openAsGuest(
    { ...guest, ...question, departmentId },
    Array.map(texts, (text) => upload(`${text}.txt`, text)),
  );
});

const attached = Database.use(({ read }) => read.query.attachments.findMany({ orderBy: { id: "asc" } }));
/** What somebody is told who wants to have each of the files. */
const loaded = Effect.flatMap(
  attached,
  Effect.forEach((file) => Effect.map(answerOf(sending(file)), (answer): [string, string] => [file.name, answer])),
);
/** How many mails about it have gone to staff. */
const told = Effect.andThen(World.work, World.mailsOf("StaffFilesHeld"));
const logged = Effect.map(
  Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })),
  Array.flatMap(({ activity }) => (activity._tag === "FileHeld" || activity._tag === "FileReleased" ? [activity] : [])),
);

const listed = (before?: RecordId) => inquiry(Scans.closed(before === undefined ? {} : { before }));

const logo = (text: string) =>
  Look.take("logo", {
    name: "logo.svg",
    content: Stream.make(
      new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 1"><!--${text}--></svg>`),
    ),
  });

layer(World.layer, { buildPerTest: true })("What a scanner says of files", (test) => {
  test.effect("holds what is harmful, tells staff of it, and lets it through once they say so", () =>
    Effect.gen(function* () {
      const { by } = yield* playing;
      const { id } = yield* by(ask("fine", "harmful"));
      assert.deepStrictEqual(yield* loaded, [
        ["fine.txt", "done"],
        ["harmful.txt", "file_held"],
      ]);
      assert.strictEqual(yield* told, 1);
      const held = { name: "harmful.txt", scan: { _tag: "Found", what: "Win.Test.Harmful-1" } } as const;
      assert.deepStrictEqual(yield* logged, [{ _tag: "FileHeld", ...held }]);

      const [closed, ...more] = (yield* listed()).entries;
      assert.isEmpty(more);
      assert.isDefined(closed);
      assert.deepStrictEqual(Struct.omit(closed, ["id", "storedAs"]), {
        name: held.name,
        size: "harmful".length,
        scan: held.scan,
        kind: "attachments",
        place: { _tag: "Ticket", id },
      });
      // It is still the same, and still closed.
      assert.deepStrictEqual(yield* by(Scans.again(closed.storedAs)), closed.scan);
      assert.strictEqual(yield* told, 1);

      yield* operation(Scans.release(closed.storedAs));
      assert.deepStrictEqual(yield* loaded, [
        ["fine.txt", "done"],
        ["harmful.txt", "done"],
      ]);
      assert.deepStrictEqual(yield* logged, [
        { _tag: "FileHeld", ...held },
        { _tag: "FileReleased", name: held.name },
      ]);
      assert.isEmpty((yield* listed()).entries);
      // Nobody opens a file that is open, or one that is not there.
      assert.strictEqual(yield* answerOf(operation(Scans.release(closed.storedAs))), "NotFound");
      assert.strictEqual(yield* answerOf(by(Scans.again(closed.storedAs))), "NotFound");
    }),
  );

  test.effect("has a file and its record, or neither if staff cannot be told of what was found in it", () =>
    Effect.gen(function* () {
      const { by } = yield* playing;
      const jobs = yield* Jobs;
      const broken = Jobs.of({
        ...jobs,
        mail: (recipient, message) =>
          message._tag === "StaffFilesHeld" ? Effect.die("no room") : jobs.mail(recipient, message),
      });
      assert.isTrue(Exit.isFailure(yield* Effect.exit(by(ask("harmful")).pipe(Effect.provideService(Jobs, broken)))));
      assert.lengthOf(yield* attached, (yield* stored).length);
    }),
  );

  test.effect("looks again at any file that is closed, however many there are, and lists all of them", () =>
    Effect.gen(function* () {
      const { by } = yield* playing;
      yield* by(ask("harmful"));
      const [file] = yield* attached;
      assert.isDefined(file);
      const others = Array.makeBy(120, (at) => ({
        ...file,
        name: `${at}.txt`,
        storedAs: `${String.padStart(8, "0")(`${at}`)}-0000-4000-8000-000000000000`,
      }));
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          yield* writer.delete(schema.attachments);
          yield* writer.insert(schema.attachments).values(Array.map([...others, file], Struct.omit(["id"])));
        }),
      );
      assert.deepStrictEqual(yield* by(Scans.again(file.storedAs)), file.scan);
      const from = (
        before?: RecordId,
      ): Effect.Effect<ReadonlyArray<ClosedFile>, Refused, Effect.Services<ReturnType<typeof listed>>> =>
        Effect.gen(function* () {
          const { entries, isLast } = yield* listed(before);
          const last = entries.at(-1);
          return isLast || last === undefined ? entries : [...entries, ...(yield* from(last.id))];
        });
      assert.deepStrictEqual(Array.map(yield* from(), Struct.get("name")), [
        file.name,
        ...Array.reverse(Array.map(others, Struct.get("name"))),
      ]);
    }),
  );

  test.effect("has files wait while the scanner is away, and looks at them once it is there", () =>
    Effect.gen(function* () {
      const { by, isAway } = yield* playing;
      yield* Ref.set(isAway, true);
      yield* by(ask("fine", "harmful"));
      const waiting: Array<[string, string]> = [
        ["fine.txt", "file_waiting"],
        ["harmful.txt", "file_waiting"],
      ];
      assert.deepEqual(yield* loaded, waiting);
      yield* by(Scans.run);
      assert.deepEqual(yield* loaded, waiting);
      const silent = { _tag: "Silent", detail: "ECONNREFUSED" } as const;
      assert.deepStrictEqual(yield* by(Scans.state), silent);
      const { findings } = yield* by(inquiry(Health.state));
      assert.deepInclude(findings, { _tag: "ScannerSilent", detail: silent.detail });

      yield* Ref.set(isAway, false);
      yield* by(Scans.run);
      yield* by(Scans.run);
      assert.deepStrictEqual(yield* loaded, [
        ["fine.txt", "done"],
        ["harmful.txt", "file_held"],
      ]);
      assert.strictEqual(yield* told, 1);
      assert.lengthOf(yield* logged, 1);
      const { fine } = yield* by(inquiry(Health.state));
      assert.include(fine, "ScannerSilent");
    }),
  );

  test.effect(
    "lets go of what waits once there is no scanner any more, and of nothing in which something was found",
    () =>
      Effect.gen(function* () {
        const { by, isAway } = yield* playing;
        yield* by(ask("harmful"));
        yield* Ref.set(isAway, true);
        yield* by(ask("late"));
        yield* Scans.run;
        assert.deepStrictEqual(yield* loaded, [
          ["harmful.txt", "file_held"],
          ["late.txt", "done"],
        ]);
        const { findings, fine } = yield* inquiry(Health.state);
        assert.isFalse(Array.some(findings, ({ _tag }) => _tag === "ScannerSilent"));
        assert.notInclude(fine, "ScannerSilent");
      }),
  );

  test.effect("holds what is too large for the scanner until it takes larger ones, and tells staff of it", () =>
    Effect.gen(function* () {
      const { by, most } = yield* playing;
      const long = String.repeat(10)("long");
      yield* by(ask(long));
      const [file] = (yield* listed()).entries;
      assert.isDefined(file);
      assert.deepStrictEqual(file.scan, { _tag: "TooLarge" });
      assert.strictEqual(yield* told, 1);
      assert.deepStrictEqual(yield* logged, [{ _tag: "FileHeld", name: `${long}.txt`, scan: { _tag: "TooLarge" } }]);
      yield* Ref.set(most, 100);
      assert.deepStrictEqual(yield* by(Scans.again(file.storedAs)), { _tag: "Passed" });
      assert.isEmpty((yield* listed()).entries);
    }),
  );

  test.effect("refuses what pages show at once, and keeps nothing of it", () =>
    Effect.gen(function* () {
      const { by, isAway } = yield* playing;
      const picture = by(
        withFiles([upload("a.png", "harmful")], (files) => Effect.forEach(files, Pictures.add), "pictures", "pictures"),
      );
      const refused = yield* Effect.flip(picture);
      assert.deepInclude(refused, { rule: "file_held", detail: "Win.Test.Harmful-1" });
      assert.strictEqual(yield* answerOf(by(logo("large"))), "file_held");
      yield* Ref.set(isAway, true);
      assert.strictEqual(yield* answerOf(picture), "file_unscanned");
      assert.strictEqual(yield* answerOf(by(logo(""))), "file_unscanned");
      assert.isEmpty(yield* stored);
    }),
  );

  test.effect("keeps a closed file from readers of the help, from customers and from mails", () =>
    Effect.gen(function* () {
      const { by } = yield* playing;
      const categoryId = yield* operation(
        Categories.add({ parentId: null, name: { en: "Files" }, readers: "everyone", position: 0 }),
      );
      const download = { categoryId, title: { en: "Tool" }, body: {}, position: 0 } as const;
      const version = { ...World.version, url: null };
      const downloadId = yield* by(
        withFiles(
          [upload("tool.zip", "harmful")],
          ([file]) => Downloads.add({ ...download, version, access: { _tag: "Everyone" } }, file),
          "downloads",
          "downloads",
        ),
      );
      const reader = { language: "en", customer: null } as const;
      assert.strictEqual(yield* answerOf(inquiry(Downloads.find(downloadId, reader))), "NotFound");
      assert.isEmpty(yield* inquiry(Downloads.listIn(reader, [categoryId])));
      const { latest } = yield* inquiry(Downloads.record(downloadId));
      assert.deepStrictEqual(latest?.file?.scan, { _tag: "Found", what: "Win.Test.Harmful-1" });
      assert.strictEqual(yield* answerOf(inquiry(DownloadVersions.sendingOwn(downloadId))), "file_held");

      const { id: customerId } = yield* World.addCustomer();
      const contract = { title: "Contract", standing: "shared", signBy: null, serviceId: null } as const;
      yield* by(
        withFiles(
          [upload("contract.pdf", "harmful")],
          (files) => withAccount(customerId)(CustomerFiles.add(contract, files)),
          "accounts",
          "downloads",
        ),
      );
      const [own] = yield* inquiry(CustomerFiles.list(customerId));
      assert.isDefined(own);
      assert.strictEqual(own.scan._tag, "Found");
      assert.strictEqual(yield* answerOf(inquiry(CustomerFiles.download(customerId, own.id))), "file_held");

      const terms = [upload("terms.pdf", "harmful"), upload("prices.pdf", "fine")];
      const kept = yield* by(
        withFiles(
          terms,
          (files) => Effect.as(Templates.deliver("InvoiceCreated", { ...usualDelivery, files: [] }, files), files),
          "mails",
          "messages",
        ),
      );
      const along = Array.getSomes(yield* Effect.forEach(kept, enclosed));
      assert.deepStrictEqual(Array.map(along, Struct.get("name")), ["prices.pdf"]);

      const places = Array.map((yield* listed()).entries, ({ place }) => place._tag);
      assert.sameMembers(places, ["Download", "Customer", "Template"]);
    }),
  );

  test("knows of every table that says it of its files", () => {
    const saying = Array.flatMap(Record.values(schema), (table) =>
      is(table, PgTable) && "scan" in getTableColumns(table) ? [getTableName(table)] : [],
    );
    assert.sameMembers(Array.map(Scans.scanned, getTableName), saying);
  });
});

layer(Post.layer, { buildPerTest: true })("The mail about files that nobody can load", (test) => {
  test.effect("says why, of what is too large as well", () =>
    Effect.gen(function* () {
      const { by } = yield* playing;
      yield* addAdmin("Ada", [], { notices: { security: "now" } });
      yield* by(ask("harmful", String.repeat(10)("long")));
      yield* World.work;
      const { subject, text } = yield* Post.letterTo("ada@staff.example");
      assert.strictEqual(subject, "Uploaded files blocked by the virus check");
      assert.include(text, "Win.Test.Harmful-1 and Blocked: too large for the virus check");
    }),
  );
});
