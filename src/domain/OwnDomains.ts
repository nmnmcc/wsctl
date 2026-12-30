/** A domain as the pages about it show it to the customer whose it is. */
import { Schema, Struct } from "effect";

import { DomainOffer } from "./DomainOffers.ts";
import { DomainView, LatePhase } from "./Domains.ts";
import { ServiceId } from "./Ids.ts";
import { Money } from "./Money.ts";
import { InvoiceName } from "./Reference.ts";
import { OutlookEntry } from "./Renewals.ts";
import { OwnServiceEntry } from "./Services.ts";
import { SiteLead } from "./SiteLeads.ts";
import { HostName } from "./Text.ts";
import { DomainExtra } from "./Vocabulary.ts";

/** The pages about a domain beside its first one. */
export const OwnDomainPart = Schema.Literals(["dns", "forwarding", "contacts", "security", "transfer"]);
export type OwnDomainPart = typeof OwnDomainPart.Type;

export const OwnDomainView = Schema.Struct({
  ...DomainView.fields,
  /** What is due for it next. Nothing if it is not here, or not any more. */
  outlook: Schema.NullOr(OutlookEntry),
  /** The extras that begin once they are paid, for whoever sees the invoices. */
  owedExtras: Schema.Array(Schema.Struct({ extra: DomainExtra, price: Money, invoice: InvoiceName })),
  /** What comes after the day on which it expires, the first before the others, unless it is renewed. */
  late: Schema.Array(LatePhase),
  /** The website that the customer has for it. Nothing if there is none, or if the reader may not see services. */
  website: Schema.NullOr(OwnServiceEntry),
  /** The service whose panel can lead the addresses of the website on to others, if the reader may change that there. */
  redirectsAt: Schema.NullOr(ServiceId),
  /** The website to which it goes on once it is there, if it was ordered for that and the reader may see services. */
  goesOnTo: Schema.NullOr(Schema.Struct({ site: HostName, ...Struct.pick(SiteLead.fields, ["web", "mail"]) })),
  /** To whom it is offered, if to anybody. Nothing where the reader does not give it to another customer. */
  handover: Schema.NullOr(Schema.Struct({ offer: Schema.NullOr(DomainOffer) })),
});
export type OwnDomainView = typeof OwnDomainView.Type;
