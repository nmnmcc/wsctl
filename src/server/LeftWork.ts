import { Effect } from "effect";

/** What wsctl leaves to the staff as a to-do, because nothing else does it. */
import type { HandWork } from "#domain/Job";
import type { Related } from "#domain/Matter";

import { Writer } from "./database/Database.ts";
import { todos } from "./database/schema/index.ts";
import { mailStaff } from "./Jobs.ts";
import { audit, first } from "./Operation.ts";

/** Leaves something about a record to the staff, unless they were left with the same and have not done it yet. */
export const leave = Effect.fn("LeftWork.leave")(function* (about: Related, title: string, work: HandWork | null) {
  const writer = yield* Writer;
  const made = yield* first(
    writer.insert(todos).values({ title, text: "", about, work }).onConflictDoNothing().returning({ id: todos.id }),
  );
  if (made === undefined) return;
  yield* mailStaff({ _tag: "StaffTodo", todoId: made.id });
  yield* audit({ _tag: "TodoAdded", todoId: made.id, todo: title, about });
});
