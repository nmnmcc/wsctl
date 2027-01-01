/** Lists for mails in other programs: whom they are told of, and what becomes of a consent when somebody leaves there. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, type Duration, Effect, Layer, MutableRef, Option, Record, Schema, Struct } from "effect";
import { TestClock } from "effect/testing";

import type { AdminId, CustomerId } from "#domain/Ids";
import type { Subscriber } from "#domain/MailingLists";
import { ModuleName } from "#domain/Modules";
import { CountryCode, Email } from "#domain/Text";
import type { NewsChoice } from "#domain/Vocabulary";
import * as Failure from "#plugin/Failure";
import * as MailingList from "#plugin/MailingList";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import * as Accounts from "#server/Accounts";
import * as Connections from "#server/Connections";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Erasure from "#server/Erasure";
import * as MailingLists from "#server/MailingLists";
import * as Merging from "#server/Merging";
import * as Modules from "#server/Modules";
import { inquiry, operation } from "#server/Operation";

import { addAdmin, addClerk, answerOf, asAdmin } from "../support/desk.ts";
import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

/** Somebody as the program knows them. */
interface Reader {
  readonly email: Email;
  readonly leftAt: DateTime.Utc | null;
  readonly isOn: boolean;
  readonly told: Subscriber | null;
}

/** Everybody in the program by their number there, what it was asked to do, and what is wrong with it. */
const readers = MutableRef.make<Readonly<Record<string, Reader>>>({});
const did = MutableRef.make<ReadonlyArray<string>>([]);
const isAway = MutableRef.make(false);
const isLocked = MutableRef.make(false);
/** Addresses that it does not take. */
const fakes = MutableRef.make<ReadonlyArray<string>>([]);

const doing = (what: string) =>
  Effect.suspend(() => {
    if (MutableRef.get(isAway)) return Effect.fail(World.unreachable);
    if (MutableRef.get(isLocked)) return Failure.refused("This key is not valid.");
    MutableRef.update(did, Array.append(what));
    return Effect.void;
  });

const change = (reference: string, values: Partial<Reader>) =>
  Effect.sync(() => {
    MutableRef.update(
      readers,
      Record.map((reader, key) => (key === reference ? { ...reader, ...values } : reader)),
    );
  });

const addressOf = (name: string) => Email.make(`${name}@example.com`);

const off = (leftAt: string) => ({ isOn: false, leftAt: DateTime.makeUnsafe(leftAt) });

const house = MailingList.make({
  settings: Schema.Struct({ list: Setting.Line }),
  open: ({ list }) =>
    Effect.succeed({
      list: Effect.as(doing("list"), list),
      prepare: doing("prepare"),
      put: Effect.fnUntraced(function* (subscriber, known) {
        const { email } = subscriber;
        yield* doing(`put ${email}`);
        const all = MutableRef.get(readers);
        if (Array.contains(MutableRef.get(fakes), email)) return yield* Failure.refused("This looks like no address.");
        const found = Record.findFirst(all, (reader, key) => key === known?.reference || reader.email === email);
        const [reference, reader] = Option.getOrElse(found, () => [
          `r${Record.size(all) + 1}`,
          { email, leftAt: null, isOn: true, told: null },
        ]);
        MutableRef.set(readers, { ...all, [reference]: { ...reader, email, told: subscriber } });
        return { reference, leftAt: reader.leftAt };
      }),
      rejoin: (reference) =>
        Effect.andThen(doing(`rejoin ${reference}`), change(reference, { isOn: true, leftAt: null })),
      leave: (reference) => Effect.andThen(doing(`leave ${reference}`), change(reference, off("2025-01-15T12:00:00Z"))),
      forget: (reference) =>
        Effect.map(doing(`forget ${reference}`), () => {
          MutableRef.update(readers, Record.remove(reference));
        }),
      left: () =>
        Effect.map(doing("left"), () => Record.keys(Record.filter(MutableRef.get(readers), ({ isOn }) => !isOn))),
    }),
});

const post = Plugin.make({
  name: "post",
  texts: {
    en: {
      about: "A house of letters.",
      mailingLists: {
        letters: { label: "Letters", about: "It writes to many.", settings: { list: { label: "List" } } },
      },
    },
  },
  provides: { mailingLists: { letters: house } },
});

const letters = ModuleName.make("letters");
const save = (list = "news", enabled = true) =>
  Modules.save("mailingList", { name: letters, enabled, settings: { list } });

/** The program is in use, and nobody is in it yet. */
const opened = Effect.gen(function* () {
  MutableRef.set(readers, {});
  MutableRef.set(did, []);
  MutableRef.set(isAway, false);
  MutableRef.set(isLocked, false);
  MutableRef.set(fakes, []);
  yield* save();
});

