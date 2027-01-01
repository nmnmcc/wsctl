/** What another registrant of a domain brings with it: who has to agree, and for how long the domain stays where it is. */
import { assert, layer } from "@effect/vitest";
import { Array, DateTime, Effect, Ref } from "effect";

import { addDays } from "#domain/CalendarDate";
import { onlyRegistrant, type Registrant } from "#domain/Registrant";
import { Email, HostName, Line } from "#domain/Text";
import { Database } from "#server/database/Database";
import * as Domains from "#server/Domains";
import * as Management from "#server/Management";
import { inquiry, ofAccount, operation } from "#server/Operation";
import * as Registration from "#server/Registration";

import * as World from "../support/world.ts";

const name = HostName.make("example.com");
const former = World.registrant.email;
const next: Registrant = { ...World.registrant, givenName: Line.make("Grace"), email: Email.make("grace@example.net") };
/** The domain has been here for long enough to go to another registrar. */
const settled = addDays(World.begin, 70);

/** A domain at a registrar that asks both sides, or at one that agrees for them, whose first weeks are over. */
const settledAt = Effect.fnUntraced(function* (registrar: "namesilo" | "resellerclub") {
  const { domain } = yield* World.holding({}, { registrar });
  yield* World.setDay(settled);
  return domain;
});

const viewOf = ({ customerId, id }: Domains.Domain) => inquiry(ofAccount(customerId)(Domains.view(id)));
const registeredTo = Effect.map(World.knownAt(name), ({ contacts }) => contacts.registrant.email);

/** Both of them follow the link in their mail. */
const agree = Effect.gen(function* () {
  const { change } = yield* World.knownAt(name);
  if (change === null) return yield* Effect.die("Nobody has to agree to anything.");
  return yield* World.atRegistrar(name, { contacts: change.contacts, change: null });
});

/** What the log says of how it ended. */
const endings = Database.use(({ read }) => read.query.activities.findMany({ orderBy: { id: "asc" } })).pipe(
  Effect.map(Array.flatMap(({ activity }) => (activity._tag === "RegistrantSettled" ? [activity.isAgreed] : []))),
);

