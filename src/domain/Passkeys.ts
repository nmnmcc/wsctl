/**
 * Passkeys, with which people sign in without a password or show that it is
 * really them who know it. A device keeps the secret half of a pair of keys,
 * and wsctl only the public one. This is what the two sides tell each other, as
 * the standard (WebAuthn) writes it in JSON, so that browsers read it by
 * themselves. Of what a browser has to say, only what wsctl needs is here.
 */
import { Schema } from "effect";

import { PasskeyId } from "./Ids.ts";
import { Line } from "./Text.ts";

const local = /^(?:.+\.)?localhost$/;

/**
 * Whether browsers make passkeys for an address. Each belongs to a name, so that there are none for an IP address, and none
 * where others can read along.
 */
export const arePossibleAt = (url: string): boolean => {
  const { hostname, protocol } = new URL(url);
  return !/^\[|^[\d.]+$/.test(hostname) && (protocol === "https:" || local.test(hostname));
};

const upTo = (letters: number) =>
  Schema.String.check(Schema.isMaxLength(letters)).pipe(Schema.decodeTo(Schema.Uint8ArrayFromBase64Url));

/** Bytes that a browser hands over. No device has more to say. */
const Bytes = upTo(5000);

/** The name that a device knows a passkey by. The standard allows 1023 bytes, which are this many letters. */
const Name = upTo(1364);

/** The kinds of signatures that wsctl can check, by their numbers in the registry of COSE: EdDSA, ES256 and RS256. */
export const PasskeyAlgorithm = Schema.Literals([-8, -7, -257]);
export type PasskeyAlgorithm = typeof PasskeyAlgorithm.Type;

const type = Schema.Literal("public-key");

/** Passkeys by the names that their devices know them by, in Base64 for addresses. */
const Named = Schema.mutable(Schema.Array(Schema.Struct({ type, id: Schema.String })));

/** What a browser needs to have a device make a passkey. */
export const PasskeyOffer = Schema.Struct({
  /** Bytes in Base64 for addresses, which the device signs. */
  challenge: Schema.String,
  /** For which site it is good. */
  rp: Schema.Struct({ id: Schema.String, name: Schema.String }),
  user: Schema.Struct({ id: Schema.String, name: Schema.String, displayName: Schema.String }),
  pubKeyCredParams: Schema.mutable(Schema.Array(Schema.Struct({ type, alg: PasskeyAlgorithm }))),
  /** Those that someone has already, so that no device makes a second one. */
  excludeCredentials: Named,
  /**
   * Whether the device has to know by itself whose passkey it is, and to make sure who holds it. Only one that does both
   * signs in alone, so it is required of one that stands for a password. A simple key is a good second step too.
   */
  authenticatorSelection: Schema.Struct({
    residentKey: Schema.Literals(["preferred", "required"]),
    userVerification: Schema.Literals(["preferred", "required"]),
  }),
  /** Everyone may use the make that they like. */
  attestation: Schema.Literal("none"),
  /** The browser is to say whether the device keeps the passkey, so that it comes up before anybody says who they are. */
  extensions: Schema.Struct({ credProps: Schema.Literal(true) }),
});
export type PasskeyOffer = typeof PasskeyOffer.Type;

/** A passkey that was just made. */
export const PasskeyCreated = Schema.Struct({
  id: Name,
  response: Schema.Struct({
    clientDataJSON: Bytes,
    authenticatorData: Bytes,
    publicKey: Bytes,
    publicKeyAlgorithm: PasskeyAlgorithm,
  }),
  clientExtensionResults: Schema.Struct({
    /**
     * Whether the device keeps it with the name of its owner. A key to plug in may only know it again once it is asked for
     * it by name, so that nobody can begin with it. Not every browser says so.
     */
    credProps: Schema.optionalKey(Schema.Struct({ rk: Schema.optionalKey(Schema.Boolean) })),
  }),
});
export type PasskeyCreated = typeof PasskeyCreated.Type;

/** What a browser needs to ask for a passkey. */
export const PasskeyRequest = Schema.Struct({
  challenge: Schema.String,
  rpId: Schema.String,
  /** Which ones will do. Without any, the device says whose it is. */
  allowCredentials: Named,
  /** Without a password, the device has to make sure by itself who holds it. */
  userVerification: Schema.Literals(["preferred", "required"]),
});
export type PasskeyRequest = typeof PasskeyRequest.Type;

/** What a device has signed to show that it has the passkey. */
export const PasskeyProof = Schema.Struct({
  id: Name,
  response: Schema.Struct({ clientDataJSON: Bytes, authenticatorData: Bytes, signature: Bytes }),
});
export type PasskeyProof = typeof PasskeyProof.Type;

/** What someone calls a passkey, to tell it from others. */
export const PasskeyInput = Schema.Struct({ name: Line });
export type PasskeyInput = typeof PasskeyInput.Type;

export const NewPasskey = Schema.Struct({ name: Line, created: PasskeyCreated });
export type NewPasskey = typeof NewPasskey.Type;

export const PasskeyView = Schema.Struct({
  id: PasskeyId,
  name: Schema.String,
  /** Whether it is known to let them in without a password. If not, it is known once they have signed in so. */
  isAlone: Schema.Boolean,
  createdAt: Schema.DateTimeUtc,
  lastUsedAt: Schema.NullOr(Schema.DateTimeUtc),
});
