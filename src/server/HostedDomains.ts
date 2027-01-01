/** Which domains have a website here already, so that nobody pays for a second one that no server would set up. */
import { Array, Effect, Predicate } from "effect";

import type { Rule } from "#domain/Errors";
import type { CustomerId } from "#domain/Ids";
import type { HostName } from "#domain/Text";
import { Hosting, isForWebsites, OpenServiceStatus, type ProductKind } from "#domain/Vocabulary";

import { Database } from "./database/Database.ts";
import { Office } from "./Operation.ts";
import type { Buyer } from "./Pricing.ts";
import { ofName, ofService, serviceName } from "./Reference.ts";

/** A website for a domain that is ordered, and whether the same order has one for that domain besides. */
interface Wanted {
  readonly kind: ProductKind;
  readonly domain: HostName;
  readonly isAgain: boolean;
}

const anything = (): Rule | null => null;

/** Websites that are there or are kept, whoever has them, and those that are ordered. An add-on has the domain of its service. */
const websitesFor = (domains: ReadonlyArray<HostName>) => ({
  domain: { in: [...domains] },
  parentId: { isNull: true as const },
  product: { kind: { in: [...Hosting.literals] } },
  OR: [{ status: { in: [...OpenServiceStatus.literals] } }, { keptUntil: { isNotNull: true as const } }],
});

/** Those that count for everybody: what is ordered does once it is paid for. */
const counting = [
  { status: { ne: "pending" as const } },
  { orderId: { isNull: true as const } },
  { order: { invoiceId: { isNull: true as const } } },
  { order: { invoice: { status: "paid" as const } } },
];

/**
 * Says for some domains why somebody can order no website for them, if the operator hosts each only once. A website that
 * somebody else has ordered and not paid for counts for nobody but them: otherwise anyone could keep the owner of a
 * domain away from it, for nothing.
 */
export const among = Effect.fn("HostedDomains.among")(function* (
  domains: ReadonlyArray<HostName>,
  { id, seesHidden }: Pick<Buyer, "id" | "seesHidden">,
) {
  const { read } = yield* Database;
  const { settings } = yield* Office;
  if (!settings.hostDomainsOnce || seesHidden || Array.isReadonlyArrayEmpty(domains)) return anything;
  const hosted = yield* read.query.services.findMany({
    columns: { domain: true, customerId: true },
    where: {
      ...websitesFor(domains),
      AND: [{ OR: [...(id === null ? [] : [{ customerId: id }]), ...counting] }],
    },
  });
  return ({ domain, isAgain, kind }: Wanted): Rule | null => {
    if (!isForWebsites(kind)) return null;
    const found = Array.filter(hosted, (one) => one.domain === domain);
    if (isAgain || (Predicate.isNotNull(id) && Array.some(found, ({ customerId }) => customerId === id))) {
      return "domain_hosted_own";
    }
    return Array.isReadonlyArrayNonEmpty(found) ? "domain_hosted" : null;
  };
});

/** The websites that others than a customer have for some domains. */
export const ofOthers = Effect.fn("HostedDomains.ofOthers")(function* (
  domains: ReadonlyArray<HostName>,
  customerId: CustomerId,
  limit: number,
) {
  const { read } = yield* Database;
  const found = yield* read.query.services.findMany({
    ...ofService,
    with: { ...ofService.with, customer: ofName },
    where: { ...websitesFor(domains), customerId: { ne: customerId }, AND: [{ OR: counting }] },
    orderBy: { id: "desc" },
    limit,
  });
  return Array.map(found, ({ customer, ...service }) => ({ service: serviceName(service), customer }));
});
