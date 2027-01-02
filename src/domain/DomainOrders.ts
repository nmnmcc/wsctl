/**
 * Orders of domains that somebody outside carries out for the operator, where no registrar can be asked by a program. They
 * get a mail with all that is needed, and its link leads to where they say what has come of it.
 */
import { Schema } from "effect";

import { CalendarDate } from "./CalendarDate.ts";
import type { Printed } from "./CustomFields.ts";
import { HandWork } from "./Job.ts";
import type { Registrant, Role } from "./Registrant.ts";
import { type CountryCode, HostName, Line } from "./Text.ts";

/** Somebody whom the registry is to know with a domain, and as what. */
export interface OrderedContact extends Pick<
  Registrant,
  "email" | "familyName" | "givenName" | "organization" | "phone"
> {
  readonly roles: ReadonlyArray<Role>;
  /** The lines of the address as they are written in its country. */
  readonly postal: ReadonlyArray<string>;
  readonly country: CountryCode;
}

/**
 * What a domain that is registered or transferred gets. Only the mail with the order has it, so that whoever comes by its link
 * learns nothing of the people.
 */
export interface OrderedSetup {
  readonly contacts: ReadonlyArray<OrderedContact>;
  readonly nameservers: ReadonlyArray<HostName>;
  readonly idProtection: boolean;
  /** What the operator asks of whoever wants such a domain. */
  readonly answers: ReadonlyArray<Printed>;
}

/** What is ordered. */
export const DomainOrder = Schema.Struct({
  work: HandWork,
  name: HostName,
  /** For how many years. */
  years: Schema.Int,
  /** When the domain expires now. Nothing if it is not here yet. */
  expiresOn: Schema.NullOr(CalendarDate),
  /** When it expires once the order is carried out. */
  expiresThen: CalendarDate,
  /** Whether there is a code for the transfer. It is read apart from all else, and no mail has it. */
  hasCode: Schema.Boolean,
});
export type DomainOrder = typeof DomainOrder.Type;

/** What has come of an order. */
export const DomainOrderOutcome = Schema.TaggedUnion({
  /** The domain is registered, transferred or renewed until this day. */
  Done: { expiresOn: CalendarDate },
  /** It is not possible, for a reason that staff read. */
  Declined: { reason: Line },
});
export type DomainOrderOutcome = typeof DomainOrderOutcome.Type;