/** What the program was asked to do with somebody when the clock has come round some time later. */
const later = Effect.fnUntraced(function* (time: Duration.Input = "15 minutes") {
  yield* TestClock.adjust(time);
  MutableRef.set(did, []);
  yield* MailingLists.run;
  return Array.filter(MutableRef.get(did), (what) => !Array.contains(["list", "left", "prepare"], what));
});

const on = () =>
  Array.map(Record.values(Record.filter(MutableRef.get(readers), ({ isOn }) => isOn)), Struct.get("email"));

const reads = (email: string, values: Parameters<typeof World.addCustomer>[1] = {}) =>
  World.addCustomer(email, { email: addressOf(email), marketing: "all", ...values });
const choose = (id: CustomerId, choice: NewsChoice) => World.onAccount(id, Accounts.chooseNews(choice));
const choiceOf = (id: CustomerId) =>
  Database.use(({ read }) => read.query.customers.findFirst({ where: { id }, columns: { marketing: true } })).pipe(
    Effect.map((found) => found?.marketing),
  );
/** What the log says of the consent of an account, the latest first. */
const consentsOf = (id: CustomerId) =>
  Database.use(({ read }) =>
    read.query.activities.findMany({ where: { customerId: id }, orderBy: { id: "desc" } }),
  ).pipe(
    Effect.map(
      Array.flatMap(({ activity }) =>
        activity._tag === "ConsentWithdrawn" || activity._tag === "ConsentGiven" ? [activity] : [],
      ),
    ),
  );
/** How the list does, as somebody of the staff sees it. */
const standingFor = (admin: AdminId) =>
  Effect.map(
    asAdmin(admin)(inquiry(Connections.account("mailingList", letters))),
    (connection) => connection.standing ?? undefined,
  );
const knownTo = (admin: AdminId) => Effect.map(standingFor(admin), (its) => its?.subscribers ?? undefined);
const moveTo = (id: CustomerId, email: string) =>
  operation(
    Writer.use((writer) =>
      writer
        .update(tables.customers)
        .set({ email: Email.make(email) })
        .where(eq(tables.customers.id, id)),
    ),
  );

/** Changes every account. */
const set = (values: Partial<typeof tables.customers.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(tables.customers).set(values)));

const world = World.layer.pipe(Layer.provide(Layer.succeed(World.Others, [post])));

