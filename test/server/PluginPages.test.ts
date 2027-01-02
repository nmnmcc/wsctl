/** Pages and sections that plugins bring: who finds them, what they say, and what somebody does there. */
import { NodeHttpServer } from "@effect/platform-node";
import { assert, describe, it, layer } from "@effect/vitest";
import { Array, Effect, Fiber, Layer, Option, Redacted, Ref, Schema, String, Struct } from "effect";
import { TestClock } from "effect/testing";

import { allRights } from "#domain/ContactRights";
import type { AdminId, UserId } from "#domain/Ids";
import { RecordId } from "#domain/Matter";
import { ModuleName } from "#domain/Modules";
import type { Permission } from "#domain/Permission";
import { PluginContent, PluginPage, type PluginPart } from "#domain/PluginPages";
import { HostName } from "#domain/Text";
import { problemsOf } from "#plugin/Testing";
import { Database } from "#server/database/Database";
import { Backend } from "#server/http/Backend";
import * as Logs from "#server/Logs";
import * as Modules from "#server/Modules";
import { begun } from "#server/Occasion";
import { inquiry, operation } from "#server/Operation";
import * as Plugins from "#server/Plugins";
import { problems } from "#server/plugins/Loader";
import * as Sessions from "#server/Sessions";
import { Tallies } from "#server/Tallies";
import * as Timeline from "#server/Timeline";

import { cookieOf, jsonOf, send } from "../support/calls.ts";
import * as Desk from "../support/desk.ts";
import { moods, phones, told, words } from "../support/phones.ts";
import * as World from "../support/world.ts";

const calls = "our-phones:calls";
const recent = "our-phones:recent";
const ownLine = "our-phones:own-line";
const shop = HostName.make("shop.example");

const decodePages = Schema.decodeUnknownEffect(Schema.toCodecJson(Schema.Array(PluginPage)));
const decodeContent = Schema.decodeUnknownEffect(Schema.toCodecJson(PluginContent));

/** There is always somebody who may do everything. */
const world = Layer.effectDiscard(Desk.addAdmin("Everything")).pipe(
  Layer.provideMerge(Backend.layer),
  Layer.provide(NodeHttpServer.layerHttpServices),
  Layer.provideMerge(World.layer),
  Layer.provide(Layer.succeed(World.Others, [phones])),
  Layer.provideMerge(Layer.effectDiscard(Ref.set(told, []))),
);

const about = (id: string | null) => (id === null ? "" : `?about=${id}`);

/** What somebody finds who has a session: the pages, what one of them says, and what becomes of what they do there. */
const visiting = (root: string, headers: Readonly<Record<string, string>>) => {
  const ask = (path: string) => send(`${root}/plugin-pages${path}`, { headers });
  return {
    found: ask("").pipe(
      Effect.flatMap((answer) => Effect.promise(() => answer.json())),
      Effect.flatMap(decodePages),
      Effect.map(Array.map(Struct.get("name"))),
    ),
    asked: (page: string) => ask(`/${page}`),
    status: (page: string, id: string | null = null) => Effect.map(ask(`/${page}${about(id)}`), Struct.get("status")),
    content: (page: string, id: string | null = null) =>
      ask(`/${page}${about(id)}`).pipe(
        Effect.flatMap((answer) => Effect.promise(() => answer.json())),
        Effect.flatMap(decodeContent),
      ),
    does: (
      page: string,
      deed: string,
      {
        id = null,
        row = null,
        settings = {},
      }: {
        readonly id?: string | null;
        readonly row?: string | null;
        readonly settings?: Readonly<Record<string, Schema.Json>>;
      } = {},
    ) =>
      send(`${root}/plugin-pages/${page}/deeds/${deed}${about(id)}`, {
        method: "POST",
        headers,
        body: { row, settings },
      }),
  };
};

const ofStaff = Effect.fnUntraced(function* (id: AdminId) {
  const token = yield* operation(Sessions.begin({ _tag: "Admin", id }, ["password"]));
  return visiting("/api/staff", { cookie: cookieOf("staff", token) });
});
const clerk = (who: string, permissions: ReadonlyArray<Permission>) =>
  Effect.flatMap(Desk.addColleague(who, permissions), ofStaff);
const ofUser = Effect.fnUntraced(function* (id: UserId) {
  const token = yield* operation(Sessions.begin({ _tag: "User", id }, ["password"]));
  return visiting("/api", { cookie: cookieOf("customer", token) });
});

