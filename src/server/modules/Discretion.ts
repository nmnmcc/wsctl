/**
 * Keeps secrets out of what went wrong. Other systems repeat what they were
 * sent, such as a password that they do not like, and staff read their words
 * in lists, mails and the log. Every driver is behind this, so that none has
 * to know which of its answers do so.
 */
import { Array, Effect, Order, Predicate, Record, Redacted, Schema, Stream, String } from "effect";

import { hasParts } from "#domain/Parts";

import { ModuleError, refused } from "./ModuleError.ts";

const veil = "••••••••";

/** All secrets in what a driver is given, however deep. */
const secretsIn = (value: unknown): ReadonlyArray<string> => {
  if (Redacted.isRedacted(value)) {
    const secret = Redacted.value(value);
    // Whoever repeats a key that ends with a line break mostly leaves that out.
    return Predicate.isString(secret) ? Array.filter([String.trim(secret)], String.isNonEmpty) : [];
  }
  if (Array.isArray(value)) return Array.flatMap(value, secretsIn);
  return hasParts(value) ? Array.flatMap(Record.values(value), secretsIn) : [];
};

const longestFirst = Order.flip(Order.mapInput(Order.Number, String.length));

/** A text without the secrets of whoever may have been told them. One may be a part of another. */
export const without = (known: unknown, text: string): string =>
  Array.reduce(Array.sort(secretsIn(known), longestFirst), text, (clean, secret) =>
    String.replaceAll(secret, veil)(clean),
  );

/** A driver fails with nothing else, as the types of all drivers say. */
const isCall = (value: unknown): value is Effect.Effect<unknown, ModuleError> => Effect.isEffect(value);
const isFlow = (value: unknown): value is Stream.Stream<unknown, ModuleError> => Stream.isStream(value);

const isOfModule = Schema.is(ModuleError);

/** What wsctl itself refuses repeats nothing that a driver was told. */
const discreetly = (call: Effect.Effect<unknown, ModuleError>, known: unknown) =>
  Effect.mapError(call, (error) => {
    if (!isOfModule(error)) return error;
    const { cause, certificate, detail, reason } = error;
    return new ModuleError({
      reason,
      detail: without(known, detail),
      ...(cause !== undefined && { cause }),
      ...(certificate !== undefined && { certificate }),
    });
  });

type Around = (
  call: Effect.Effect<unknown, ModuleError>,
  given: ReadonlyArray<unknown>,
) => Effect.Effect<unknown, ModuleError>;

/** What a driver has or answers, with each call in it as `around` makes it. Of a stream, that is how it fails. */
const within = (value: unknown, around: Around, given: ReadonlyArray<unknown>): unknown => {
  if (isCall(value)) return around(value, given);
  if (isFlow(value)) return Stream.catch(value, (error) => Stream.fromEffect(around(Effect.fail(error), given)));
  return hasParts(value) ? surrounded(value, around) : value;
};

/** The same driver, with each of its calls as `around` makes it, which learns what the call was given. */
export const surrounded = <Driver extends object>(driver: Driver, around: Around): Driver =>
  new Proxy(driver, {
    get: (target, name) => {
      const member: unknown = Reflect.get(target, name);
      return Predicate.isFunction(member)
        ? (...given: ReadonlyArray<unknown>) => within(Reflect.apply(member, undefined, given), around, given)
        : within(member, around, []);
    },
  });

/** The same driver, whose failures repeat nothing secret: neither of `known` nor of what a function of it is given. */
export const discreet = <Driver extends object>(driver: Driver, known: unknown = null): Driver =>
  surrounded(driver, (call, given) => discreetly(call, [known, given]));

/** Reads the settings of a driver. An error of a schema names what is wrong, and never repeats a value. */
export const settingsIn = <S extends Schema.Constraint>(schema: S, settings: Schema.Json) =>
  Schema.decodeEffect(Schema.toCodecJson(schema))(settings).pipe(
    Effect.catchTag("SchemaError", (error) => refused(`The settings are incomplete: ${error.message}`)),
  );
