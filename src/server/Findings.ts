/**
 * What registrars know of domains and what was recorded can differ: somebody
 * has renewed a domain elsewhere, or moved it away. Each difference is written
 * down, whether the record follows it or staff shall decide, and staff get
 * them summed up once a day.
 */
import { and, eq, isNull, not, inArray } from "drizzle-orm";
import { Array, Effect, Equal, Struct } from "effect";

import type { DomainDifference, DomainFact } from "#domain/DomainFindings";
import type { DomainId } from "#domain/Ids";

import { Database, Writer } from "./database/Database.ts";
import { domainFindings } from "./database/schema/index.ts";
import { mailStaff } from "./Jobs.ts";
import { audit, Office } from "./Operation.ts";

/**
 * Writes down where a registrar differs now. The record follows it in some facts, about the others staff decide. What they
 * have not decided about is replaced, and gone if there is no such difference any more. They are not told twice of the
 * same, nor asked again about what they have left as it is.
 */
export const note = Effect.fn("Findings.note")(function* (
  domainId: DomainId,
  differences: ReadonlyArray<DomainDifference>,
  followed: ReadonlyArray<DomainFact>,
) {
  const { read } = yield* Database;
  const writer = yield* Writer;
  const { now } = yield* Office;
  const open = and(eq(domainFindings.domainId, domainId), isNull(domainFindings.side));
  const facts = Array.map(differences, Struct.get("_tag"));
  yield* writer
    .delete(domainFindings)
    .where(and(open, facts.length === 0 ? undefined : not(inArray(domainFindings.fact, facts))));
  yield* Effect.forEach(
    differences,
    Effect.fnUntraced(function* (difference) {
      const { _tag: fact } = difference;
      const isTaken = Array.contains(followed, fact);
      const last = yield* read.query.domainFindings.findFirst({ where: { domainId, fact }, orderBy: { id: "desc" } });
      if (!isTaken && last !== undefined && last.side !== "registrar" && Equal.equals(last.difference, difference))
        return;
      yield* writer.delete(domainFindings).where(and(open, eq(domainFindings.fact, fact)));
      yield* writer.insert(domainFindings).values({
        domainId,
        fact,
        difference,
        foundAt: now,
        ...(isTaken ? { side: "registrar" as const, decidedAt: now } : {}),
      });
    }),
    { discard: true },
  );
});

/** What was found since staff were told last. */
export const untold = Database.use(({ read }) =>
  read.query.domainFindings.findMany({
    where: { toldOn: { isNull: true } },
    columns: { domainId: true },
    orderBy: { id: "asc" },
  }),
);

/** Tells staff of what was found since they were told last, if there is anything, and answers how much that is. */
export const sumUp = Effect.gen(function* () {
  const writer = yield* Writer;
  const { today } = yield* Office;
  const found = Array.dedupe(Array.map(yield* untold, Struct.get("domainId"))).length;
  if (found === 0) return 0;
  yield* writer.update(domainFindings).set({ toldOn: today }).where(isNull(domainFindings.toldOn));
  yield* mailStaff({ _tag: "StaffDomains", day: today });
  yield* audit({ _tag: "DomainsDiffer", domains: found });
  return found;
}).pipe(Effect.withSpan("Findings.sumUp"));
