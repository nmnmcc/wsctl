/** The addresses of the pages about a service. A website is known by its domain there, and anything else by its ID. */
import type { Schema } from "effect";
import { Router } from "effect/ui";

import type { OwnServiceEntry, OwnServiceView, ServicePart } from "#domain/Services";

import { CustomerRoute } from "../../routes.ts";

export const ServiceRoute = CustomerRoute.subset(["Site", "SitePart", "Service", "ServicePart"]);
export type ServiceRoute = typeof ServiceRoute.Type;

type Addressed = Pick<OwnServiceEntry, "id" | "site">;
type Search = Schema.Schema.Type<typeof CustomerRoute.cases.ServicePart>["search"];

export const hrefOf = ({ id, site }: Addressed, part?: ServicePart, search: Search = {}): string =>
  site === null
    ? part === undefined
      ? CustomerRoute.Service.href({ params: { id } })
      : CustomerRoute.ServicePart.href({ params: { id, part }, search })
    : part === undefined
      ? CustomerRoute.Site.href({ params: { domain: site } })
      : CustomerRoute.SitePart.href({ params: { domain: site, part }, search });

type Deeds = Schema.Schema.Type<typeof CustomerRoute.cases.Service>["search"];

/** The page of a service with something in front of it. */
export const deedOf = ({ id, site }: Addressed, search: Deeds): string =>
  site === null
    ? CustomerRoute.Service.href({ params: { id }, search })
    : CustomerRoute.Site.href({ params: { domain: site }, search });

const pages = Router.navigable(CustomerRoute);

/** Goes to one of them. */
export const visit = ({ id, site }: Addressed, part?: ServicePart) =>
  site === null
    ? part === undefined
      ? pages.Service.push({ params: { id } })
      : pages.ServicePart.push({ params: { id, part } })
    : part === undefined
      ? pages.Site.push({ params: { domain: site } })
      : pages.SitePart.push({ params: { domain: site, part } });

/** The address of a website that was asked for by its ID, as mails and orders know it. Nothing has two of them. */
export const movedTo = (route: ServiceRoute, { site }: Pick<OwnServiceView, "site">) => {
  if (site === null) return null;
  if (route._tag === "Service") return pages.Site.replace({ params: { domain: site }, search: route.search });
  if (route._tag !== "ServicePart") return null;
  const { params, search } = route;
  return pages.SitePart.replace({ params: { domain: site, part: params.part }, search });
};
