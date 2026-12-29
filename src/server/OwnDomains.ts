/** A domain of an account with all that its pages tell its customer, and the staff. */
import { Effect, Struct } from "effect";

import { type CustomerSession, mayAccess } from "#domain/Access";
import type { StaffDomainView } from "#domain/Domains";
import type { DomainId } from "#domain/Ids";
import type { OwnDomainView } from "#domain/OwnDomains";
import type { HostName } from "#domain/Text";
import { isLiveDomain, OpenDomainStatus } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import * as DomainOffers from "./DomainOffers.ts";
import * as Domains from "./Domains.ts";
import { Account, asked, ofAccount } from "./Operation.ts";
import * as Outlook from "./Outlook.ts";
import * as OwnServices from "./OwnServices.ts";
import * as Provisioning from "./Provisioning.ts";
import * as Renewals from "./Renewals.ts";
import * as Services from "./Services.ts";
import * as SiteLeads from "./SiteLeads.ts";

/** A domain of the account, as far as whoever asks may see what belongs to it. */
export const view = Effect.fn("OwnDomains.view")(function* (session: CustomerSession, id: DomainId) {
  const domain = yield* Domains.view(id);
  const lead = mayAccess(session, "services") ? yield* SiteLeads.awaited(id) : null;
  const website = mayAccess(session, "services") ? yield* OwnServices.websiteOf(domain.name) : null;
  const leadsOn =
    website !== null &&
    mayAccess(session, "services.access") &&
    (yield* Provisioning.abilitiesOf(yield* Services.serviceOf(website.id))).redirects;
  return {
    ...domain,
    outlook: yield* Outlook.ofDomain(session, id),
    late: yield* Renewals.phases(id),
    website,
    redirectsAt: leadsOn ? website.id : null,
    goesOnTo: lead === null ? null : Struct.pick(lead, ["mail", "site", "web"]),
    handover:
      isLiveDomain(domain.status) && mayAccess(session, "domains.transfer")
        ? { offer: yield* DomainOffers.ofDomain(id) }
        : null,
  } satisfies OwnDomainView;
});

/** The same for staff. */
export const staffView = Effect.fn("OwnDomains.staffView")(function* (id: DomainId) {
  const domain = yield* Domains.staffView(id);
  return { ...domain, late: yield* ofAccount(domain.customer.id)(Renewals.phases(id)) } satisfies StaffDomainView;
});

/**
 * The domain of the account that has a name. One that went away and came back is there more than once: what goes on
 * comes before what has ended, and then the newest.
 */
export const named = Effect.fn("OwnDomains.named")(function* (session: CustomerSession, name: HostName) {
  const { read } = yield* Database;
  const { customer } = yield* Account;
  const own = { customerId: customer.id, name } as const;
  const latest = { columns: { id: true }, orderBy: { id: "desc" } } as const;
  const open = yield* read.query.domains.findFirst({
    where: { ...own, status: { in: [...OpenDomainStatus.literals] } },
    ...latest,
  });
  const { id } = open ?? (yield* asked(read.query.domains.findFirst({ where: own, ...latest })));
  return yield* view(session, id);
});
