/**
 * Seals secrets that must be read again, such as the password of a server, and
 * makes marks by which wsctl knows its own words again. What is sealed or marked
 * for one purpose is worth nothing for another.
 *
 * `WSCTL_SECRET_KEY` holds keys of 32 bytes in Base64, separated by commas. The
 * first one seals and all of them open, so that keys can be replaced.
 */
import { Array, Context, Effect, Equivalence, Layer, Option, Predicate, Redacted, Schema } from "effect";
import { Aead, Digest, Mac, SecureRandom } from "effect/crypto";
import { Hex } from "effect/encoding";

import { Refused } from "#domain/Errors";

import * as Variables from "../Variables.ts";
import { isSame } from "./Sameness.ts";
import { type Purpose, type Sealed, sealedFor } from "./Sealed.ts";

const nameLength = 4;
const nonceLength = 12;
/** Nobody guesses a mark of so many bytes, and it is short enough for the headers of a mail. */
const markLength = 16;

const sameBytes = Array.makeEquivalence(Equivalence.strictEqual<number>());
const isName = (name: Uint8Array, sealed: Uint8Array): boolean =>
  sameBytes(Array.fromIterable(name), Array.fromIterable(sealed.subarray(0, nameLength)));

/**
 * What was sealed with a key that is no longer in `WSCTL_SECRET_KEY` cannot be read any more. That is no mistake of wsctl:
 * the key was lost, or a backup was restored beside another one. So whoever opens something says what happens then.
 */
const lost = new Refused({ rule: "secret_lost" });

export class Vault extends Context.Service<
  Vault,
  {
    /**
     * By which beginning, in hexadecimal digits, the keys that are there know what they have sealed. The first is that of
     * the one that seals.
     */
    readonly names: Array.NonEmptyReadonlyArray<string>;
    readonly seal: <P extends Purpose>(purpose: P, secret: Redacted.Redacted) => Effect.Effect<Sealed<P>>;
    readonly open: <P extends Purpose>(purpose: P, sealed: Sealed<P>) => Effect.Effect<Redacted.Redacted, Refused>;
    /** Opens what comes from outside, where anyone can make something up. */
    readonly tryOpen: (purpose: Purpose, sealed: Uint8Array) => Effect.Effect<Option.Option<Redacted.Redacted>>;
    /** Shows that a text is wsctl's own, as nobody else can make its mark. The same text gets the same one again. */
    readonly mark: (purpose: Purpose, text: string) => Effect.Effect<Uint8Array>;
    readonly isMark: (purpose: Purpose, text: string, mark: Uint8Array) => Effect.Effect<boolean>;
  }
>()("wsctl/server/security/Vault") {
  static readonly layer = Layer.effect(
    this,
    Effect.gen(function* () {
      const aead = yield* Aead.Aead;
      const digest = yield* Digest.Digest;
      const mac = yield* Mac.Mac;
      const random = yield* SecureRandom.SecureRandom;
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();

      const given = yield* Variables.secretKeys.config;
      const some = yield* Effect.fromOption(Option.liftPredicate(given, Array.isReadonlyArrayNonEmpty));
      // A key is known by the beginning of its digest.
      const named = yield* Effect.forEach(some, (bytes) =>
        Effect.all({
          key: Aead.key(Aead.aes256Gcm, bytes),
          name: Effect.map(digest.digest(Digest.sha256, bytes), (hash) => hash.slice(0, nameLength)),
          // No key serves two algorithms, so the one for marks is made from the other.
          marking: Mac.key(Mac.hmacSha256, bytes).pipe(
            Effect.flatMap((key) => mac.sign(key, encoder.encode("marks"))),
            Effect.flatMap((derived) => Mac.key(Mac.hmacSha256, derived)),
          ),
        }),
      );

      // One that stands there twice is one key, and not an old one beside itself whose secrets would never all be sealed anew.
      const keys = Array.dedupeWith(named, (one, other) => Hex.encode(one.name) === Hex.encode(other.name));
      const [current] = keys;

      const open = Effect.fn("Vault.open")(function* (purpose: Purpose, sealed: Uint8Array) {
        const { key } = yield* Effect.mapError(
          Effect.fromOption(Array.findFirst(keys, ({ name }) => isName(name, sealed))),
          () => lost,
        );
        const nonce = sealed.slice(nameLength, nameLength + nonceLength);
        const secret = sealed.slice(nameLength + nonceLength);
        const plain = yield* aead.decrypt(key, secret, { nonce, aad: encoder.encode(purpose) });
        return Redacted.make(decoder.decode(plain));
      });

      const markWith = (key: Mac.Key, purpose: Purpose, text: string) =>
        Effect.map(mac.sign(key, encoder.encode(`${purpose}\n${text}`)), (tag) => tag.slice(0, markLength));

      return Vault.of({
        names: Array.map(keys, ({ name }) => Hex.encode(name)),
        seal: Effect.fn("Vault.seal")(function* <P extends Purpose>(purpose: P, secret: Redacted.Redacted) {
          const nonce = yield* random.randomBytes(nonceLength);
          const plain = encoder.encode(Redacted.value(secret));
          const sealed = yield* aead.encrypt(current.key, plain, { nonce, aad: encoder.encode(purpose) });
          return yield* Schema.decodeUnknownEffect(sealedFor(purpose))(
            Uint8Array.from([...current.name, ...nonce, ...sealed]),
          );
        }, Effect.orDie),
        // A key that is there opens what it has sealed, unless somebody has changed that.
        open: (purpose, sealed) => Effect.catchIf(open(purpose, sealed), Predicate.not(Schema.is(Refused)), Effect.die),
        tryOpen: (purpose, sealed) => Effect.option(open(purpose, sealed)),
        mark: (purpose, text) => Effect.orDie(markWith(current.marking, purpose, text)),
        isMark: (purpose, text, mark) =>
          Effect.orDie(
            Effect.map(
              Effect.forEach(keys, ({ marking }) => markWith(marking, purpose, text)),
              Array.some((own) => isSame(own, mark)),
            ),
          ),
      });
    }),
  );
}
