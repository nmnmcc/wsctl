/**
 * Domains as the internet sees them: where their names lead, and which
 * certificate their websites show.
 */
import { DateTime, Duration, Schema } from "effect";

import { ServiceId } from "./Ids.ts";
import { HostName } from "./Text.ts";

const Said = Schema.String.check(Schema.isMaxLength(300));

/**
 * Where the name of a hosted domain leads: to the server of its service,
 * somewhere else, nowhere as it has no address, or nobody could tell.
 */
export const Leading = Schema.Literals(["here", "elsewhere", "nowhere", "unknown"]);
export type Leading = typeof Leading.Type;

/**
 * Why no certificate could be read: the name has no address, or one that is
 * not on the internet; the server did not answer in time, showed none, or one
 * without an end; or the connection `failed`.
 */
export const Unread = Schema.Literals(["no_address", "not_public", "no_answer", "no_certificate", "no_end", "failed"]);
export type Unread = typeof Unread.Type;

/** The certificate that the website of a domain shows, or why it shows none. */
export const Certificate = Schema.Union([
  Schema.TaggedStruct("Shown", {
    issuer: Said,
    validUntil: Schema.DateTimeUtc,
    /** Why browsers do not trust it, in the code of the TLS library. Nothing if they do. */
    problem: Schema.NullOr(Said),
  }),
  Schema.TaggedStruct("Missing", {
    reason: Unread,
    /** What the TLS library said of a connection that failed. */
    detail: Schema.NullOr(Said),
  }),
]);
export type Certificate = typeof Certificate.Type;

/**
 * How a certificate stands at a moment. One that is valid for less than two
 * weeks more is `expiring`: certificates are usually renewed a month before.
 */
export const CertificateState = Schema.Literals(["valid", "expiring", "invalid", "missing"]);
export type CertificateState = typeof CertificateState.Type;

const soon = Duration.days(14);

export const stateOf = (certificate: Certificate, now: DateTime.Utc): CertificateState => {
  if (certificate._tag === "Missing") return "missing";
  const { problem, validUntil } = certificate;
  if (problem !== null || DateTime.isLessThanOrEqualTo(validUntil, now)) return "invalid";
  return DateTime.isLessThan(validUntil, DateTime.addDuration(now, soon)) ? "expiring" : "valid";
};

/** What was seen of a name when it was looked at last. */
const seen = {
  checkedAt: Schema.DateTimeUtc,
  /** The addresses that it has, those of IPv4 first. Nothing if nobody could tell. */
  addresses: Schema.NullOr(Schema.Array(Schema.String)),
  /** The name servers that it has itself, which a part of a domain does not. Nothing if nobody could tell. */
  nameservers: Schema.NullOr(Schema.Array(HostName)),
  /** Those of them that answer for it. Nothing if nobody could tell which it has. */
  answering: Schema.NullOr(Schema.Array(HostName)),
  /**
   * The servers that take its mail, the preferred one first. A name whose records say none takes it itself. Nothing if
   * nobody could tell.
   */
  mailServers: Schema.NullOr(Schema.Array(HostName)),
  certificate: Certificate,
  /** How the certificate stood when it was read. */
  certificateState: CertificateState,
};

/** What was seen of the domain of a hosting service. */
export const HostedLook = Schema.Struct({
  serviceId: ServiceId,
  domain: HostName,
  ...seen,
  leading: Leading,
  /** Whether its mail goes to the server of its service, as that of its website. */
  mailLeading: Leading,
});
export type HostedLook = typeof HostedLook.Type;

/** What was seen of a domain, whether or not its website is here. */
export const DomainLook = Schema.Struct({
  ...seen,
  /** Whether it leads to the server of the hosting service that its customer has for it. Nothing if there is none. */
  leading: Schema.NullOr(Leading),
  /** The same of its mail. */
  mailLeading: Schema.NullOr(Leading),
});
export type DomainLook = typeof DomainLook.Type;

/** The same in a few words, for a list of many domains. */
export const DomainSight = Schema.Struct({
  /** Without a hosting service of its name, `here` is any server of the operator: the website may be in another service. */
  leading: Leading,
  /** The server of its service or, without one, the one from here to which it leads, by the name that staff gave it. */
  server: Schema.NullOr(Schema.String),
  certificateState: CertificateState,
  /** Until when the certificate is valid that its website shows. */
  validUntil: Schema.NullOr(Schema.DateTimeUtc),
});
export type DomainSight = typeof DomainSight.Type;
