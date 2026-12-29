/** SSH keys as people tell them apart. */
import { Effect, String } from "effect";
import { Digest } from "effect/crypto";
import { Base64 } from "effect/encoding";

import { type NamedKey, readIn, type SshKey } from "#domain/SshKey";

/** What a key is made with and its fingerprint, also of a kind that wsctl itself does not take. */
export const described = Effect.fnUntraced(function* (key: string) {
  const { bytes, type } = readIn(key);
  const digest = yield* Digest.Digest;
  const hash = yield* Effect.orDie(digest.digest(Digest.sha256, bytes));
  return { type, fingerprint: `SHA256:${String.replace(/=+$/u, "")(Base64.encode(hash))}` };
});

/** A key with its fingerprint as `ssh-keygen -l` writes it, which leaves out the end that fills up Base64. */
export const named = Effect.fnUntraced(function* (key: SshKey) {
  return { key, name: readIn(key).name, ...(yield* described(key)) } satisfies NamedKey;
});