const turn = (enabled: boolean) => Plugins.switchTo(ModuleName.make("our-phones"), enabled);
const tableIn = (content: PluginContent): Extract<PluginPart, { readonly _tag: "Table" }> | undefined =>
  Option.getOrUndefined(Array.findFirst(content.parts, (part) => part._tag === "Table"));
const withoutWho = Effect.map(Ref.get(told), Array.map(String.replace(/ [0-9a-f-]{36}$/, "")));

/** A customer with a service that has a domain, and one that has none. */
const holding = Effect.fnUntraced(function* (name: string, domain: HostName) {
  const customer = yield* World.addCustomer(name);
  const productId = yield* World.addProduct({ prices: { monthly: 1200 } });
  const { id: serverId } = yield* World.firstServer;
  const service = yield* World.addService(customer.id, productId, serverId, { domain });
  const bare = yield* World.addService(customer.id, productId, serverId, { domain: null });
  const visitor = yield* ofUser(customer.ownerId);
  return { customer, service, bare, visitor };
});

const activities = Database.use(({ read }) =>
  Effect.map(read.query.activities.findMany({ orderBy: { id: "asc" } }), (all) =>
    Array.filter(Array.map(all, Struct.get("activity")), ({ _tag }) => _tag === "PluginDeedDone"),
  ),
);

