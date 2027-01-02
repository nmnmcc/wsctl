/** Somebody with a private key of `age`, who shows wsctl that they have it. Nothing here opens anything with code of wsctl. */
import { armor, Decrypter } from "age-encryption";
import { Effect, Redacted, String } from "effect";

import * as Backups from "#server/Backups";
import type { Key } from "#server/security/Envelope";

/** The line that `age --decrypt` prints of a text that was sealed for a key. */
export const opened = (sealed: string, { identity }: Pick<Key, "identity">) =>
  Effect.map(
    Effect.promise(() => {
      const decrypter = new Decrypter();
      decrypter.addIdentity(Redacted.value(identity));
      return decrypter.decrypt(armor.decode(sealed), "text");
    }),
    String.trim,
  );

/** What whoever has a key answers to a challenge for it. */
export const answerWith = (key: Key) =>
  Effect.flatMap(Backups.challenge({ recipient: key.recipient }), ({ sealed }) => opened(sealed, key));

/** Has backups sealed for a key from now on, as whoever has the other half of it can. */
export const sealFor = (key: Key) =>
  Effect.flatMap(answerWith(key), (answer) => Backups.seal({ recipient: key.recipient, answer }));
