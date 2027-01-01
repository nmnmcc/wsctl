import { Failure } from "@nmnmcc/wsctl/plugin";
/**
 * How the portals want everything sealed: the password with RSA and the padding of PKCS #1 v1.5, and all that follows with
 * AES in blocks that do not depend on each other. Both are old, and all of it goes over HTTPS besides.
 *
 * @see https://einv-apisandbox.nic.in
 */
// oxlint-disable-next-line eslint/no-restricted-imports -- The portals encrypt block by block, and the ciphers of Effect chain the blocks.
import { ecb } from "@noble/ciphers/aes.js";
import { Array, Effect, flow, type Option, pipe, Result, Schema, String } from "effect";
import { KeyFormat, SecureRandom, Signature } from "effect/crypto";
import { Base64, Base64Url, Hex } from "effect/encoding";

/** The key of a portal, for whatever only the portal may read. */
export interface PublicKey {
  readonly modulus: bigint;
  readonly exponent: bigint;
  /** How many bytes the modulus has. */
  readonly size: number;
}

const utf8 = (text: string) => new TextEncoder().encode(text);

const numberIn = (bytes: Uint8Array) => BigInt(`0x${Hex.encode(bytes)}`);

const Numbers = Schema.Struct({ n: Schema.String, e: Schema.String });
const bytesOf = flow(Base64Url.decode, Effect.fromResult);

/** Reads a public key in PEM, or its Base64 without the lines around it. */
export const publicKeyIn = (text: string): Effect.Effect<PublicKey, Failure.ModuleError> =>
  Effect.gen(function* () {
    const der = yield* pipe(text, String.replace(/-----[A-Z ]+-----|\s/gu, ""), Base64.decode, Effect.fromResult);
    // Which algorithm it is read for makes no difference to its numbers.
    const key = yield* KeyFormat.decodePublic(KeyFormat.spki, Signature.rsaPkcs1v15Sha256, der);
    const numbers = yield* Schema.decodeUnknownEffect(Numbers)(yield* KeyFormat.encode(KeyFormat.jwk, key));
    const modulus = yield* bytesOf(numbers.n);
    return { modulus: numberIn(modulus), exponent: numberIn(yield* bytesOf(numbers.e)), size: modulus.length };
  }).pipe(
    Effect.catch(() => Failure.refused("The public key of the portal cannot be read. It is one for RSA, in PEM.")),
  );

/** `base` to the power of `exponent`, as far as a number of the size of `modulus` can tell. */
export const power = (base: bigint, exponent: bigint, modulus: bigint): bigint =>
  Array.reduce(
    exponent.toString(2),
    1n,
    (reached, bit) => (((reached * reached) % modulus) * (bit === "1" ? base : 1n)) % modulus,
  );

const shortestPadding = 8;

/** Seals a text for whoever has the private key. */
export const sealed = Effect.fnUntraced(function* ({ exponent, modulus, size }: PublicKey, text: string) {
  const message = utf8(text);
  const room = size - message.length - 3;
  if (room < shortestPadding)
    return yield* Failure.refused("The user name and the password are too long to be sealed.");
  const { intBetween } = yield* SecureRandom.SecureRandom;
  // A zero ends the padding, so there is none in it.
  const padding = yield* Effect.replicateEffect(intBetween(1, 255), room);
  const block = numberIn(Uint8Array.from([0, 2, ...padding, 0, ...message]));
  const digits = String.padStart(2 * size, "0")(power(block, exponent, modulus).toString(16));
  return Base64.encode(yield* Effect.orDie(Effect.fromResult(Hex.decode(digits))));
});

/** Locks a text with the key that the portal has given for some hours. */
export const locked = (key: Uint8Array, text: string): string => Base64.encode(ecb(key).encrypt(utf8(text)));

/** What a portal has locked, or nothing if it was with another key. */
export const unlocked = (key: Uint8Array, text: string): Option.Option<Uint8Array> =>
  pipe(
    Base64.decode(text),
    Result.flatMap((bytes) =>
      Result.try({ try: () => ecb(key).decrypt(bytes), catch: () => "locked otherwise" as const }),
    ),
    Result.getSuccess,
  );
