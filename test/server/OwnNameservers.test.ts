import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Ref } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { CartDomain } from "#domain/Cart";
import { Extension, HostName } from "#domain/Text";
import { Database, Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import { directions } from "#server/Directions";
import * as Domains from "#server/Domains";
import * as Extensions from "#server/Extensions";
import * as Failures from "#server/Failures";
import * as Management from "#server/Management";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, known, ofAccount, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Registration from "#server/Registration";
import { Vault } from "#server/security/Vault";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

const pair = (name: string) => [HostName.make(`ns1.${name}.example`), HostName.make(`ns2.${name}.example`)] as const;

const name = HostName.make("example.com");
const usual = pair("usual");
const ofExtension = pair("extension");
const elsewhere = pair("elsewhere");

/** Servers of one group, each with the name servers that it says. */
const addServers = (...all: ReadonlyArray<readonly [name: string, nameservers: ReadonlyArray<HostName>]>) =>
  operation(
    Effect.gen(function* () {
      const vault = yield* Vault;
      const writer = yield* Writer;
      yield* Effect.forEach(all, ([host, nameservers]) =>
        Effect.flatMap(vault.seal("server", Redacted.make("token")), (secret) =>
          writer.insert(tables.servers).values({
            name: host,
            module: "cpanel",
            hostname: HostName.make(`${host}.example.net`),
            groupName: "web",
            username: "root",
            secret,
            nameservers: [...nameservers],
          }),
        ),
      );
    }),
  );

/** A plan that staff set up when they like, so that a domain that is ordered with it is there before. */
const addPlan = (values: Partial<typeof tables.products.$inferInsert> = {}) =>
  World.addProduct({ prices: { monthly: 1000 }, setup: "never", values: { serverGroup: "web", ...values } });

const change = (values: Partial<Parameters<typeof Extensions.change>[0]>) =>
  operation(Extensions.change({ extensions: [Extension.make(".com")], ...values }));

/** A domain and its hosting out of one order, of which the domain is registered. */
const ordered = Effect.fnUntraced(function* (
  plan: Effect.Success<ReturnType<typeof addPlan>>,
  cart: Partial<CartDomain> = {},
) {
  const customer = yield* World.addCustomer();
  const { invoice } = yield* World.order(customer.id, {
    products: [World.cartProduct(plan)],
    domains: [World.cartDomain(name, cart)],
  });
  yield* World.pay(invoice, "both");
  yield* World.work;
  const domain = yield* World.onlyDomain;
  const { read } = yield* Database;
  const service = yield* known(read.query.services.findFirst());
  return { customerId: customer.id, domain, service };
});

const ledTo = Effect.map(World.knownAt(name), ({ nameservers }) => nameservers);

const setUp = (service: Provisioning.Subject) =>
  Effect.andThen(Provisioning.create(service, { isWelcomed: false }), World.work);

layer(World.layer, { buildPerTest: true })("The name servers of a domain for which nobody names any", (test) => {
  test.effect("are those of its extension, or else those of the settings", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      const { customer, domain } = yield* World.holding({ name });
      assert.deepStrictEqual(yield* ledTo, usual);
      yield* change({ nameservers: ofExtension });
      const { hostNameservers } = yield* inquiry(ofAccount(customer.id)(Domains.view(domain.id)));
      assert.deepStrictEqual(hostNameservers, ofExtension);
      const { invoice } = yield* World.order(customer.id, { domains: [World.cartDomain("two.com")] });
      yield* World.pay(invoice, "another");
      yield* World.work;
      assert.deepStrictEqual((yield* World.knownAt(HostName.make("two.com"))).nameservers, ofExtension);
    }),
  );

  test.effect("are at once those of the hosting that is ordered with it, if all of its servers have the same", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      const web = pair("web");
      yield* addServers(["one", web], ["two", web]);
      const { domain, service } = yield* ordered(yield* addPlan());
      World.isWith(service, { status: "pending", serverId: null });
      assert.deepStrictEqual(yield* ledTo, web);
      yield* setUp(service);
      assert.deepStrictEqual(yield* ledTo, web);
      World.isWith(yield* World.domainNow(domain.id), { nameservers: web, hostingId: null });
    }),
  );

  test.effect("become those of its server as soon as that is chosen", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      yield* addServers(["one", pair("one")], ["two", pair("two")]);
      const { domain, service } = yield* ordered(yield* addPlan());
      assert.deepStrictEqual(yield* ledTo, usual);
      yield* setUp(service);
      const { serverId } = yield* World.serviceNow(service.id);
      assert(serverId !== null);
      const { read } = yield* Database;
      const server = yield* known(read.query.servers.findFirst({ where: { id: serverId } }));
      assert.deepStrictEqual(yield* ledTo, server.nameservers);
      World.isWith(yield* World.domainNow(domain.id), { nameservers: server.nameservers, hostingId: null });
    }),
  );

  test.effect("are those of the extension until the hosting is there, for registries that ask them before", () =>
    Effect.gen(function* () {
      const web = pair("web");
      yield* change({ nameservers: ofExtension });
      yield* addServers(["one", web]);
      const { service } = yield* ordered(yield* addPlan());
      assert.deepStrictEqual(yield* ledTo, ofExtension);
      yield* setUp(service);
      assert.deepStrictEqual(yield* ledTo, web);
    }),
  );

  test.effect("are those of the hosting too if the domain comes after it", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      yield* addServers(["one", pair("one")], ["two", pair("two")]);
      const { domain, service } = yield* ordered(yield* addPlan(), { kind: "transfer", authCode: "code" });
      World.isWith(domain, { status: "pending_transfer" });
      yield* setUp(service);
      assert.strictEqual((yield* World.domainNow(domain.id)).hostingId, service.id);
      yield* World.atRegistrar(name, { status: "active", expiresOn: CalendarDate.make("2026-06-01") });
      yield* Registration.run(domain, "sync");
      yield* World.work;
      const { nameservers, ...now } = yield* World.domainNow(domain.id);
      World.isWith(now, { status: "active", hostingId: null });
      assert.notDeepEqual(nameservers, [...usual]);
      assert.deepStrictEqual(yield* ledTo, nameservers);
    }),
  );

  test.effect(
    "become those of its server also if the registrar refuses at first, whatever is heard from it by then",
    () =>
      Effect.gen(function* () {
        yield* World.setRules({ nameservers: usual });
        yield* addServers(["one", pair("one")], ["two", pair("two")]);
        const { domain, service } = yield* ordered(yield* addPlan());
        yield* Provisioning.create(service, { isWelcomed: false });
        const { trouble } = yield* World.Outside;
        yield* Ref.set(trouble, new ModuleError({ reason: "Refused", detail: "Come back tomorrow." }));
        yield* World.work;
        yield* Ref.set(trouble, undefined);
        yield* Registration.run(domain, "sync");
        World.isWith(yield* World.domainNow(domain.id), { nameservers: usual });
        const { serverId } = yield* World.serviceNow(service.id);
        assert(serverId !== null);
        const { read } = yield* Database;
        const server = yield* known(read.query.servers.findFirst({ where: { id: serverId } }));
        yield* operation(Failures.retryAll({}));
        yield* World.work;
        assert.deepStrictEqual(yield* ledTo, server.nameservers);
        World.isWith(yield* World.domainNow(domain.id), { nameservers: server.nameservers, hostingId: null });
      }),
  );

  test.effect("are never those of another service of the same name", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      yield* addServers(["one", pair("one")], ["two", pair("two")]);
      const plan = yield* addPlan();
      const { customerId, domain, service } = yield* ordered(plan);
      yield* Provisioning.terminate(service, "asked");
      const { invoice } = yield* World.order(customerId, { products: [World.cartProduct(plan)] });
      yield* World.pay(invoice, "later");
      const { read } = yield* Database;
      const later = yield* known(read.query.services.findFirst({ where: { id: { ne: service.id } } }));
      yield* setUp(later);
      World.isWith(yield* World.serviceNow(later.id), { status: "active", domain: name });
      assert.deepStrictEqual(yield* ledTo, usual);
      World.isWith(yield* World.domainNow(domain.id), { nameservers: usual });
    }),
  );

  test.effect("stay as they are once somebody has named others", () =>
    Effect.gen(function* () {
      yield* World.setRules({ nameservers: usual });
      yield* addServers(["one", pair("one")], ["two", pair("two")]);
      const plan = yield* addPlan();
      const { domain, service } = yield* ordered(plan);
      yield* Management.setNameservers(domain, elsewhere);
      yield* setUp(service);
      assert.deepStrictEqual(yield* ledTo, elsewhere);
    }),
  );

  test.effect("are left alone if the order has named them", () =>
    Effect.gen(function* () {
      yield* addServers(["one", pair("one")]);
      const { service } = yield* ordered(yield* addPlan(), { nameservers: [...elsewhere] });
      assert.deepStrictEqual(yield* ledTo, elsewhere);
      yield* setUp(service);
      assert.deepStrictEqual(yield* ledTo, elsewhere);
    }),
  );
});

layer(World.layer, { buildPerTest: true })("The name servers of a product", (test) => {
  test.effect("take the place of those of its server wherever somebody is told of them", () =>
    Effect.gen(function* () {
      const own = pair("product");
      yield* World.setRules({ nameservers: usual });
      yield* addServers(["one", pair("one")], ["two", pair("two")]);
      const plan = yield* addPlan({ nameservers: [...own] });
      const [first] = yield* directions(plan, HostName.make("kim.example"));
      assert.deepStrictEqual<unknown>(first?.target, own);
      const { customerId, domain, service } = yield* ordered(plan);
      assert.deepStrictEqual(yield* ledTo, own);
      yield* setUp(service);
      const seen = yield* inquiry(
        ofAccount(customerId)(Effect.all({ domain: Domains.view(domain.id), service: Services.view(service.id) })),
      );
      assert.deepStrictEqual(seen.domain.hostNameservers, own);
      assert.deepStrictEqual<unknown>(seen.service.server?.nameservers, own);
      assert.lengthOf(Array.dedupe(seen.domain.nameservers), 2);
    }),
  );
});
