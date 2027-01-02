/** Addresses that the operator gives to machines, from the day on which one is set up to the day on which it is gone. */
import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Context, Effect, Layer, Predicate, Ref, Schema, Struct } from "effect";

import type { IpRangeId, ServiceId } from "#domain/Ids";
import { IpRangeInput } from "#domain/IpRanges";
import * as Panel from "#plugin/Panel";
import * as Plugin from "#plugin/Plugin";
import * as Setting from "#plugin/Setting";
import { Writer } from "#server/database/Database";
import { products } from "#server/database/schema/index";
import * as GivenAddresses from "#server/GivenAddresses";
import * as IpRanges from "#server/IpRanges";
import { inquiry, operation } from "#server/Operation";
import * as Provisioning from "#server/Provisioning";
import * as Services from "#server/Services";

import * as World from "../support/world.ts";

/** What each machine was told at last, by the ID of its service. */
class Told extends Context.Service<Told, Ref.Ref<Readonly<Record<string, ReadonlyArray<string>>>>>()(
  "test/server/IpRanges/Told",
) {}

const nothing = () => Effect.void;

/** A hypervisor whose machines get their addresses from the operator. */
const rack = (told: typeof Told.Service) => {
  const tell = ({ addresses, id }: Panel.Account) =>
    Ref.update(told, (all) => ({
      ...all,
      [id]: Array.map(addresses, ({ gateway, ip, prefixLength }) => `${ip}/${prefixLength} by ${gateway}`),
    }));
  return Plugin.make({
    name: "rack",
    texts: {
      en: {
        about: "It has machines.",
        panels: {
          rack: {
            label: "Rack",
            about: "The panel of the rack.",
            access: { key: { label: "Token" } },
            settings: { ipv4: { label: "IPv4 addresses" }, ipv6: { label: "IPv6 addresses" } },
          },
        },
      },
    },
    provides: {
      panels: {
        rack: Panel.make({
          settings: Schema.Struct({ ipv4: Setting.optional(Setting.Number), ipv6: Setting.optional(Setting.Number) }),
          access: ["key"],
          port: 443,
          usernameLength: 16,
          options: [],
          driver: Effect.succeed({
            test: nothing,
            open: (_, { ipv4, ipv6 }) => ({
              addressCount: () => Effect.succeed({ ipv4, ipv6 }),
              create: (account: Panel.Account) =>
                Effect.as(tell(account), { username: account.username, data: { made: "yes" } }),
              earlier: () => Effect.succeedNone,
              suspend: nothing,
              unsuspend: nothing,
              terminate: nothing,
              change: tell,
            }),
          }),
        }),
      },
    },
  });
};

const installed = World.layer.pipe(
  Layer.provide(
    Layer.effect(
      World.Others,
      Effect.map(Told, (told) => [rack(told)]),
    ),
  ),
  Layer.provideMerge(Layer.effect(Told, Ref.make({}))),
);

const office: typeof IpRangeInput.Encoded = {
  name: "Rack 4",
  network: "203.0.113.0/29",
  gateway: "203.0.113.1",
  first: null,
  last: null,
  kept: ["203.0.113.2"],
  servers: [],
};

const save = (input: typeof IpRangeInput.Encoded, id?: IpRangeId) =>
  Effect.flatMap(Schema.decodeEffect(IpRangeInput)(input), (range) =>
    operation(id === undefined ? IpRanges.add(range) : Effect.as(IpRanges.edit(id, range), id)),
  );

/** A machine that had no address of the operator so far, with a range for its server. */
const begun = Effect.gen(function* () {
  yield* World.setDay("2025-01-15");
  const subject = yield* World.machineAt({ name: "rack", settings: { ipv4: null, ipv6: null } }, "rack.example.net");
  const service = yield* World.serviceNow(subject.id);
  const input = yield* Schema.decodeEffect(IpRangeInput)({
    ...office,
    servers: Array.fromNullishOr(service.serverId),
  });
  const rangeId = yield* operation(IpRanges.add(input));
  const productId = yield* Effect.fromNullishOr(service.productId);
  /** Has the product give each machine so many. */
  const allow = (ipv4: number | null) =>
    operation(
      Effect.flatMap(Writer, (writer) =>
        writer
          .update(products)
          .set({ moduleSettings: { ipv4, ipv6: null } })
          .where(eq(products.id, productId)),
      ),
    );
  return { allow, input, productId, rangeId, subject };
});

