/** The help of another system with its files, and what was sent with tickets there. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Record, Ref, Stream } from "effect";

import { Database } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Imports from "#server/Imports";
import { Storage } from "#server/stores/Storage";
import * as Stores from "#server/stores/Stores";

import { addAdmin, addDepartment } from "../../support/desk.ts";
import {
  bytes,
  inEarnest,
  outcomes,
  partly,
  plan,
  problems,
  type Records,
  run,
  trial,
  written,
} from "../../support/imports.ts";
import * as World from "../../support/world.ts";

const customer = { id: "7", email: "grace@navy.example", name: "Grace Hopper" };

/** Files as they come along, with how often each is read. */
const sent = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const readings = yield* Ref.make(Record.map(files, () => 0));
  const enclosures: Imports.Enclosures = new Map(
    Array.map(Record.toEntries(files), ([name, text]) => [
      name,
      Stream.unwrap(
        Effect.as(
          Ref.update(readings, (counts) => ({ ...counts, [name]: (counts[name] ?? 0) + 1 })),
          Stream.succeed(bytes(text)),
        ),
      ),
    ]),
  );
  return { enclosures, readings: Ref.get(readings) };
});

const importing = (records: Records, enclosures: Imports.Enclosures, mode = inEarnest) =>
  Imports.perform(written(records), plan(), mode, enclosures);

/** What lies where the files are kept. */
const lying = Storage.use(({ disk }) =>
  Effect.map(
    Stream.runCollect(disk.list),
    Array.map(({ name }) => name),
  ),
);

const textOf = (storedAs: string) =>
  Stores.contentOf({ storedAs, storeId: null }).pipe(Stream.decodeText, Stream.mkString);

const ticket = {
  id: "9",
  customer: "7",
  department: "Support",
  subject: "It is slow",
  status: "open",
  openedAt: "2024-05-02 09:00",
};

const message = {
  id: "90",
  ticket: "9",
  author: "customer",
  writtenAt: "2024-05-02 09:00",
  message: "See the picture.",
};

