/**
 * Jobs wait in the database, so all of what they say is sealed there, including one-time links in mails. Only the
 * records and the addresses that a job names stand beside it, so that it is found once one of them is erased. They are
 * no digests made with a key: those of a key that is gone would match nothing, and erasing would overlook them in
 * silence. The same names stand in the tables of customers, people and mails anyway.
 */
import { Array, Effect, Option, Redacted, Result, Schema, String } from "effect";

import { OccasionId } from "#domain/Ids";
import { Job, Names } from "#domain/Job";
import { Email } from "#domain/Text";

import type { Sealed } from "./security/Sealed.ts";
import { Vault } from "./security/Vault.ts";

/**
 * A job as text. `toCodecJson` gives whatever a job holds a form from which it can be read back, such as a moment, which
 * would otherwise be written as text that no job is made of.
 */
export const JobText = Schema.fromJsonString(Schema.toCodecJson(Job));

const Entry = Schema.Struct({ job: Schema.Uint8ArrayFromBase64Url.pipe(Schema.brand("job")), names: Names });
type Entry = typeof Entry.Type;

/** A job as it waits in the database, with what it was ordered for. */
export const Stored = Schema.Struct({ ...Entry.fields, occasion: Schema.NullOr(OccasionId) });
export type Stored = typeof Stored.Type;

const text = /"((?:[^"\\]|\\.)*)"/gu;
const isName = Schema.is(Schema.Union([Schema.String.check(Schema.isUUID()), Email]));

/** The texts in a document that are nothing but the ID of a record or an address. */
const namesIn = (json: string): Names =>
  Array.dedupe(
    Array.filterMap(Array.fromIterable(String.matchAll(text)(json)), ([, found = ""]) =>
      isName(found) ? Result.succeed(found) : Result.failVoid,
    ),
  );

const sealed = (json: string) =>
  Effect.map(
    Vault.use((vault) => vault.seal("job", Redacted.make(json))),
    (job): Entry => ({ job, names: namesIn(json) }),
  );

/**
 * Has nothing in a job hang on another key than the job itself: nobody would find that, and it would be lost with the
 * other key. The token that a job takes to a processor is sealed by itself. One that no key opens stays as it is.
 */
const inOneKey = Effect.fnUntraced(function* (job: Job) {
  if (job._tag !== "Forget") return job;
  const vault = yield* Vault;
  const token = yield* vault.tryOpen("payment", job.token);
  return Option.isNone(token) ? job : { ...job, token: yield* vault.seal("payment", token.value) };
});

/** Seals a job for the database. */
export const seal = (job: Job) =>
  inOneKey(job).pipe(
    Effect.flatMap((whole) => Effect.orDie(Schema.encodeEffect(JobText)(whole))),
    Effect.flatMap(sealed),
  );

/** The same for one that stood there already. One of an earlier version, which cannot be read any more, stays the same text. */
const sealAgain = (json: string) =>
  Option.match(Schema.decodeOption(JobText)(json), { onNone: () => sealed(json), onSome: seal });

/** Which records and addresses a job names. */
export const namesOf = (job: Job) => Effect.map(Effect.orDie(Schema.encodeEffect(JobText)(job)), namesIn);

/** Opens a job only when it leaves storage for a worker or for staff. */
export const open = Effect.fnUntraced(function* (job: Sealed<"job">) {
  const json = yield* Vault.use((vault) => vault.open("job", job));
  return yield* Effect.orDie(Schema.decodeEffect(JobText)(Redacted.value(json)));
});

/** Seals a job with the first key, if there is one that opens it. */
export const reseal = Effect.fnUntraced(function* (job: Uint8Array) {
  const json = yield* Effect.flatMap(
    Vault.use((vault) => vault.tryOpen("job", job)),
    Effect.fromOption,
  );
  return (yield* sealAgain(Redacted.value(json))).job;
});

/**
 * Has a job name one record in the place of another, and so what stands beside it. One that no key opens any more is
 * never done, but is still found by its names.
 */
export const redirect = Effect.fnUntraced(function* ({ job, names }: Entry, from: string, to: string) {
  const json = yield* Vault.use((vault) => vault.tryOpen("job", job));
  return {
    job: Option.isNone(json) ? job : (yield* sealAgain(String.replaceAll(Redacted.value(json.value), from, to))).job,
    names: Array.dedupe(Array.map(names, (name) => (name === from ? to : name))),
  } satisfies Entry;
});
