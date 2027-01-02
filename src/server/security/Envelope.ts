/**
 * Closes what lies elsewhere for the keys of a few, in the format of the program `age`, so that the place where it lies
 * learns nothing of it. Whoever closes it cannot open it again with what they know.
 */
import {
  armor,
  Decrypter,
  Encrypter,
  generateHybridIdentity,
  generateX25519Identity,
  identityToRecipient,
} from "age-encryption";
import { type Array, Effect, Redacted, Stream, String } from "effect";

import { isModuleError, ModuleError } from "../modules/ModuleError.ts";

/** Every file that is closed in this format begins so, whichever program closed it. */
const beginning = "age-encryption.org/v1\n";

/** A key of both halves: whoever knows the recipient can close something, and only the identity opens it. */
export interface Key {
  readonly recipient: string;
  readonly identity: Redacted.Redacted;
}

/** What went wrong before something was closed or opened, or what is said of a file that none of the keys opens. */
const troubleOf = (error: unknown): ModuleError =>
  isModuleError(error)
    ? error
    : new ModuleError({ reason: "Refused", detail: error instanceof Error ? error.message : "The seal is not whole." });

/** Makes a key of the same kind as a recipient. The kinds do not go together for one file. */
export const keyLike = Effect.fnUntraced(function* (recipient: string) {
  const make = String.startsWith("age1pq1")(recipient) ? generateHybridIdentity : generateX25519Identity;
  const identity = yield* Effect.promise(make);
  const other = yield* Effect.promise(() => identityToRecipient(identity));
  return { identity: Redacted.make(identity), recipient: other } satisfies Key;
});

/** What goes through a converter of the web, which passes on what went wrong before it. */
const through = <E, R>(
  content: Stream.Stream<Uint8Array, E, R>,
  convert: (from: ReadableStream<Uint8Array>) => Promise<ReadableStream<Uint8Array>>,
): Stream.Stream<Uint8Array, ModuleError, R> =>
  Stream.unwrap(
    Effect.gen(function* () {
      const from = yield* Stream.toReadableStreamEffect(content);
      const to = yield* Effect.tryPromise({ try: () => convert(from), catch: troubleOf });
      return Stream.fromReadableStream({ evaluate: () => to, onError: troubleOf });
    }),
  );

/** Closes something for whoever has one of the keys of some recipients. */
export const close =
  (recipients: Array.NonEmptyReadonlyArray<string>) =>
  <E, R>(content: Stream.Stream<Uint8Array, E, R>) =>
    through(content, (from) => {
      const encrypter = new Encrypter();
      for (const recipient of recipients) encrypter.addRecipient(recipient);
      return encrypter.encrypt(from);
    });

/** Closes a short text for a recipient, and writes that in letters that people can copy. A letter of the recipient may be wrong. */
export const closeText = (recipient: string, text: string) =>
  Stream.make(new TextEncoder().encode(text)).pipe(close([recipient]), Stream.mkUint8Array, Effect.map(armor.encode));

/** Opens what was closed for one of these keys. */
export const open =
  (identities: ReadonlyArray<Redacted.Redacted>) =>
  <E, R>(content: Stream.Stream<Uint8Array, E, R>) =>
    through(content, (from) => {
      const decrypter = new Decrypter();
      for (const identity of identities) decrypter.addIdentity(Redacted.value(identity));
      return decrypter.decrypt(from);
    });

/** Whether something begins like a file that is closed. */
export const isClosed = (start: Uint8Array): boolean =>
  new TextDecoder().decode(start.subarray(0, beginning.length)) === beginning;
