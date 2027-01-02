/**
 * What secrets are sealed for. Each purpose is part of what is sealed, so bytes that were sealed for one open for no
 * other, and the type of a column says which one it is.
 */
import { type Brand, Schema } from "effect";

import type { SecretPlace } from "#domain/Health";

/** What the database keeps sealed, and what each is to staff who read how much of it there is. */
export const placeOf = {
  authCode: "others",
  backup: "connections",
  call: "others",
  certificate: "services",
  delivery: "connections",
  field: "others",
  hook: "connections",
  job: "others",
  mail: "connections",
  order: "others",
  payment: "others",
  phonePin: "people",
  plugin: "connections",
  provider: "connections",
  push: "others",
  server: "connections",
  service: "services",
  signing: "others",
  store: "connections",
  ticket: "others",
  totp: "people",
} as const satisfies Record<string, SecretPlace>;

/** What stays in the database, where it can be sealed anew once there is another key. */
export type Kept = keyof typeof placeOf;

/** What is given to somebody who brings it back: in links and addresses, in forms, and in cookies. */
type Carried =
  | "answer"
  | "application"
  | "calendar"
  | "consent"
  | "console"
  | "elsewhere"
  | "follower"
  | "forwarding"
  | "installation"
  | "keeping"
  | "known"
  | "mandate"
  | "passkey"
  | "puzzle"
  | "quote"
  | "recoveryCodes"
  | "sealing"
  | "signOut"
  | "stockWait"
  | "unsubscribe"
  | "visit";

export type Purpose = Kept | Carried;

/** Bytes that were sealed for a purpose. */
export type Sealed<P extends Purpose> = Brand.Branded<Uint8Array, P>;

/** Has the type of bytes say what they were sealed for. Only the `Vault` can tell. */
export const sealedFor = <P extends Purpose>(purpose: P) =>
  Schema.declare((input): input is Sealed<P> => Schema.is(Schema.Uint8Array)(input), {
    expected: `bytes that were sealed for ${purpose}`,
  });
