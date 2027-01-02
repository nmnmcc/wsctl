/** Two pages, and a section on the page of a customer. */
import { Deed, Ids, Page, Part, Section, Setting, Tables } from "@nmnmcc/wsctl/plugin";
import { desc, eq } from "drizzle-orm";
import { Array, Effect, Schema } from "effect";

import { give, heldBy, total } from "./points.ts";
import { points } from "./tables.ts";

const { customers } = Tables.records;

const asks = Schema.Struct({ points: Setting.Number });

/** For staff: who has points, beginning with whoever has the most. */
export const ranking = Page.forStaff({
  needs: "customers",
  parts: {
    sum: Part.facts({ customers: "Count" }),
    ranking: Part.table({ customer: "Record", points: "Count" }),
  },
  deeds: {
    give: Deed.ofRow("ranking", {
      needs: "customers.change",
      asks,
      does: ({ row, values }) => give({ customer: Ids.CustomerId.make(row), sum: values.points }),
    }),
  },
  read: () =>
    Effect.gen(function* () {
      const { read } = yield* Tables.Database;
      const all = yield* read
        .select({ id: customers.id, name: customers.name, total })
        .from(points)
        .innerJoin(customers, eq(customers.id, points.customer))
        .groupBy(customers.id)
        .orderBy(desc(total))
        .limit(200);
      return {
        sum: { customers: yield* read.$count(read.selectDistinct({ customer: points.customer }).from(points)) },
        ranking: Array.map(all, ({ id, name, total: held }) => ({
          id,
          customer: { name, about: { _tag: "Customer", id } },
          points: held,
        })),
      };
    }),
});

/** For customers: how many they have. */
export const own = Page.forCustomers({
  area: "account",
  needs: "billing",
  parts: { sum: Part.facts({ points: "Count" }) },
  read: ({ customerId }) => Effect.map(heldBy(customerId), (sum) => ({ sum: { points: sum } })),
});

/** For staff, on the page of a customer: how many they have, and where to give them more. */
export const held = Section.forStaff("Customer", {
  needs: "customers",
  parts: { sum: Part.facts({ points: "Count" }) },
  deeds: {
    give: Deed.make({
      needs: "customers.change",
      asks,
      does: ({ id, values }) => give({ customer: id, sum: values.points }),
    }),
  },
  read: ({ id }) => Effect.map(heldBy(id), (sum) => ({ sum: { points: sum } })),
});
