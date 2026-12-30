import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Predicate, Record, Ref, Stream, Struct } from "effect";

import type * as Internet from "#demo/Internet";
import { addDays, CalendarDate } from "#domain/CalendarDate";
import type { DownloadAccess, DownloadFilter, DownloadInput, NewVersion } from "#domain/Downloads";
import type { CustomerId, DownloadId, DownloadVersionId, ProductId, ServiceId } from "#domain/Ids";
import * as Attachments from "#server/Attachments";
import * as Categories from "#server/Categories";
import * as Content from "#server/Content";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Downloads from "#server/Downloads";
import * as DownloadVersions from "#server/DownloadVersions";
import * as Feeds from "#server/Feeds";
import * as Health from "#server/Health";
import { inquiry, known, operation } from "#server/Operation";
import * as Products from "#server/Products";
import type { Reader } from "#server/Readers";
import { Storage } from "#server/stores/Storage";
import * as Stores from "#server/stores/Stores";
import { Tallies } from "#server/Tallies";

import { addAdmin, addClerk, answerOf, as, asAdmin, stored, upload } from "../support/desk.ts";
import * as World from "../support/world.ts";

const addCategory = (values: Partial<Parameters<typeof Categories.add>[0]> = {}) =>
  operation(Categories.add({ parentId: null, name: { en: "Files" }, readers: "everyone", position: 0, ...values }));

const everyone: DownloadAccess = { _tag: "Everyone" };
const elsewhere = World.version.url;

const describe = (
  categoryId: DownloadInput["categoryId"],
  title: string,
  values: Partial<DownloadInput> = {},
): DownloadInput => ({ categoryId, title: { en: title }, body: {}, access: everyone, position: 0, ...values });

/** A file on another server. */
const add = (
  categoryId: DownloadInput["categoryId"],
  title: string,
  { url = elsewhere, ...values }: Partial<DownloadInput> & { readonly url?: URL } = {},
) => operation(Downloads.add({ ...describe(categoryId, title, values), version: { ...World.version, url } }));

/** A file that is here. */
const put = (input: DownloadInput, text = "content") =>
  Attachments.withFiles(
    [upload("tool.zip", text)],
    ([file]) => Downloads.add({ ...input, version: { ...World.version, url: null } }, file),
    "downloads",
    "downloads",
  );

const release = (id: DownloadId, values: Partial<NewVersion> = {}) =>
  operation(DownloadVersions.add(id, { ...World.version, isReplacing: false, ...values }));
const putVersion = (id: DownloadId, text: string, values: Partial<NewVersion> = {}) =>
  Attachments.withFiles(
    [upload("tool.zip", text)],
    ([file]) => DownloadVersions.add(id, { ...World.version, isReplacing: false, ...values, url: null }, file),
    "downloads",
    "downloads",
  );

const stranger: Reader = { language: "en", customer: null };
const customer = (id: CustomerId, seesServices = true): Reader => ({
  language: "en",
  customer: { id, seesServices, seesMoney: true },
});

const asked = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.match(effect, {
    onFailure: (error) => (Predicate.hasProperty(error, "_tag") ? error._tag : "another error"),
    onSuccess: () => "done",
  });

const find = (id: DownloadId, reader: Reader) => asked(inquiry(Downloads.find(id, reader)));

/** What a reader gets who follows the link to a file, or to one of its versions. */
const loaded = (id: DownloadId, version?: DownloadVersionId, reader = stranger) =>
  Effect.gen(function* () {
    const found = yield* inquiry(Downloads.find(id, reader, version));
    return found._tag === "Elsewhere"
      ? found.url.href
      : `${found.file.name}: ${yield* Stream.mkString(Stream.decodeText(found.file.content))}`;
  });

const versionsOf = (id: DownloadId, before?: DownloadVersionId) =>
  Effect.map(inquiry(Downloads.versionsFor(id, stranger, { before })), Struct.get("entries"));
const numbersOf = (id: DownloadId) => Effect.map(versionsOf(id), Array.map(Struct.get("number")));
const recordsOf = (id: DownloadId) => Effect.map(inquiry(DownloadVersions.records(id)), Struct.get("entries"));