layer(world, { buildPerTest: true })("A page of a plugin for staff", (test) => {
  test.effect("is there for whoever may see it, and only as long as its plugin is on", () =>
    Effect.gen(function* () {
      const [support, sales, both] = yield* Effect.all([
        clerk("Ada", ["support"]),
        clerk("Ben", ["orders"]),
        clerk("Cleo", ["support", "services"]),
      ]);
      assert.deepStrictEqual(yield* support.found, [calls]);
      assert.deepStrictEqual(yield* sales.found, []);
      // A section is on the page of a service, which one has to see besides.
      assert.deepStrictEqual(yield* both.found, [calls, "our-phones:line"]);
      assert.strictEqual(yield* support.status(calls), 200);
      assert.strictEqual(yield* sales.status(calls), 404);
      assert.strictEqual(yield* support.status("our-phones:nothing"), 404);
      // The pages for customers are not theirs.
      assert.strictEqual(yield* both.status(recent), 404);

      yield* turn(false);
      assert.deepStrictEqual(yield* support.found, []);
      assert.strictEqual(yield* support.status(calls), 404);
    }),
  );

  test.effect("says what there is, in the words that the plugin has and with what whoever looks may do", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada Lovelace");
      const mallory = yield* World.addCustomer("Mallory");
      const content = yield* (yield* clerk("Ada", ["support"])).content(calls);
      assert.deepStrictEqual(Array.map(content.parts, Struct.get("name")), ["sum", "calls", "about"]);
      const [sum, , text] = content.parts;
      assert(sum?._tag === "Facts" && text?._tag === "Text");
      // What is not known is left out.
      assert.deepStrictEqual(sum.facts, [{ label: { en: "Calls" }, value: { _tag: "Count", value: 2 } }]);
      assert.deepStrictEqual(text.text, { en: "Calls of the last month.\n<b>All</b> of them." });
      const table = tableIn(content);
      World.isWith(table, { isComplete: true });
      assert.deepStrictEqual(table?.columns[0], {
        name: "caller",
        kind: "Record",
        label: { en: "Caller", de: "Anrufer" },
      });
      assert.deepStrictEqual(
        Array.map(table?.rows ?? [], ({ cells, deeds }) => [cells[0], deeds]),
        [
          [{ _tag: "Record", value: { name: "Ada Lovelace", about: { _tag: "Customer", id } } }, ["hush"]],
          [{ _tag: "Record", value: { name: "Mallory", about: { _tag: "Customer", id: mallory.id } } }, []],
        ],
      );
      assert.deepStrictEqual(content.offered, [], "she may look only");
      assert.deepStrictEqual(Array.map(content.deeds, Struct.get("name")), ["hush"]);

      const all = yield* (yield* clerk("Ben", ["all"])).content(calls);
      assert.deepStrictEqual(all.offered, ["divert", "forget"]);
    }),
  );

  test.effect("does what it offers with what it shows, and nothing else", () =>
    Effect.gen(function* () {
      const { id } = yield* World.addCustomer("Ada Lovelace");
      const mallory = yield* World.addCustomer("Mallory");
      const ada = yield* clerk("Ada", ["support"]);
      const status = (row: string | null, deed = "hush") =>
        Effect.map(ada.does(calls, deed, { row }), Struct.get("status"));
      assert.strictEqual(yield* status(id), 200);
      assert.strictEqual(yield* status(mallory.id), 404, "it does not let that be done");
      assert.strictEqual(yield* status("somebody"), 404, "there is no such row");
      assert.strictEqual(yield* status(null), 404, "it is for a row");
      assert.strictEqual(yield* status(null, "divert"), 404, "she may not");
      assert.strictEqual(yield* status(null, "explode"), 404, "nobody can");
      assert.deepStrictEqual(yield* Ref.get(told), [`hush ${id}`]);

      const [entry, ...others] = yield* activities;
      assert.isEmpty(others);
      World.isWith(entry, {
        deed: { _tag: "Name", name: { en: "Hush" } },
        page: { _tag: "Name", name: { en: "Calls", de: "Anrufe" } },
        about: null,
      });
    }),
  );

  test.effect("is told what was filled in, once that is what it asks for, and may decline it", () =>
    Effect.gen(function* () {
      const ada = yield* clerk("Ada", ["support.change"]);
      const divert = (settings: Readonly<Record<string, Schema.Json>>) => ada.does(calls, "divert", { settings });
      const missing = yield* divert({ always: true });
      assert.strictEqual(missing.status, 409);
      World.isWith(yield* jsonOf(missing), { _tag: "Refused", rule: "module_settings_incomplete" });
      const declined = yield* divert({ to: "0", always: true });
      World.isWith(yield* jsonOf(declined), {
        _tag: "Refused",
        rule: "deed_declined",
        detail: "Nobody answers at 0.",
      });
      assert.deepStrictEqual(yield* Ref.get(told), []);
      assert.isEmpty(yield* activities, "what was declined was not done");
      assert.strictEqual((yield* divert({ to: " 110 ", always: false })).status, 200);
      assert.deepStrictEqual(yield* withoutWho, ["divert 110 once"]);
    }),
  );

  test.effect("does what cannot be taken back only for whoever has shown just now that it is them", () =>
    Effect.gen(function* () {
      const ada = yield* clerk("Ada", ["support.delete"]);
      yield* TestClock.adjust("1 hour");
      const late = yield* ada.does(calls, "forget");
      assert.strictEqual(late.status, 403);
      World.isWith(yield* jsonOf(late), { _tag: "Unconfirmed" });
      assert.deepStrictEqual(yield* Ref.get(told), []);
      const ben = yield* clerk("Ben", ["support.delete"]);
      assert.strictEqual((yield* ben.does(calls, "forget")).status, 200);
      assert.deepStrictEqual(yield* Ref.get(told), ["forget"]);
    }),
  );

  test.effect("is about a ticket only for whoever sees that", () =>
    Effect.gen(function* () {
      const asker = "our-phones:asker";
      const { customer } = yield* holding("Ada Lovelace", shop);
      const billing = yield* Desk.addDepartment("Billing");
      const technology = yield* Desk.addDepartment("Technology");
      const { id } = yield* Desk.open(customer.id, billing);
      const [ben, kim] = yield* Effect.all([
        Effect.flatMap(Desk.addColleague("Ben", ["support.change"], [billing]), ofStaff),
        Effect.flatMap(Desk.addColleague("Kim", ["support.change"], [technology]), ofStaff),
      ]);
      assert.strictEqual(yield* ben.status(asker, id), 200);
      assert.strictEqual((yield* ben.does(asker, "ring", { id })).status, 200);
      assert.strictEqual(yield* kim.status(asker, id), 404, "the ticket is that of another department");
      assert.strictEqual((yield* kim.does(asker, "ring", { id })).status, 404);
      assert.deepStrictEqual(yield* Ref.get(told), [`ring ${id}`]);
    }),
  );

  test.effect("speaks through the connector of its plugin, and is there while that is in use", () =>
    Effect.gen(function* () {
      const lines = "our-phones:lines";
      const ada = yield* clerk("Ada", ["services"]);
      assert.deepStrictEqual(yield* ada.found, []);
      yield* Modules.save("connector", {
        name: ModuleName.make("exchange"),
        enabled: true,
        settings: { key: Redacted.make("k-1") },
      });
      assert.deepStrictEqual(yield* ada.found, [lines]);
      const { parts } = yield* ada.content(lines);
      assert.deepStrictEqual(parts, [
        { _tag: "Text", name: "state", title: null, text: { en: "All lines are free." } },
      ]);
      assert.deepStrictEqual(yield* Ref.get(told), ["asked lines k-1"]);
    }),
  );

  test.effect("does one thing after the other, whoever of the staff wants it, and waits two minutes for it", () =>
    Effect.gen(function* () {
      const { customer } = yield* holding("Ada Lovelace", shop);
      const one = yield* clerk("Ada", ["support"]);
      const other = yield* clerk("Ben", ["support"]);
      const order = { row: customer.id };
      yield* Ref.set(moods, "busy");
      const doing = yield* Effect.forkScoped(Effect.flatMap(one.does(calls, "hush", order), jsonOf));
      while (Array.isReadonlyArrayEmpty(yield* Ref.get(told))) yield* TestClock.withLive(Effect.sleep("5 millis"));
      World.isWith(yield* Effect.flatMap(other.does(calls, "hush", order), jsonOf), { rule: "action_in_progress" });
      yield* TestClock.adjust("2 minutes");
      World.isWith(yield* Fiber.join(doing), { _tag: "Refused", rule: "module_unreachable" });

      yield* Ref.set(moods, "wordy");
      assert.strictEqual((yield* other.does(calls, "hush", order)).status, 200);
      assert.lengthOf(yield* Ref.get(told), 2);
    }).pipe(Effect.ensuring(Ref.set(moods, "wordy"))),
  );

  test.effect("is told of with its plugin, which says how often it has failed", () =>
    Effect.gen(function* () {
      const listed = Effect.flatMap(inquiry(Plugins.list), ({ plugins }) =>
        Effect.fromOption(Array.findFirst(plugins, ({ name }) => name === "our-phones")),
      );
      const { commands, own, pages } = yield* listed;
      const brought = Array.map(
        pages,
        ({ isForStaff, name, on }) => `${name} ${on} ${isForStaff ? "staff" : "customers"}`,
      );
      assert.includeMembers(brought, [
        `${calls} null staff`,
        `${recent} null customers`,
        "our-phones:line Service staff",
      ]);
      assert.include(Array.map(commands, Struct.get("name")), "sweep");
      assert.strictEqual(own.failures, 0);

      const ada = yield* clerk("Ada", ["settings"]);
      yield* Ref.set(moods, "broken");
      assert.strictEqual(yield* ada.status("our-phones:mood"), 500);
      yield* Tallies.use(({ write }) => write);
      assert.strictEqual((yield* listed).own.failures, 1);
    }).pipe(Effect.ensuring(Ref.set(moods, "wordy"))),
  );

  test.effect("shows the first two hundred rows, waits ten seconds, and breaks nothing else", () =>
    Effect.gen(function* () {
      const mood = "our-phones:mood";
      const ada = yield* clerk("Ada", ["settings"]);
      const table = tableIn(yield* ada.content(mood));
      World.isWith(table, { isComplete: false });
      assert.lengthOf(table?.rows ?? [], 200);

      yield* Ref.set(moods, "busy");
      const waiting = yield* Effect.forkScoped(Effect.flatMap(ada.asked(mood), jsonOf));
      while (Array.isReadonlyArrayEmpty(yield* Ref.get(told))) yield* TestClock.withLive(Effect.sleep("5 millis"));
      yield* TestClock.adjust("9 seconds");
      assert.isUndefined(waiting.pollUnsafe());
      yield* TestClock.adjust("1 second");
      World.isWith(yield* Fiber.join(waiting), { _tag: "Refused", rule: "module_unreachable" });

      yield* Ref.set(moods, "broken");
      assert.strictEqual(yield* begun(ada.status(mood)), 500);
      // Staff read in the log of calls that it was late. What breaks in it is a mistake, for the log of the program.
      yield* Tallies.use(({ write }) => write);
      const logged = yield* Database.use(({ read }) => read.query.moduleLogs.findMany());
      assert.deepStrictEqual(Array.map(logged, Struct.pick(["module", "action", "failed"])), [
        { module: "our-phones", action: "show our-phones:mood", failed: true },
      ]);
      const [mistake] = (yield* inquiry(Logs.mistakes({}))).entries;
      assert(mistake !== undefined);
      // Whoever looks for what went wrong there finds the plugin that was asked.
      const { related } = yield* inquiry(Timeline.view(RecordId.make(mistake.id)));
      assert.deepStrictEqual(
        Array.map(related, (entry) => entry._tag === "Call" && entry.action),
        ["show our-phones:mood"],
      );
    }).pipe(Effect.ensuring(Ref.set(moods, "wordy"))),
  );
});

