/** Panels where a customer is one user: whose password opens what, and how an account goes to the user of another customer. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Context, Deferred, Effect, Fiber, Function, Layer, Option, Redacted, Ref, Schema } from "effect";

import type { CustomerId, ServiceId, UserId } from "#domain/Ids";
import { OwnAmount } from "#domain/OwnAmount";
import { Email, HostName } from "#domain/Text";
import * as Failure from "#plugin/Failure";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import * as Accounts from "#server/Accounts";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Endings from "#server/Endings";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import { Vault } from "#server/security/Vault";
import * as Servers from "#server/Servers";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

const refusal = <A, E extends object, R>(effect: Effect.Effect<A, E, R>, rule: string) =>
  Effect.map(Effect.flip(effect), (error) => World.isWith(error, { _tag: "Refused", rule }));

/** What there is at the panel. */
class Guild extends Context.Service<
  Guild,
  {
    /** The passwords of its users, by their addresses. */
    readonly users: Ref.Ref<Readonly<Record<string, string>>>;
    /** Whose each account is, by the service. */
    readonly owners: Ref.Ref<Readonly<Record<string, string>>>;
    /** What happens while it gives an account to somebody else. */
    readonly meanwhile: Ref.Ref<Effect.Effect<void, Failure.ModuleError>>;
  }
>()("wsctl/test/Guild") {}

const nothing = () => Effect.void;

const guild = ({ meanwhile, owners, users }: Guild["Service"]) => {
  const named = (email: string) =>
    Effect.map(Ref.get(users), (all) => Option.as(Option.fromNullishOr(all[email]), email));
  const userOf = (account: Panel.Account) =>
    Panel.personFor(account, {
      named: named(account.owner.email),
      known: named,
      name: Function.identity,
      add: Effect.as(
        Ref.update(users, (all) => ({ ...all, [account.owner.email]: Redacted.value(account.password) })),
        account.owner.email,
      ),
    });
  const give = Effect.fnUntraced(function* (account: Panel.Account) {
    const { isUserKnown, person } = yield* userOf(account);
    yield* Ref.update(owners, (all) => ({ ...all, [account.id]: person }));
    return { username: person, data: { user: person }, isUserKnown };
  });
  return Panel.make({
    settings: Schema.Struct({ plan: Setting.Line }),
    access: ["key"],
    port: 8443,
    usernameLength: 16,
    oneUser: true,
    options: [],
    driver: Effect.succeed({
      test: nothing,
      open: () => ({
        create: give,
        earlier: () => Effect.succeedNone,
        suspend: nothing,
        unsuspend: nothing,
        terminate: nothing,
        change: nothing,
        setPassword: ({ data, password }) =>
          Ref.update(users, (all) => ({ ...all, [data["user"] ?? ""]: Redacted.value(password) })),
        login: ({ data }) => Effect.succeed(new URL(`https://guild.example/as/${data["user"]}`)),
        handOver: (account) => Effect.andThen(Effect.flatten(Ref.get(meanwhile)), give(account)),
      }),
    }),
  });
};

const plugin = (there: Guild["Service"]) =>
  Plugin.make({
    name: "guild",
    texts: {
      en: {
        about: "Everybody is one user.",
        panels: {
          "guild-panel": {
            label: "Guild",
            about: "The panel of the guild.",
            access: { key: { label: "Token" } },
            settings: { plan: { label: "Plan" } },
          },
        },
      },
    },
    provides: { panels: { "guild-panel": guild(there) } },
  });

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Guild, (there) => [plugin(there)]),
    ),
  ),
  Layer.provideMerge(
    Layer.effect(
      Guild,
      Effect.all({
        users: Ref.make<Readonly<Record<string, string>>>({}),
        owners: Ref.make<Readonly<Record<string, string>>>({}),
        meanwhile: Ref.make<Effect.Effect<void, Failure.ModuleError>>(Effect.void),
      }),
    ),
  ),
);

/** A product at the panel, which costs nothing, and its server. */
const membership = Effect.gen(function* () {
  yield* operation(
    Servers.add({
      name: "Guild",
      hostname: HostName.make("guild.example.net"),
      ip: "192.0.2.7",
      port: null,
      verified: true,
      username: "",
      nameservers: [],
      maxAccounts: null,
      maxStorage: null,
      disabled: false,
      groupName: "",
      location: "",
      monthlyCost: OwnAmount.make(0),
      publicName: "",
      checks: [],
      statusUrl: null,
      module: "guild-panel",
      secret: Redacted.make("token"),
    }),
  );
  return yield* World.addProduct({
    prices: { monthly: 0 },
    values: { module: "guild-panel", moduleSettings: { plan: "basic" } },
  });
});

