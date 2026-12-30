/** The tax classes: what is taxed alike and reported alike. `Taxes.ts` has the taxes of each. */
import { count, eq, isNotNull } from "drizzle-orm";
import { Array, Effect, HashMap, Option, Predicate } from "effect";

import type { TaxClassId } from "#domain/Ids";
import type { TaxClassInput, TaxClassName, TaxClassView } from "#domain/TaxClasses";

import { remembering } from "./database/Changes.ts";
import { Database, Writer } from "./database/Database.ts";
import { products, taxClasses, tlds } from "./database/schema/index.ts";
import { asked, audit, first, known } from "./Operation.ts";

/** All classes, to choose from. */
export const names = remembering<ReadonlyArray<TaxClassName>>()(
  "taxClasses",
  Database.use(({ read }) => read.query.taxClasses.findMany({ orderBy: { name: "asc" } })).pipe(
    Effect.orDie,
    Effect.withSpan("TaxClasses.names"),
  ),
);

/** By which code authorities know what is of a class, as it is now. */
export const codes = Effect.map(names, (classes) => {
  const byId = HashMap.fromIterable(Array.map(classes, ({ code, id }) => [id, code] as const));
  return (id: TaxClassId | null): string =>
    Predicate.isNull(id) ? "" : Option.getOrElse(HashMap.get(byId, id), () => "");
});

/** By what a service for sales taxes knows what is of each class, and what is of none. */
export const serviceCodes = Effect.map(names, (classes) => [
  { taxClassId: null, code: "" },
  ...Array.map(classes, ({ id, serviceCode }) => ({ taxClassId: id, code: serviceCode })),
]);

/** The classes with how much is sold of each. */
export const list = Effect.gen(function* () {
  const { read } = yield* Database;
  const usedBy = (table: typeof products | typeof tlds) =>
    read
      .select({ id: table.taxClassId, count: count() })
      .from(table)
      .where(isNotNull(table.taxClassId))
      .groupBy(table.taxClassId);
  const [classes, ofProducts, ofExtensions] = yield* Effect.all([names, usedBy(products), usedBy(tlds)], {
    concurrency: "unbounded",
  });
  const uses = (found: typeof ofProducts, of: TaxClassId) =>
    Option.match(
      Array.findFirst(found, ({ id }) => id === of),
      { onNone: () => 0, onSome: (one) => one.count },
    );
  return Array.map(classes, (one): TaxClassView => ({
    ...one,
    products: uses(ofProducts, one.id),
    extensions: uses(ofExtensions, one.id),
  }));
}).pipe(Effect.withSpan("TaxClasses.list"));

export const add = Effect.fn("TaxClasses.add")(function* (input: TaxClassInput) {
  const writer = yield* Writer;
  const { id } = yield* known(first(writer.insert(taxClasses).values(input).returning({ id: taxClasses.id })));
  yield* audit({ _tag: "RecordSaved", record: "taxClass", name: input.name });
  return id;
});

/** Changes a class. Documents that were issued keep the code that they have. */
export const edit = Effect.fn("TaxClasses.edit")(function* (id: TaxClassId, input: TaxClassInput) {
  const writer = yield* Writer;
  yield* asked(
    first(writer.update(taxClasses).set(input).where(eq(taxClasses.id, id)).returning({ id: taxClasses.id })),
  );
  yield* audit({ _tag: "RecordSaved", record: "taxClass", name: input.name });
});

/** Deletes a class of which nothing is any more, with the tax rules for it. */
export const remove = Effect.fn("TaxClasses.remove")(function* (id: TaxClassId) {
  const writer = yield* Writer;
  const { name } = yield* asked(
    first(writer.delete(taxClasses).where(eq(taxClasses.id, id)).returning({ name: taxClasses.name })),
  );
  yield* audit({ _tag: "RecordDeleted", record: "taxClass", name });
});