layer(world, { buildPerTest: true })("A page of a plugin for customers", (test) => {
  test.effect("is about what somebody gets to, and nobody else finds it", () =>
    Effect.gen(function* () {
      const { bare, customer, service, visitor } = yield* holding("Ada Lovelace", shop);
      const other = yield* holding("Mallory", HostName.make("other.example"));
      assert.deepStrictEqual(yield* visitor.found, [recent, ownLine]);
      const { parts } = yield* visitor.content(ownLine, service);
      World.isWith(parts[0], { facts: [{ label: { en: "Number" }, value: { _tag: "Text", value: `sip:${shop}` } }] });
      assert.deepStrictEqual(
        yield* visitor.content(ownLine, bare),
        { parts: [], deeds: [], offered: [] },
        "there is nothing to say of it",
      );
      assert.strictEqual(yield* visitor.status(ownLine, other.service), 404);
      assert.strictEqual((yield* visitor.does(ownLine, "code", { id: other.service })).status, 404);
      assert.strictEqual(yield* visitor.status(ownLine), 404, "a section is about a record");
      assert.strictEqual(yield* visitor.status(recent, service), 404, "a page is about none");
      assert.strictEqual(yield* visitor.status(ownLine, customer.id), 404, "that is no service");
      assert.strictEqual(yield* visitor.status(calls), 404, "that is for staff");
      assert.strictEqual(
        (yield* send("/api/plugin-pages")).status,
        401,
        "a stranger has no account that it could be about",
      );
    }),
  );

  test.effect("lets a member do what they may, on the website to which they get", () =>
    Effect.gen(function* () {
      const { bare, customer, service, visitor } = yield* holding("Ada Lovelace", shop);
      const member = yield* Desk.addMember(customer.id, {
        rights: { ...allRights, permissions: ["services", "support"], website: shop },
      });
      const kim = yield* ofUser(member.userId);
      assert.deepStrictEqual(yield* kim.found, [ownLine], "a page about the whole account is not for them");
      assert.strictEqual(yield* kim.status(recent), 404);
      assert.strictEqual(yield* kim.status(ownLine, service), 200);
      assert.strictEqual(yield* kim.status(ownLine, bare), 404, "it is no part of their website");
      assert.deepStrictEqual((yield* kim.content(ownLine, service)).offered, ["box"]);
      assert.strictEqual((yield* kim.does(ownLine, "code", { id: service })).status, 404);
      assert.deepStrictEqual((yield* visitor.content(ownLine, service)).offered, ["code", "box"]);

      const [row] = tableIn(yield* visitor.content(recent))?.rows ?? [];
      assert.strictEqual(row?.id, `first-${customer.id}`);
      assert.strictEqual((yield* visitor.does(recent, "back", { row: row?.id ?? null })).status, 200);
      assert.deepStrictEqual(yield* Ref.get(told), [`back first-${customer.id} ${customer.id}`]);
    }),
  );

  test.effect(
    "answers with a secret or a link, and the secret only to whoever has shown just now that it is them",
    () =>
      Effect.gen(function* () {
        const { service, visitor } = yield* holding("Ada Lovelace", shop);
        const open = (which: string) => visitor.does(ownLine, "box", { id: service, settings: { which } });
        assert.deepStrictEqual(yield* jsonOf(yield* open("here")), { secret: null, link: "/services" });
        assert.deepStrictEqual(yield* jsonOf(yield* open("there")), { secret: null, link: "https://box.example/open" });
        assert.strictEqual((yield* open("nowhere")).status, 500, "a link leads to a page or to the web");
        const code = visitor.does(ownLine, "code", { id: service });
        assert.deepStrictEqual(yield* jsonOf(yield* code), { secret: "the code of the box", link: null });
        yield* TestClock.adjust("1 hour");
        World.isWith(yield* jsonOf(yield* code), { _tag: "Unconfirmed" });

        const logged = yield* Database.use(({ read }) => read.query.moduleLogs.findMany());
        const texts = yield* Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown))(
          Array.map(logged, Struct.pick(["request", "response"])),
        );
        assert.notInclude(texts, "the code of the box");
      }),
  );

  test.effect("has staff who are there for its owner look, and do something only if they may, in their own name", () =>
    Effect.gen(function* () {
      const { customer, service } = yield* holding("Ada Lovelace", shop);
      const ben = yield* Desk.addAdmin("Ben");
      const entered = Effect.fnUntraced(function* (mayChange: boolean) {
        const token = yield* Desk.actFor(customer.id, ben, { mayChange, reason: "They asked" });
        return visiting("/api", { cookie: cookieOf("customer", token) });
      });
      const open = (who: Effect.Success<ReturnType<typeof entered>>) =>
        Effect.map(who.does(ownLine, "box", { id: service, settings: { which: "here" } }), Struct.get("status"));
      const looking = yield* entered(false);
      assert.strictEqual(yield* looking.status(ownLine, service), 200);
      assert.strictEqual(yield* open(looking), 403);
      assert.isEmpty(yield* activities);
      assert.strictEqual(yield* open(yield* entered(true)), 200);
      // What tells a secret is for the customer alone.
      const code = yield* (yield* entered(true)).does(ownLine, "code", { id: service });
      World.isWith(yield* jsonOf(code), { _tag: "Forbidden", why: "in_person" });
      const entries = yield* Database.use(({ read }) => read.query.activities.findMany());
      World.isWith(
        Array.findFirst(entries, ({ activity }) => activity._tag === "PluginDeedDone").pipe(Option.getOrUndefined),
        { actor: "admin", actorId: ben, customerId: customer.id },
      );
    }),
  );

  test.effect("still shows itself to whoever has done as much as anybody may for now", () =>
    Effect.gen(function* () {
      const { service, visitor } = yield* holding("Ada Lovelace", shop);
      const open = visitor.does(ownLine, "box", { id: service, settings: { which: "here" } });
      const answers = yield* Effect.forEach(Array.range(1, 61), () => Effect.map(open, Struct.get("status")));
      assert.deepStrictEqual(Array.dedupe(Array.take(answers, 60)), [200]);
      assert.strictEqual(answers[60], 429);
      assert.strictEqual(yield* visitor.status(ownLine, service), 200);
    }),
  );
});

