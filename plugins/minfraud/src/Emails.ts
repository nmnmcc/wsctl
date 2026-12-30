/**
 * An address of a mailbox as minFraud wants it. It is told no address, only the MD5 hash of one in a form that is the
 * same however somebody writes theirs, by which it knows a mailbox again.
 *
 * @see https://dev.maxmind.com/minfraud/normalizing-email-addresses-for-minfraud/
 */
import type { Domain } from "@nmnmcc/wsctl/plugin";
import { Array, Effect, String } from "effect";
import { Digest } from "effect/crypto";

const encoder = new TextEncoder();

/** Where whatever stands behind a hyphen leads to the same mailbox, as it does behind a plus sign elsewhere. */
const hyphenated: ReadonlyArray<string> = [
  "yahoo.com",
  "yahoo.co.uk",
  "yahoo.co.jp",
  "yahoo.fr",
  "yahoo.de",
  "ymail.com",
  "rocketmail.com",
  "myyahoo.com",
];

/** Other names of the same service. */
const elsewhere: Readonly<Record<string, string>> = { "googlemail.com": "gmail.com" };

/** What stands before and after the @. */
const split = (address: Domain.Email) => {
  const [local, domain = ""] = String.split("@")(String.toLowerCase(address));
  return { local, domain };
};

/** The one form of an address that has many. */
export const usual = (address: Domain.Email): string => {
  const { domain: written, local } = split(address);
  // Whoever has a mailbox at Fastmail has all addresses of a subdomain as well, which is called after the mailbox.
  const [mailbox, ...service] = String.split(".")(written);
  if (Array.join(service, ".") === "fastmail.com") return `${mailbox}@fastmail.com`;
  const domain = elsewhere[written] ?? written;
  const [before] = String.split(Array.contains(hyphenated, domain) ? "-" : "+")(local);
  return `${domain === "gmail.com" ? String.replaceAll(".", "")(before) : before}@${domain}`;
};

export const domainOf = (address: Domain.Email): string => split(address).domain;

export const hashed = Effect.fnUntraced(function* (address: Domain.Email) {
  const digest = yield* Digest.Digest;
  return yield* digest.digestHex(Digest.md5, encoder.encode(usual(address)));
});