layer(world, { buildPerTest: true })("A mailing list elsewhere", (test) => {
  test.effect("is told once of whoever wants every mail, and again when something about them changes", () =>
    Effect.gen(function* () {
      yield* opened;
      const { id: groupId } = yield* World.addGroup("Agencies", {});
      const productId = yield* World.addProduct({ prices: { monthly: 1000 } });
      const { id, ownerId } = yield* reads("ada", { groupId, address: addressIn("DE"), company: "Rechen GmbH" });
      // It has a second account with the same address, and both count together.
      const { id: second } = yield* reads("ada", { ownerId });
      yield* World.running(id, productId);
      yield* World.running(second, productId);
      yield* reads("quinn", { marketing: "quarterly" });
      yield* reads("nora", { marketing: "none" });
      yield* reads("cleo", { status: "closed" });

      assert.deepStrictEqual(yield* later(), ["put ada@example.com"]);
      const { told } = MutableRef.get(readers)["r1"] ?? {};
      assert.deepStrictEqual(told, {
        id,
        email: addressOf("ada"),
        name: "ada",
        company: "Rechen GmbH",
        language: "en",
        country: CountryCode.make("DE"),
        group: "Agencies",
        products: ["Plan 1"],
        orders: 2,
        lastOrderOn: World.begin,
        customerSince: told?.customerSince ?? World.begin,
        paid: World.dollars(2000),
      });
      assert.deepStrictEqual(yield* later(), []);
      assert.deepStrictEqual(yield* later("1 day"), []);

      yield* World.running(second, productId);
      // It is not its time yet.
      assert.deepStrictEqual(yield* later("5 minutes"), []);
      assert.deepStrictEqual(yield* later(), ["put ada@example.com"]);
      World.isWith(MutableRef.get(readers)["r1"]?.told ?? undefined, { orders: 3, paid: World.dollars(3000) });
    }),
  );

  test.effect("ends the consent of everybody with an address that leaves there, until one of them agrees again", () =>
    Effect.gen(function* () {
      yield* opened;
      const { id, ownerId } = yield* reads("ada");
      const { id: second } = yield* reads("ada", { ownerId, marketing: "quarterly" });
      const { id: other } = yield* reads("bob");
      assert.sameMembers(yield* later(), ["put ada@example.com", "put bob@example.com"]);
      const reference = Option.getOrThrow(
        Record.findFirst(MutableRef.get(readers), ({ email }) => email === "ada@example.com"),
      )[0];

      yield* change(reference, off("2025-01-15T12:20:00Z"));
      assert.deepStrictEqual(yield* later(), []);
      assert.deepStrictEqual(yield* Effect.forEach([id, second, other], choiceOf), ["none", "none", "all"]);
      for (const each of [id, second]) {
        assert.deepStrictEqual((yield* consentsOf(each))[0], { _tag: "ConsentWithdrawn", list: "Letters" });
      }
      // The program names them again and again, which ends nothing anew.
      assert.deepStrictEqual(yield* later(), []);
      assert.lengthOf(yield* consentsOf(id), 1);

      // Another account that gets the address has agreed before that, and not for this address.
      yield* moveTo(other, "ada@example.com");
      yield* later();
      assert.deepStrictEqual(on(), []);
      assert.strictEqual(yield* choiceOf(other), "none");

      yield* choose(second, "all");
      assert.include(yield* later(), `rejoin ${reference}`);
      assert.include(on(), addressOf("ada"));
      assert.strictEqual(yield* choiceOf(second), "all");
      assert.deepStrictEqual(yield* later(), []);
    }),
  );

  test.effect("knows people already, of whom those stay away who have left after they agreed here", () =>
    Effect.gen(function* () {
      yield* opened;
      const known = { isOn: true, leftAt: null, told: null };
      MutableRef.set(readers, {
        a: { ...known, email: addressOf("ada") },
        b: { ...known, email: addressOf("bob"), ...off("2099-01-01T00:00:00Z") },
        c: { ...known, email: addressOf("cleo"), ...off("2020-01-01T00:00:00Z") },
      });
      const all = yield* Effect.forEach(["ada", "bob", "cleo"], (name) =>
        Effect.map(reads(name, { marketing: "none" }), Struct.get("id")),
      );
      yield* Effect.forEach(all, (id) => choose(id, "all"));
      assert.sameMembers(yield* later(), [
        "put ada@example.com",
        "put bob@example.com",
        "put cleo@example.com",
        "rejoin c",
      ]);
      assert.sameMembers(on(), ["ada@example.com", "cleo@example.com"]);
      assert.deepStrictEqual(yield* Effect.forEach(all, choiceOf), ["all", "none", "all"]);
      assert.deepStrictEqual(yield* later(), []);
    }),
  );

  test.effect("loses whoever wants fewer mails or is closed, and has them back", () =>
    Effect.gen(function* () {
      yield* opened;
      const { id } = yield* reads("ada");
      yield* later();
      yield* choose(id, "quarterly");
      assert.deepStrictEqual(yield* later(), ["leave r1"]);
      assert.deepStrictEqual(yield* later(), []);
      assert.strictEqual(yield* choiceOf(id), "quarterly");
      yield* choose(id, "all");
      assert.deepStrictEqual(yield* later(), ["put ada@example.com", "rejoin r1"]);

      // Whoever closes their account has not taken their consent back.
      yield* set({ status: "closed", closing: World.closed });
      assert.deepStrictEqual(yield* later(), ["leave r1"]);
      yield* set({ status: "active", closing: null });
      assert.deepStrictEqual(yield* later(), ["put ada@example.com", "rejoin r1"]);
      assert.deepStrictEqual(on(), ["ada@example.com"]);
    }),
  );

  test.effect("has the same person at a new address, and forgets an address that nobody has any more", () =>
    Effect.gen(function* () {
      yield* opened;
      const { id, ownerId } = yield* reads("ada");
      yield* later();
      yield* moveTo(id, "countess@example.com");
      assert.deepStrictEqual(yield* later(), ["put countess@example.com"]);
      assert.deepStrictEqual(Record.keys(MutableRef.get(readers)), ["r1"]);
      assert.deepStrictEqual(on(), ["countess@example.com"]);

      // One of two accounts takes another address, and the other one keeps it.
      const { id: second } = yield* reads("countess", { ownerId });
      yield* moveTo(second, "augusta@example.com");
      assert.deepStrictEqual(yield* later(), ["put augusta@example.com"]);
      assert.sameMembers(on(), ["countess@example.com", "augusta@example.com"]);

      yield* operation(Merging.mergeAs(id, { otherId: second, remains: "this", facts: {}, answers: {} }));
      assert.deepStrictEqual(yield* later(), ["forget r2"]);
      yield* World.onAccount(id, Erasure.erase(true));
      assert.deepStrictEqual(yield* later(), ["forget r1"]);
      assert.deepStrictEqual(MutableRef.get(readers), {});
      const { read } = yield* Database;
      assert.strictEqual(yield* read.$count(tables.listSubscribers), 0);
      // Nothing that is kept of what it was told names them.
      const calls = yield* read.query.moduleLogs.findMany({ where: { action: "forget" } });
      assert.sameMembers(Array.map(calls, Struct.get("request")), ["r1", "r2"]);
    }),
  );

  test.effect(
    "does not take an address, which does not keep the others waiting, and is told of it again if staff say so",
    () =>
      Effect.gen(function* () {
        yield* opened;
        const admin = yield* addAdmin("Ada");
        const { id } = yield* reads("fake");
        yield* reads("ada");
        MutableRef.set(fakes, ["fake@example.com"]);
        assert.sameMembers(yield* later(), ["put ada@example.com", "put fake@example.com"]);
        assert.deepStrictEqual(yield* later(), []);
        World.isWith(yield* knownTo(admin), {
          subscribed: 1,
          left: 0,
          refused: 1,
          refusals: [
            { email: "fake@example.com", customer: { id, name: "fake" }, trouble: "This looks like no address." },
          ],
        });

        yield* operation(MailingLists.order(letters));
        assert.deepStrictEqual(yield* later("1 minute"), ["put fake@example.com"]);
        // Something about them is different, so that it may be right now.
        yield* set({ company: "Fake Ltd" });
        assert.sameMembers(yield* later(), ["put ada@example.com", "put fake@example.com"]);
        MutableRef.set(fakes, []);
        yield* operation(MailingLists.order(letters));
        assert.deepStrictEqual(yield* later("1 minute"), ["put fake@example.com"]);
        World.isWith(yield* knownTo(admin), { subscribed: 2, refused: 0, refusals: [] });

        yield* save("news", false);
        assert.strictEqual(yield* answerOf(operation(MailingLists.order(letters))), "module_unavailable");
      }),
  );

  test.effect("is asked for nothing if it does not let wsctl in, and is told of everything once it does", () =>
    Effect.gen(function* () {
      yield* opened;
      const admin = yield* addAdmin("Ada");
      yield* reads("ada");
      const { id } = yield* reads("bob");
      MutableRef.set(isLocked, true);
      assert.deepStrictEqual(yield* later(), []);
      World.isWith(yield* knownTo(admin), { comparedAt: null, subscribed: 0, refused: 0 });
      World.isWith(yield* standingFor(admin), { state: "failing", trouble: "This key is not valid." });
      MutableRef.set(isLocked, false);
      // It is not asked every minute.
      assert.deepStrictEqual(yield* later("1 minute"), []);
      assert.lengthOf(yield* later(), 2);
      World.isWith(yield* standingFor(admin), { state: "good", trouble: null });

      MutableRef.set(isAway, true);
      yield* choose(id, "none");
      assert.deepStrictEqual(yield* later("1 hour"), []);
      MutableRef.set(isAway, false);
      assert.lengthOf(yield* later(), 1);
      assert.deepStrictEqual(on(), ["ada@example.com"]);
    }),
  );

  test.effect("is told of everybody if it is another one, and nobody leaves the former one", () =>
    Effect.gen(function* () {
      yield* opened;
      const admin = yield* addAdmin("Ada");
      const { id } = yield* reads("ada");
      yield* later();
      yield* choose(id, "none");
      yield* later();
      yield* reads("bob");
      MutableRef.set(readers, {});
      yield* save("offers");
      assert.deepStrictEqual(yield* later(), ["put bob@example.com"]);
      World.isWith(yield* knownTo(admin), { subscribed: 1, left: 0 });
    }),
  );

  test.effect("is told of many in turns, a minute after each other", () =>
    Effect.gen(function* () {
      yield* opened;
      const { ownerId } = yield* reads("ada");
      yield* Effect.forEach(Array.range(1, 204), (count) => reads(`reader${count}`, { ownerId }), { concurrency: 5 });
      assert.lengthOf(yield* later(), 200);
      assert.lengthOf(yield* later("1 minute"), 5);
      assert.deepStrictEqual(yield* later("1 minute"), []);
      assert.lengthOf(on(), 205);
    }),
  );

  test.effect("shows whom it knows only to staff who may see customers", () =>
    Effect.gen(function* () {
      yield* opened;
      yield* reads("ada");
      yield* later();
      yield* addAdmin("Ada");
      const vera = yield* addClerk("Vera", ["settings", "customers"]);
      const willi = yield* addClerk("Willi", ["settings", "orders"]);
      World.isWith(yield* knownTo(vera), { subscribed: 1 });
      assert.isUndefined(yield* knownTo(willi));
    }),
  );
});