/** The titles of all files that somebody sees in the help. */
const seenBy = (reader: Reader) =>
  Effect.map(inquiry(Content.knowledgeBase(reader)), (sections) =>
    Array.flatMap(sections, ({ downloads }) => Array.map(downloads, ({ title }) => title.text)),
  );

/** The titles of the files that staff find so. */
const listed = (filter: DownloadFilter) =>
  Effect.map(inquiry(Downloads.records(filter)), ({ entries }) => Array.map(entries, ({ title }) => title.en));

const contentOf = (id: DownloadId, version?: DownloadVersionId) =>
  inquiry(DownloadVersions.sendingOwn(id, version)).pipe(
    Effect.flatMap(({ content }) => Stream.mkString(Stream.decodeText(content))),
  );

/** What was found of each file the last time that wsctl looked. */
const problems = Effect.map(inquiry(Downloads.records({})), ({ entries }) =>
  Record.fromEntries(
    Array.map(entries, ({ latest, title }) => [title.en ?? "", latest?.checked ? latest.checked.problem : undefined]),
  ),
);

const at = (host: string) => ({ url: new URL(`https://${host}/tool.zip`) });
const owners = (...products: ReadonlyArray<ProductId>) => ({ access: { _tag: "Owners", products } }) as const;

/** What the servers of files answer from now on. */
const play = (websites: Internet.Websites) => World.Outside.use((outside) => Ref.set(outside.websites, websites));

const count = (version: DownloadVersionId, ip: string) => Downloads.count(version).pipe(as({ _tag: "Guest", ip }));

const mark = (id: ServiceId, status: "completed" | "suspended") =>
  operation(Writer.use((writer) => writer.update(tables.services).set({ status }).where(eq(tables.services.id, id))));

