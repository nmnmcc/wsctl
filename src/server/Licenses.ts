/**
 * The keys of services whose product is software: who has one, where it runs, and how it gets to another place. What its
 * program is told is in `LicenseAnswers.ts`.
 */
import { and, count, eq, gt, inArray, isNotNull, isNull, type SQL } from "drizzle-orm";
import { Array, DateTime, Effect, Number, Option, pipe, Predicate, Redacted, String, Struct } from "effect";

import type { ServiceId } from "#domain/Ids";
import { type License, LicenseKey, type LicenseTerms, type NewLicenseKey, type StaffLicense } from "#domain/Licenses";
import { LiveServiceStatus } from "#domain/Vocabulary";

import { Database, Writer } from "./database/Database.ts";
import * as tables from "./database/schema/index.ts";
import { refuse } from "./Ledger.ts";
import { asked, Office } from "./Operation.ts";
import * as Tokens from "./security/Tokens.ts";

const { licensePlaces, licenses, products, services } = tables;

/** So many of the latest uses are shown. */
const shown = 50;

/** A new key: what the product says that it begins with, and 20 characters that nobody guesses. */
const makeKey = Effect.fnUntraced(function* (prefix: string) {
  const groups = yield* Effect.forEach(Array.range(1, 4), () => Tokens.text(5, Tokens.capitalsAndDigits));
  return LicenseKey.make(pipe([prefix, ...groups], Array.filter(String.isNonEmpty), Array.join("-")));
});

/** Makes the keys that are missing of those of these services that are there and whose product makes keys. */
export const provide = Effect.fn("Licenses.provide")(function* (which: SQL) {
  const writer = yield* Writer;
  const missing = yield* writer
    .select({ serviceId: services.id, terms: products.license })
    .from(services)
    .innerJoin(products, eq(products.id, services.productId))
    .leftJoin(licenses, eq(licenses.serviceId, services.id))
    .where(
      and(
        which,
        isNotNull(products.license),
        isNull(licenses.serviceId),
        inArray(services.status, LiveServiceStatus.literals),
      ),
    );
  const made = yield* Effect.forEach(missing, ({ serviceId, terms }) =>
    Effect.map(makeKey(terms?.prefix ?? ""), (key) => ({ serviceId, key })),
  );
  if (Array.isReadonlyArrayNonEmpty(made)) yield* writer.insert(licenses).values(made).onConflictDoNothing();
});

/** What the product of a service says of its licenses. A service that has changed to another product keeps what it has. */
const unbound: LicenseTerms = { prefix: "", binds: [], moves: null, trustedDays: 1 };

const found = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  return yield* read.query.licenses.findFirst({
    where: { serviceId },
    with: {
      place: true,
      service: { columns: {}, with: { product: { columns: { license: true } } } },
      uses: { orderBy: { lastAt: "desc", id: "desc" }, limit: shown },
    },
  });
});

/** How often the customer has moved a license within a year. */
const ownMoves = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const { read } = yield* Database;
  const { now } = yield* Office;
  const since = DateTime.subtract(now, { years: 1 });
  const moved = yield* read
    .select({ count: count() })
    .from(licensePlaces)
    .where(
      and(
        eq(licensePlaces.serviceId, serviceId),
        eq(licensePlaces.isOwnRelease, true),
        gt(licensePlaces.releasedAt, since),
      ),
    );
  return Number.sumAll(Array.map(moved, Struct.get("count")));
});

/** The license of a service with its key and its uses, or nothing if it is none. */
const whole = Effect.fnUntraced(function* (serviceId: ServiceId) {
  const license = yield* found(serviceId);
  if (license === undefined) return null;
  const { key, place, service, uses } = license;
  const { binds, moves } = service.product?.license ?? unbound;
  return {
    key,
    binds,
    place: place === null ? null : { ...Struct.pick(place, ["domain", "address", "directory"]), since: place.boundAt },
    usedAt: pipe(Array.head(uses), Option.match({ onNone: () => null, onSome: ({ lastAt }) => lastAt })),
    movesLeft: Predicate.isNull(moves) ? null : Math.max(0, moves - (yield* ownMoves(serviceId))),
    uses: Array.map(uses, Struct.omit(["serviceId"])),
  };
});

/**
 * The license of a service as staff see it. Whoever has the key has the license, so it is only for a reader who may see
 * the passwords of services.
 */
export const staffView = Effect.fn("Licenses.staffView")(function* (
  serviceId: ServiceId,
  { seesKey }: { readonly seesKey: boolean },
) {
  const license = yield* whole(serviceId);
  return license === null ? null : ({ ...license, key: seesKey ? license.key : null } satisfies StaffLicense);
});

/** The license of a service as its customer sees it. */
export const view = Effect.fn("Licenses.view")(function* (serviceId: ServiceId) {
  const license = yield* whole(serviceId);
  return license === null ? null : (Struct.omit(license, ["uses"]) satisfies License);
});

/** The key of a service for a mail. A copy of the mail, and whoever does not get into the service, has none. */
export const keyOf = Effect.fn("Licenses.keyOf")(function* (serviceId: ServiceId) {
  const license = yield* found(serviceId);
  return license === undefined ? null : Redacted.make(license.key);
});

/** Frees a license from its place, so that it belongs to the one that asks next. */
export const release = Effect.fn("Licenses.release")(function* (
  serviceId: ServiceId,
  { isOwn }: { readonly isOwn: boolean },
) {
  const writer = yield* Writer;
  const { now } = yield* Office;
  const license = yield* asked(whole(serviceId).pipe(Effect.map((one) => one ?? undefined)));
  if (license.place === null) return yield* refuse("license_unbound");
  if (isOwn && license.movesLeft === 0) return yield* refuse("license_moves_used");
  return yield* writer
    .update(licensePlaces)
    .set({ releasedAt: now, isOwnRelease: isOwn })
    .where(and(eq(licensePlaces.serviceId, serviceId), isNull(licensePlaces.releasedAt)));
});

/** Puts another key in the place of the one that a service has, which is good no more from then on. */
export const replace = Effect.fn("Licenses.replace")(function* (serviceId: ServiceId, { key }: NewLicenseKey) {
  const writer = yield* Writer;
  const license = yield* asked(found(serviceId));
  const next = key ?? (yield* makeKey(license.service.product?.license?.prefix ?? ""));
  yield* writer.update(licenses).set({ key: next }).where(eq(licenses.serviceId, serviceId));
});
