/**
 * Signs what wsctl sends to programs of the operator, as Standard Webhooks
 * says, so that a program can tell it from what strangers send:
 * https://github.com/standard-webhooks/standard-webhooks/blob/main/spec/standard-webhooks.md
 */
import { Array, Clock, Effect, flow, Option, Redacted, Result, String } from "effect";
import { Mac } from "effect/crypto";
import { Base64 } from "effect/encoding";

/** What a signing secret begins with, by which programs recognise it. */
export const secretPrefix = "whsec_";

/** The fewest bytes that the standard lets a key have. */
const shortest = 24;

/** The bytes with which something is signed. */
export type SigningKey = Redacted.Redacted<Uint8Array>;

/** The key in a signing secret, unless it is none. */
export const keyIn: (secret: Redacted.Redacted) => Option.Option<SigningKey> = flow(
  Redacted.value,
  Option.liftPredicate(String.startsWith(secretPrefix)),
  Option.flatMap((secret) => Result.getSuccess(Base64.decode(String.slice(secretPrefix.length)(secret)))),
  Option.filter(({ length }) => length >= shortest),
  Option.map((bytes) => Redacted.make(bytes)),
);

const encoder = new TextEncoder();

/**
 * The headers that sign a body, and that it was sent now. `id` tells it from every other one. There is a signature for
 * each key, and a program takes the body if one of them is right.
 */
export const signed = Effect.fn("Signing.signed")(function* (
  id: string,
  body: string,
  keys: Array.NonEmptyReadonlyArray<SigningKey>,
) {
  const mac = yield* Mac.Mac;
  const timestamp = `${Math.floor((yield* Clock.currentTimeMillis) / 1000)}`;
  const signatures = yield* Effect.forEach(keys, (key) =>
    Effect.gen(function* () {
      const imported = yield* Mac.key(Mac.hmacSha256, Redacted.value(key));
      return `v1,${Base64.encode(yield* mac.sign(imported, encoder.encode(`${id}.${timestamp}.${body}`)))}`;
    }),
  );
  return {
    "webhook-id": id,
    "webhook-timestamp": timestamp,
    "webhook-signature": Array.join(signatures, " "),
  };
}, Effect.orDie);
