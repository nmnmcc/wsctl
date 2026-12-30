/** Jobs that did not succeed: those that are tried again, and those that were given up. */
import { Schema, Struct } from "effect";

import { FailureId } from "./Ids.ts";
import { Task } from "./Job.ts";
import { Matter } from "./Matter.ts";
import { Trouble } from "./Trouble.ts";

/** A job that was given up. */
export const FailureEntry = Schema.Struct({
  id: FailureId,
  task: Task,
  /** The name of a service or domain, or the number of an invoice. */
  subject: Schema.String,
  matter: Schema.NullOr(Matter),
  trouble: Trouble,
  /** How often it was tried. */
  tries: Schema.Int,
  createdAt: Schema.DateTimeUtc,
});
export type FailureEntry = typeof FailureEntry.Type;

/** One time that wsctl has tried to do a job, and why it did not work. */
export const JobAttempt = Schema.Struct({
  /** When it had failed. */
  at: Schema.DateTimeUtc,
  /** How many milliseconds that took, if it was measured. */
  took: Schema.NullOr(Schema.Int),
  trouble: Trouble,
});
export type JobAttempt = typeof JobAttempt.Type;

/** A job that did not succeed so far, and is tried again by itself. */
export const RetriedEntry = Schema.Struct({
  ...Struct.pick(FailureEntry.fields, ["task", "subject", "matter", "trouble", "tries"]),
  /** By which the queue knows it. */
  id: Schema.String,
  /** When it had failed the last time. */
  lastAt: Schema.DateTimeUtc,
});
export type RetriedEntry = typeof RetriedEntry.Type;

/** The same with when that is. Nothing if it is tried at this moment. */
export const AwaitedRetry = Schema.Struct({ ...RetriedEntry.fields, nextAt: Schema.NullOr(Schema.DateTimeUtc) });
export type AwaitedRetry = typeof AwaitedRetry.Type;
