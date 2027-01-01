/** Reports about a part of the business: the customers of a group or a country, a product, or a server. */
import { assert, layer } from "@effect/vitest";
import { Array, Effect, Option, Struct } from "effect";

import * as Amount from "#domain/Amount";
import { CalendarDate } from "#domain/CalendarDate";
import { Refused } from "#domain/Errors";
import {
  type Cell,
  canBeOf,
  type ReportFilter,
  ReportName,
  reports,
  type ReportScope,
  scopesOf,
} from "#domain/Reports";
import { CountryCode } from "#domain/Text";
import * as Ledger from "#server/Ledger";
import { inquiry } from "#server/Operation";
import * as Reports from "#server/Reports";

import { addressIn } from "../support/places.ts";
import * as World from "../support/world.ts";

const period = { from: CalendarDate.make("2024-12-01"), until: CalendarDate.make("2025-12-31") };

const germany = CountryCode.make("DE");

/** What people read in a cell. */
const plainOf = (cell: Option.Option<Cell>): unknown =>
  Option.match(cell, {
    onNone: () => null,
    onSome: (found) =>
      found._tag === "Money" ? found.value.amount : found._tag === "Record" ? found.value.name : found,
  });

/** What a column of a report has in each row, without what is beside it. */
const columnOf = (name: ReportName, column: string, filter: ReportFilter) =>
  Effect.map(inquiry(Reports.view(name, filter)), ({ rows }) => {
    const place = Array.findFirstIndex(Struct.keys(reports[name].columns), (one) => one === column);
    return Array.map(rows, (row) => plainOf(Option.flatMap(place, (index) => Array.get(row, index))));
  });

/** Two customers, each with a service on a server of its own, and one of them with a domain and in a group. */
const business = Effect.gen(function* () {
  const group = yield* World.addGroup("Resellers", {});
  const ada = yield* World.addCustomer("Ada", { groupId: group.id, address: addressIn("DE") });
  const grace = yield* World.addCustomer("Grace", { address: addressIn("FR") });
  const small = yield* World.addProduct({ prices: { monthly: 1000 } });
  const large = yield* World.addProduct({ prices: { monthly: 3000 } });
  const first = yield* World.running(ada.id, small, { domains: [World.cartDomain("example.com")] });
  const second = yield* World.running(grace.id, large);
  yield* World.onAccount(ada.id, Ledger.grant(Amount.Amount.make(500), { _tag: "Adjusted", note: "" }));
  return { ada, grace, group, small, large, first, second };
});

layer(World.layer, { buildPerTest: true })("Reports about a part of the business", (test) => {
  test.effect("have only what belongs to the customers of a group or a country", () =>
    Effect.gen(function* () {
      const { group } = yield* business;
      const monthly = (filter: ReportFilter) => columnOf("recurring", "monthly", filter);
      assert.deepStrictEqual(yield* monthly({}), [3000, 1000, 100]);
      assert.deepStrictEqual(yield* monthly({ group: group.id }), [1000, 100]);
      assert.deepStrictEqual(yield* monthly({ country: germany }), [1000, 100]);
      assert.deepStrictEqual(yield* monthly({ country: CountryCode.make("FR") }), [3000]);
      assert.deepStrictEqual(yield* monthly({ group: group.id, country: CountryCode.make("FR") }), []);
      assert.deepStrictEqual(yield* columnOf("top_customers", "customer", { ...period, group: group.id }), ["Ada"]);
      assert.deepStrictEqual(yield* columnOf("lifetimes", "live", { country: CountryCode.make("FR") }), [
        { _tag: "Count", value: 1 },
      ]);
      assert.deepStrictEqual(yield* columnOf("credit", "customer", { country: CountryCode.make("FR") }), []);
    }),
  );

  test.effect("have only the services of a product or on a server, and no domains then", () =>
    Effect.gen(function* () {
      const { large, second } = yield* business;
      const server = yield* Effect.fromNullishOr(second.serverId);
      assert.deepStrictEqual(yield* columnOf("recurring", "monthly", { product: large }), [3000]);
      assert.deepStrictEqual(
        yield* columnOf("forecast", "expected", { product: large }).pipe(Effect.map((all) => Array.dedupe(all))),
        [3000],
      );
      assert.include(yield* columnOf("server_products", "server", { server }), "One");
    }),
  );

  test.effect("are there for each part that a report has, and for no other", () =>
    Effect.gen(function* () {
      const { first, group, large } = yield* business;
      const server = yield* Effect.fromNullishOr(first.serverId);
      const parts: Required<ReportScope> = { group: group.id, country: germany, product: large, server };
      for (const name of ReportName.literals) {
        for (const part of Struct.keys(parts)) {
          const scope: ReportScope = Struct.pick(parts, [part]);
          const asked = inquiry(Reports.view(name, { ...period, ...scope }));
          if (canBeOf(name, scope)) {
            const { rows } = yield* asked;
            for (const row of rows) assert.strictEqual(row.length, Struct.keys(reports[name].columns).length, name);
          } else {
            assert.deepStrictEqual(yield* Effect.flip(asked), new Refused({ rule: "report_not_divided" }), name);
          }
        }
      }
      // All of it at once is a part as well.
      yield* inquiry(Reports.view("leaving", { ...period, ...parts }));
    }),
  );

  test.effect("name what there is to choose from, and nothing that they cannot be narrowed by", () =>
    Effect.gen(function* () {
      const { group } = yield* business;
      const choices = yield* inquiry(Reports.choices("recurring"));
      assert.deepStrictEqual(Struct.keys(choices), [...scopesOf("recurring")]);
      assert.deepStrictEqual(choices.group, [{ id: group.id, name: "Resellers" }]);
      assert.sameMembers([...(choices.country ?? [])], ["DE", "FR"]);
      assert.strictEqual(choices.product?.length, 2);
      assert.deepStrictEqual(yield* inquiry(Reports.choices("servers")), {});
      assert.deepStrictEqual(Struct.keys(yield* inquiry(Reports.choices("taxes"))), ["group"]);
    }),
  );
});
