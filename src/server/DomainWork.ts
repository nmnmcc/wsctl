/** What wsctl cannot do about a domain, as no registrar does it. It is left to the staff as a to-do until it is done. */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Array, Effect, Option, Predicate } from "effect";

import type { DomainId } from "#domain/Ids";
import { type HandWork, isHandWork, type LeftWork } from "#domain/Job";
import type { Related } from "#domain/Matter";
import type { HostName } from "#domain/Text";
import { titleOf } from "#domain/Todos";

import { Database, Writer } from "./database/Database.ts";
import { todos } from "./database/schema/index.ts";
import { mailStaff } from "./Jobs.ts";
import { audit, first, Office } from "./Operation.ts";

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

const isAbout = (id: DomainId) => eq(sql`${todos.about} ->> 'id'`, id);

/** Leaves work on a domain to the staff, unless they know of it already. */
export const leave = Effect.fn("DomainWork.leave")(function* (
  { id, name }: { readonly id: DomainId; readonly name: HostName },
  work: LeftWork,
) {
  const writer = yield* Writer;
  const about: Related = { _tag: "Domain", id };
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

/** What the staff were left with about a domain, and have not done yet. */
export const leftOf = Effect.fn("DomainWork.leftOf")(function* (id: DomainId) {
  const { read } = yield* Database;
  const open = yield* read
    .select({ work: todos.work })
    .from(todos)
    .where(and(isAbout(id), isNull(todos.doneAt)))
    .orderBy(todos.id);
  return Option.getOrNull(
    Array.findFirst(
      Array.map(open, ({ work }) => work),
      isHandWork,
    ),
  );
});

/** Marks work on a domain as done that the staff were left with. */
export const finish = Effect.fn("DomainWork.finish")(function* (id: DomainId, works: ReadonlyArray<HandWork>) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const done = yield* writer
    .update(todos)
    .set({ doneAt: now })
    .where(and(isAbout(id), inArray(todos.work, [...works]), isNull(todos.doneAt)))
    .returning({ id: todos.id, title: todos.title, work: todos.work, about: todos.about });
  yield* Effect.forEach(done, (todo) => audit({ _tag: "TodoDone", ...said(todo) }), { discard: true });
});
