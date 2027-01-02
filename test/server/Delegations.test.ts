import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Option, Predicate, Ref, Schema, String, Struct } from "effect";
import { Dns, Host } from "effect/net";

import { Amount } from "#domain/Amount";
import { Delegation } from "#domain/Domains";
import { valueOf, ZoneInput, ZoneRecord } from "#domain/Zone";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as Delegations from "#server/Delegations";
import * as Logs from "#server/Logs";
import * as Management from "#server/Management";
import { NameServers } from "#server/modules/NameServers";
import { inquiry, operation } from "#server/Operation";

import * as World from "../support/world.ts";

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here is a record.
const record = Schema.decodeSync(ZoneRecord);
const all = { ttl: 3600 };
const records = [
  record({ _tag: "A", host: "@", ...all, address: "203.0.113.7" }),
  record({ _tag: "A", host: "www", ...all, address: "203.0.113.7" }),
  record({ _tag: "A", host: "shop", ...all, address: "203.0.113.7" }),
  record({ _tag: "MX", host: "@", ...all, target: "mail.example.net", priority: 10 }),
  record({ _tag: "CAA", host: "@", ...all, rule: "issue", value: "ca.example", isCritical: false }),
  record({ _tag: "NS", host: "lab", ...all, target: "ns.example.net" }),
];

const alias = (host: string) => record({ _tag: "CNAME", host, ...all, target: "pages.example.net" });

// oxlint-disable-next-line effecttsgo/schema-sync -- What tests write here are names.
const servers = Schema.decodeSync(Delegation)(["ns1.other.example", "ns2.other.example"]);

/** A domain whose records the registrar keeps, while other name servers say something else. */
const held = Effect.gen(function* () {
  yield* World.charge({ records: Amount.make(100) });
  const { domain } = yield* World.holding({ extras: ["records"] });
  yield* Management.setRecords(domain, ZoneInput.make({ records }));
  return domain;
});

const saying = (nameServer: string) =>
  World.Outside.use(({ websites }) =>
    Ref.set(websites, {
      "ns1.other.example": { addresses: Array.filter([nameServer], (address) => address !== ""), shows: null },
      "ns2.other.example": { addresses: [], shows: null },
      "example.com": { addresses: ["203.0.113.7"], shows: null },
      "www.example.com": { addresses: ["203.0.113.8", "203.0.113.9"], shows: null },
      "shop.example.com": { addresses: [], shows: null },
      "lab.example.com": { addresses: [], nameservers: ["ns.example.net", "ns2.example.net"], shows: null },
    }),
  );

const foundBy = (lines: Effect.Success<ReturnType<typeof Delegations.compare>>) =>
  Array.map(lines, ({ found }) => (found === null ? null : Array.map(found, valueOf)));

