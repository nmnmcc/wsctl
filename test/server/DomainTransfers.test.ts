import { assert, layer } from "@effect/vitest";
import { Array, Effect, Redacted, Ref } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { DomainId } from "#domain/Ids";
import { HostName } from "#domain/Text";
import * as Domains from "#server/Domains";
import * as DomainTransfers from "#server/DomainTransfers";
import * as Failures from "#server/Failures";
import * as Management from "#server/Management";
import { ModuleError } from "#server/modules/ModuleError";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Orders from "#server/Orders";
import * as Registration from "#server/Registration";
import { Vault } from "#server/security/Vault";

import * as World from "../support/world.ts";

const name = HostName.make("example.com");
const codeless = { domains: [World.cartDomain(name, { kind: "transfer" })] };

/** A customer who has ordered a transfer without its code. */
const ordered = Effect.gen(function* () {
  const { id } = yield* World.addCustomer();
  const { invoice, order } = yield* World.order(id, codeless);
  const domain = yield* World.onlyDomain;
  return { customerId: id, domain, invoice, order };
});

const begin = (id: DomainId, code: string | null = "secret") =>
  DomainTransfers.begin(id, code === null ? null : Redacted.make(code));

const say = ({ customerId, id }: Domains.Domain, code: string | null) =>
  Effect.andThen(World.onAccount(customerId, begin(id, code)), World.work);

/** How often the registrar was asked for the domain. */
const asked = World.Outside.use(({ calls }) =>
  Effect.map(
    Ref.get(calls),
    Array.countBy((call) => call === `transfer ${name}`),
  ),
);

/** The code that is kept for the registrar. */
const kept = Effect.gen(function* () {
  const { authCode } = yield* World.onlyDomain;
  const vault = yield* Vault;
  return authCode === null ? null : Redacted.value(yield* vault.open("authCode", authCode));
});

const told = (domain: Domains.Domain) =>
  Effect.map(inquiry(ofAccount(domain.customerId)(Domains.view(domain.id))), ({ transfer }) => transfer);

