/**
 * Hands a notice to the maker of a browser, who passes it on and cannot read it.
 *
 * https://www.rfc-editor.org/rfc/rfc8030
 * https://www.rfc-editor.org/rfc/rfc8188
 * https://www.rfc-editor.org/rfc/rfc8291
 * https://www.rfc-editor.org/rfc/rfc8292
 */
import { Array, DateTime, Duration, Effect, Option, Redacted, Schema } from "effect";
import { Aead, Kdf, KeyAgreement, SecureRandom } from "effect/crypto";
import { Base64Url } from "effect/encoding";
import { HttpClientRequest } from "effect/http";
import { type Jwk, Jwt } from "effect/jose";

import { type PushAddress, PushNotice } from "#domain/Pushes";

import { isSuccess } from "./Http.ts";
import { Makers } from "./Makers.ts";
import { refused, unreachable } from "./ModuleError.ts";

const encoder = new TextEncoder();

const joined = (...parts: ReadonlyArray<Uint8Array>): Uint8Array =>
  Uint8Array.from(Array.flatMap(parts, (part) => Array.fromIterable(part)));

/** How large a record is. A notice is one, and no maker has to take a longer one. */
const recordSize = 4096;

/** What of an encrypted notice is made for it alone. */
interface Fresh {
  readonly keys: KeyAgreement.KeyPair<KeyAgreement.Ecdh<"P-256">>;
  readonly salt: Uint8Array;
}

/** Encrypts a text for a browser (RFC 8291), as one record of `aes128gcm` (RFC 8188). */
export const encryptedWith = Effect.fnUntraced(function* (
  { keys, salt }: Fresh,
  { publicKey, secret }: Pick<PushAddress, "publicKey" | "secret">,
  text: Uint8Array,
) {
  const aead = yield* Aead.Aead;
  const agreement = yield* KeyAgreement.KeyAgreement;
  const kdf = yield* Kdf.Kdf;
  const own = yield* KeyAgreement.toBytes(keys.publicKey);
  const theirs = yield* KeyAgreement.publicKey(KeyAgreement.ecdhP256, publicKey);
  const material = yield* kdf.derive(Kdf.hkdfSha256, yield* agreement.deriveSharedSecret(keys.privateKey, theirs), {
    salt: secret,
    info: joined(encoder.encode("WebPush: info\0"), publicKey, own),
    length: 32,
  });
  const derived = (use: string, length: number) =>
    kdf.derive(Kdf.hkdfSha256, material, { salt, info: encoder.encode(`Content-Encoding: ${use}\0`), length });
  const key = yield* Aead.key(Aead.aes128Gcm, yield* derived("aes128gcm", 16));
  // The byte behind the text says that no record follows.
  const sealed = yield* aead.encrypt(key, joined(text, Uint8Array.of(2)), { nonce: yield* derived("nonce", 12) });
  const size = Uint8Array.of(0, 0, recordSize / 256, 0);
  return joined(salt, size, Uint8Array.of(own.length), own, sealed);
});

const encrypted = Effect.fnUntraced(function* (address: PushAddress, text: Uint8Array) {
  const agreement = yield* KeyAgreement.KeyAgreement;
  const random = yield* SecureRandom.SecureRandom;
  const keys = yield* agreement.generateKeyPair(KeyAgreement.ecdhP256);
  return yield* encryptedWith({ keys, salt: yield* random.randomBytes(16) }, address, text);
});

/** Who sends notices, as the makers of browsers know it. */
export interface Sender {
  readonly key: Jwk.PrivateKey;
  readonly publicKey: Uint8Array;
  /** Where they find whoever is behind it. */
  readonly contact: string;
}

const Claims = Schema.Struct({ aud: Schema.String, exp: Schema.Int, sub: Schema.String });

/** How long the word of a sender is good. A maker takes none for more than a day. */
const lifeOfWord = Duration.hours(12);

/** How long a notice waits for a browser that does not run. What is older is on the page. */
const patience = Duration.days(1);

const written = Schema.encodeEffect(Schema.fromJsonString(PushNotice));

/** Sends a notice, and answers whether the browser takes any from here. */
export const send = Effect.fn("Pushing.send")(function* (sender: Sender, address: PushAddress, notice: PushNotice) {
  const { hand } = yield* Makers;
  const until = DateTime.addDuration(yield* DateTime.now, lifeOfWord);
  const text = yield* Effect.orDie(written(notice));
  const body = yield* Effect.option(encrypted(address, encoder.encode(text)));
  // What somebody has sent in the place of the key of a browser need not be one.
  if (Option.isNone(body)) return false;
  const claims = {
    aud: new URL(address.endpoint).origin,
    exp: Math.floor(until.epochMilliseconds / 1000),
    sub: sender.contact,
  };
  const word = yield* Effect.orDie(Jwt.sign(Claims, claims, sender.key));
  const status = yield* hand(
    HttpClientRequest.post(address.endpoint).pipe(
      HttpClientRequest.bodyUint8Array(body.value, "application/octet-stream"),
      HttpClientRequest.setHeaders({
        authorization: `vapid t=${Redacted.value(word)}, k=${Base64Url.encode(sender.publicKey)}`,
        "content-encoding": "aes128gcm",
        ttl: `${Duration.toSeconds(patience)}`,
      }),
    ),
  );
  if (isSuccess({ status })) return true;
  if (Array.contains([404, 410], status)) return false;
  const detail = `The maker of the browser answered with the status ${status}.`;
  return yield* status === 429 || status >= 500 ? unreachable(detail) : refused(detail);
});