/** Has somebody sign in with another address, to which all about their account goes as well. */
const readdress = ({ id, ownerId }: { readonly id: CustomerId; readonly ownerId: UserId }, email: Email) =>
  operation(
    Effect.gen(function* () {
      const writer = yield* Writer;
      yield* writer.update(tables.users).set({ email }).where(eq(tables.users.id, ownerId));
      yield* writer.update(tables.customers).set({ email }).where(eq(tables.customers.id, id));
    }),
  );

const userAt = (email: string) => Guild.use(({ users }) => Effect.map(Ref.get(users), (all) => all[email]));
const ownerOf = (id: ServiceId) => Guild.use(({ owners }) => Effect.map(Ref.get(owners), (all) => all[id]));

/** Something that happens at the panel while it is asked, with all that a test has. */
const silently = <E, R>(effect: Effect.Effect<void, E, R>) =>
  Effect.map(Effect.context<R>(), (context) => Effect.orDie(Effect.provideContext(effect, context)));

const passwordOf = (customerId: CustomerId, id: ServiceId) =>
  Effect.map(World.onAccount(customerId, Provisioning.password(id)), Redacted.value);

/** Whether a customer gets into the panel for a service, by a link or with a password. */
const waysIn = (customerId: CustomerId, id: ServiceId) =>
  Effect.gen(function* () {
    const { login, password } = yield* Provisioning.abilities({ customerId, id });
    const service = yield* World.serviceNow(id);
    return { login, password, told: yield* inquiry(Provisioning.tellsPassword(service)) };
  });
const open = { login: true, password: "reader", told: true } as const;
const shut = { login: false, password: null, told: false } as const;