layer(World.layer, { buildPerTest: true })("Downloads", (test) => {
  test.effect("gives each file to those that it is for", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const { id } = yield* World.addCustomer();
      const ids = yield* Effect.all({
        everyone: add(category, "A"),
        customers: add(category, "B", { access: { _tag: "Customers" } }),
        nobody: add(category, "C", { access: { _tag: "Nobody" } }),
      });
      assert.deepStrictEqual(yield* seenBy(stranger), ["A"]);
      assert.deepStrictEqual(yield* seenBy(customer(id)), ["A", "B"]);
      assert.strictEqual(yield* find(ids.everyone, stranger), "done");
      assert.strictEqual(yield* find(ids.customers, stranger), "Unauthorized");
      assert.strictEqual(yield* find(ids.customers, customer(id)), "done");
      assert.strictEqual(yield* find(ids.nobody, customer(id)), "NotFound");

      const inside = yield* addCategory({ readers: "customers" });
      const within = yield* add(inside, "D");
      assert.strictEqual(yield* find(within, stranger), "Unauthorized");
      assert.deepStrictEqual(yield* seenBy(stranger), ["A"]);
    }),
  );

  test.effect("gives what belongs to a product only to customers who have it", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const productId = yield* World.addProduct({ prices: { monthly: 500 } });
      const addonId = yield* World.addAddon(productId, 100, 0);
      const { id: owner } = yield* World.addCustomer("Ada");
      const { id: other } = yield* World.addCustomer("Grace");
      const service = yield* World.running(owner, productId);
      const own = yield* add(category, "With product", {
        access: { _tag: "Owners", products: [productId] },
      });
      const extra = yield* add(category, "With add-on", {
        access: { _tag: "Owners", products: [addonId] },
      });

      assert.deepStrictEqual(yield* seenBy(customer(owner)), ["With product"]);
      assert.deepStrictEqual(yield* seenBy(customer(other)), []);
      assert.strictEqual(yield* find(own, customer(owner)), "done");
      assert.strictEqual(yield* find(extra, customer(owner)), "NotFound");
      assert.strictEqual(yield* find(own, customer(other)), "NotFound");
      assert.strictEqual(yield* find(own, stranger), "Unauthorized");
      // A contact who may not see the services does not learn of them here.
      assert.deepStrictEqual(yield* seenBy(customer(owner, false)), []);
      assert.strictEqual(yield* find(own, customer(owner, false)), "NotFound");

      const ofService = (reader: Reader) =>
        Effect.map(
          inquiry(Downloads.ofService(service.id, reader)),
          Array.map(({ title }) => title.text),
        );
      assert.deepStrictEqual(yield* ofService(customer(owner)), ["With product"]);
      assert.deepStrictEqual(yield* ofService(customer(other)), []);

      // As long as it is there, a product that has files is not gone.
      assert.strictEqual(yield* answerOf(operation(Products.remove(addonId))), "in_use");

      yield* mark(service.id, "completed");
      assert.deepStrictEqual(yield* seenBy(customer(owner)), ["With product"], "it runs, and is paid in full");

      yield* mark(service.id, "suspended");
      assert.deepStrictEqual(yield* seenBy(customer(owner)), []);
      assert.deepStrictEqual(yield* ofService(customer(owner)), []);
      assert.strictEqual(yield* find(own, customer(owner)), "NotFound");
    }),
  );

  test.effect("gives nothing for an add-on as long as what it belongs to does not run", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const productId = yield* World.addProduct({ prices: { monthly: 500 } });
      const addonId = yield* World.addAddon(productId, 100, 0);
      const { id } = yield* World.addCustomer();
      const service = yield* World.running(id, productId, {
        products: [{ ...World.cartProduct(productId), addons: [{ productId: addonId, quantity: 1 }] }],
      });
      const { read } = yield* Database;
      const addon = yield* known(read.query.services.findFirst({ where: { parentId: service.id } }));
      const extra = yield* add(category, "With add-on", owners(addonId));
      const reader = customer(id);
      const given = Effect.all([
        seenBy(reader),
        Effect.map(
          Effect.forEach([service.id, addon.id], (of) => inquiry(Downloads.ofService(of, reader))),
          Array.map(Array.length),
        ),
        find(extra, reader),
      ]);
      assert.deepStrictEqual(yield* given, [["With add-on"], [1, 1], "done"]);
      yield* mark(service.id, "suspended");
      World.isWith(yield* World.serviceNow(addon.id), { status: "active" });
      assert.deepStrictEqual(yield* given, [[], [0, 0], "NotFound"]);
    }),
  );

  test.effect("gives readers the version that came out last, and the earlier ones by their own addresses", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const here = describe(category, "Tool");
      const nowhere = { ...here, version: { ...World.version, url: null } };
      assert.strictEqual(yield* answerOf(operation(Downloads.add(nowhere))), "download_empty");
      const id = yield* put(here, "first");
      assert.strictEqual(yield* loaded(id), "tool.zip: first");
      yield* operation(Downloads.edit(id, { ...here, title: { en: "Better tool" } }));
      assert.strictEqual(yield* loaded(id), "tool.zip: first");

      const second = yield* putVersion(id, "second", { number: "2.0" });
      assert.strictEqual(yield* loaded(id), "tool.zip: second");
      // One that came out before the others does not take their place, whenever it is added.
      yield* release(id, { number: "0.9", publishedOn: CalendarDate.make("2024-12-01") });
      assert.strictEqual(yield* loaded(id), "tool.zip: second");
      assert.deepStrictEqual(yield* numbersOf(id), ["2.0", null, "0.9"]);
      const [, first, old] = yield* versionsOf(id);
      assert.strictEqual(yield* loaded(id, first?.id), "tool.zip: first");
      assert.strictEqual(yield* loaded(id, old?.id), elsewhere.href);
      const [entry] = yield* inquiry(Downloads.listIn(stranger, [category]));
      assert.deepInclude(entry?.entry, { versions: 3 });
      assert.strictEqual(entry?.entry.latest.id, second);

      // A version is one of its own file alone.
      const other = yield* put(describe(category, "Other"));
      assert.strictEqual(yield* answerOf(loaded(other, second)), "NotFound");
      assert.strictEqual(yield* answerOf(contentOf(other, second)), "NotFound");

      yield* World.setDay("2025-01-20");
      const tomorrow = { publishedOn: CalendarDate.make("2025-01-21") };
      assert.strictEqual(yield* answerOf(release(id, tomorrow)), "version_in_future");
      assert.strictEqual(yield* answerOf(release(id, { number: "2.0" })), "download_versions_number_taken");
      assert.strictEqual(yield* answerOf(release(id, { url: null })), "download_empty");
    }),
  );

  test.effect("withdraws a version, so that the one before it is the latest again", () =>
    Effect.gen(function* () {
      const id = yield* put(describe(yield* addCategory(), "Tool"), "first");
      const second = yield* putVersion(id, "second", { number: "2.0" });
      yield* operation(DownloadVersions.withdraw(id, second));
      assert.strictEqual(yield* loaded(id), "tool.zip: first");
      assert.strictEqual(yield* answerOf(loaded(id, second)), "NotFound");
      assert.strictEqual(yield* contentOf(id, second), "second", "staff still have it");
      assert.strictEqual(yield* answerOf(operation(DownloadVersions.withdraw(id, second))), "NotFound");
      assert.deepStrictEqual(yield* listed({ search: "2.0" }), []);

      // Its number is free again, and it does not come back beside another one with that.
      const third = yield* putVersion(id, "third", { number: "2.0" });
      assert.strictEqual(
        yield* answerOf(operation(DownloadVersions.offer(id, second))),
        "download_versions_number_taken",
      );
      yield* operation(DownloadVersions.withdraw(id, third));
      yield* operation(DownloadVersions.offer(id, second));
      assert.strictEqual(yield* loaded(id), "tool.zip: second");
      assert.deepStrictEqual(yield* listed({ search: "2.0" }), ["Tool"]);

      const [, first] = yield* versionsOf(id);
      assert.isDefined(first);
      yield* Effect.forEach([first.id, second], (each) => operation(DownloadVersions.withdraw(id, each)));
      assert.deepStrictEqual(yield* seenBy(stranger), [], "nobody sees a file without any version");
      assert.strictEqual(yield* find(id, stranger), "NotFound");
      const { latest, versions } = yield* inquiry(Downloads.record(id));
      assert.deepStrictEqual({ latest, versions }, { latest: null, versions: 0 });
    }),
  );

  test.effect("finds files by their words, and counts each visitor once a day", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const id = yield* add(category, "Mail client", { body: { en: "For every computer" } });
      yield* add(category, "Secret client", { access: { _tag: "Nobody" } });
      const { downloads } = yield* inquiry(Content.search("client", stranger));
      assert.deepStrictEqual(
        Array.map(downloads, ({ title }) => title.text),
        ["Mail client"],
      );
      const [first] = yield* versionsOf(id);
      assert.isDefined(first);
      const second = yield* release(id, { number: "2.0" });
      yield* Effect.all(
        [
          count(first.id, "192.0.2.1"),
          count(first.id, "192.0.2.1"),
          count(first.id, "192.0.2.2"),
          count(second, "192.0.2.1"),
        ],
        { concurrency: 4 },
      );
      const counted = Effect.gen(function* () {
        const { downloads: ofFile } = yield* inquiry(Downloads.record(id));
        return [ofFile, Array.map(yield* recordsOf(id), Struct.get("downloads"))] as const;
      });
      // Whoever loads a file changes nothing, so that all that is kept for others stays as fresh as it was.
      assert.deepStrictEqual(yield* counted, [0, [0, 0]]);
      yield* Tallies.use(({ write }) => write);
      assert.deepStrictEqual(yield* counted, [3, [1, 2]]);
    }),
  );

  test.effect("sweeps out only the files that no record has", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const id = yield* put(describe(category, "Tool"));
      yield* putVersion(id, "second", { isReplacing: true });
      yield* asked(
        Attachments.withFiles([upload("lost.zip")], () => Effect.fail("nobody wants it"), "downloads", "downloads"),
      );
      const before = yield* stored;
      yield* World.setDay("2090-01-01");
      yield* Stores.sweep;
      assert.lengthOf(yield* stored, 2, "the file and the one that it took the place of");
      assert.isAtLeast(before.length, 2);
      yield* operation(Downloads.remove(id));
      yield* Stores.sweep;
      assert.lengthOf(yield* stored, 0);
    }),
  );

  test.effect("keeps a version for thirty days that was withdrawn", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const id = yield* put(describe(category, "Tool"), "first");
      yield* putVersion(id, "second one", { isReplacing: true });
      yield* World.setDay("2025-02-01");
      yield* release(id, { isReplacing: true, publishedOn: CalendarDate.make("2025-02-01") });
      const all = yield* recordsOf(id);
      assert.deepStrictEqual(
        Array.map(all, ({ file, keptUntil }) => [file?.size, keptUntil && DateTime.formatIsoDateUtc(keptUntil)]),
        [
          [undefined, null],
          [10, "2025-03-03"],
          [5, "2025-02-14"],
        ],
      );
      const [latest, second, first] = all;
      assert.isDefined(latest);
      assert.isDefined(second);
      assert.isDefined(first);
      assert.strictEqual(yield* contentOf(id, first.id), "first");
      assert.strictEqual(yield* answerOf(contentOf(id)), "NotFound", "it is elsewhere");
      assert.deepStrictEqual(yield* loaded(id), elsewhere.href);
      assert.lengthOf(yield* versionsOf(id), 1);

      yield* World.setDay("2025-02-20");
      assert.strictEqual(yield* answerOf(contentOf(id, first.id)), "NotFound");
      assert.strictEqual(yield* answerOf(operation(DownloadVersions.offer(id, first.id))), "NotFound");
      assert.lengthOf(yield* recordsOf(id), 2);
      assert.strictEqual(yield* World.dailyWork, 0);
      const rows = Database.use(({ read }) => read.query.downloadVersions.findMany({ columns: { id: true } }));
      assert.sameMembers(Array.map(yield* rows, Struct.get("id")), [latest.id, second.id]);
    }),
  );

  test.effect("goes through the versions in parts, the latest first", () =>
    Effect.gen(function* () {
      const id = yield* add(yield* addCategory(), "Tool");
      const first = CalendarDate.make("2025-01-14");
      const days = Array.makeBy(60, (index) => addDays(first, -index));
      yield* Effect.forEach(days, (day) => release(id, { number: day, publishedOn: day }));
      const part = yield* versionsOf(id);
      assert.lengthOf(part, 50);
      const last = part.at(-1);
      assert.isDefined(last);
      const rest = yield* versionsOf(id, last.id);
      const numbers = Array.map([...part, ...rest], Struct.get("number"));
      assert.deepStrictEqual(numbers, [null, ...days]);
    }),
  );

  test.effect("tells those who have the product of a new version, once, and only if staff want that", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const productId = yield* World.addProduct({ prices: { monthly: 500 } });
      const { id: owner } = yield* World.addCustomer("Ada");
      const { id: former } = yield* World.addCustomer("Grace");
      yield* World.addCustomer("Lena");
      yield* World.running(owner, productId);
      yield* World.running(owner, productId);
      const ended = yield* World.running(former, productId);
      yield* mark(ended.id, "suspended");
      const id = yield* add(category, "Tool", owners(productId));
      const told = Effect.gen(function* () {
        yield* Downloads.announce;
        yield* World.work;
        return yield* World.mailsOf("VersionReleased");
      });
      const quiet = yield* release(id, { number: "1.1" });
      assert.strictEqual(yield* told, 0);
      const second = yield* release(id, { number: "2.0", notes: { en: "It is **faster**." }, isAnnounced: true });
      assert.strictEqual(yield* told, 1, "one mail for both services");
      assert.strictEqual(yield* told, 1, "and none again");
      const mailed = Effect.map(recordsOf(id), (all) =>
        Record.fromEntries(Array.map(all, (version) => [version.number ?? "", version.mailed])),
      );
      assert.deepStrictEqual(yield* mailed, { "2.0": 1, "1.1": null, "": null });

      // Staff think better of it later, and what has gone out stays so.
      const said = { ...World.version, number: "1.1", isAnnounced: true };
      yield* operation(DownloadVersions.edit(id, quiet, said));
      yield* operation(DownloadVersions.edit(id, second, { ...said, number: "2.0", isAnnounced: false }));
      assert.strictEqual(yield* told, 2);
      assert.deepStrictEqual(yield* mailed, { "2.0": 1, "1.1": 1, "": null });
    }),
  );

  test.effect("tells nobody of a version that they cannot have yet or any more", () =>
    Effect.gen(function* () {
      const hidden = yield* addCategory({ readers: "nobody" });
      const productId = yield* World.addProduct({ prices: { monthly: 500 } });
      const { id: owner } = yield* World.addCustomer("Ada");
      yield* World.running(owner, productId);
      const tool = describe(hidden, "Tool", { access: { _tag: "Nobody" } });
      const id = yield* put(tool);
      yield* release(id, { number: "2.0", isAnnounced: true });
      const third = yield* release(id, { number: "3.0", isAnnounced: true });
      yield* operation(DownloadVersions.withdraw(id, third));
      const told = Effect.gen(function* () {
        yield* Downloads.announce;
        yield* World.work;
        return yield* World.mailsOf("VersionReleased");
      });
      assert.strictEqual(yield* told, 0, "it is for nobody");
      yield* operation(Downloads.edit(id, { ...tool, ...owners(productId) }));
      assert.strictEqual(yield* told, 0, "nobody sees its category");
      yield* operation(
        Categories.edit(hidden, { parentId: null, name: { en: "Files" }, readers: "customers", position: 0 }),
      );
      assert.strictEqual(yield* told, 1);
    }),
  );

  test.effect("tells feed readers of the versions of files that are for everyone", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const id = yield* add(category, "Tool & more");
      yield* release(id, { number: "2.0", notes: { en: "It is **faster**.", de: "Es ist **schneller**." } });
      const feed = yield* inquiry(Feeds.versions(id, "de"));
      assert.include(feed, ">Tool &amp; more 2.0</title>");
      assert.include(feed, "Es ist &lt;strong&gt;schneller&lt;/strong&gt;.");
      assert.include(feed, "<published>2025-01-15T");
      assert.include((yield* inquiry(Downloads.view(id, stranger))).path[0]?.name.text ?? "", "Files");
      assert.isTrue((yield* inquiry(Downloads.view(id, stranger))).hasFeed);

      const { id: customerId } = yield* World.addCustomer();
      const theirs = yield* add(category, "Theirs", { access: { _tag: "Customers" } });
      assert.strictEqual(yield* asked(inquiry(Feeds.versions(theirs, "en"))), "Unauthorized");
      assert.isFalse((yield* inquiry(Downloads.view(theirs, customer(customerId)))).hasFeed);
    }),
  );

  test.effect("looks every day whether files can be downloaded, and says so on the overview", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const findings = Effect.map(inquiry(Health.state), ({ findings: found }) =>
        Array.filter(found, ({ _tag }) => _tag === "FilesUnavailable"),
      );
      const addresses = ["203.0.113.7"];
      yield* play({
        "gone.example": { addresses, shows: null, status: 404 },
        "silent.example": { addresses: [], shows: null },
      });
      yield* add(category, "There", at("there.example"));
      const gone = yield* add(category, "Gone", at("gone.example"));
      yield* add(category, "Silent", at("silent.example"));
      const lost = yield* put(describe(category, "Lost"));
      yield* put(describe(category, "Here"));
      const { storedAs } = yield* known(
        Database.use(({ read }) => read.query.downloadVersions.findFirst({ where: { downloadId: lost } })),
      );
      yield* Storage.use(({ disk }) => disk.remove(storedAs ?? ""));
      assert.deepStrictEqual(yield* findings, []);
      assert.deepStrictEqual(yield* listed({ link: "fine" }), ["Here", "Lost"], "what was put here was there");

      yield* World.setDay("2025-01-16");
      assert.strictEqual(yield* World.dailyWork, 0);
      const refused = { _tag: "Refused", status: 404 } as const;
      assert.deepStrictEqual(yield* problems, {
        There: null,
        Gone: refused,
        Silent: { _tag: "Silent" },
        Lost: { _tag: "Missing" },
        Here: null,
      });
      assert.deepStrictEqual(yield* findings, [{ _tag: "FilesUnavailable", files: 3 }]);
      assert.deepStrictEqual(yield* listed({ link: "broken" }), ["Lost", "Silent", "Gone"]);
      assert.deepStrictEqual(yield* listed({ link: "fine" }), ["Here", "There"]);
      // All of them were asked today.
      assert.strictEqual(yield* DownloadVersions.checkAll, 0);

      // Of a new version nothing is known yet, and one that is withdrawn worries nobody.
      yield* release(gone, { ...at("there.example"), isReplacing: true });
      assert.isUndefined((yield* problems)["Gone"]);
      yield* putVersion(lost, "found", { isReplacing: true });
      assert.deepStrictEqual(yield* findings, [{ _tag: "FilesUnavailable", files: 1 }]);
      assert.strictEqual(yield* DownloadVersions.checkAll, 1);
      assert.isNull((yield* problems)["Gone"]);
    }),
  );

  test.effect("says for how many services a file is, to staff who may see services", () =>
    Effect.gen(function* () {
      const category = yield* addCategory();
      const productId = yield* World.addProduct({ prices: { monthly: 500 } });
      const addonId = yield* World.addAddon(productId, 100, 0);
      const { id: customerId } = yield* World.addCustomer("Ada");
      const both = yield* World.running(customerId, productId);
      const { invoice } = yield* World.order(customerId, {
        products: [{ ...World.cartProduct(addonId), parentId: both.id }],
      });
      yield* World.pay(invoice, "add-on");
      yield* World.work;
      yield* World.running(customerId, productId);
      const ids = yield* Effect.all({
        product: add(category, "Product", owners(productId)),
        addon: add(category, "Add-on", owners(addonId)),
        either: add(category, "Either", owners(productId, addonId)),
        everyone: add(category, "Everyone"),
      });
      const many = Effect.forEach(Record.values(ids), (id) =>
        Effect.map(inquiry(Downloads.record(id)), Struct.get("services")),
      );
      assert.deepStrictEqual(yield* many, [2, 1, 2, null]);
      yield* mark(both.id, "suspended");
      assert.deepStrictEqual(yield* many, [1, 0, 1, null]);

      yield* addAdmin("Ada");
      const writer = yield* addClerk("Grace", ["content"]);
      assert.deepStrictEqual(yield* many.pipe(asAdmin(writer)), [null, null, null, null]);
    }),
  );

  test.effect("shows staff the files that they look for", () =>
    Effect.gen(function* () {
      const [help, tools] = yield* Effect.all([addCategory(), addCategory({ name: { en: "Tools" } })]);
      yield* put(describe(help, "Manual", { access: { _tag: "Customers" } }));
      yield* add(tools, "Mail client", { access: { _tag: "Nobody" } });
      yield* add(tools, "Editor");
      assert.deepStrictEqual(yield* listed({}), ["Editor", "Mail client", "Manual"]);
      assert.deepStrictEqual(yield* listed({ access: "Nobody" }), ["Mail client"]);
      assert.deepStrictEqual(yield* listed({ categoryId: help }), ["Manual"]);
      assert.deepStrictEqual(yield* listed({ place: "here" }), ["Manual"]);
      assert.deepStrictEqual(yield* listed({ place: "elsewhere" }), ["Editor", "Mail client"]);
      // The name of a file and its address are as good as its title.
      assert.deepStrictEqual(yield* listed({ search: "tool" }), ["Editor", "Mail client", "Manual"]);
      assert.deepStrictEqual(yield* listed({ search: "files.example" }), ["Editor", "Mail client"]);
      assert.deepStrictEqual(yield* inquiry(Downloads.figures), {
        all: 3,
        access: { Everyone: 1, Customers: 1, Owners: 0, Nobody: 1 },
      });
    }),
  );
});
