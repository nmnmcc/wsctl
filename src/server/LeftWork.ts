/** What wsctl leaves to the staff as a to-do, because nothing else does it. */
import { Effect, Predicate } from "effect";

import type { LeftWork } from "#domain/Job";
import type { Related } from "#domain/Matter";
import { titleOf } from "#domain/Todos";

import { Writer } from "./database/Database.ts";
import { todos } from "./database/schema/index.ts";
import { mailStaff } from "./Jobs.ts";
import { audit, first } from "./Operation.ts";

/** A to-do, as the log names it. */
export const said = ({
  about,
  id,
  title,
  work,
}: Pick<typeof todos.$inferSelect, "about" | "id" | "title" | "work">) => {
  const named = titleOf(title, work);
  return { todoId: id, todo: title, ...(Predicate.isString(named) ? {} : { left: named }), about };
};

/** Leaves work on a record of such a name to the staff, unless they were left with the same and have not done it yet. */
export const leave = Effect.fn("LeftWork.leave")(function* (about: Related, name: string, work: LeftWork) {
  const writer = yield* Writer;
  const made = yield* first(
    writer
      .insert(todos)
      .values({ title: name, text: "", about, work })
      .onConflictDoNothing()
      .returning({ id: todos.id }),
  );
  if (made === undefined) return;
  yield* mailStaff({ _tag: "StaffTodo", todoId: made.id });
  yield* audit({ _tag: "TodoAdded", ...said({ id: made.id, title: name, work, about }) });
});