layer(World.layer, { buildPerTest: true })("The transfer of a domain that was ordered without its code", (test) => {
  test.effect("begins once the customer, who is asked for it, has said the code", () =>
    Effect.gen(function* () {
      const { customerId, domain, invoice, order } = yield* ordered;
      yield* World.pay(invoice, "domain");
      yield* World.work;
      assert.strictEqual(yield* World.mailsOf("TransferCodeMissing"), 1);
      assert.strictEqual(yield* asked, 0);
      assert.deepStrictEqual(yield* World.failures, []);
      assert.deepStrictEqual(yield* told(domain), { needsCode: true, lacksCode: true, isDue: true, failure: null });
      const seen = inquiry(ofAccount(customerId)(Orders.view(order.id)));
      assert.deepStrictEqual(
        Array.map((yield* seen).domains, ({ lacksCode }) => lacksCode),
        [true],
      );

      yield* say(domain, "secret");
      assert.deepStrictEqual([yield* asked, yield* kept], [1, "secret"]);
      World.isWith(yield* World.domainNow(domain.id), { status: "pending_transfer" });
      assert.isNull(yield* told(domain));
      assert.deepStrictEqual(
        Array.map((yield* seen).domains, ({ lacksCode }) => lacksCode),
        [false],
      );
    }),
  );

  test.effect("does not begin before the order is paid, whenever the code is said", () =>
    Effect.gen(function* () {
      const { domain, invoice } = yield* ordered;
      World.isWith((yield* told(domain)) ?? undefined, { lacksCode: true, isDue: false });
      yield* say(domain, "secret");
      assert.deepStrictEqual([yield* asked, yield* kept], [0, "secret"]);
      World.isWith(yield* World.domainNow(domain.id), { status: "pending" });
      yield* World.pay(invoice, "domain");
      yield* World.work;
      assert.strictEqual(yield* asked, 1);
      assert.strictEqual(yield* World.mailsOf("TransferCodeMissing"), 0);
    }),
  );

  test.effect("begins again with another code after it came to nothing, and says why it did", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer", authCode: "old" });
      assert.strictEqual((yield* Effect.flip(say(domain, "new")))._tag, "Refused", "it is on its way");
      const reason = "The code was rejected.";
      yield* World.atRegistrar(name, { status: "cancelled", reason });
      yield* Registration.sync(domain);
      yield* World.work;
      assert.deepStrictEqual(yield* told(domain), { needsCode: true, lacksCode: false, isDue: true, failure: reason });
      World.isWith(yield* Effect.flip(say(domain, null)), { rule: "auth_code_required" });

      yield* say(domain, "new");
      assert.deepStrictEqual([yield* asked, yield* kept], [2, "new"]);
      assert.deepStrictEqual(yield* World.failures, []);
      World.isWith(yield* World.domainNow(domain.id), { status: "pending_transfer", transferFailure: null });
    }),
  );

  test.effect("tells who has the domain, how far it is, and by when it comes, once it has begun", () =>
    Effect.gen(function* () {
      yield* World.setDay("2025-01-15");
      const { domain } = yield* World.holding({ kind: "transfer" });
      const underWay = Effect.map(
        inquiry(ofAccount(domain.customerId)(Domains.view(domain.id))),
        (view) => view.underWay,
      );
      // Without a word of the registrar, only the day is known on which it was asked.
      World.isWith((yield* underWay) ?? undefined, { progress: null, comesBy: null });
      const since = CalendarDate.make("2025-01-16");
      yield* World.atRegistrar(name, { progress: { step: "release", since } });
      yield* Registration.sync(domain);
      World.isWith((yield* underWay) ?? undefined, {
        progress: { step: "release", since },
        comesBy: "2025-01-21",
      });
      yield* World.atRegistrar(name, { status: "active" });
      yield* Registration.sync(domain);
      assert.isNull(yield* underWay);
      World.isWith(yield* World.domainNow(domain.id), { status: "active", course: null });
    }),
  );

  test.effect("leaves time to choose where the domain leads, whose it is and that it is locked", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer" });
      const as = World.asCustomer(domain.customerId);
      const hosts = [HostName.make("ns1.mine.example"), HostName.make("ns2.mine.example")];
      const calls = Effect.flatMap(World.Outside, (outside) => Ref.get(outside.calls));
      const before = yield* calls;
      yield* as(Management.setNameservers(domain, hosts));
      yield* as(Management.setLock(domain, false));
      yield* World.work;
      assert.deepStrictEqual(yield* calls, before, "the registrar does not have the domain yet");
      const view = yield* inquiry(ofAccount(domain.customerId)(Domains.view(domain.id)));
      World.isWith(view, { nameservers: hosts, locksThen: false });

      // What the registry says of it meanwhile is not what was chosen.
      yield* World.atRegistrar(name, { status: "active", nameservers: [HostName.make("ns1.elsewhere.example")] });
      yield* Registration.sync(domain);
      yield* World.work;
      World.isWith(yield* World.domainNow(domain.id), { status: "active", nameservers: hosts });
      World.isWith(yield* World.knownAt(name), { nameservers: hosts, isLocked: false });
    }),
  );

  test.effect("ends where was chosen also if the registrar refuses at first, whatever is heard from it by then", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer" });
      const chosen = [HostName.make("ns1.mine.example"), HostName.make("ns2.mine.example")];
      const before = [HostName.make("ns1.elsewhere.example")];
      yield* World.asCustomer(domain.customerId)(Management.setNameservers(domain, chosen));
      yield* World.atRegistrar(name, { status: "active", nameservers: before });
      yield* Registration.sync(domain);
      const { trouble } = yield* World.Outside;
      yield* Ref.set(trouble, new ModuleError({ reason: "Refused", detail: "Come back tomorrow." }));
      yield* World.work;
      yield* Ref.set(trouble, undefined);
      yield* Registration.sync(domain);
      World.isWith(yield* World.domainNow(domain.id), { status: "active", nameservers: before });
      yield* operation(Failures.retryAll({}));
      yield* World.work;
      World.isWith(yield* World.knownAt(name), { nameservers: chosen });
      World.isWith(yield* World.domainNow(domain.id), { nameservers: chosen });
    }),
  );

  test.effect("ends where was chosen also if staff fetch it by hand", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer" }, { registrar: null });
      const chosen = [HostName.make("ns1.mine.example"), HostName.make("ns2.mine.example")];
      yield* World.asCustomer(domain.customerId)(Management.setNameservers(domain, chosen));
      const done = { work: "transfer", expiresOn: CalendarDate.make("2030-01-01") } as const;
      yield* World.onAccount(domain.customerId, Registration.recordWork(domain.id, done));
      World.isWith(yield* World.domainNow(domain.id), { status: "active", nameservers: chosen });
    }),
  );

  test.effect("needs none where its registry wants none", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer", authCode: null }, { authCodeRequired: false });
      World.isWith(yield* World.domainNow(domain.id), { status: "pending_transfer" });
      yield* World.atRegistrar(name, { status: "cancelled" });
      yield* Registration.sync(domain);
      yield* World.work;
      assert.deepStrictEqual(yield* told(domain), { needsCode: false, lacksCode: false, isDue: true, failure: "" });
      yield* say(domain, null);
      World.isWith(yield* World.domainNow(domain.id), { status: "pending_transfer" });
      assert.deepStrictEqual([yield* asked, yield* kept], [2, null]);
    }),
  );

  test.effect("is no matter of anybody else, nor of a domain that is here or new", () =>
    Effect.gen(function* () {
      const { domain } = yield* ordered;
      const { id: other } = yield* World.addCustomer();
      assert.strictEqual((yield* Effect.flip(World.onAccount(other, begin(domain.id))))._tag, "NotFound");
      const { order } = yield* World.order(other, { domains: [World.cartDomain("other.com")] });
      const { domains } = yield* inquiry(ofAccount(other)(Orders.view(order.id)));
      const refusals = yield* Effect.forEach(domains, ({ id }) => Effect.flip(World.onAccount(other, begin(id))));
      World.isWith(refusals[0], { rule: "domain_not_in_state" });
    }),
  );

  test.effect("is not tried again and again", () =>
    Effect.gen(function* () {
      const { domain } = yield* ordered;
      yield* Effect.repeat(say(domain, "guess"), { times: 19 });
      assert.strictEqual((yield* Effect.flip(say(domain, "guess")))._tag, "TooMany");
    }),
  );
});
