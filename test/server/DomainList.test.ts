import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, DateTime, Effect, Order, Ref, Stream, String, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { DomainsInFile, StaffDomainFilter } from "#domain/Domains";
import { Extension, HostName } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DomainList from "#server/DomainList";
import * as Exports from "#server/Exports";
import * as Hosted from "#server/Hosted";
import { inquiry, operation } from "#server/Operation";

import * as World from "../support/world.ts";

/** The names of the domains that are found, in their order. */
const names = (filter: StaffDomainFilter) =>
  Effect.map(inquiry(DomainList.list(filter)), ({ entries }) => Array.map(entries, Struct.get("name")));

const change = (name: HostName, values: Partial<typeof tables.domains.$inferInsert>) =>
  operation(Writer.use((writer) => writer.update(tables.domains).set(values).where(eq(tables.domains.name, name))));

/** The names in a file, which has them in its first column. */
const inFile = (which: DomainsInFile) =>
  Effect.gen(function* () {
    const { content } = yield* inquiry(Exports.ofDomains(which, { language: "en", timeZone: null }));
    const lines = String.split(yield* content.pipe(Stream.decodeText, Stream.mkString), "\r\n");
    const told = Array.drop(Array.filter(lines, String.isNonEmpty), 1);
    return Array.sort(
      Array.flatMap(told, (line) => Array.take(String.split(line, ","), 1)),
      Order.String,
    );
  });

/** Three domains of two customers: one expires soon, one late, and one has no day yet. */
const office = Effect.gen(function* () {
  const { customer, domain } = yield* World.holding({ name: "aoi.com" });
  const { id } = yield* World.addCustomer("Lena Schmidt");
  yield* World.order(id, { domains: [World.cartDomain("toechter.com"), World.cartDomain("zoo.com")] });
  yield* change(HostName.make("aoi.com"), { expiresOn: CalendarDate.make("2025-06-01") });
  yield* change(HostName.make("toechter.com"), {
    status: "active",
    autoRenew: false,
    expiresOn: CalendarDate.make("2025-01-20"),
  });
  yield* change(HostName.make("zoo.com"), { expiresOn: null });
  return { customer, domain, lena: id };
});

