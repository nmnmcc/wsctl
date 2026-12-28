/** What wsctl cannot do about a domain, as no registrar does it. It is left to the staff as a to-do until it is done. */
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { Effect } from "effect";

import type { DomainId } from "#domain/Ids";
import type { HandWork } from "#domain/Job";
import type { Related } from "#domain/Matter";
import type { HostName } from "#domain/Text";

import { Database, Writer } from "./database/Database.ts";
import { todos } from "./database/schema/index.ts";
import { mailStaff } from "./Jobs.ts";
import { audit, first, Office, officeWording } from "./Operation.ts";

const isAbout = (id: DomainId) => eq(sql`${todos.about} ->> 'id'`, id);

/** Leaves work on a domain to the staff, unless they know of it already. */
export const leave = Effect.fn("DomainWork.leave")(function* (
  domain: { readonly id: DomainId; readonly name: HostName },
  work: HandWork,
) {
  const writer = yield* Writer;
  const { format, messages } = yield* officeWording;
  const title = messages.mail.item(messages.vocabulary.task[work], format.host(domain.name));
  const about: Related = { _tag: "Domain", id: domain.id };
  const made = yield* first(
    writer.insert(todos).values({ title, text: "", about, work }).onConflictDoNothing().returning({ id: todos.id }),
  );
  if (made === undefined) return;
  yield* mailStaff({ _tag: "StaffTodo", todoId: made.id });
  yield* audit({ _tag: "TodoAdded", todoId: made.id, todo: title, about });
});

/** What the staff were left with about a domain, and have not done yet. */
export const leftOf = Effect.fn("DomainWork.leftOf")(function* (id: DomainId) {
  const { read } = yield* Database;
  const [open] = yield* read
    .select({ work: todos.work })
    .from(todos)
    .where(and(isAbout(id), isNotNull(todos.work), isNull(todos.doneAt)))
    .orderBy(todos.id)
    .limit(1);
  return open?.work ?? null;
});

/** Marks work on a domain as done that the staff were left with. */
export const finish = Effect.fn("DomainWork.finish")(function* (id: DomainId, works: ReadonlyArray<HandWork>) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const done = yield* writer
    .update(todos)
    .set({ doneAt: now })
    .where(and(isAbout(id), inArray(todos.work, [...works]), isNull(todos.doneAt)))
    .returning({ todoId: todos.id, todo: todos.title, about: todos.about });
  yield* Effect.forEach(done, (todo) => audit({ _tag: "TodoDone", ...todo }), { discard: true });
});
