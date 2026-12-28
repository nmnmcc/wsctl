/** Conditions on customers that staff have kept under a name, so that they need not enter them for each mailing. */
import { eq } from "drizzle-orm";
import { Effect } from "effect";

import type { ConditionSetInput } from "#domain/Conditions";
import type { ConditionSetId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { asked, audit, first, known } from "./Operation.ts";

const { conditionSets } = tables;

export const list = Database.use(({ read }) =>
  read.query.conditionSets.findMany({ orderBy: { name: "asc", id: "asc" } }),
).pipe(Effect.withSpan("ConditionSets.list"));

/** Keeps conditions under a name, in place of those that it had. */
export const keep = Effect.fn("ConditionSets.keep")(function* ({ conditions, name }: ConditionSetInput) {
  const writer = yield* Writer;
  const { id } = yield* known(
    first(
      writer
        .insert(conditionSets)
        .values({ name, conditions })
        .onConflictDoUpdate({ target: conditionSets.name, set: { conditions } })
        .returning({ id: conditionSets.id }),
    ),
  );
  yield* audit({ _tag: "RecordSaved", record: "conditionSet", name });
  return id;
});

export const remove = Effect.fn("ConditionSets.remove")(function* (id: ConditionSetId) {
  const writer = yield* Writer;
  const { name } = yield* asked(first(writer.delete(conditionSets).where(eq(conditionSets.id, id)).returning()));
  yield* audit({ _tag: "RecordDeleted", record: "conditionSet", name });
});