layer(installed, { buildPerTest: true })("Where a customer is one user", (test) => {
  test.effect("all of their services have the password of that user", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const { email, id: customerId } = yield* World.addCustomer("Ada");
      const first = yield* World.running(customerId, product);
      const second = yield* World.running(customerId, product);
      const theirs = yield* userAt(email);
      assert.isDefined(theirs);
      assert.strictEqual(yield* passwordOf(customerId, first.id), theirs);
      assert.strictEqual(yield* passwordOf(customerId, second.id), theirs, "nobody was given another one");

      const chosen = Redacted.make("another-Password-7");
      yield* Provisioning.setPassword({ customerId, id: second.id }, { password: chosen, isMailed: false });
      assert.strictEqual(yield* userAt(email), "another-Password-7");
      assert.strictEqual(yield* passwordOf(customerId, first.id), "another-Password-7");
    }),
  );

  test.effect(
    "nobody is made with an address that is not known to be the customer's, for whom its holder would be taken",
    () =>
      Effect.gen(function* () {
        const product = yield* membership;
        const bob = yield* World.addCustomer("Bob");
        const mallory = yield* World.addCustomer("Mallory");
        // All about her account goes to his address from now on, which nobody has asked her to show to be hers.
        yield* World.asCustomer(mallory.id)(World.onAccount(mallory.id, Accounts.moveTo(bob.email)));
        const { order: placed } = yield* World.order(mallory.id, { products: [World.cartProduct(product)] });
        yield* World.work;
        assert.isUndefined(yield* userAt(bob.email), "whose password she would know");
        const { read } = yield* Database;
        const hers = yield* known(read.query.services.findFirst({ where: { orderId: placed.id } }));
        assert.strictEqual(hers.status, "pending");

        const his = yield* World.running(bob.id, product);
        assert.strictEqual(yield* ownerOf(his.id), bob.email);
        assert.strictEqual(yield* passwordOf(bob.id, his.id), yield* userAt(bob.email), "which only he is told");
        // Nor is his user hers: the address is his.
        yield* Effect.exit(Provisioning.create({ customerId: mallory.id, id: hers.id }, { isWelcomed: false }));
        assert.isUndefined(yield* ownerOf(hers.id));

        // With the address at which she signs in, the service is made for a user of her own.
        yield* World.asCustomer(mallory.id)(World.onAccount(mallory.id, Accounts.moveTo(mallory.email)));
        yield* Provisioning.create({ customerId: mallory.id, id: hers.id }, { isWelcomed: false });
        assert.strictEqual(yield* ownerOf(hers.id), mallory.email);
        assert.notStrictEqual(yield* userAt(mallory.email), yield* userAt(bob.email));
      }),
  );

  test.effect("a user stays that of the customer whom it was made for, whoever has its address later", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      yield* World.running(ada.id, product);
      const hers = yield* userAt(ada.email);
      // She signs in with another address now, and he with the one that she had, as with that of a company that changes hands.
      yield* readdress(ada, Email.make("ada@elsewhere.example"));
      yield* readdress(bob, ada.email);

      const { order: placed } = yield* World.order(bob.id, { products: [World.cartProduct(product)] });
      yield* World.work;
      const { read } = yield* Database;
      const his = yield* known(read.query.services.findFirst({ where: { orderId: placed.id } }));
      assert.isUndefined(yield* ownerOf(his.id), "nothing of his goes to a user whose password she knows");
      assert.strictEqual(his.status, "pending");
      const told = yield* Effect.flip(Provisioning.create({ customerId: bob.id, id: his.id }, { isWelcomed: false }));
      World.isWith(told, {
        _tag: "ModuleError",
        detail:
          "The user who has the address of the customer at the panel is that of another customer, whose address it was. Give that user another address at the panel.",
      });

      // What she orders goes on to her user, whatever address it has.
      const next = yield* World.running(ada.id, product);
      assert.strictEqual(yield* ownerOf(next.id), ada.email);
      assert.strictEqual(yield* passwordOf(ada.id, next.id), hers);
    }),
  );

  test.effect("a service goes to the user of its new customer, and nobody gets in there before that", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const stays = yield* World.running(ada.id, product);
      const { id } = yield* World.running(ada.id, product);
      const before = yield* userAt(ada.email);
      assert.deepStrictEqual(yield* waysIn(ada.id, id), open);

      yield* World.handOver(bob.id, { services: [id], isRekeyed: true });
      const waiting = yield* World.serviceNow(id);
      World.isWith(waiting, { customerId: bob.id, awaitsUser: true });
      assert.notStrictEqual(waiting.username, ada.email, "which is nothing for somebody else");
      assert.deepStrictEqual(yield* waysIn(bob.id, id), shut);
      yield* refusal(Provisioning.login({ customerId: bob.id, id }, null), "module_unavailable");
      const given = { password: Redacted.make("another-Password-7"), isMailed: false };
      yield* refusal(Provisioning.setPassword({ customerId: bob.id, id }, given), "module_unavailable");

      yield* World.work;
      World.isWith(yield* World.serviceNow(id), { awaitsUser: false, username: bob.email });
      assert.strictEqual(yield* ownerOf(id), bob.email);
      assert.deepStrictEqual(yield* waysIn(bob.id, id), open);
      const his = yield* userAt(bob.email);
      assert.isDefined(his);
      assert.notStrictEqual(his, before);
      assert.strictEqual(yield* passwordOf(bob.id, id), his);
      // Whoever had it keeps all else, with the password that they know.
      assert.strictEqual(yield* userAt(ada.email), before);
      assert.strictEqual(yield* ownerOf(stays.id), ada.email);
      assert.isEmpty(yield* World.failures);
    }),
  );

  test.effect("somebody who has a user already gets in with their own password", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const { id } = yield* World.running(ada.id, product);
      yield* World.running(bob.id, product);
      const his = yield* userAt(bob.email);
      yield* World.handOver(bob.id, { services: [id], isRekeyed: true });
      yield* World.work;
      assert.strictEqual(yield* userAt(bob.email), his);
      assert.strictEqual(yield* passwordOf(bob.id, id), his);
    }),
  );

  test.effect("what still waits for its user leads nothing of the new customer to that of the old one", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const { meanwhile } = yield* Guild;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const { id } = yield* World.running(ada.id, product);
      yield* Ref.set(meanwhile, Failure.unreachable("Nobody is there."));
      yield* World.handOver(bob.id, { services: [id] });
      yield* World.work;
      World.isWith(yield* World.serviceNow(id), { awaitsUser: true });

      const own = yield* World.running(bob.id, product);
      assert.strictEqual(yield* ownerOf(own.id), bob.email);
      yield* Ref.set(meanwhile, Effect.void);
      yield* Provisioning.changeUser({ customerId: bob.id, id });
      assert.strictEqual(yield* ownerOf(id), bob.email);
      assert.strictEqual(yield* passwordOf(bob.id, id), yield* userAt(bob.email));
      // Once it is there, nothing is done a second time.
      yield* Provisioning.changeUser({ customerId: bob.id, id });
    }),
  );

  test.effect("a service that is given away again in the meantime goes to whoever has it last", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const { meanwhile } = yield* Guild;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const carol = yield* World.addCustomer("Carol");
      const { id } = yield* World.running(ada.id, product);
      const isAsked = yield* Deferred.make<void>();
      const isGiven = yield* Deferred.make<void>();
      yield* Ref.set(meanwhile, Effect.andThen(Deferred.succeed(isAsked, undefined), Deferred.await(isGiven)));
      yield* World.handOver(bob.id, { services: [id] });
      const giving = yield* Effect.forkChild(Provisioning.changeUser({ customerId: bob.id, id }));
      yield* Deferred.await(isAsked);
      yield* World.handOver(carol.id, { services: [id] });
      yield* Deferred.succeed(isGiven, undefined);
      yield* Fiber.join(giving);
      const between = yield* World.serviceNow(id);
      World.isWith(between, { customerId: carol.id, awaitsUser: true });
      assert.notStrictEqual(between.username, bob.email);
      yield* World.work;
      assert.strictEqual(yield* ownerOf(id), carol.email);
      World.isWith(yield* World.serviceNow(id), { awaitsUser: false, username: carol.email });
      assert.strictEqual(yield* passwordOf(carol.id, id), yield* userAt(carol.email));
    }),
  );

  test.effect("a service that went on and came back in the meantime has the password of its user", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const { meanwhile } = yield* Guild;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const carol = yield* World.addCustomer("Carol");
      const { id } = yield* World.running(ada.id, product);
      const backAndForth = Effect.gen(function* () {
        yield* Ref.set(meanwhile, Effect.void);
        yield* World.handOver(carol.id, { services: [id] });
        yield* World.handOver(bob.id, { services: [id] });
      });
      yield* Ref.set(meanwhile, yield* silently(backAndForth));
      yield* World.handOver(bob.id, { services: [id] });
      yield* World.work;
      World.isWith(yield* World.serviceNow(id), { customerId: bob.id, awaitsUser: false, username: bob.email });
      assert.strictEqual(yield* ownerOf(id), bob.email);
      assert.strictEqual(yield* passwordOf(bob.id, id), yield* userAt(bob.email));
    }),
  );

  test.effect(
    "nothing of the old customer goes along with an add-on that has ended, whether its account is kept or not",
    () =>
      Effect.gen(function* () {
        yield* World.setRules({ keepEndedFor: 30 });
        const product = yield* membership;
        const extra = yield* World.addAddon(product, 0, 0, "monthly", {
          kind: "hosting",
          module: "guild-panel",
          moduleSettings: { plan: "basic" },
        });
        const ada = yield* World.addCustomer("Ada");
        const bob = yield* World.addCustomer("Bob");
        const addon = { productId: extra, quantity: 1 };
        const { id } = yield* World.running(ada.id, product, {
          products: [{ ...World.cartProduct(product), addons: [addon, addon] }],
        });
        const { read } = yield* Database;
        const addons = yield* read.query.services.findMany({ where: { parentId: id }, orderBy: { id: "asc" } });
        assert.lengthOf(addons, 2);
        const [kept, gone] = [yield* known(Effect.succeed(addons[0])), yield* known(Effect.succeed(addons[1]))];
        // Only websites are kept, and one has a name.
        yield* World.onAccount(ada.id, Services.update(kept.id, { domain: HostName.make("extra.example") }));
        yield* World.onAccount(ada.id, Endings.request(kept.id, { kind: "immediate", reason: "", stopDomain: false }));
        yield* World.work;
        yield* Provisioning.terminate({ customerId: ada.id, id: gone.id }, "asked");
        World.isWith(yield* World.serviceNow(kept.id), { status: "cancelled", username: ada.email });
        assert.isNotNull((yield* World.serviceNow(kept.id)).keptUntil);

        yield* World.handOver(bob.id, { services: [id] });
        World.isWith(yield* World.serviceNow(gone.id), {
          customerId: bob.id,
          awaitsUser: false,
          username: "",
          password: null,
          moduleData: {},
        });
        World.isWith(yield* World.serviceNow(kept.id), { customerId: bob.id, awaitsUser: true });
        yield* World.work;
        assert.strictEqual(yield* ownerOf(kept.id), bob.email);
        World.isWith(yield* World.serviceNow(kept.id), {
          status: "cancelled",
          awaitsUser: false,
          username: bob.email,
          moduleData: { user: bob.email },
        });
        assert.strictEqual(yield* passwordOf(bob.id, id), yield* userAt(bob.email));
        const { password } = yield* World.serviceNow(kept.id);
        assert(password !== null);
        const opened = yield* Vault.use((vault) => vault.open("service", password));
        assert.strictEqual(Redacted.value(opened), yield* userAt(bob.email));
        assert.isEmpty(yield* World.failures);
      }),
  );

  test.effect("nothing is asked of the panel for a service that is gone by then", () =>
    Effect.gen(function* () {
      const product = yield* membership;
      const ada = yield* World.addCustomer("Ada");
      const bob = yield* World.addCustomer("Bob");
      const { id } = yield* World.running(ada.id, product);
      yield* World.handOver(bob.id, { services: [id] });
      yield* Provisioning.terminate({ customerId: bob.id, id }, "asked");
      yield* World.work;
      assert.strictEqual(yield* ownerOf(id), ada.email);
      assert.isEmpty(yield* World.failures);
      const service = yield* inquiry(ofAccount(bob.id)(Services.serviceOf(id)));
      assert.isFalse(Services.isPossible("changeUser", service));
    }),
  );
});
