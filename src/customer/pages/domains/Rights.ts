/** What whoever looks can do with a domain as it is now, and which pages about it there are for them. */
import { Array } from "effect";

import { type CustomerNeed, mayAccess } from "#domain/Access";
import type { DomainAction } from "#domain/Activity";
import type { Money } from "#domain/Money";
import type { OwnDomainPart, OwnDomainView } from "#domain/OwnDomains";
import type { CustomerVisit } from "#domain/Site";
import { type DomainExtra, isLiveDomain } from "#domain/Vocabulary";

export const rightsOf = ({ session }: Pick<CustomerVisit, "session">, { actions }: Pick<OwnDomainView, "actions">) => ({
  may: (needed: CustomerNeed) => session !== null && mayAccess(session, needed),
  can: (action: DomainAction) => Array.contains(actions, action),
});
export type DomainRights = ReturnType<typeof rightsOf>;

/** Whether an extra only has a switch. Where one costs something, it stands in the table with the prices of all of them. */
export const isSwitched = ({ extra, yearly }: { readonly extra: DomainExtra; readonly yearly: Money }): boolean =>
  extra === "idProtection" && yearly.amount === 0;

/** The pages beside the first one that have something to do. */
export const partsOf = (
  { can }: Pick<DomainRights, "can">,
  { extras, handover, redirectsAt, status }: Pick<OwnDomainView, "extras" | "handover" | "redirectsAt" | "status">,
): ReadonlyArray<OwnDomainPart> => {
  // What one that is still to come is to have stands on its first page, with the way to what needs a form. The website
  // that has its name may be there already.
  const isHere = isLiveDomain(status);
  const there: Readonly<Record<OwnDomainPart, boolean>> = {
    dns: isHere && (can("records") || can("nameservers")),
    forwarding: can("forwards") || can("records") || redirectsAt !== null,
    contacts: can("contacts"),
    security: isHere && (can("lock") || can("sign") || Array.some(extras, ({ extra }) => extra === "idProtection")),
    transfer: can("authCode") || can("release") || can("removal") || handover !== null,
  };
  return Array.filter(["dns", "forwarding", "contacts", "security", "transfer"] as const, (part) => there[part]);
};
