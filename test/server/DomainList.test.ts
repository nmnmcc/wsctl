import { assert, layer } from "@effect/vitest";
import { eq } from "drizzle-orm";
import { Array, Effect, Order, Stream, String, Struct } from "effect";

import { CalendarDate } from "#domain/CalendarDate";
import type { DomainsInFile, StaffDomainFilter } from "#domain/Domains";
import { HostName } from "#domain/Text";
import { Writer } from "#server/database/Database";
import * as tables from "#server/database/schema/index";
import * as DomainList from "#server/DomainList";
import * as Exports from "#server/Exports";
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

  test.effect("tells the ones that match in a file, or those that are chosen", () =>
    Effect.gen(function* () {
      const { domain } = yield* office;
      assert.deepStrictEqual(yield* inFile({}), ["aoi.com", "toechter.com", "zoo.com"]);
      assert.deepStrictEqual(yield* inFile({ search: "lena" }), ["toechter.com", "zoo.com"]);
      assert.deepStrictEqual(yield* inFile({ domains: [domain.id] }), ["aoi.com"]);
    }),
  );
});
