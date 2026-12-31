/** Links with which somebody reads the transfer code of a domain without signing in, and what is seen with one. */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import { Addressee } from "./Job.ts";
import { Email, HostName } from "./Text.ts";

/** Whom staff send the transfer code of a domain. The mail has a link to it, and never the code. */
export const CodeLinkInput = Schema.Struct({
  /** Who of the account gets the mail. */
  to: Addressee,
  /** For how many days the link is good. */
  days: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 30 })),
});
export type CodeLinkInput = typeof CodeLinkInput.Type;

/** A link that is good. */
export const CodeLink = Schema.Struct({
  recipient: Email,
  /** The last day on which it is good. */
  until: CalendarDate,
});
export type CodeLink = typeof CodeLink.Type;

/** What whoever has a link sees before they ask for the code. */
export const CodeOffer = Schema.TaggedUnion({
  /** The code can be read. */
  Open: { domain: HostName, until: CalendarDate },
  /**
   * The link was taken back or replaced, its time is over, the domain is somebody else's now, or it never was a link.
   * Nobody is told which of them it is.
   */
  Over: {},
});
export type CodeOffer = typeof CodeOffer.Type;
