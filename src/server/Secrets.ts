/**
 * The secrets that other programs share with wsctl: with which an application shows that it is itself, and with which
 * the events of a hook are signed. A new one takes the place of the one before, which works on for some days, so that
 * nobody has to change both sides at the same moment.
 */
import { and, desc, eq, gt, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { Array, DateTime, Effect, Option } from "effect";

import type { ApplicationId, HookId, SecretId } from "#domain/Ids";
import type { Replacement, SecretView } from "#domain/Secrets";

import { Actor, adminId } from "./Actor.ts";
import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { asked, first, Office } from "./Operation.ts";
import type { Sealed } from "./security/Sealed.ts";

const { admins, sharedSecrets } = tables;

/** Whose secret it is. */
export type Holder = { readonly applicationId: ApplicationId } | { readonly hookId: HookId };

/** A secret as it is kept for its holder. */
type Kept =
  | { readonly applicationId: ApplicationId; readonly digest: Uint8Array }
  | { readonly hookId: HookId; readonly sealed: Sealed<"hook"> };

const isOf = (holder: Holder): SQL =>
  "hookId" in holder ? eq(sharedSecrets.hookId, holder.hookId) : eq(sharedSecrets.applicationId, holder.applicationId);

/** Those that work now, the present one first and of the others the one that was replaced last. */
const working = Effect.fnUntraced(function* (holder: Holder) {
  const { read } = yield* Database;
  const now = yield* DateTime.now;
  return yield* (
    read
      .select({ secret: sharedSecrets, createdBy: admins.name })
      .from(sharedSecrets)
      .leftJoin(admins, eq(admins.id, sharedSecrets.adminId))
      .where(and(isOf(holder), or(isNull(sharedSecrets.endsAt), gt(sharedSecrets.endsAt, now))))
      // Nothing ends later than what has no end.
      .orderBy(desc(sharedSecrets.endsAt), desc(sharedSecrets.id))
  );
});

/** The digests of what an application may show now. */
export const digestsOf = (applicationId: ApplicationId) =>
  Effect.map(
    working({ applicationId }),
    Array.flatMap(({ secret: { digest, id } }) => (digest === null ? [] : [{ id, digest }])),
  );

/** With what the events of a hook are signed now. */
export const sealedOf = (hookId: HookId) =>
  Effect.map(
    working({ hookId }),
    Array.flatMap(({ secret: { sealed } }) => (sealed === null ? [] : [sealed])),
  );

export const list = (holder: Holder) =>
  Effect.map(
    working(holder),
    Array.map(({ createdBy, secret: { createdAt, endsAt, id, lastUsedAt } }): SecretView => ({
      id,
      createdAt,
      createdBy,
      lastUsedAt,
      endsAt,
    })),
  );

/** Notes that a program has shown a secret. */
export const used = Effect.fn("Secrets.used")(function* (id: SecretId) {
  const writer = yield* Writer;
  yield* writer
    .update(sharedSecrets)
    .set({ lastUsedAt: yield* DateTime.now })
    .where(eq(sharedSecrets.id, id));
});

/** Keeps the first secret of something new. */
export const keep = Effect.fn("Secrets.keep")(function* (kept: Kept) {
  const writer = yield* Writer;
  yield* writer.insert(sharedSecrets).values({ ...kept, adminId: Option.getOrNull(adminId(yield* Actor)) });
});

/** Puts another secret into the place of the present one. Those before it end no later than that one now does. */
export const replace = Effect.fn("Secrets.replace")(function* (kept: Kept, { days }: Replacement) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const until = DateTime.add(now, { days });
  yield* writer
    .update(sharedSecrets)
    .set({ endsAt: sql`least(${sharedSecrets.endsAt}, ${sql.param(until, sharedSecrets.endsAt)})` })
    .where(isOf(kept));
  yield* keep(kept);
});

/** Ends all of them, as the program has none any more. */
export const endAll = Effect.fn("Secrets.endAll")(function* (holder: Holder) {
  const writer = yield* Writer;
  yield* writer.delete(sharedSecrets).where(isOf(holder));
});

/** Ends a secret that was replaced. The present one has nothing in its place. */
export const end = Effect.fn("Secrets.end")(function* (holder: Holder, id: SecretId) {
  const writer = yield* Writer;
  yield* asked(
    first(
      writer
        .delete(sharedSecrets)
        .where(and(eq(sharedSecrets.id, id), isOf(holder), isNotNull(sharedSecrets.endsAt)))
        .returning({ id: sharedSecrets.id }),
    ),
  );
});
