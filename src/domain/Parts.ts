/** What is made of parts, and what is one thing. */
import { Predicate } from "effect";

/** Whether something only holds others. A file, a secret and a moment are each one thing, and have a prototype that says so. */
export const hasParts = (value: unknown): value is Readonly<Record<string, unknown>> =>
  Predicate.isReadonlyObject(value) && Object.getPrototypeOf(value) === Object.prototype;