layer(World.layer, { buildPerTest: true })("A domain that shall be led to other name servers", (test) => {
  test.effect("is told what they answer for each of its records", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      yield* saying("198.51.100.53");
      const lines = yield* Delegations.compare(domain, servers);
      assert.deepStrictEqual(
        Array.map(lines, ({ record: asked }) => asked),
        records,
      );
      assert.deepStrictEqual(foundBy(lines), [
        ["203.0.113.7"],
        ["203.0.113.8", "203.0.113.9"],
        [],
        [],
        [],
        ["ns.example.net", "ns2.example.net"],
      ]);
      yield* saying("");
      assert.deepStrictEqual(
        foundBy(yield* Delegations.compare(domain, servers)),
        Array.replicate(null, records.length),
      );
    }),
  );

  test.effect("is compared for nobody else, who takes none of the comparisons of whoever has it", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      yield* saying("198.51.100.53");
      const { id: customerId } = yield* World.addCustomer("Grace Hopper");
      yield* Effect.forEach(Array.range(1, 21), () =>
        Effect.map(Effect.flip(Delegations.compare({ id: domain.id, customerId }, servers)), (error) =>
          World.isWith(error, { _tag: "NotFound" }),
        ),
      );
      assert.lengthOf(yield* Delegations.compare(domain, servers), records.length);
    }),
  );

  test.effect("has what is missing copied to its hosting before, as far as the panel takes it", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      yield* saying("198.51.100.53");
      const copied = Effect.map(Delegations.compare(domain, servers), Array.map(Struct.get("canBeCopied")));
      const lead = (nameservers = servers, copiesMissing = true) =>
        Delegations.lead(domain, { nameservers, copiesMissing });
      const nothing = Array.replicate(false, records.length);
      assert.deepStrictEqual(yield* copied, nothing, "it is hosted elsewhere");
      const productId = yield* World.addProduct({ prices: { monthly: 1000 } });
      // An add-on is of the same domain, and has no account.
      const addons = [{ productId: yield* World.addAddon(productId, 300, 0), quantity: 1 }];
      const service = yield* World.running(domain.customerId, productId, {
        products: [{ ...World.cartProduct(productId), addons }],
      });
      assert.deepStrictEqual(yield* copied, nothing, "these are not the name servers of its hosting");

      yield* World.setRules({ nameservers: servers });
      assert.deepStrictEqual(yield* copied, [false, false, true, true, false, false]);
      const { calls, trouble } = yield* World.Outside;
      yield* Ref.set(trouble, World.unreachable);
      assert.strictEqual((yield* Effect.flip(lead()))._tag, "ModuleError");
      yield* Ref.set(trouble, undefined);
      assert.notDeepEqual((yield* World.domainNow(domain.id)).nameservers, servers, "it stays where it was");

      const copies = Effect.map(Ref.get(calls), Array.filter(String.startsWith("records example.com:")));
      yield* lead();
      assert.deepStrictEqual(yield* copies, ["records example.com: A shop, MX @"]);
      assert.deepStrictEqual((yield* World.domainNow(domain.id)).nameservers, servers);
      const { entries } = yield* inquiry(Logs.activities({}));
      const activity = Array.findFirst(Array.map(entries, Struct.get("activity")), Predicate.isTagged("RecordsCopied"));
      World.isWith(Option.getOrUndefined(activity), { domain: "example.com", added: [records[2], records[3]] });

      yield* lead(servers, false);
      assert.lengthOf(yield* copies, 1);
      yield* operation(
        Writer.use((writer) =>
          writer.update(tables.services).set({ status: "suspended" }).where(eq(tables.services.id, service.id)),
        ),
      );
      assert.deepStrictEqual(yield* copied, nothing, "nobody changes an account that is suspended");
    }),
  );

  test.effect("gets no alias where its hosting answers with an address, as neither stands beside the other", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      yield* Management.setRecords(domain, ZoneInput.make({ records: [alias("www"), alias("shop")] }));
      yield* World.running(domain.customerId, yield* World.addProduct({ prices: { monthly: 1000 } }));
      yield* World.setRules({ nameservers: servers });
      yield* saying("198.51.100.53");
      assert.deepStrictEqual(
        Array.map(yield* Delegations.compare(domain, servers), ({ canBeCopied, record: { host } }) => [
          host,
          canBeCopied,
        ]),
        [
          ["www", false],
          ["shop", true],
        ],
      );
    }),
  );

  test.effect("has the same names, however name servers write them", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      const exchange = Host.domainNameFromStringUnsafe("mail.example.net.");
      const zone = yield* Effect.fromResult(
        Dns.makeStatic({ records: { "example.com": [Dns.makeRecordUnsafe("MX", { exchange, priority: 10 })] } }),
      );
      const lines = yield* Delegations.compare(domain, servers).pipe(
        Effect.updateService(NameServers, (known) => ({ ...known, among: () => Effect.succeedSome(zone) })),
      );
      const mail = Array.filter(lines, ({ record: asked }) => asked._tag === "MX");
      assert.deepStrictEqual<unknown>(
        Array.map(mail, ({ found }) => found),
        Array.map(mail, ({ record: asked }) => [asked]),
      );
    }),
  );

  test.effect("is compared only so often, and only for whoever has it", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      const other = yield* World.addCustomer("Grace Hopper");
      const foreign = { customerId: other.id, id: domain.id };
      assert.strictEqual((yield* Effect.flip(Delegations.zoneFile(foreign)))._tag, "NotFound");
      yield* Effect.replicateEffect(Delegations.compare(domain, servers), 20, { discard: true });
      assert.strictEqual((yield* Effect.flip(Delegations.compare(domain, servers)))._tag, "TooMany");
    }),
  );

  test.effect("takes its records along in a file", () =>
    Effect.gen(function* () {
      const domain = yield* held;
      assert.deepStrictEqual(String.split(yield* Delegations.zoneFile(domain), "\n"), [
        "$ORIGIN example.com.",
        "@\t3600\tIN\tA\t203.0.113.7",
        "www\t3600\tIN\tA\t203.0.113.7",
        "shop\t3600\tIN\tA\t203.0.113.7",
        "@\t3600\tIN\tMX\t10 mail.example.net.",
        '@\t3600\tIN\tCAA\t0 issue "ca.example"',
        "lab\t3600\tIN\tNS\tns.example.net.",
        "",
      ]);
    }),
  );
});