const toldTo = (id: ServiceId) => Effect.map(Effect.flatMap(Told, Ref.get), (told) => told[id]);

const ruleOf = (failure: unknown) =>
  Predicate.isTagged(failure, "Refused") && "rule" in failure ? failure.rule : null;

const ipsOf = (id: ServiceId) => Effect.map(inquiry(IpRanges.of(id)), Array.map(Struct.get("ip")));

const historyOf = (rangeId: IpRangeId, ip: string) =>
  Effect.map(inquiry(IpRanges.assignments({ rangeId, ip })), ({ entries }) =>
    Array.map(entries, ({ returnedAt, service }) => [service.id, returnedAt === null]),
  );

const given = (id: ServiceId, rangeId: IpRangeId, ip: string | null) =>
  operation(Services.withOwnerOf(id)(GivenAddresses.give(id, { rangeId, ip })));

layer(installed, { buildPerTest: true })("The IP addresses of a service", (test) => {
  test.effect("are free ones of a range for its server, and come back once it does without them", () =>
    Effect.gen(function* () {
      const { allow, productId, rangeId, subject } = yield* begun;
      assert.deepStrictEqual(yield* toldTo(subject.id), []);

      yield* allow(1);
      const { id: customerId } = yield* World.addCustomer();
      const second = yield* World.running(customerId, productId);
      assert.deepStrictEqual(yield* toldTo(second.id), ["203.0.113.3/29 by 203.0.113.1"]);
      assert.strictEqual(second.ip, "203.0.113.3");

      // One that is there already gets its own with its next change, and keeps it with the one after.
      yield* Provisioning.change(subject);
      yield* Provisioning.change(subject);
      assert.deepStrictEqual(yield* toldTo(subject.id), ["203.0.113.4/29 by 203.0.113.1"]);

      yield* allow(2);
      yield* Provisioning.change({ customerId, id: second.id });
      assert.deepStrictEqual(yield* toldTo(second.id), [
        "203.0.113.3/29 by 203.0.113.1",
        "203.0.113.5/29 by 203.0.113.1",
      ]);
      const seen = yield* inquiry(Services.staffView(second.id));
      assert.deepStrictEqual([seen.ip, seen.furtherIps], ["203.0.113.3", ["203.0.113.5"]]);

      yield* allow(1);
      yield* Provisioning.change({ customerId, id: second.id });
      assert.deepStrictEqual(yield* toldTo(second.id), ["203.0.113.3/29 by 203.0.113.1"]);

      // What came back is the last that somebody else gets.
      yield* allow(3);
      yield* Provisioning.change(subject);
      assert.deepStrictEqual(yield* ipsOf(subject.id), ["203.0.113.4", "203.0.113.6", "203.0.113.5"]);
      assert.deepStrictEqual(yield* historyOf(rangeId, "203.0.113.5"), [
        [subject.id, true],
        [second.id, false],
      ]);

      yield* allow(4);
      assert.strictEqual(ruleOf(yield* Effect.flip(Provisioning.change(subject))), "no_free_ip_address");
      yield* Provisioning.terminate({ customerId, id: second.id }, "asked");
      yield* Provisioning.change(subject);
      assert.deepStrictEqual(yield* historyOf(rangeId, "203.0.113.3"), [
        [subject.id, true],
        [second.id, false],
      ]);
      // Its record says what it had.
      assert.strictEqual((yield* World.serviceNow(second.id)).ip, "203.0.113.3");
    }),
  );

  test.effect("are of one range alone, so that none is counted as free twice", () =>
    Effect.gen(function* () {
      const lower = { ...office, name: "Lower", network: "198.51.100.0/24", gateway: "198.51.100.1", kept: [] };
      const whole = yield* save(lower);
      const within = { ...lower, name: "Within", network: "198.51.100.64/26" };
      assert.strictEqual(ruleOf(yield* Effect.flip(save(within))), "ip_ranges_apart");
      // Two can share a network, as long as each has addresses of its own in it.
      yield* save({ ...lower, last: "198.51.100.63" }, whole);
      const rest = yield* save({ ...lower, name: "Rest", first: "198.51.100.64" });
      assert.strictEqual(
        ruleOf(yield* Effect.flip(save({ ...lower, name: "Rest", first: "198.51.100.63" }, rest))),
        "ip_ranges_apart",
      );
    }),
  );

  test.effect("can be given by hand, also those that no service gets by itself, and never to two", () =>
    Effect.gen(function* () {
      const { productId, rangeId, subject } = yield* begun;
      const { id: customerId } = yield* World.addCustomer();
      const second = yield* World.running(customerId, productId);
      yield* given(subject.id, rangeId, "203.0.113.2");
      assert.strictEqual((yield* World.serviceNow(subject.id)).ip, "203.0.113.2");
      assert.strictEqual(
        ruleOf(yield* Effect.flip(given(second.id, rangeId, "203.0.113.2"))),
        "ip_assignments_ip_taken",
      );
      assert.strictEqual(
        ruleOf(yield* Effect.flip(given(second.id, rangeId, "203.0.113.9"))),
        "ip_address_not_in_range",
      );
      yield* given(second.id, rangeId, null);
      assert.strictEqual((yield* World.serviceNow(second.id)).ip, "203.0.113.3");

      // A product that does not count them leaves alone what staff gave.
      yield* Provisioning.change(subject);
      assert.deepStrictEqual(yield* toldTo(subject.id), ["203.0.113.2/29 by 203.0.113.1"]);

      const [held] = yield* inquiry(IpRanges.of(subject.id));
      const { id } = yield* Effect.fromNullishOr(held);
      yield* operation(Services.withOwnerOf(subject.id)(GivenAddresses.withdraw(subject.id, id)));
      assert.strictEqual((yield* World.serviceNow(subject.id)).ip, "");
      const again = yield* Effect.flip(
        operation(Services.withOwnerOf(subject.id)(GivenAddresses.withdraw(subject.id, id))),
      );
      assert.strictEqual(again._tag, "NotFound");
    }),
  );

  test.effect("keep their range as it is, and what staff have written down is not free", () =>
    Effect.gen(function* () {
      const { allow, input, rangeId, subject } = yield* begun;
      yield* operation(Services.withOwnerOf(subject.id)(Services.update(subject.id, { ip: "203.0.113.3" })));
      yield* allow(1);
      yield* Provisioning.change(subject);
      // What staff have written stays, and is not given to anybody.
      assert.strictEqual((yield* World.serviceNow(subject.id)).ip, "203.0.113.3");
      assert.deepStrictEqual(yield* toldTo(subject.id), ["203.0.113.4/29 by 203.0.113.1"]);

      assert.strictEqual(ruleOf(yield* Effect.flip(operation(IpRanges.remove(rangeId)))), "in_use");
      const elsewhere = yield* Schema.decodeEffect(IpRangeInput)({ ...office, network: "203.0.113.0/30" });
      assert.strictEqual(ruleOf(yield* Effect.flip(operation(IpRanges.edit(rangeId, elsewhere)))), "in_use");
      yield* operation(IpRanges.edit(rangeId, { ...input, name: "Rack 5" }));
      assert.deepInclude(yield* inquiry(IpRanges.view(rangeId)), { name: "Rack 5", given: 1, size: 4 });

      yield* Provisioning.terminate(subject, "asked");
      yield* operation(IpRanges.remove(rangeId));
      const { entries } = yield* inquiry(IpRanges.assignments({ serviceId: subject.id }));
      assert.deepStrictEqual(Array.map(entries, Struct.pick(["ip", "range"])), [{ ip: "203.0.113.4", range: null }]);
    }),
  );
});