layer(World.layer, { buildPerTest: true })("The help of another system", (it) => {
  it.effect("comes with its categories one within the other, whatever their order, and with what readers said", () =>
    Effect.gen(function* () {
      const categories = [
        { id: "3", within: "2", name: "Telephones" },
        { id: "1", name: "Mail", readers: "customers" },
        { id: "2", within: "1", name: "Devices" },
      ];
      const article = {
        id: "5",
        category: "3",
        title: "How to add a mailbox",
        body: "Open the **settings**.",
        publishedAt: "2024-03-01 10:00",
      };
      const articles = [
        { ...article, views: "120", useful: "14", useless: "2" },
        { ...article, id: "6", category: "", title: "Nowhere" },
      ];
      const report = yield* run({ categories, articles }, partly);
      assert.deepEqual(problems(report), [["articles:3 category", "Field"]]);

      const { read } = yield* Database;
      const sections = yield* read.query.categories.findMany({
        columns: { id: true, name: true, parentId: true, readers: true },
      });
      const named = (name: string) =>
        Effect.fromOption(Array.findFirst(sections, (section) => section.name["en"] === name)).pipe(Effect.orDie);
      const mail = yield* named("Mail");
      const devices = yield* named("Devices");
      World.isWith(mail, { parentId: null, readers: "customers" });
      World.isWith(devices, { parentId: mail.id, readers: "everyone" });
      World.isWith(yield* named("Telephones"), { parentId: devices.id });
      const [one] = yield* read.query.articles.findMany();
      World.isWith(one, { views: 120, useful: 14, useless: 2, categoryId: (yield* named("Telephones")).id });

      // What comes later finds the categories that came before.
      const later = yield* run({
        categories: [...categories, { id: "4", within: "3", name: "Tablets" }],
        articles: [{ ...article, id: "7", category: "2", title: "Another one" }],
      });
      assert.deepEqual(problems(later), []);
      assert.strictEqual(outcomes(later)["categories 3"], "known");
      assert.strictEqual(yield* read.$count(tables.categories), 4);
    }),
  );

  it.effect("has no categories within each other in a circle, nor what is in one of them", () =>
    Effect.gen(function* () {
      const categories = [
        { id: "1", within: "2", name: "Mail" },
        { id: "2", within: "1", name: "Devices" },
        { id: "3", within: "2", name: "Telephones" },
        { id: "4", name: "Domains" },
      ];
      const report = yield* run({ categories }, partly);
      assert.deepEqual(problems(report), [
        ["categories:2 within", "Rule"],
        ["categories:3 within", "Rule"],
        ["categories:4 within", "Rule"],
      ]);
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.categories), 1);
    }),
  );

  it.effect("takes the files along that somebody is to download, and no others", () =>
    Effect.gen(function* () {
      const { enclosures, readings } = yield* sent({ "setup.exe": "MZ", "left.txt": "Nobody asks for it" });
      const download = {
        category: "1",
        title: "Mail program",
        readers: "everyone",
        version: "2.1",
        publishedOn: "2024-04-01",
      };
      const records: Records = {
        categories: [{ id: "1", name: "Mail" }],
        products: [{ id: "11", productGroup: "Web hosting", name: "Large", kind: "hosting" }],
        downloads: [
          { ...download, id: "1", file: "setup.exe" },
          { ...download, id: "2", url: "https://downloads.example.com/setup.exe", readers: "" },
          { ...download, id: "3", file: "setup.exe", readers: "", products: "11" },
        ],
      };
      const tried = yield* importing(records, enclosures, trial);
      assert.deepEqual(problems(tried), []);
      assert.deepEqual(yield* readings, { "setup.exe": 0, "left.txt": 0 });
      assert.deepEqual(yield* lying, []);

      const done = yield* importing(records, enclosures);
      assert.isTrue(done.isDone);
      assert.deepEqual(yield* readings, { "setup.exe": 2, "left.txt": 0 });
      const { read } = yield* Database;
      const offered = yield* read.query.downloads.findMany({ with: { versions: true } });
      assert.sameMembers(
        Array.map(offered, ({ access }) => access),
        ["Everyone", "Nobody", "Owners"],
      );
      const open = yield* Effect.orDie(
        Effect.fromOption(Array.findFirst(offered, ({ access }) => access === "Everyone")),
      );
      const [version] = open.versions;
      World.isWith(version, { number: "2.1", publishedOn: "2024-04-01", size: 2 });
      assert.strictEqual(yield* textOf(version?.storedAs ?? ""), "MZ");
    }),
  );

  it.effect("says which files are missing, and that one is in one place", () =>
    Effect.gen(function* () {
      const download = { category: "1", title: "Mail program" };
      const report = yield* run(
        {
          categories: [{ id: "1", name: "Mail" }],
          downloads: [
            { ...download, id: "1", file: "../../etc/passwd" },
            { ...download, id: "2" },
            { ...download, id: "3", file: "setup.exe", url: "https://downloads.example.com/setup.exe" },
            { ...download, id: "4", url: "https://downloads.example.com/setup.exe", publishedOn: "2999-01-01" },
          ],
        },
        partly,
      );
      assert.deepEqual(problems(report), [
        ["downloads:2 file", "NoFile"],
        ["downloads:3 file", "Field"],
        ["downloads:4 file", "NoFile"],
        ["downloads:4 file", "Field"],
        ["downloads:5 publishedOn", "Rule"],
      ]);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("What was sent with tickets", (it) => {
  const records: Records = {
    customers: [customer],
    tickets: [ticket],
    messages: [message],
    attachments: [{ id: "1", reply: "90", file: "90-0.txt", name: "slow/page.txt" }],
  };

  it.effect("comes with the message, under the name that it had", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      yield* addAdmin("Ada");
      const { enclosures } = yield* sent({ "90-0.txt": "ten seconds" });
      const done = yield* importing(records, enclosures);
      assert.deepEqual(problems(done), []);
      const { read } = yield* Database;
      const [attachment] = yield* read.query.attachments.findMany({ with: { reply: true } });
      World.isWith(attachment, { name: "page.txt", size: 11, createdAt: attachment?.reply?.createdAt });
      assert.strictEqual(yield* textOf(attachment?.storedAs ?? ""), "ten seconds");

      // Another one of a message that came before.
      const more = yield* sent({ "90-1.txt": "twelve" });
      const later = yield* importing(
        { ...records, attachments: [{ id: "2", reply: "90", file: "90-1.txt" }] },
        more.enclosures,
      );
      assert.strictEqual(outcomes(later)["attachments 2"], "added");
      assert.strictEqual(yield* read.$count(tables.attachments), 2);
    }),
  );

  it.effect("writes no file if the import is refused, and keeps none if it fails on the way", () =>
    Effect.gen(function* () {
      yield* addDepartment("Support");
      const { enclosures, readings } = yield* sent({ "90-0.txt": "ten seconds" });
      const wrong = { ...records, customers: [customer, { ...customer, id: "8", name: "" }] };
      const refused = yield* importing(wrong, enclosures);
      assert.isFalse(refused.isDone);
      assert.isFalse(refused.isTrial);
      assert.deepEqual(yield* readings, { "90-0.txt": 0 });

      const broken: Imports.Enclosures = new Map([
        ["90-0.txt", Stream.succeed(bytes("ten seconds"))],
        ["90-1.txt", Stream.die("The disk is gone.")],
      ]);
      const both = {
        ...records,
        attachments: [...(records.attachments ?? []), { id: "2", reply: "90", file: "90-1.txt" }],
      };
      const exit = yield* Effect.exit(importing(both, broken));
      assert.strictEqual(exit._tag, "Failure");
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.tickets), 0);
      assert.deepEqual(yield* lying, []);
    }),
  );
});
