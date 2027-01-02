/** What whoever looks can do with a service as it is now, and which pages about it there are for them. */
import { Array } from "effect";

import { type CustomerNeed, isOnErrand, mayAccess } from "#domain/Access";
import { type OwnServiceView, ServicePart } from "#domain/Services";
import type { CustomerVisit } from "#domain/Site";
import {
  type ContactPermission,
  type DomainStatus,
  isLiveDomain,
  isLiveService,
  isRunningService,
} from "#domain/Vocabulary";

/** What somebody may do in the account whose pages they see. */
const allowedTo =
  (session: CustomerVisit["session"]) =>
  (needed: CustomerNeed): boolean =>
    session !== null && mayAccess(session, needed);

export const rightsOf = (
  { session, site }: Pick<CustomerVisit, "session" | "site">,
  {
    abilities,
    cancellation,
    domain,
    hasPassword,
    id,
    isCertificate,
    isLicense,
    isWebsite,
    look,
    outlook,
    productId,
    status,
  }: OwnServiceView,
  may = allowedTo(session),
) => {
  const isOpen = isRunningService(status) && cancellation === null;
  const opens = may("services.access");
  const isStaff = isOnErrand(session);
  /** Staff who are there for the customer can end a service also where customers cannot. */
  const ends = isLiveService(status) && may("services.change") && (site.cancellation || isStaff);
  return {
    may,
    ends,
    /** What staff have decided, its customer cannot take back. */
    keeps: ends && cancellation !== null && (cancellation.isOwn || isStaff),
    /** What is never due again, such as a trial, has no renewal that could come earlier. */
    renews: isOpen && status === "active" && outlook !== null && may("orders") && site.renewAhead,
    changesPlan: isOpen && status === "active" && productId !== null && may("services.change"),
    /** Whether something can be ordered for it as it is now. */
    adds: isOpen && productId !== null && may("orders"),
    /** Whether another domain can lead to it. */
    addsDomains: isOpen && isWebsite && domain !== null && may("whole") && (may("orders") || may("domains.change")),
    signsIn: opens && abilities.login,
    passes: opens && abilities.passes,
    /** Staff who are there for the customer let nobody in. */
    givesPasses: opens && abilities.passes && !isStaff,
    certificate: opens && isCertificate && status !== "pending",
    mail: opens && abilities.mail,
    backups: opens && abilities.backups,
    keys: opens && abilities.keys,
    tools: opens ? abilities.tools : [],
    space: opens && abilities.space,
    /** Whether the mail and the backups can be changed. While it is suspended they can only be looked at. */
    edits: opens && isRunningService(status),
    shortcuts: opens ? abilities.shortcuts : [],
    password: opens ? abilities.password : null,
    seesPassword: opens && hasPassword,
    seesLicense: opens && isLicense,
    actions: may("services.change") ? abilities.actions : [],
    deeds: may("services.change") ? abilities.deeds : [],
    names: may("services.change") && abilities.naming,
    /** Staff who are there for the customer get to no machine of theirs. */
    console: opens && abilities.console && !isStaff,
    /** Only the domains of services that run are looked at. */
    isLooked: status === "active" && site.looksAtDomains,
    isAstray:
      status === "active" &&
      site.looksAtDomains &&
      look !== null &&
      look.serviceId === id &&
      (look.leading === "elsewhere" || look.leading === "nowhere"),
  };
};
export type ServiceRights = ReturnType<typeof rightsOf>;

/** Where one sees a website. Nobody does as long as its domain is still to be registered, or leads to where it comes from. */
export const websiteAt = ({
  domain,
  isWebsite,
  registration,
  status,
}: Pick<OwnServiceView, "domain" | "isWebsite" | "status"> & {
  readonly registration: { readonly status: DomainStatus } | null;
}): string | null =>
  isWebsite && status === "active" && domain !== null && (registration === null || isLiveDomain(registration.status))
    ? `https://${domain}`
    : null;

/** The pages beside the first one that have something to show. */
export const partsOf = (
  { backups, certificate, changesPlan, console, ends, mail, tools }: ServiceRights,
  { abilities, cancellation, isMetered, server, space, status }: OwnServiceView,
): ReadonlyArray<ServicePart> => {
  const isLive = isLiveService(status);
  const there: Readonly<Record<ServicePart, boolean>> = {
    certificate,
    mail,
    tools: Array.isReadonlyArrayNonEmpty(tools),
    backups,
    usage: abilities.usage || abilities.course || space !== null || isMetered,
    access: isLive && (server !== null || abilities.login || abilities.password !== null),
    console,
    plan: changesPlan,
    cancel: ends && cancellation === null,
  };
  return Array.filter(ServicePart.literals, (part) => there[part]);
};

/** What each of these pages needs beside the right to see the services. */
const needs: Readonly<Record<ServicePart, ContactPermission>> = {
  certificate: "services.access",
  mail: "services.access",
  tools: "services.access",
  backups: "services.access",
  usage: "services",
  access: "services",
  console: "services.access",
  plan: "services.change",
  cancel: "services.change",
};

/** What a member lacks for a page that the service has, but not for them. Nothing if it has none like that for anybody. */
export const lackedFor = (
  visit: Pick<CustomerVisit, "session" | "site">,
  service: OwnServiceView,
  part: ServicePart,
): ContactPermission | null =>
  !allowedTo(visit.session)(needs[part]) &&
  Array.contains(
    partsOf(
      rightsOf(visit, service, () => true),
      service,
    ),
    part,
  )
    ? needs[part]
    : null;