layer(World.layer, { buildPerTest: true })("The list of domains", (test) => {
  test.effect("finds them by their name and by their customer", () =>
    Effect.gen(function* () {
      const { lena } = yield* office;
      assert.sameMembers(yield* names({ search: "lena" }), ["toechter.com", "zoo.com"]);
      assert.deepStrictEqual(yield* names({ search: "aoi" }), ["aoi.com"]);
      assert.sameMembers(yield* names({ customerId: lena }), ["toechter.com", "zoo.com"]);
    }),
  );

  test.effect("puts them in the order that somebody asks for, those without a day last", () =>
    Effect.gen(function* () {
      yield* office;
      const by = { expiresOn: { by: "expiresOn", isDescending: false } } as const;
      assert.deepStrictEqual(yield* names({ order: by.expiresOn }), ["toechter.com", "aoi.com", "zoo.com"]);
      assert.deepStrictEqual(yield* names({ order: { by: "name", isDescending: true } }), [
        "zoo.com",
        "toechter.com",
        "aoi.com",
      ]);
    }),
  );

  test.effect("counts what expires soon, and what is not renewed by itself, as it lists them", () =>
    Effect.gen(function* () {
      yield* office;
      assert.deepStrictEqual(yield* names({ status: "expiring" }), ["toechter.com"]);
      assert.deepStrictEqual(yield* names({ renewal: "manual" }), ["toechter.com"]);
      World.isWith(yield* inquiry(DomainList.counts({})), { all: 3, active: 2, expiring: 1, late: 0, differing: 0 });
      World.isWith(yield* inquiry(DomainList.counts({ renewal: "automatic" })), { all: 2, expiring: 0 });
      yield* change(HostName.make("toechter.com"), { status: "grace" });
      assert.deepStrictEqual(yield* names({ status: "late" }), ["toechter.com"]);
      World.isWith(yield* inquiry(DomainList.counts({})), { expiring: 0, late: 1 });
    }),
  );

  test.effect("says where each name leads, and until when the certificate of its website is valid", () =>
    Effect.gen(function* () {
      const { customer, lena } = yield* office;
      const { websites } = yield* World.Outside;
      yield* change(HostName.make("zoo.com"), { status: "active" });
      const product = yield* World.addProduct({ prices: { monthly: 1000 } });
      const hosting = (id: typeof lena, name: string) =>
        World.running(id, product, {
          products: [{ ...World.cartProduct(product), domain: HostName.make(name) }],
        });
      yield* hosting(customer.id, "aoi.com");
      // What somebody else has under the name says nothing of where its owner wants it.
      yield* hosting(customer.id, "toechter.com");
      const shows = { issuer: "Let's Encrypt", days: 5, problem: null };
      yield* Ref.set(websites, {
        "toechter.com": { addresses: ["198.51.100.7"], shows },
        "zoo.com": { addresses: [], shows: null },
      });
      const before = yield* inquiry(DomainList.list({}));
      assert.deepStrictEqual(Array.map(before.entries, Struct.get("sight")), [null, null, null]);

      yield* operation(Hosted.daily);
      yield* World.work;
      const { entries } = yield* inquiry(DomainList.list({ order: { by: "name", isDescending: false } }));
      assert.deepStrictEqual(
        Array.map(entries, ({ name, sight }) => [name, sight?.leading, sight?.server, sight?.certificateState]),
        [
          ["aoi.com", "here", "One", "valid"],
          ["toechter.com", "elsewhere", null, "expiring"],
          ["zoo.com", "nowhere", null, "missing"],
        ],
      );
      const until = Array.map(entries, ({ sight }) => sight?.validUntil ?? null);
      assert.deepStrictEqual(
        Array.map(until, (day) => day !== null),
        [true, true, false],
      );
      assert.deepStrictEqual(yield* names({ status: "elsewhere" }), ["toechter.com"]);
      World.isWith(yield* inquiry(DomainList.counts({})), { elsewhere: 1 });

      yield* change(HostName.make("toechter.com"), { status: "transferred_away" });
      assert.deepStrictEqual(yield* names({ status: "elsewhere" }), []);
    }),
  );

  test.effect("shows those of one extension, and names each that there is to choose", () =>
    Effect.gen(function* () {
      const { lena } = yield* office;
      yield* operation(World.addExtension(".org", { registrar: "namesilo" }));
      yield* World.order(lena, { domains: [World.cartDomain("verein.org")] });
      const extension = Extension.make(".org");
      assert.deepStrictEqual(yield* names({ extension }), ["verein.org"]);
      World.isWith(yield* inquiry(DomainList.counts({ extension })), { all: 1, extensions: [".com", ".org"] });
      World.isWith(yield* inquiry(DomainList.counts({ search: "aoi" })), { all: 1, extensions: [".com"] });
    }),
  );

  test.effect("marks what its registrar says something else of, until somebody has decided", () =>
    Effect.gen(function* () {
      const { domain } = yield* office;
      const facts = { status: "active", expiresOn: CalendarDate.make("2025-06-01"), nameservers: [] } as const;
      yield* operation(
        Effect.gen(function* () {
          const writer = yield* Writer;
          yield* writer.insert(tables.domainFindings).values({
            domainId: domain.id,
            recorded: facts,
            found: { ...facts, expiresOn: CalendarDate.make("2026-06-01") },
            isTaken: false,
            foundAt: yield* DateTime.now,
          });
        }),
      );
      const differing = Effect.map(inquiry(DomainList.list({})), ({ entries }) =>
        Array.flatMap(entries, ({ isDiffering, name }) => (isDiffering ? [name] : [])),
      );
      assert.deepStrictEqual(yield* differing, ["aoi.com"]);
      assert.deepStrictEqual(yield* names({ status: "differing" }), ["aoi.com"]);
      yield* operation(Writer.use((writer) => writer.update(tables.domainFindings).set({ isTaken: true })));
      assert.deepStrictEqual(yield* differing, []);
    }),
  );

  test.effect("tells the ones that match in a file, or those that are chosen", () =>
    Effect.gen(function* () {
      const { domain } = yield* office;
      assert.deepStrictEqual(yield* inFile({}), ["aoi.com", "toechter.com", "zoo.com"]);
      assert.deepStrictEqual(yield* inFile({ search: "lena" }), ["toechter.com", "zoo.com"]);
      assert.deepStrictEqual(yield* inFile({ domains: [domain.id] }), ["aoi.com"]);
    }),
  );
});