layer(World.layer, { buildPerTest: true })("Another registrant of a domain", (test) => {
  test.effect("waits for both sides, and then keeps the domain here for sixty days", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      const { onNewRegistrant } = yield* Management.contacts(domain);
      assert.deepStrictEqual(onNewRegistrant, { asks: ["former", "next"], lock: { days: 60, canBeRefused: true } });
      yield* Management.setContacts(domain, onlyRegistrant(next));
      assert.strictEqual(yield* registeredTo, former);
      const waiting = yield* Management.verification(domain);
      assert.deepStrictEqual(waiting.change, {
        until: DateTime.makeUnsafe(`${addDays(settled, 7)}T12:00:00Z`),
        waitsFor: [
          { party: "former", email: former },
          { party: "next", email: next.email },
        ],
      });

      yield* World.setDay(addDays(settled, 2));
      yield* Registration.sync(domain);
      assert.isNull((yield* viewOf(domain)).movableFrom);
      assert.deepStrictEqual(yield* endings, []);

      yield* agree;
      yield* Registration.sync(domain);
      yield* Registration.sync(domain);
      const { movableFrom, registrant } = yield* viewOf(domain);
      assert.strictEqual(registrant.email, next.email);
      assert.strictEqual(movableFrom, addDays(settled, 62));
      assert.isNull((yield* Management.verification(domain)).change);
      assert.deepStrictEqual(yield* endings, [true]);
      yield* World.setDay(addDays(settled, 62));
      assert.isNull((yield* viewOf(domain)).movableFrom);
    }),
  );

  test.effect("brings no lock where whoever has the domain refuses it", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      yield* Management.setContacts(domain, { ...onlyRegistrant(next), refusesLock: true });
      const { calls } = yield* World.Outside;
      assert.include(yield* Ref.get(calls), "contacts without a lock example.com");
      yield* agree;
      yield* Registration.sync(domain);
      World.isWith(yield* viewOf(domain), { movableFrom: null, registrant: next });
    }),
  );

  test.effect("does not come if somebody says no, and the record follows the registry", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      yield* Management.setContacts(domain, onlyRegistrant(next));
      assert.strictEqual((yield* viewOf(domain)).registrant.email, next.email);
      yield* World.atRegistrar(name, { change: null });
      yield* Registration.sync(domain);
      World.isWith(yield* viewOf(domain), { movableFrom: null, registrant: World.registrant });
      assert.deepStrictEqual(yield* endings, [false]);
    }),
  );

  test.effect("locks nothing if it is taken back before anybody has agreed", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      yield* Management.setContacts(domain, onlyRegistrant(next));
      yield* Management.setContacts(domain, onlyRegistrant(World.registrant));
      World.isWith(yield* World.domainNow(domain.id), { registrantChange: null, movableFrom: domain.movableFrom });
      assert.isNull((yield* viewOf(domain)).movableFrom);
      assert.isNull((yield* Management.verification(domain)).change);
    }),
  );

  test.effect("is asked about as often as a domain on its way", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      yield* World.setRules({ syncDomainsEvery: 48, syncComingEvery: 4 });
      yield* Registration.orderSyncs;
      yield* World.work;
      yield* Management.setContacts(domain, onlyRegistrant(next));
      const syncs = Effect.map(
        World.waiting,
        Array.filter((task) => task === "sync"),
      );
      yield* Registration.orderSyncs;
      assert.lengthOf(yield* syncs, 0);
      yield* World.setDay(addDays(settled, 1));
      yield* Registration.orderSyncs;
      assert.lengthOf(yield* syncs, 1);
    }),
  );

  test.effect("locks no domain of a country, whose registry has rules of its own", () =>
    Effect.gen(function* () {
      yield* operation(World.addExtension(".de", { registrar: "resellerclub" }));
      const { domain } = yield* World.holding({ name: "example.de" });
      assert.isNull((yield* viewOf(domain)).movableFrom);
      assert.deepStrictEqual((yield* Management.contacts(domain)).onNewRegistrant, {
        asks: ["former", "next"],
        lock: null,
      });
    }),
  );

  test.effect("is there at once where the registrar agrees for both sides", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("namesilo");
      assert.deepStrictEqual((yield* Management.contacts(domain)).onNewRegistrant, { asks: [], lock: null });
      yield* Management.setContacts(domain, onlyRegistrant(next));
      assert.strictEqual(yield* registeredTo, next.email);
      assert.isNull((yield* Management.verification(domain)).change);
      assert.isNull((yield* viewOf(domain)).movableFrom);
    }),
  );

  test.effect("does nothing of that when only the address or the telephone number is another one", () =>
    Effect.gen(function* () {
      const domain = yield* settledAt("resellerclub");
      const moved = { ...World.registrant, address: { ...World.registrant.address, postcode: "W1J 5RY" } };
      yield* Management.setContacts(domain, onlyRegistrant(moved));
      assert.isNull((yield* Management.verification(domain)).change);
      assert.isNull((yield* World.domainNow(domain.id)).registrantChange);
      assert.strictEqual((yield* World.knownAt(name)).contacts.registrant.address.postcode, "W1J 5RY");
    }),
  );
});

layer(World.layer, { buildPerTest: true })("A domain that has just come", (test) => {
  test.effect("stays for sixty days after it was registered", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding();
      assert.strictEqual((yield* viewOf(domain)).movableFrom, addDays(World.begin, 60));
      yield* World.setDay(addDays(World.begin, 60));
      assert.isNull((yield* viewOf(domain)).movableFrom);
    }),
  );

  test.effect("does so from the day on which it came from another registrar", () =>
    Effect.gen(function* () {
      const { domain } = yield* World.holding({ kind: "transfer" });
      const came = addDays(World.begin, 6);
      yield* World.setDay(came);
      yield* World.atRegistrar(name, { status: "active" });
      yield* Registration.sync(domain);
      assert.strictEqual((yield* viewOf(domain)).movableFrom, addDays(came, 60));
    }),
  );
});
