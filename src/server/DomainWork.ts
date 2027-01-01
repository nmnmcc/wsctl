/** What wsctl cannot do about a domain, as no registrar does it. It is left to the staff as a to-do until it is done. */
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Array, Effect, Option } from "effect";

import type { CalendarDate } from "#domain/CalendarDate";
import type { DomainId } from "#domain/Ids";
import { type DomainLeft, type HandWork, isHandWork } from "#domain/Job";
import type { HostName } from "#domain/Text";

import { Database, Writer } from "./database/Database.ts";
import { domainOrders, todos } from "./database/schema/index.ts";
import * as LeftWork from "./LeftWork.ts";
import { audit, Office } from "./Operation.ts";

const isAbout = (id: DomainId) => eq(sql`${todos.about} ->> 'id'`, id);

/** Leaves work on a domain to the staff, unless they know of it already. If somebody else has it, they look after it from a day on. */
export const leave = (
  { id, name }: { readonly id: DomainId; readonly name: HostName },
  work: DomainLeft,
  from: CalendarDate | null = null,
) => LeftWork.leave({ _tag: "Domain", id }, name, work, from);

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

/** Who outside was asked to do what the staff are left with about a domain, and when. */
export const orderedFor = Effect.fn("DomainWork.orderedFor")(function* (domainId: DomainId) {
  const { read } = yield* Database;
  const order = yield* read.query.domainOrders.findFirst({
    where: { domainId },
    columns: { recipient: true, sentAt: true },
  });
  return order ?? null;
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
  yield* Effect.forEach(done, (todo) => audit({ _tag: "TodoDone", ...LeftWork.said(todo) }), { discard: true });
  // Nobody outside has to do it any more either.
  yield* writer.delete(domainOrders).where(and(eq(domainOrders.domainId, id), inArray(domainOrders.work, [...works])));
});
