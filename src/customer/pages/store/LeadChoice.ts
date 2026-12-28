/** To which website of the customer the domains of an order point, if all of them can: visitors are sent on by DNS records. */
import { Array, Option, Schema, Struct } from "effect";
import { AsyncResult } from "effect/reactivity";
import { Component, UiSchema } from "effect/ui";
import { Html } from "effect/ui/html";

import { SelectField } from "#components/Control";
import { Words } from "#components/Words";
import { mayAccess } from "#domain/Access";
import { KeptDomain } from "#domain/Cart";
import { ServiceId } from "#domain/Ids";
import type { SiteLead } from "#domain/SiteLeads";
import { extensionOf, HostName } from "#domain/Text";
import { isRunningService } from "#domain/Vocabulary";

import type { Contents } from "../../Basket.ts";
import { Texts } from "../../Texts.ts";
import { Visit } from "../../Visit.ts";
import { ListServices } from "../services/Queries.ts";
import { ListExtensions, lookOf } from "./Queries.ts";

export const Leading = Schema.Struct({
  serviceId: ServiceId,
  /** The domains that got DNS records for this. */
  equipped: Schema.Array(HostName),
});
export type Leading = typeof Leading.Type;

/** The new domains of an order, with the website to which they point. */
export const Pointing = Schema.Struct({ domains: Schema.Array(KeptDomain), leading: Schema.NullOr(Leading) });
export type Pointing = typeof Pointing.Type;

const hasRecords = ({ extras }: KeptDomain): boolean => Array.contains(extras, "records");

/** The website that they point to, as long as all of them have what that takes. */
const siteIn = (domains: ReadonlyArray<KeptDomain>, leading: Leading | null): ServiceId | null =>
  leading !== null && Array.every(domains, hasRecords) ? leading.serviceId : null;

/** The domains as they have to be in the order to point there, or to point nowhere. What they have chosen themselves stays. */
export const pointed = ({ domains, leading }: Pointing, serviceId: ServiceId | null): Pointing => {
  const equipped = leading?.equipped ?? [];
  if (serviceId === null) {
    return {
      leading: null,
      domains: Array.map(domains, (domain) =>
        Array.contains(equipped, domain.name)
          ? { ...domain, extras: Array.filter(domain.extras, (extra) => extra !== "records") }
          : domain,
      ),
    };
  }
  const lacking = Array.filter(domains, (domain) => !hasRecords(domain));
  return {
    leading: { serviceId, equipped: [...equipped, ...Array.map(lacking, Struct.get("name"))] },
    domains: Array.map(domains, (domain) =>
      hasRecords(domain) ? domain : { ...domain, extras: [...domain.extras, "records"] },
    ),
  };
};

/** Whether the domains of an order can point somewhere. One that is ordered for a website belongs to that. */
export const canPoint = ({ domains, items }: Contents): boolean =>
  Array.isReadonlyArrayNonEmpty(domains) &&
  !Array.some(items, ({ product }) => Array.some(domains, ({ name }) => name === product.domain));

/** Visitors come to the website for good. What else there is to choose has its place at the website. */
export const leadOf = (contents: Contents, leading: Leading | null): SiteLead | null => {
  const serviceId = canPoint(contents) ? siteIn(contents.domains, leading) : null;
  return serviceId === null ? null : { serviceId, web: "permanent", mail: false };
};

const Message = UiSchema.TaggedEnum({ Picked: { serviceId: Schema.NullOr(ServiceId) } });
const Events = UiSchema.TaggedEnum({ Led: Pointing.fields });

export const LeadChoice = Html.component({
  name: "LeadChoice",
  props: Pointing,
  model: Schema.Null,
  message: Message,
  events: Events,
  reads: { words: Words, texts: Texts, visit: Visit },
  queries: {
    services: {
      query: ListServices,
      args: ({ reads: { visit } }) =>
        visit.session !== null && mayAccess(visit.session, "services") ? { query: {} } : undefined,
    },
    extensions: { query: ListExtensions, args: ({ reads: { visit } }) => ({ query: lookOf(visit.reading) }) },
  },
})
  .make({
    init: () => null,
    update: {
      Picked: ($, { serviceId }) => $.emit(Events.Led(pointed($.props, serviceId))),
    },
    view: (h) => {
      const { texts, words } = h.reads;
      const { domains, leading } = h.props;
      const sites = Option.match(AsyncResult.value(h.queries.services), {
        onNone: () => [],
        onSome: ({ entries }) =>
          Array.flatMap(entries, ({ id, site, status }) =>
            site !== null && isRunningService(status) && !Array.some(domains, ({ name }) => name === site)
              ? [{ value: id, label: words.format.host(site) }]
              : [],
          ),
      });
      const sold = Option.match(AsyncResult.value(h.queries.extensions), {
        onNone: () => [],
        onSome: Struct.get("extensions"),
      });
      const canLead = ({ name, nameservers }: KeptDomain): boolean =>
        Array.isReadonlyArrayEmpty(nameservers) &&
        Option.exists(extensionOf(name), (extension) =>
          Array.some(
            sold,
            (one) =>
              one.extension === extension &&
              one.redirects &&
              Array.some(one.extras, ({ extra }) => extra === "records"),
          ),
        );
      const nowhere = "none" as const;
      const options: ReadonlyArray<{ readonly value: ServiceId | typeof nowhere; readonly label: string }> = [
        { value: nowhere, label: texts.services.newDomain.none },
        ...sites,
      ];
      return Array.isReadonlyArrayNonEmpty(sites) && Array.every(domains, canLead)
        ? SelectField(h, words, {
            id: h.id("leads"),
            name: "leads",
            label: texts.domains.leads.title,
            isRequired: true,
            value: siteIn(domains, leading) ?? nowhere,
            options,
            onPick: (picked) => Message.Picked({ serviceId: picked === nowhere ? null : picked }),
          })
        : h.div.attr("hidden", "");
    },
  })
  .pipe(Component.provide([ListServices.layer, ListExtensions.layer]));