/** The types refuse most of this already, but not where a plugin is written in JavaScript. */
const wrong = (change: (provides: typeof phones.provides, english: typeof words) => unknown) =>
  problems({ ...phones, ...Object(change(phones.provides, words)) });

describe("A plugin that brings pages", () => {
  it("loads with all that it says", () => {
    assert.deepStrictEqual(problemsOf(phones), []);
  });

  const { calls: page } = phones.provides.pages ?? {};

  it("has words for each of them, for what they show and for what can be done there", () => {
    assert.deepStrictEqual(
      wrong((provides, english) => ({ provides, texts: { en: Struct.omit(english, ["pages"]) } })),
      Array.map(["calls", "lines", "mood", "recent"], (name) => `The English words of the page ${name} are missing.`),
    );
    assert.deepStrictEqual(
      wrong((provides, { pages, ...english }) => ({
        provides,
        texts: {
          en: {
            ...english,
            pages: {
              ...pages,
              calls: {
                label: "Calls",
                about: "Who has called",
                parts: { sum: { columns: { calls: "Calls" } }, calls: pages.calls.parts.calls },
                deeds: { hush: pages.calls.deeds.hush, forget: pages.calls.deeds.forget },
              },
            },
          },
        },
      })),
      [
        "The page calls: The English word of longest of sum is missing.",
        "The page calls: The English words of divert are missing.",
      ],
    );
  });

  it("asks for what somebody can be allowed, shows what wsctl can draw, and speaks through a connector of its own", () => {
    const changed = (values: Readonly<Record<string, unknown>>) =>
      wrong((provides) => ({ provides: { ...provides, pages: { ...provides.pages, calls: { ...page, ...values } } } }));
    assert.deepStrictEqual(changed({ needs: "telephones" }), [
      "The page calls: It needs telephones, which nobody can be allowed.",
    ]);
    assert.deepStrictEqual(changed({ parts: {}, deeds: {} }), ["The page calls: It has no parts."]);
    assert.deepStrictEqual(changed({ by: { ...phones.provides.connectors?.["exchange"] } }), [
      "The page calls: It speaks through a connector that the plugin does not bring.",
    ]);
    assert.deepStrictEqual(
      wrong((provides, { sections, ...english }) => ({
        provides: { ...provides, sections: { calls: provides.sections?.["line"] } },
        texts: { en: { ...english, sections: { calls: sections.line } } },
      })),
      ["The name calls is that of a page and of a section."],
    );
  });
});
